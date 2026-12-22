import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  appendAuditLog,
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
} from '@/lib/supabase/server';
import { checkPostgresRateLimit } from '@/lib/supabase/rate-limit';
import { optimizeImageToWebp, sanitizeCmsHtml, timingSafeEqualStr } from '@/lib/server-security';
import { slugify } from '@/lib/seo';
import { extractFaqSectionFromHtml, mergeBodyAndFaqHtml } from '@/lib/faq';
import { mapPostRow } from '@/lib/supabase/mappers';

const automationPostSchema = z.object({
  external_id: z.string().trim().min(1).max(200).optional(),
  slug: z.string().trim().max(75).optional(),
  h1_title: z.string().trim().min(3).max(300),
  seo_title: z.string().trim().max(300).optional().default(''),
  meta_description: z.string().trim().max(500).optional().default(''),
  excerpt: z.string().trim().max(1000).optional().default(''),
  content_html: z.string().min(10),
  primary_keyword: z.string().trim().max(150).optional().default(''),
  secondary_keywords: z.array(z.string().trim().max(150)).optional().default([]),
  search_intent: z
    .enum(['Informational', 'Commercial', 'Transactional', 'Navigational'])
    .optional()
    .default('Informational'),
  categories: z.array(z.string().trim().max(80)).optional().default(['Cross-Border Accounting']),
  featured_image_url: z.string().trim().max(1000).optional().default(''),
  featured_image_alt: z.string().trim().max(400).optional().default(''),
  featured_image_caption: z.string().trim().max(500).optional().default(''),
  faq_heading: z.string().trim().max(150).optional(),
  faq_items: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(500),
        answer: z.string().trim().min(1).max(8000),
      })
    )
    .optional()
    .default([]),
});

export async function POST(req: Request) {
  const configuredKey = process.env.AUTOMATION_API_KEY?.trim();
  if (!configuredKey) {
    return NextResponse.json(
      { error: 'AUTOMATION_API_KEY is not configured on the server.' },
      { status: 503 }
    );
  }

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required for automation ingestion.' },
      { status: 503 }
    );
  }

  const authHeader = req.headers.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const token = match?.[1]?.trim() || '';

  if (!token || !timingSafeEqualStr(token, configuredKey)) {
    return NextResponse.json({ error: 'Invalid or missing automation API key.' }, { status: 401 });
  }

  const rate = await checkPostgresRateLimit('automation:ingest', 60, 3600);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Automation rate limit exceeded.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
    );
  }

  const idempotencyKey = (req.headers.get('idempotency-key') || '').trim();
  const admin = createSupabaseAdminClient();

  if (idempotencyKey) {
    const { data: existingKey } = await admin
      .from('automation_idempotency')
      .select('post_id')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();

    if (existingKey?.post_id) {
      const { data: existingPost } = await admin
        .from('posts')
        .select('*')
        .eq('id', existingKey.post_id)
        .single();
      if (existingPost) {
        return NextResponse.json({
          ok: true,
          deduplicated: true,
          post: mapPostRow(existingPost),
        });
      }
    }
  }

  // Accepts JSON, or multipart with a "post" JSON field and an "image" file
  let rawBody: unknown = null;
  let image: File | null = null;
  if (req.headers.get('content-type')?.startsWith('multipart/form-data')) {
    const form = await req.formData().catch(() => null);
    const file = form?.get('image');
    image = file instanceof File && file.size > 0 ? file : null;
    try {
      rawBody = JSON.parse(String(form?.get('post') ?? ''));
    } catch {
      rawBody = null;
    }
  } else {
    rawBody = await req.json().catch(() => null);
  }
  const parsed = automationPostSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid automation post payload.' },
      { status: 400 }
    );
  }

  const input = parsed.data;
  let cleanSlug = slugify(input.slug || input.h1_title);
  if (!cleanSlug) {
    return NextResponse.json({ error: 'Unable to derive a valid slug.' }, { status: 400 });
  }

  // Same automation post again = update, not a new row
  let existing: Record<string, unknown> | null = null;
  if (input.external_id) {
    const { data } = await admin.from('posts').select('*').eq('external_id', input.external_id).maybeSingle();
    existing = data;
  }
  const { data: slugRow } = await admin.from('posts').select('*').eq('slug', cleanSlug).maybeSingle();
  if (!existing && slugRow?.source === 'auto') existing = slugRow;
  if (existing) {
    cleanSlug = String(existing.slug); // live URL never changes on an update
  } else if (slugRow) {
    cleanSlug = `${cleanSlug.slice(0, 66)}-${Date.now().toString(36).slice(-5)}`;
  }

  let imageUrl = input.featured_image_url;
  let imageId: string | null = null;
  if (image) {
    if (image.size > 4 * 1024 * 1024 || !input.featured_image_alt) {
      return NextResponse.json({ error: 'Image needs alt text and must be under 4MB.' }, { status: 400 });
    }
    let optimized;
    try {
      optimized = await optimizeImageToWebp(Buffer.from(await image.arrayBuffer()), `${cleanSlug}.webp`);
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Invalid image.' }, { status: 400 });
    }
    if (optimized.width < 1200) {
      return NextResponse.json({ error: 'Image must be at least 1200px wide.' }, { status: 400 });
    }
    const storagePath = `library/${optimized.filename}`;
    const bucket = admin.storage.from('tranzesta-media');
    const { error: uploadErr } = await bucket.upload(storagePath, optimized.buffer, { contentType: 'image/webp' });
    if (uploadErr) return NextResponse.json({ error: uploadErr.message }, { status: 500 });
    imageUrl = bucket.getPublicUrl(storagePath).data.publicUrl;
    const { data: picture, error: pictureErr } = await admin.from('pictures').insert({
      filename: optimized.filename, storage_path: storagePath, public_url: imageUrl,
      alt_text: input.featured_image_alt, caption: input.featured_image_caption,
      width: optimized.width, height: optimized.height, size_bytes: optimized.size_bytes, format: 'webp',
    }).select('id').single();
    if (pictureErr) return NextResponse.json({ error: pictureErr.message }, { status: 500 });
    imageId = picture.id;
  }

  const sanitizedHtml = sanitizeCmsHtml(input.content_html, false);
  const extracted = extractFaqSectionFromHtml(sanitizedHtml);
  const faqItems = input.faq_items.length > 0 ? input.faq_items : extracted.faqItems;
  const faqHeading = input.faq_heading || extracted.faqHeading || 'Frequently Asked Questions';
  const mergedHtml = mergeBodyAndFaqHtml(extracted.bodyHtml, faqHeading, faqItems);

  // Automated posts ALWAYS enter awaiting_approval and source = 'auto'
  const values = {
      external_id: input.external_id ?? null,
      slug: cleanSlug,
      h1_title: input.h1_title,
      seo_title: input.seo_title || input.h1_title.slice(0, 60),
      meta_description: input.meta_description || input.excerpt.slice(0, 160),
      excerpt: input.excerpt || input.meta_description,
      content_html: mergedHtml,
      preserve_raw_html: false,
      canonical_url: `https://tranzesta.com/blog/${cleanSlug}`,
      primary_keyword: input.primary_keyword,
      secondary_keywords: input.secondary_keywords,
      search_intent: input.search_intent,
      categories: input.categories,
      robots: 'index, follow',
      schema_type: faqItems.length > 0 ? 'FAQPage' : 'BlogPosting',
      faq_heading: faqHeading,
      faq_items: faqItems,
      featured_image_url: imageUrl,
      featured_image_alt: input.featured_image_alt,
      featured_image_caption: input.featured_image_caption,
      status: 'awaiting_approval',
      source: 'auto',
      has_unpublished_changes: true,
      author_name: 'Daily Blog Automation',
      ...(imageId ? { featured_image_id: imageId } : {}),
  };

  // Updating a live post: keep a copy so the website shows it until approval
  const snapshot =
    existing?.status === 'published' ? { ...existing, live_snapshot: null } : existing?.live_snapshot ?? null;
  // An update without a new image keeps the old one
  const keepImage = existing && !imageUrl;
  const changes = keepImage
    ? Object.fromEntries(Object.entries(values).filter(([k]) => !k.startsWith('featured_image_')))
    : values;

  const { data: created, error: insertErr } = existing
    ? await admin.from('posts').update({ ...changes, live_snapshot: snapshot }).eq('id', existing.id as string).select('*').single()
    : await admin.from('posts').insert(values).select('*').single();

  if (insertErr || !created) {
    return NextResponse.json(
      { error: insertErr?.message || 'Unable to store automated post.' },
      { status: 400 }
    );
  }

  if (idempotencyKey) {
    await admin.from('automation_idempotency').insert({
      idempotency_key: idempotencyKey,
      post_id: created.id,
    });
  }

  await appendAuditLog({
    actorId: null,
    actorEmail: 'automation@tranzesta.com',
    actorRole: 'Automation',
    action: 'automation.post_ingested',
    entityType: 'post',
    entityId: created.id as string,
    summary: `Automation queued "${created.h1_title}" into Awaiting approval.`,
  });

  return NextResponse.json({ ok: true, post: mapPostRow(created) }, { status: 201 });
}

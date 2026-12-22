import { NextResponse } from 'next/server';
import { z } from 'zod';
import { appendAuditLog, requireStaffApi } from '@/lib/supabase/server';
import { mapPostRow } from '@/lib/supabase/mappers';
import { sanitizeCmsHtml } from '@/lib/server-security';
import { analyzePostSeo, slugify } from '@/lib/seo';
import { extractFaqSectionFromHtml, mergeBodyAndFaqHtml } from '@/lib/faq';
import type { PostRecord } from '@/types/cms';

const faqItemSchema = z.object({
  question: z.string().max(500),
  answer: z.string().max(8000),
});

export const postPayloadSchema = z.object({
  slug: z.string().min(1).max(75),
  h1_title: z.string().min(1).max(300),
  seo_title: z.string().max(300).default(''),
  meta_description: z.string().max(500).default(''),
  excerpt: z.string().max(1000).default(''),
  content_html: z.string().default(''),
  preserve_raw_html: z.boolean().default(false),
  canonical_url: z.string().max(500).default(''),
  primary_keyword: z.string().max(150).default(''),
  secondary_keywords: z.array(z.string().max(150)).default([]),
  search_intent: z
    .enum(['Informational', 'Commercial', 'Transactional', 'Navigational'])
    .default('Informational'),
  categories: z.array(z.string().max(80)).default([]),
  robots: z
    .enum(['index, follow', 'noindex, follow', 'noindex, nofollow'])
    .default('index, follow'),
  schema_type: z.enum(['BlogPosting', 'Article', 'FAQPage']).default('BlogPosting'),
  schema_override_json: z.string().max(25000).default(''),
  faq_heading: z.string().max(150).optional(),
  faq_items: z.array(faqItemSchema).default([]),
  featured_image_id: z.string().uuid().nullable().optional(),
  featured_image_url: z.string().max(1000).default(''),
  featured_image_alt: z.string().max(400).default(''),
  featured_image_caption: z.string().max(500).default(''),
  status: z.enum(['published', 'awaiting_approval', 'draft', 'scheduled']).default('draft'),
  scheduled_at: z.string().nullable().optional(),
});

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase } = auth.ctx;

  const [{ data: postsData, error: postsErr }, { data: picsData }] = await Promise.all([
    supabase.from('posts').select('*').order('updated_at', { ascending: false }),
    supabase.from('pictures').select('id, width, size_bytes, format'),
  ]);

  if (postsErr) {
    return NextResponse.json({ error: postsErr.message }, { status: 500 });
  }

  const picMap = new Map(
    (picsData || []).map((p) => [
      p.id as string,
      {
        width: Number(p.width || 0),
        size_bytes: Number(p.size_bytes || 0),
        format: String(p.format || 'webp'),
      },
    ])
  );

  const posts = (postsData || []).map((row) =>
    mapPostRow(row, row.featured_image_id ? picMap.get(row.featured_image_id as string) : null)
  );

  return NextResponse.json({ posts });
}

export async function POST(req: Request) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;

  const body = await req.json().catch(() => null);
  const parsed = postPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid post payload.' },
      { status: 400 }
    );
  }

  const input = parsed.data;
  if (
    profile.role === 'Writer' &&
    (input.status === 'published' || input.status === 'scheduled')
  ) {
    return NextResponse.json(
      { error: 'Writers can save drafts or submit for approval only.' },
      { status: 403 }
    );
  }

  const cleanSlug = slugify(input.slug || input.h1_title);
  if (!cleanSlug) {
    return NextResponse.json({ error: 'A valid URL slug is required.' }, { status: 400 });
  }

  const sanitizedBody = sanitizeCmsHtml(input.content_html, input.preserve_raw_html);
  const extracted = extractFaqSectionFromHtml(sanitizedBody);
  const finalFaqItems =
    input.faq_items.length > 0
      ? input.faq_items.filter((f) => f.question.trim() && f.answer.trim())
      : extracted.faqItems;
  const finalFaqHeading = input.faq_heading?.trim() || extracted.faqHeading || 'Frequently Asked Questions';
  const mergedHtml = mergeBodyAndFaqHtml(extracted.bodyHtml, finalFaqHeading, finalFaqItems);

  const [{ data: existingSlugs }, { data: picRow }] = await Promise.all([
    supabase.from('posts').select('id, slug'),
    input.featured_image_id
      ? supabase
          .from('pictures')
          .select('id, width, size_bytes, format')
          .eq('id', input.featured_image_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const candidate: Partial<PostRecord> = {
    slug: cleanSlug,
    h1_title: input.h1_title.trim(),
    seo_title: input.seo_title.trim(),
    meta_description: input.meta_description.trim(),
    excerpt: input.excerpt.trim(),
    content_html: mergedHtml,
    schema_type: input.schema_type,
    schema_override_json: input.schema_override_json.trim(),
    faq_items: finalFaqItems,
    featured_image_url: input.featured_image_url.trim(),
    featured_image_alt: input.featured_image_alt.trim(),
    featured_image_caption: input.featured_image_caption.trim(),
    featured_image_width: picRow?.width,
    featured_image_size_bytes: picRow?.size_bytes,
    featured_image_format: picRow?.format,
  };

  const seo = analyzePostSeo(
    candidate,
    (existingSlugs || []).map((r) => ({ id: r.id as string, slug: r.slug as string }))
  );

  if (input.status === 'published' && !seo.canPublish) {
    return NextResponse.json(
      {
        error: `Cannot publish until blockers are resolved: ${seo.blockers
          .map((b) => b.label)
          .join('; ')}`,
      },
      { status: 400 }
    );
  }

  const nowIso = new Date().toISOString();
  const insertRow = {
    slug: cleanSlug,
    h1_title: input.h1_title.trim(),
    seo_title: input.seo_title.trim(),
    meta_description: input.meta_description.trim(),
    excerpt: input.excerpt.trim(),
    content_html: mergedHtml,
    preserve_raw_html: input.preserve_raw_html,
    canonical_url: input.canonical_url.trim() || `https://tranzesta.com/blog/${cleanSlug}`,
    primary_keyword: input.primary_keyword.trim(),
    secondary_keywords: input.secondary_keywords,
    search_intent: input.search_intent,
    categories: input.categories,
    robots: input.robots,
    schema_type: input.schema_type,
    schema_override_json: input.schema_override_json.trim(),
    faq_heading: finalFaqHeading,
    faq_items: finalFaqItems,
    featured_image_id: input.featured_image_id ?? null,
    featured_image_url: input.featured_image_url.trim(),
    featured_image_alt: input.featured_image_alt.trim(),
    featured_image_caption: input.featured_image_caption.trim(),
    status: input.status,
    source: 'manual',
    has_unpublished_changes: true,
    published_at: input.status === 'published' ? nowIso : null,
    scheduled_at: input.status === 'scheduled' ? input.scheduled_at || nowIso : null,
    author_id: user.id,
    author_name: profile.name,
  };

  const { data: created, error: insertErr } = await supabase
    .from('posts')
    .insert(insertRow)
    .select('*')
    .single();

  if (insertErr || !created) {
    return NextResponse.json(
      { error: insertErr?.message || 'Unable to save post.' },
      { status: 400 }
    );
  }

  await supabase.from('post_revisions').insert({
    post_id: created.id,
    snapshot: created,
    edited_by: user.id,
  });

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'post.created',
    entityType: 'post',
    entityId: created.id as string,
    summary: `Created "${created.h1_title}" (${created.status}).`,
  });

  return NextResponse.json({
    post: mapPostRow(
      created,
      picRow
        ? { width: picRow.width, size_bytes: picRow.size_bytes, format: picRow.format }
        : null
    ),
    autoRedirect: null,
  });
}

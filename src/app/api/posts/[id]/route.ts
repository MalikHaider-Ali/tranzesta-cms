import { NextResponse } from 'next/server';
import { postPayloadSchema } from '@/app/api/posts/route';
import { appendAuditLog, requireStaffApi } from '@/lib/supabase/server';
import { mapPostRow } from '@/lib/supabase/mappers';
import { sanitizeCmsHtml } from '@/lib/server-security';
import { analyzePostSeo, slugify } from '@/lib/seo';
import { extractFaqSectionFromHtml, mergeBodyAndFaqHtml } from '@/lib/faq';
import { validateRedirectInput } from '@/lib/security';
import type { PostRecord, RedirectRule } from '@/types/cms';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase } = auth.ctx;
  const { id } = await context.params;

  const { data: row, error } = await supabase.from('posts').select('*').eq('id', id).single();
  if (error || !row) {
    return NextResponse.json({ error: 'Post not found.' }, { status: 404 });
  }

  let picMeta: { width?: number; size_bytes?: number; format?: string } | null = null;
  if (row.featured_image_id) {
    const { data: pic } = await supabase
      .from('pictures')
      .select('width, size_bytes, format')
      .eq('id', row.featured_image_id)
      .maybeSingle();
    if (pic) picMeta = pic;
  }

  return NextResponse.json({ post: mapPostRow(row, picMeta) });
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;
  const { id } = await context.params;

  const { data: existing, error: findErr } = await supabase
    .from('posts')
    .select('*')
    .eq('id', id)
    .single();

  if (findErr || !existing) {
    return NextResponse.json({ error: 'Post not found.' }, { status: 404 });
  }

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

  const [{ data: allSlugs }, { data: picRow }, { data: existingRedirects }] = await Promise.all([
    supabase.from('posts').select('id, slug'),
    input.featured_image_id
      ? supabase
          .from('pictures')
          .select('id, width, size_bytes, format')
          .eq('id', input.featured_image_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from('redirects').select('*'),
  ]);

  const candidate: Partial<PostRecord> = {
    id,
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
    (allSlugs || []).map((r) => ({ id: r.id as string, slug: r.slug as string }))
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
  const nextPublishedAt =
    input.status === 'published' ? existing.published_at || nowIso : existing.published_at;

  const updateRow = {
    slug: cleanSlug,
    h1_title: input.h1_title.trim(),
    seo_title: input.seo_title.trim(),
    meta_description: input.meta_description.trim(),
    excerpt: input.excerpt.trim(),
    content_html: mergedHtml,
    preserve_raw_html: input.preserve_raw_html,
    canonical_url:
      input.canonical_url.trim() || `https://tranzesta.com/blog/${cleanSlug}`,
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
    has_unpublished_changes: true,
    published_at: nextPublishedAt,
    scheduled_at: input.status === 'scheduled' ? input.scheduled_at || nowIso : null,
    updated_at: nowIso,
  };

  const { data: updated, error: updateErr } = await supabase
    .from('posts')
    .update(updateRow)
    .eq('id', id)
    .select('*')
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message || 'Unable to update post.' },
      { status: 400 }
    );
  }

  // Auto-create 301 redirect if a published post slug changed
  let autoRedirect: { source_path: string; target_path: string } | null = null;
  if (
    existing.status === 'published' &&
    existing.slug !== cleanSlug &&
    (profile.role === 'Admin' || profile.role === 'Editor')
  ) {
    const oldPath = `/blog/${existing.slug}`;
    const newPath = `/blog/${cleanSlug}`;
    const validation = validateRedirectInput(
      oldPath,
      newPath,
      (existingRedirects || []) as RedirectRule[]
    );
    if (validation.valid) {
      const { error: redirErr } = await supabase.from('redirects').insert({
        source_path: validation.source,
        target_path: validation.target,
        status_code: 301,
        reason: 'slug_change',
        created_by: profile.name,
      });
      if (!redirErr) {
        autoRedirect = { source_path: validation.source, target_path: validation.target };
      }
    }
  }

  await supabase.from('post_revisions').insert({
    post_id: id,
    snapshot: updated,
    edited_by: user.id,
  });

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'post.updated',
    entityType: 'post',
    entityId: id,
    summary: `Updated "${updated.h1_title}" (${updated.status})${
      autoRedirect ? ` + 301 redirect ${autoRedirect.source_path} -> ${autoRedirect.target_path}` : ''
    }.`,
  });

  return NextResponse.json({
    post: mapPostRow(
      updated,
      picRow
        ? { width: picRow.width, size_bytes: picRow.size_bytes, format: picRow.format }
        : null
    ),
    autoRedirect,
  });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi(['Admin', 'Editor']);
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;
  const { id } = await context.params;

  const { data: existing, error: findErr } = await supabase
    .from('posts')
    .select('id, slug, h1_title, status')
    .eq('id', id)
    .single();

  if (findErr || !existing) {
    return NextResponse.json({ error: 'Post not found.' }, { status: 404 });
  }

  const { error: delErr } = await supabase.from('posts').delete().eq('id', id);
  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 400 });
  }

  if (existing.status === 'published') {
    const { data: existingRedirects } = await supabase.from('redirects').select('*');
    const validation = validateRedirectInput(
      `/blog/${existing.slug}`,
      '/blog',
      (existingRedirects || []) as RedirectRule[]
    );
    if (validation.valid) {
      await supabase.from('redirects').insert({
        source_path: validation.source,
        target_path: validation.target,
        status_code: 301,
        reason: 'post_deleted',
        created_by: profile.name,
      });
    }
  }

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'post.deleted',
    entityType: 'post',
    entityId: id,
    summary: `Deleted post "${existing.h1_title}" (/blog/${existing.slug}).`,
  });

  return NextResponse.json({ ok: true });
}

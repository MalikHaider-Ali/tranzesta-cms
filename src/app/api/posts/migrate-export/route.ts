import { NextResponse } from 'next/server';
import { z } from 'zod';
import { appendAuditLog, requireStaffApi } from '@/lib/supabase/server';
import { sanitizeCmsHtml } from '@/lib/server-security';
import { slugify } from '@/lib/seo';
import { extractFaqSectionFromHtml, mergeBodyAndFaqHtml } from '@/lib/faq';

const legacyPostSchema = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  slug: z.string().min(1),
  title: z.string().min(1),
  date: z.string().optional(),
  modified: z.string().optional(),
  excerpt: z.string().optional().default(''),
  content: z.string().default(''),
  cats: z.array(z.string()).optional().default([]),
  img: z.string().optional().default(''),
  imgalt: z.string().optional().default(''),
  imgcaption: z.string().optional().default(''),
  metadesc: z.string().optional().default(''),
});

const migrateBodySchema = z.object({
  posts: z.array(legacyPostSchema).min(1).max(2000),
});

export async function POST(req: Request) {
  const auth = await requireStaffApi(['Admin', 'Editor']);
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;

  const raw = await req.json().catch(() => null);
  const parsed = migrateBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid posts-export.json array.' },
      { status: 400 }
    );
  }

  let imported = 0;
  let updated = 0;

  for (const item of parsed.data.posts) {
    const cleanSlug = slugify(item.slug || item.title);
    if (!cleanSlug) continue;

    const legacyId =
      typeof item.id === 'number'
        ? item.id
        : typeof item.id === 'string' && /^\d+$/.test(item.id)
        ? Number(item.id)
        : null;

    const sanitizedRaw = sanitizeCmsHtml(item.content || '', true);
    const extracted = extractFaqSectionFromHtml(sanitizedRaw);
    const mergedHtml = mergeBodyAndFaqHtml(
      extracted.bodyHtml,
      extracted.faqHeading,
      extracted.faqItems
    );

    // Idempotent lookup by legacy_id first, then slug
    const { data: existing } = legacyId !== null
      ? await supabase
          .from('posts')
          .select('id')
          .or(`legacy_id.eq.${legacyId},slug.eq.${cleanSlug}`)
          .maybeSingle()
      : await supabase
          .from('posts')
          .select('id')
          .eq('slug', cleanSlug)
          .maybeSingle();

    const cleanImgUrl = item.img
      ? item.img.startsWith('http') || item.img.startsWith('/')
        ? item.img
        : `/${item.img}`
      : '';
    const imgAlt = item.imgalt?.trim() || (cleanImgUrl ? item.title.trim() : '');

    const rowPayload = {
      legacy_id: legacyId,
      slug: cleanSlug,
      h1_title: item.title.trim(),
      seo_title: item.title.trim().slice(0, 60),
      meta_description: (item.metadesc || item.excerpt || '').trim().slice(0, 300),
      excerpt: (item.excerpt || item.metadesc || '').trim(),
      content_html: mergedHtml,
      preserve_raw_html: true,
      canonical_url: `https://tranzesta.com/blog/${cleanSlug}`,
      categories: item.cats || [],
      faq_heading: extracted.faqHeading,
      faq_items: extracted.faqItems,
      featured_image_url: cleanImgUrl,
      featured_image_alt: imgAlt,
      featured_image_caption: (item.imgcaption || '').trim(),
      status: 'published' as const,
      source: 'manual' as const,
      has_unpublished_changes: false,
      published_at: item.date ? new Date(item.date).toISOString() : new Date().toISOString(),
      updated_at: item.modified ? new Date(item.modified).toISOString() : new Date().toISOString(),
      author_id: user.id,
      author_name: profile.name,
    };

    if (existing?.id) {
      await supabase.from('posts').update(rowPayload).eq('id', existing.id);
      updated++;
    } else {
      await supabase.from('posts').insert(rowPayload);
      imported++;
    }
  }

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'posts.migrated',
    entityType: 'post',
    entityId: 'posts-export.json',
    summary: `Migrated build/posts-export.json into Supabase (${imported} imported, ${updated} updated).`,
  });

  return NextResponse.json({ imported, updated });
}

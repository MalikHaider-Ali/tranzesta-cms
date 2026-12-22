#!/usr/bin/env node
/**
 * Repeatable idempotent CLI migration from static build/posts-export.json (~9 MB)
 * into Supabase public.posts with preserve_raw_html = true and FAQ detection.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/migrate-posts-export.mjs path/to/posts-export.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const inputPath = process.argv[2] || path.join(process.cwd(), 'build', 'posts-export.json');
if (!fs.existsSync(inputPath)) {
  console.error(`File not found: ${inputPath}`);
  process.exit(1);
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Error: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function extractFaq(html) {
  const h2Matches = [...String(html || '').matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
  const faqIdx = h2Matches.findIndex((m) =>
    /^(frequently\s+asked\s+questions?|faqs?)$/i.test(
      (m[1] || '').replace(/<[^>]+>/g, '').replace(/[:?.\-–—]+$/g, '').trim()
    )
  );
  if (faqIdx === -1) {
    return { faqHeading: 'Frequently Asked Questions', faqItems: [] };
  }
  const h2 = h2Matches[faqIdx];
  const start = (h2.index ?? 0) + h2[0].length;
  const end = h2Matches[faqIdx + 1]?.index ?? html.length;
  const slice = html.slice(start, end);
  const faqHeading = (h2[1] || '').replace(/<[^>]+>/g, '').trim() || 'Frequently Asked Questions';

  const h3s = [...slice.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)];
  const faqItems = [];
  for (let i = 0; i < h3s.length; i++) {
    const qStart = (h3s[i].index ?? 0) + h3s[i][0].length;
    const qEnd = h3s[i + 1]?.index ?? slice.length;
    const question = (h3s[i][1] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const answerSlice = slice.slice(qStart, qEnd);
    const paras = [...answerSlice.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
      .map((m) => (m[2] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (question && paras.length > 0) {
      faqItems.push({ question, answer: paras.join('\n\n') });
    }
  }
  return { faqHeading, faqItems };
}

async function run() {
  const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const list = Array.isArray(raw) ? raw : raw.posts;
  if (!Array.isArray(list)) {
    throw new Error('Expected JSON array of posts in posts-export.json');
  }

  let imported = 0;
  let updated = 0;

  for (const item of list) {
    const slug = String(item.slug || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 75);
    if (!slug || !item.title) continue;

    const legacyId = Number.isFinite(Number(item.id)) ? Number(item.id) : null;
    const { faqHeading, faqItems } = extractFaq(item.content || '');
    const imgUrl = item.img
      ? item.img.startsWith('http') || item.img.startsWith('/')
        ? item.img
        : `/${item.img}`
      : '';

    const { data: existing } =
      legacyId !== null
        ? await supabase
            .from('posts')
            .select('id')
            .or(`legacy_id.eq.${legacyId},slug.eq.${slug}`)
            .maybeSingle()
        : await supabase.from('posts').select('id').eq('slug', slug).maybeSingle();

    const payload = {
      legacy_id: legacyId,
      slug,
      h1_title: String(item.title).trim(),
      seo_title: String(item.title).trim().slice(0, 60),
      meta_description: String(item.metadesc || item.excerpt || '').trim().slice(0, 300),
      excerpt: String(item.excerpt || item.metadesc || '').trim(),
      content_html: String(item.content || ''),
      preserve_raw_html: true,
      canonical_url: `https://tranzesta.com/blog/${slug}`,
      categories: Array.isArray(item.cats) ? item.cats : [],
      faq_heading: faqHeading,
      faq_items: faqItems,
      featured_image_url: imgUrl,
      featured_image_alt: String(item.imgalt || (imgUrl ? item.title : '')).trim(),
      featured_image_caption: String(item.imgcaption || '').trim(),
      status: 'published',
      source: 'manual',
      has_unpublished_changes: false,
      published_at: item.date ? new Date(item.date).toISOString() : new Date().toISOString(),
      updated_at: item.modified ? new Date(item.modified).toISOString() : new Date().toISOString(),
    };

    if (existing?.id) {
      await supabase.from('posts').update(payload).eq('id', existing.id);
      updated++;
    } else {
      await supabase.from('posts').insert(payload);
      imported++;
    }
  }

  console.log(`Migration finished: ${imported} inserted, ${updated} updated.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

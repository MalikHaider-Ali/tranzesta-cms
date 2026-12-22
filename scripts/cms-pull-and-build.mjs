#!/usr/bin/env node
/**
 * Portable CI bridge script for https://tranzesta.com static repository.
 * Pulls published posts & 301 redirects from Supabase, syncs new Storage WebP assets
 * into assets/blog/<slug>.webp, writes build/posts-export.json and build/redirects.json,
 * without touching /portal/login or hardcoded Windows paths.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const ROOT = process.cwd();
const BUILD_DIR = path.join(ROOT, 'build');
const ASSETS_BLOG_DIR = path.join(ROOT, 'assets', 'blog');

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function mergeFaqHtml(bodyHtml, faqHeading, faqItems) {
  if (!Array.isArray(faqItems) || faqItems.length === 0) return bodyHtml;
  const h2Regex = /<h2\b[^>]*>([\s\S]*?)<\/h2>/gi;
  const matches = [...String(bodyHtml || '').matchAll(h2Regex)];
  const idx = matches.findIndex((m) =>
    /^(frequently\s+asked\s+questions?|faqs?)$/i.test(
      (m[1] || '').replace(/<[^>]+>/g, '').trim()
    )
  );
  if (idx !== -1) {
    // Already merged inside content_html when saved by the CMS
    return bodyHtml;
  }
  const heading = faqHeading || 'Frequently Asked Questions';
  const blocks = faqItems
    .filter((f) => f.question && f.answer)
    .map((f) => {
      const paras = String(f.answer)
        .split(/\n{2,}|\r?\n/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => `<p class="rv in">${p}</p>`)
        .join('\n');
      return `<h3>${f.question}</h3>\n${paras}`;
    })
    .join('\n');
  return blocks ? `${bodyHtml}\n<h2 class="rv in">${heading}</h2>\n${blocks}` : bodyHtml;
}

async function downloadAssetIfRemote(url, slug) {
  if (!url || !/^https?:\/\//i.test(url)) return url || '';
  if (!url.includes('/storage/v1/object/public/tranzesta-media/')) return url;

  fs.mkdirSync(ASSETS_BLOG_DIR, { recursive: true });
  const extMatch = /\.([a-z0-9]+)(?:\?|$)/i.exec(url);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'webp';
  const relPath = `assets/blog/${slug}.${ext}`;
  const fullPath = path.join(ROOT, relPath);

  const res = await fetch(url);
  if (res.ok) {
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(fullPath, buf);
    return relPath;
  }
  return url;
}

async function main() {
  const [{ data: posts, error: postsErr }, { data: redirects, error: redirErr }] =
    await Promise.all([
      supabase
        .from('posts')
        .select('*')
        .or('status.eq.published,live_snapshot.not.is.null')
        .order('published_at', { ascending: false }),
      supabase
        .from('redirects')
        .select('source_path, target_path, status_code')
        .order('created_at', { ascending: true }),
    ]);

  if (postsErr) throw postsErr;
  if (redirErr) throw redirErr;

  fs.mkdirSync(BUILD_DIR, { recursive: true });

  const livePosts = (posts || []).map((r) => (r.status === 'published' ? r : r.live_snapshot));
  const exportedPosts = [];
  for (let i = 0; i < livePosts.length; i++) {
    const row = livePosts[i];
    const localImg = await downloadAssetIfRemote(row.featured_image_url, row.slug);
    const content = mergeFaqHtml(row.content_html || '', row.faq_heading, row.faq_items);

    exportedPosts.push({
      id: row.legacy_id ?? i + 1,
      slug: row.slug,
      title: row.h1_title,
      date: (row.published_at || row.created_at || new Date().toISOString()).slice(0, 10),
      modified: (row.updated_at || new Date().toISOString()).slice(0, 10),
      excerpt: row.excerpt || '',
      content,
      cats: Array.isArray(row.categories) ? row.categories : [],
      img: localImg,
      imgalt: row.featured_image_alt || '',
      imgcaption: row.featured_image_caption || '',
      metadesc: row.meta_description || '',
      robots: row.robots || 'index, follow',
    });
  }

  fs.writeFileSync(
    path.join(BUILD_DIR, 'posts-export.json'),
    JSON.stringify(exportedPosts, null, 2) + '\n'
  );
  fs.writeFileSync(
    path.join(BUILD_DIR, 'redirects.json'),
    JSON.stringify(redirects || [], null, 2) + '\n'
  );

  console.log(
    `Exported ${exportedPosts.length} published post(s) and ${(redirects || []).length} 301 redirect(s).`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

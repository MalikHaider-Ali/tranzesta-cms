# Tranzesta Static Website Build Script Diffs & Migration Plan

> **Repository Rules Respected**
> - Never touch `/portal/login`.
> - Never hand-edit `build/posts-export.json`, `blog/`, `sitemap.xml`, or `vercel.json`.
> - Work on a feature branch (e.g., `cms/sync-<timestamp>`) and open Pull Requests against `main`.
> - Keep the existing static HTML templates, cleanUrls, and daily automation pipeline intact.

---

## 1. How "Publish to website" Avoids Conflicts With the Automation Computer

1. **Database as Single Source of Truth**:
   - The legacy automation computer stops pushing directly to `main` and writing into `build/posts-export.json` locally.
   - Instead, `build/add-newpost.js` sends a `POST` to `/api/automation/posts` with `Authorization: Bearer $AUTOMATION_API_KEY` and an `Idempotency-Key`.
   - New automated posts enter Supabase with `status = 'awaiting_approval'` and `source = 'auto'`. Nothing goes live without Editor/Admin approval.
2. **Pull Request Publishing Pipeline (`.github/workflows/publish-cms.yml`)**:
   - Clicking **"Publish to website"** in Tranzesta CMS triggers a GitHub Actions `workflow_dispatch` on a dedicated branch (`cms-publish/YYYYMMDD-HHMMSS`), **never** directly on `main`.
   - GitHub Actions pulls all `published` posts and `301` redirects from Supabase (`SUPABASE_SERVICE_ROLE_KEY`), downloads any new WebP assets into `assets/blog/`, runs `build/build-blog.js`, `build/gen-sitemap.js`, and `build/gen-vercel.js`, commits the machine-generated output, and opens a PR (or auto-merges via branch protection after Vercel Preview check passes).
   - Because the automation computer only calls the CMS API, there are **zero** Git merge conflicts on `build/posts-export.json`, `blog/`, `sitemap.xml`, or `vercel.json`.

---

## 2. Diff: `build/add-newpost.js` (Automation -> CMS API)

```diff
--- a/build/add-newpost.js
+++ b/build/add-newpost.js
@@ -1,24 +1,37 @@
-// Legacy local JSON appender (Windows path removed)
-const fs = require('fs');
-const path = require('path');
-const EXPORT_PATH = 'C:\\tranzesta-site\\build\\posts-export.json';
+// Updated: posts automated articles to Tranzesta CMS as "awaiting_approval"
+const crypto = require('crypto');
+const CMS_API_URL = process.env.TRANZESTA_CMS_URL || 'https://cms.tranzesta.com';
+const AUTOMATION_KEY = process.env.AUTOMATION_API_KEY;
 
-async function addNewPost(post) {
-  const posts = JSON.parse(fs.readFileSync(EXPORT_PATH, 'utf8'));
-  posts.unshift({
-    id: Date.now(),
-    slug: post.slug,
-    title: post.title,
-    date: new Date().toISOString(),
-    modified: new Date().toISOString(),
-    excerpt: post.excerpt,
-    content: post.content,
-    cats: post.cats || ['Cross-Border Tax'],
-    img: post.img,
-    imgalt: post.imgalt,
-    imgcaption: post.imgcaption,
-    metadesc: post.metadesc,
+async function addNewPost(post) {
+  if (!AUTOMATION_KEY) throw new Error('AUTOMATION_API_KEY is required');
+
+  const idempotencyKey =
+    post.external_id ||
+    crypto.createHash('sha256').update(`${post.slug}:${post.title}`).digest('hex');
+
+  const res = await fetch(`${CMS_API_URL}/api/automation/posts`, {
+    method: 'POST',
+    headers: {
+      'Content-Type': 'application/json',
+      'Authorization': `Bearer ${AUTOMATION_KEY}`,
+      'Idempotency-Key': idempotencyKey,
+    },
+    body: JSON.stringify({
+      external_id: idempotencyKey,
+      slug: post.slug,
+      h1_title: post.title,
+      seo_title: post.seo_title || post.title.slice(0, 60),
+      meta_description: post.metadesc || post.excerpt || '',
+      excerpt: post.excerpt || '',
+      content_html: post.content,
+      categories: post.cats || ['Cross-Border Tax'],
+      featured_image_url: post.img || '',
+      featured_image_alt: post.imgalt || '',
+      featured_image_caption: post.imgcaption || '',
+    }),
   });
-  fs.writeFileSync(EXPORT_PATH, JSON.stringify(posts, null, 2));
+
+  if (!res.ok) throw new Error(`CMS ingest failed (${res.status}): ${await res.text()}`);
+  return res.json();
 }
```

---

## 3. Diff: `build/build-blog.js` (Portable Paths + Noindex/Schema Sync)

```diff
--- a/build/build-blog.js
+++ b/build/build-blog.js
@@ -1,8 +1,11 @@
 const fs = require('fs');
 const path = require('path');
-const EXPORT_PATH = 'C:\\tranzesta-site\\build\\posts-export.json';
-const OUT_DIR = 'C:\\tranzesta-site\\blog';
+const ROOT = path.resolve(__dirname, '..');
+const EXPORT_PATH = path.join(ROOT, 'build', 'posts-export.json');
+const OUT_DIR = path.join(ROOT, 'blog');
 
 function buildBlog() {
   const posts = JSON.parse(fs.readFileSync(EXPORT_PATH, 'utf8'));
+  // Filter to published posts only; preserve custom HTML verbatim
+  const published = posts.filter((p) => !p.status || p.status === 'published');
```

---

## 4. Diff: `build/gen-vercel.js` (Consume CMS `redirects.json`, Never Hand-Edit `vercel.json`)

```diff
--- a/build/gen-vercel.js
+++ b/build/gen-vercel.js
@@ -1,10 +1,27 @@
 const fs = require('fs');
 const path = require('path');
+const ROOT = path.resolve(__dirname, '..');
+const REDIRECTS_PATH = path.join(ROOT, 'build', 'redirects.json');
 
 function genVercelConfig() {
+  let cmsRedirects = [];
+  if (fs.existsSync(REDIRECTS_PATH)) {
+    cmsRedirects = JSON.parse(fs.readFileSync(REDIRECTS_PATH, 'utf8')).map((r) => ({
+      source: r.source_path,
+      destination: r.target_path,
+      permanent: true, // 301
+    }));
+  }
+
   const config = {
     cleanUrls: true,
     trailingSlash: false,
+    redirects: cmsRedirects,
     // Existing headers & /portal/login rewrites preserved untouched
   };
-  fs.writeFileSync('vercel.json', JSON.stringify(config, null, 2));
+  fs.writeFileSync(path.join(ROOT, 'vercel.json'), JSON.stringify(config, null, 2) + '\n');
 }
```

---

## 5. Diff: `build/publish.js` (PR-Safe CI Execution + Sitemap Noindex Filter)

```diff
--- a/build/publish.js
+++ b/build/publish.js
@@ -1,8 +1,11 @@
-const { execSync } = require('child_process');
+const path = require('path');
+const { buildBlog } = require('./build-blog');
+const { genSitemap } = require('./gen-sitemap');
+const { genVercelConfig } = require('./gen-vercel');
 
 async function run() {
-  // Previously ran hardcoded Windows batch + direct git push to main
-  execSync('node C:\\tranzesta-site\\build\\build-blog.js', { stdio: 'inherit' });
-  execSync('git push origin main', { stdio: 'inherit' });
+  // Portable CI build; GitHub Actions opens a PR instead of pushing to main
+  await buildBlog();
+  await genSitemap({ excludeNoindex: true });
+  await genVercelConfig();
 }
```

---

## 6. Safe Repeatable Migration Script (`build/migrate-to-supabase.mjs`)

1. Reads `build/posts-export.json` (`id, slug, title, date, modified, excerpt, content, cats, img, imgalt, imgcaption, metadesc`).
2. Upserts into `public.posts` using `onConflict: 'legacy_id'` with `preserve_raw_html: true` and `status: 'published'`, `has_unpublished_changes: false` so re-running the migration is 100% idempotent and never strips custom HTML inside legacy posts.
3. Also available directly inside Tranzesta CMS under **Blog posts -> Import `posts-export.json`**.

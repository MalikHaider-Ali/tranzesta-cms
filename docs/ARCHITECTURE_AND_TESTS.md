# Tranzesta CMS — Architecture, Security & Verification Guide

## 1. Architecture Summary
- **Frontend & Server**: **Next.js 16 App Router** + TypeScript + Tailwind CSS + TipTap rich-text editor (`@tiptap/react`) with Word/Google Docs paste cleaning, plain-text structuring, Mammoth.js `.docx` import, Internal Link Picker (storing `data-post-id`), External Link rel attributes (`nofollow`/`sponsored`), Raw/Legacy HTML mode, dedicated FAQ Q&A pair panel (H2 `"Frequently Asked Questions"` / `"FAQs"` + H3 + multi-paragraph `<p>` sync), and Live SEO sidebar (Canvas/Node SERP pixel counters + JSON-LD `@graph`).
- **Authentication & Authorization**: Exclusively **Supabase Auth + mandatory TOTP MFA (`aal2`)** via `@supabase/ssr` cookies and Next.js `middleware.ts`. Public signup is disabled; invite-only onboarding via `admin.auth.admin.inviteUserByEmail`. Server Route Handlers and Server Components enforce both `aal2` and `Admin` / `Editor` / `Writer` roles (`src/lib/supabase/server.ts`), mirrored by PostgreSQL RLS policies (`supabase/rls.sql`).
- **Database, Storage & Rate Limiting**: Single source of truth in **Supabase PostgreSQL + Storage (`tranzesta-media`)**. Zero in-memory or local JSON stores: rate limiting uses atomic PostgreSQL `public.check_rate_limit()` RPC (`src/lib/supabase/rate-limit.ts`), contact enquiries support automatic 12-month purge (`public.purge_expired_contacts()`), and image uploads convert to WebP (`<= 200KB`) via `sharp`.
- **Publishing & Automation Bridge**:
  - `POST /api/automation/posts` accepts daily automated posts (Bearer key + `Idempotency-Key` + Postgres rate limit) and forces them into `status = 'awaiting_approval'`, `source = 'auto'`.
  - Clicking **Publish to website** triggers GitHub Actions (`.github/workflows/publish-cms.yml`), which runs `scripts/cms-pull-and-build.mjs`, `build/build-blog.js`, `build/gen-sitemap.js`, and `build/gen-vercel.js` on a dedicated feature branch and opens a Pull Request against `main`.

## 2. Deployment Steps (Vercel + Supabase)
1. Create a Supabase project and run `supabase/schema.sql` followed by `supabase/rls.sql` in the SQL Editor.
2. Enable **TOTP MFA** in Supabase Auth -> Multi-Factor Authentication, and disable public signups (**Sign Up disabled**).
3. Invite your first Admin user in Supabase Auth (or run `supabase.auth.admin.inviteUserByEmail`), then insert their row in `public.cms_users` with `role = 'Admin'`. On first login at `/login`, they will scan the TOTP QR code and verify `aal2`.
4. Set all variables from `.env.example` in Vercel (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `AUTOMATION_API_KEY`, `GITHUB_TOKEN`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `CONTACT_ALLOWED_ORIGINS`).
5. Run `node scripts/migrate-posts-export.mjs path/to/build/posts-export.json` (or upload via **Blog posts -> Import posts-export.json**) to import existing posts idempotently with `preserve_raw_html: true`.
6. Copy `scripts/cms-pull-and-build.mjs` and `.github/workflows/publish-cms.yml` into your static website repository alongside the diffs in `docs/BUILD_SCRIPTS_DIFF.md`.

## 3. Verified Local Checks vs Production Checks
- Verified in this workspace: `tsc --noEmit` (`lint_applet`), `next build` (`compile_applet`), unit tests for SEO rules/SERP width, FAQ H2/H3/`<p>` parsing/serialization without duplication, CSV formula-injection escaping, redirect loop/chain/external blocking, magic-byte validation, Sharp WebP optimization, and live HTTP fail-closed checks on the running Next.js server.
- Requires live Supabase project credentials (`.env`): end-to-end Supabase Auth TOTP `aal2` sign-in, Postgres RLS policy enforcement, Storage upload/delete, `check_rate_limit` RPC, and GitHub Actions PR dispatch.

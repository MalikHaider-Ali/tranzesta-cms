import { NextResponse } from 'next/server';
import { appendAuditLog, requireStaffApi } from '@/lib/supabase/server';
import { checkPostgresRateLimit } from '@/lib/supabase/rate-limit';
import { mapPostRow, mapPublishRunRow } from '@/lib/supabase/mappers';
import { analyzePostSeo } from '@/lib/seo';

export async function POST() {
  const auth = await requireStaffApi(['Admin', 'Editor']);
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;

  const limit = await checkPostgresRateLimit(`publish:${user.id}`, 10, 600);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Publish cooldown active. Retry in ${limit.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const [{ data: allPostsRows }, { data: redirectsRows }, { data: picsRows }] =
    await Promise.all([
      supabase.from('posts').select('*'),
      supabase.from('redirects').select('id'),
      supabase.from('pictures').select('id, width, size_bytes, format'),
    ]);

  const picMap = new Map(
    (picsRows || []).map((p) => [
      p.id as string,
      {
        width: Number(p.width || 0),
        size_bytes: Number(p.size_bytes || 0),
        format: String(p.format || 'webp'),
      },
    ])
  );

  const allPosts = (allPostsRows || []).map((r) =>
    mapPostRow(r, r.featured_image_id ? picMap.get(r.featured_image_id as string) : null)
  );
  const publishedPosts = allPosts.filter((p) => p.status === 'published');
  const slugList = allPosts.map((p) => ({ id: p.id, slug: p.slug }));

  for (const post of publishedPosts) {
    const seo = analyzePostSeo(post, slugList);
    if (!seo.canPublish) {
      return NextResponse.json(
        {
          error: `Published post "${post.h1_title}" has blockers: ${seo.blockers
            .map((b) => b.label)
            .join('; ')}`,
        },
        { status: 400 }
      );
    }
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const branchName = `cms-publish/${timestamp}`;

  const ghToken = process.env.GITHUB_TOKEN?.trim();
  const ghOwner = process.env.GITHUB_REPO_OWNER?.trim();
  const ghRepo = process.env.GITHUB_REPO_NAME?.trim();
  const ghWorkflow = (process.env.GITHUB_PUBLISH_WORKFLOW || 'publish-cms.yml').trim();
  const ghBaseBranch = (process.env.GITHUB_DEFAULT_BRANCH || 'main').trim();

  let runStatus: 'running' | 'pr_opened' | 'succeeded' | 'failed' = 'running';
  let prUrl: string | null = null;
  let notes = '';

  if (ghToken && ghOwner && ghRepo) {
    try {
      const dispatchRes = await fetch(
        `https://api.github.com/repos/${ghOwner}/${ghRepo}/actions/workflows/${ghWorkflow}/dispatches`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${ghToken}`,
            'X-GitHub-Api-Version': '2022-11-28',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ref: ghBaseBranch,
            inputs: {
              branch_name: branchName,
              triggered_by: profile.email,
            },
          }),
        }
      );

      if (!dispatchRes.ok) {
        const errText = await dispatchRes.text().catch(() => '');
        throw new Error(`GitHub dispatch failed (${dispatchRes.status}): ${errText.slice(0, 200)}`);
      }

      runStatus = 'pr_opened';
      prUrl = `https://github.com/${ghOwner}/${ghRepo}/pulls`;
      notes = `Dispatched ${ghWorkflow} on ${ghOwner}/${ghRepo}. It pulls ${publishedPosts.length} post(s) & ${
        (redirectsRows || []).length
      } redirect(s), runs build-blog.js + gen-sitemap.js + gen-vercel.js, and opens a PR on branch ${branchName} (never pushing directly to main).`;
    } catch (err) {
      runStatus = 'failed';
      notes = err instanceof Error ? err.message : 'GitHub Actions workflow dispatch failed.';
    }
  } else {
    return NextResponse.json(
      {
        error:
          'GitHub publishing is not configured (set GITHUB_TOKEN, GITHUB_REPO_OWNER, GITHUB_REPO_NAME in server environment variables). You can still download the live feed at /api/posts-export.json.',
      },
      { status: 503 }
    );
  }

  const { data: createdRun, error: runErr } = await supabase
    .from('publish_runs')
    .insert({
      status: runStatus,
      triggered_by: profile.email,
      branch_name: branchName,
      pr_url: prUrl,
      posts_exported: publishedPosts.length,
      redirects_exported: (redirectsRows || []).length,
      notes,
      completed_at: runStatus === 'failed' ? new Date().toISOString() : null,
    })
    .select('*')
    .single();

  if (runErr || !createdRun) {
    return NextResponse.json(
      { error: runErr?.message || 'Failed to log publish run.' },
      { status: 500 }
    );
  }

  if (runStatus !== 'failed') {
    await supabase
      .from('posts')
      .update({ has_unpublished_changes: false })
      .eq('status', 'published')
      .eq('has_unpublished_changes', true);
  }

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'site.publish_triggered',
    entityType: 'publish',
    entityId: createdRun.id as string,
    summary: notes,
  });

  if (runStatus === 'failed') {
    return NextResponse.json({ error: notes, publishRun: mapPublishRunRow(createdRun) }, { status: 502 });
  }

  return NextResponse.json({ publishRun: mapPublishRunRow(createdRun) });
}

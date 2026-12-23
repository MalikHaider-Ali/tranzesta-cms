import { redirect } from 'next/navigation';
import { BlogPostsView } from '@/components/views/BlogPostsView';
import { getStaffContext } from '@/lib/supabase/server';
import { mapPostRow } from '@/lib/supabase/mappers';

export const dynamic = 'force-dynamic';

export default async function BlogPostsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tab?: string }>;
}) {
  const auth = await getStaffContext();
  if (!auth.ok) redirect('/login');
  const { supabase, profile } = auth.ctx;

  const params = await searchParams;
  const initialTab =
    params.tab === 'not_live' || params.tab === 'edited' ? params.tab : 'all';

  const [{ data: postsRows }, { data: picsRows }] = await Promise.all([
    // List needs no article HTML: loading it for every post made this page slow
    supabase.from('posts').select('id, legacy_id, slug, h1_title, excerpt, meta_description, primary_keyword, categories, status, source, has_unpublished_changes, published_at, scheduled_at, updated_at, featured_image_id').order('updated_at', { ascending: false }),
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

  const posts = (postsRows || []).map((row) =>
    mapPostRow(row, row.featured_image_id ? picMap.get(row.featured_image_id as string) : null)
  );

  return (
    <BlogPostsView
      user={profile}
      initialPosts={posts}
      initialSearch={params.q || ''}
      initialTab={initialTab}
    />
  );
}

import { notFound, redirect } from 'next/navigation';
import { PostEditorView } from '@/components/views/PostEditorView';
import { getStaffContext } from '@/lib/supabase/server';
import { mapPostRow } from '@/lib/supabase/mappers';

export const dynamic = 'force-dynamic';

export default async function EditPostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const auth = await getStaffContext();
  if (!auth.ok) redirect('/login');
  const { supabase, profile } = auth.ctx;
  const { id } = await params;

  const [{ data: postsRows }, { data: picsRows }] = await Promise.all([
    supabase.from('posts').select('*').order('updated_at', { ascending: false }),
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

  const allPosts = (postsRows || []).map((row) =>
    mapPostRow(row, row.featured_image_id ? picMap.get(row.featured_image_id as string) : null)
  );
  const currentPost = allPosts.find((p) => p.id === id);
  if (!currentPost) {
    notFound();
  }

  return <PostEditorView user={profile} initialPost={currentPost} allPosts={allPosts} />;
}

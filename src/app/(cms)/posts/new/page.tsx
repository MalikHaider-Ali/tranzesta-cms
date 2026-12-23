import { redirect } from 'next/navigation';
import { PostEditorView } from '@/components/views/PostEditorView';
import { getStaffContext } from '@/lib/supabase/server';
import { mapPostRow } from '@/lib/supabase/mappers';

export const dynamic = 'force-dynamic';

export default async function NewPostPage() {
  const auth = await getStaffContext();
  if (!auth.ok) redirect('/login');
  const { supabase, profile } = auth.ctx;

  const { data: postsRows } = await supabase
    .from('posts')
    .select('id, slug, h1_title')
    .order('updated_at', { ascending: false });

  return (
    <PostEditorView
      user={profile}
      initialPost={null}
      allPosts={(postsRows || []).map((r) => mapPostRow(r))}
    />
  );
}

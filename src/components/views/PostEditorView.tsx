'use client';

import { useRouter } from 'next/navigation';
import { PostEditor } from '@/components/PostEditor';
import type { PostRecord, UserRecord } from '@/types/cms';

export function PostEditorView({
  user,
  initialPost,
  allPosts,
}: {
  user: UserRecord;
  initialPost: PostRecord | null;
  allPosts: PostRecord[];
}) {
  const router = useRouter();

  return (
    <PostEditor
      user={user}
      initialPost={initialPost}
      allPosts={allPosts}
      onBack={() => router.push('/posts')}
      onSaved={async () => {
        router.refresh();
      }}
    />
  );
}

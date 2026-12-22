import { redirect } from 'next/navigation';
import { PicturesView } from '@/components/views/PicturesView';
import { getStaffContext } from '@/lib/supabase/server';
import { mapPictureRow } from '@/lib/supabase/mappers';

export const dynamic = 'force-dynamic';

export default async function PicturesPage() {
  const auth = await getStaffContext();
  if (!auth.ok) redirect('/login');
  const { supabase, profile } = auth.ctx;

  const [{ data: pics }, { data: posts }] = await Promise.all([
    supabase.from('pictures').select('*').order('created_at', { ascending: false }),
    supabase
      .from('posts')
      .select('id, h1_title, slug, featured_image_id, featured_image_url, content_html'),
  ]);

  const postRows = posts || [];
  const enriched = (pics || []).map((pic) => {
    const usedIn = postRows
      .filter(
        (p) =>
          p.featured_image_id === pic.id ||
          p.featured_image_url === pic.public_url ||
          (typeof p.content_html === 'string' &&
            pic.public_url &&
            p.content_html.includes(pic.public_url as string))
      )
      .map((p) => ({
        id: String(p.id),
        h1_title: String(p.h1_title),
        slug: String(p.slug),
      }));
    return mapPictureRow(pic, usedIn);
  });

  return <PicturesView user={profile} initialPictures={enriched} />;
}

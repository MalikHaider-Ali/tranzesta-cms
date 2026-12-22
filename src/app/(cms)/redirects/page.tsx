import { redirect } from 'next/navigation';
import { RedirectsView } from '@/components/views/RedirectsView';
import { getStaffContext } from '@/lib/supabase/server';
import { mapRedirectRow } from '@/lib/supabase/mappers';

export const dynamic = 'force-dynamic';

export default async function RedirectsPage() {
  const auth = await getStaffContext();
  if (!auth.ok) redirect('/login');
  const { supabase, profile } = auth.ctx;

  const { data } = await supabase
    .from('redirects')
    .select('*')
    .order('created_at', { ascending: false });

  return (
    <RedirectsView
      user={profile}
      initialRedirects={(data || []).map(mapRedirectRow)}
    />
  );
}

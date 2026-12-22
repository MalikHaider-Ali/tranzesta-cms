import { redirect } from 'next/navigation';
import { UsersView } from '@/components/views/UsersView';
import { getStaffContext } from '@/lib/supabase/server';
import { mapUserRow } from '@/lib/supabase/mappers';

export const dynamic = 'force-dynamic';

export default async function UsersPage() {
  const auth = await getStaffContext();
  if (!auth.ok) redirect('/login');
  const { supabase, profile } = auth.ctx;

  if (profile.role !== 'Admin') {
    redirect('/');
  }

  const { data } = await supabase
    .from('cms_users')
    .select('*')
    .order('created_at', { ascending: true });

  return (
    <UsersView
      currentUser={profile}
      initialUsers={(data || []).map(mapUserRow)}
    />
  );
}

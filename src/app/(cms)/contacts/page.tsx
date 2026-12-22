import { redirect } from 'next/navigation';
import { ContactsView } from '@/components/views/ContactsView';
import {
  createSupabaseAdminClient,
  getStaffContext,
  isSupabaseAdminConfigured,
} from '@/lib/supabase/server';
import { mapContactRow } from '@/lib/supabase/mappers';

export const dynamic = 'force-dynamic';

export default async function ContactsPage() {
  const auth = await getStaffContext();
  if (!auth.ok) redirect('/login');
  const { supabase, profile } = auth.ctx;

  if (profile.role !== 'Admin' && profile.role !== 'Editor') {
    redirect('/');
  }

  if (isSupabaseAdminConfigured()) {
    const admin = createSupabaseAdminClient();
    await admin.rpc('purge_expired_contacts');
  }

  const { data } = await supabase
    .from('contact_enquiries')
    .select('*')
    .order('received_at', { ascending: false });

  return (
    <ContactsView
      user={profile}
      initialContacts={(data || []).map(mapContactRow)}
    />
  );
}

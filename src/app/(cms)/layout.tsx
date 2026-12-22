import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { AdminLayout } from '@/components/AdminLayout';
import { getStaffContext } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function CmsShellLayout({ children }: { children: ReactNode }) {
  const auth = await getStaffContext();
  if (!auth.ok) {
    redirect('/login');
  }

  const { supabase, profile } = auth.ctx;
  const canReadContacts = profile.role === 'Admin' || profile.role === 'Editor';

  const [{ count: postsToApprove }, { count: newEnquiries }] = await Promise.all([
    supabase
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'awaiting_approval'),
    canReadContacts
      ? supabase
          .from('contact_enquiries')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'new')
      : Promise.resolve({ count: 0 }),
  ]);

  return (
    <AdminLayout
      user={profile}
      counts={{
        newEnquiries: newEnquiries || 0,
        postsToApprove: postsToApprove || 0,
      }}
    >
      {children}
    </AdminLayout>
  );
}

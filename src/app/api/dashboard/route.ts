import { NextResponse } from 'next/server';
import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
  requireStaffApi,
} from '@/lib/supabase/server';
import {
  mapAuditLogRow,
  mapContactRow,
  mapPostRow,
  mapPublishRunRow,
} from '@/lib/supabase/mappers';

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase, profile } = auth.ctx;

  // Enforce 12-month contact retention cleanup using service role RPC
  if (isSupabaseAdminConfigured()) {
    const admin = createSupabaseAdminClient();
    await admin.rpc('purge_expired_contacts');
  }

  const canReadContacts = profile.role === 'Admin' || profile.role === 'Editor';

  const [
    postsRes,
    approvalRes,
    redirectsRes,
    picturesRes,
    publishRes,
    auditRes,
    contactsRes,
    newContactsCountRes,
  ] = await Promise.all([
    supabase
      .from('posts')
      .select('id, status, has_unpublished_changes'),
    supabase
      .from('posts')
      .select('*')
      .eq('status', 'awaiting_approval')
      .order('created_at', { ascending: false })
      .limit(8),
    supabase.from('redirects').select('id', { count: 'exact', head: true }),
    supabase.from('pictures').select('id', { count: 'exact', head: true }),
    supabase
      .from('publish_runs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10),
    canReadContacts
      ? supabase
          .from('audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [], error: null }),
    canReadContacts
      ? supabase
          .from('contact_enquiries')
          .select('*')
          .eq('status', 'new')
          .order('received_at', { ascending: false })
          .limit(6)
      : Promise.resolve({ data: [], error: null }),
    canReadContacts
      ? supabase
          .from('contact_enquiries')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'new')
      : Promise.resolve({ count: 0, error: null }),
  ]);

  const allPosts = postsRes.data || [];
  const unpublishedChanges = allPosts.filter((p) => p.has_unpublished_changes).length;
  const publishedPosts = allPosts.filter((p) => p.status === 'published').length;
  const approvalQueue = (approvalRes.data || []).map((r) => mapPostRow(r));
  const publishHistory = (publishRes.data || []).map((r) => mapPublishRunRow(r));

  return NextResponse.json({
    counts: {
      newEnquiries: newContactsCountRes.count || 0,
      postsToApprove: approvalQueue.length,
      unpublishedChanges,
      totalPosts: allPosts.length,
      publishedPosts,
      redirectsCount: redirectsRes.count || 0,
      picturesCount: picturesRes.count || 0,
    },
    latestEnquiries: (contactsRes.data || []).map((r) => mapContactRow(r)),
    approvalQueue,
    recentActivity: (auditRes.data || []).map((r) => mapAuditLogRow(r)),
    lastPublish: publishHistory[0] || null,
    publishHistory,
  });
}

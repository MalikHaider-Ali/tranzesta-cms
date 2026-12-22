import { NextResponse } from 'next/server';
import {
  appendAuditLog,
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
  requireStaffApi,
} from '@/lib/supabase/server';
import { escapeCsvCell } from '@/lib/security';

export async function GET(req: Request) {
  const auth = await requireStaffApi(['Admin', 'Editor']);
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;

  if (isSupabaseAdminConfigured()) {
    const admin = createSupabaseAdminClient();
    await admin.rpc('purge_expired_contacts');
  }

  const { searchParams } = new URL(req.url);
  const statusFilter = searchParams.get('status');

  let query = supabase
    .from('contact_enquiries')
    .select('*')
    .order('received_at', { ascending: false });

  if (statusFilter === 'new' || statusFilter === 'handled') {
    query = query.eq('status', statusFilter);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = data || [];
  const header = [
    'ID',
    'From Name',
    'Email',
    'Status',
    'Topic',
    'Lives In',
    'Message',
    'Internal Notes',
    'Source Page',
    'Received At',
  ].join(',');

  const lines = rows.map((r) =>
    [
      escapeCsvCell(r.id),
      escapeCsvCell(r.name),
      escapeCsvCell(r.email),
      escapeCsvCell(r.status),
      escapeCsvCell(r.topic),
      escapeCsvCell(r.lives_in),
      escapeCsvCell(r.message),
      escapeCsvCell(r.internal_notes),
      escapeCsvCell(r.source_page),
      escapeCsvCell(r.received_at),
    ].join(',')
  );

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'contacts.exported_csv',
    entityType: 'contact',
    entityId: 'csv-export',
    summary: `Exported ${rows.length} contact enquiry row(s) as formula-safe CSV.`,
  });

  const csvBody = `${header}\n${lines.join('\n')}`;
  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="tranzesta-enquiries-${new Date()
        .toISOString()
        .slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}

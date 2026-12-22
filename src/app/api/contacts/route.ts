import { NextResponse } from 'next/server';
import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
  requireStaffApi,
} from '@/lib/supabase/server';
import { mapContactRow } from '@/lib/supabase/mappers';

export async function GET() {
  const auth = await requireStaffApi(['Admin', 'Editor']);
  if (!auth.ok) return auth.response;
  const { supabase } = auth.ctx;

  if (isSupabaseAdminConfigured()) {
    const admin = createSupabaseAdminClient();
    await admin.rpc('purge_expired_contacts');
  }

  const { data, error } = await supabase
    .from('contact_enquiries')
    .select('*')
    .order('received_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ contacts: (data || []).map(mapContactRow) });
}

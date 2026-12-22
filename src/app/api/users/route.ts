import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/supabase/server';
import { mapUserRow } from '@/lib/supabase/mappers';

export async function GET() {
  const auth = await requireStaffApi(['Admin']);
  if (!auth.ok) return auth.response;
  const { supabase } = auth.ctx;

  const { data, error } = await supabase
    .from('cms_users')
    .select('*')
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ users: (data || []).map(mapUserRow) });
}

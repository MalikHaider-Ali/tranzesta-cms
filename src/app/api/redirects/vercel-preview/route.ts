import { NextResponse } from 'next/server';
import { requireStaffApi } from '@/lib/supabase/server';

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase } = auth.ctx;

  const { data, error } = await supabase
    .from('redirects')
    .select('source_path, target_path, status_code')
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const redirects = (data || []).map((r) => ({
    source: r.source_path,
    destination: r.target_path,
    permanent: true,
  }));

  return NextResponse.json({
    generated_for: 'build/gen-vercel.js (do not hand-edit vercel.json)',
    cleanUrls: true,
    redirects,
  });
}

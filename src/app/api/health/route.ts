import { NextResponse } from 'next/server';
import { isSupabaseAdminConfigured, isSupabaseConfigured } from '@/lib/supabase/server';

export async function GET() {
  const configured = isSupabaseConfigured();
  const adminConfigured = isSupabaseAdminConfigured();

  return NextResponse.json({
    ok: configured,
    supabaseConfigured: configured,
    supabaseAdminConfigured: adminConfigured,
    timestamp: new Date().toISOString(),
  });
}

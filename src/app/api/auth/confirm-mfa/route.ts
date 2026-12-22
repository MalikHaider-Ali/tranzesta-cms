import { NextResponse } from 'next/server';
import {
  appendAuditLog,
  createSupabaseServerClient,
  isSupabaseConfigured,
} from '@/lib/supabase/server';

export async function POST() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase environment variables are not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== 'aal2') {
    return NextResponse.json({ error: 'TOTP verification (aal2) not completed.' }, { status: 403 });
  }

  const { data: profile, error: profileErr } = await supabase
    .from('cms_users')
    .select('id, email, role, disabled')
    .eq('id', user.id)
    .single();

  if (profileErr || !profile || profile.disabled) {
    return NextResponse.json({ error: 'Staff profile is inactive or missing.' }, { status: 403 });
  }

  const { error: updateErr } = await supabase
    .from('cms_users')
    .update({
      mfa_enrolled: true,
      mfa_reset_required: false,
      last_login_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', user.id);

  if (updateErr) {
    return NextResponse.json({ error: updateErr.message }, { status: 500 });
  }

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'auth.mfa_verified',
    entityType: 'auth',
    entityId: user.id,
    summary: `${profile.email} completed Supabase Auth + TOTP (aal2) sign-in.`,
  });

  return NextResponse.json({ ok: true });
}

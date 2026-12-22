import { NextResponse } from 'next/server';
import {
  appendAuditLog,
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
  requireStaffApi,
} from '@/lib/supabase/server';
import { mapUserRow } from '@/lib/supabase/mappers';

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi(['Admin']);
  if (!auth.ok) return auth.response;
  const { user: actor, profile: actorProfile } = auth.ctx;
  const { id } = await context.params;

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required to reset Supabase MFA factors.' },
      { status: 503 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: factorList, error: listErr } = await admin.auth.admin.mfa.listFactors({
    userId: id,
  });

  if (listErr) {
    return NextResponse.json({ error: listErr.message }, { status: 400 });
  }

  for (const factor of factorList?.factors || []) {
    await admin.auth.admin.mfa.deleteFactor({
      id: factor.id,
      userId: id,
    });
  }

  const { data: updated, error: updateErr } = await admin
    .from('cms_users')
    .update({
      mfa_enrolled: false,
      mfa_reset_required: true,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single();

  if (updateErr || !updated) {
    return NextResponse.json(
      { error: updateErr?.message || 'User not found.' },
      { status: 404 }
    );
  }

  await appendAuditLog({
    actorId: actor.id,
    actorEmail: actorProfile.email,
    actorRole: actorProfile.role,
    action: 'user.mfa_reset',
    entityType: 'user',
    entityId: id,
    summary: `Reset all TOTP MFA factors for ${updated.email}; re-enrolment required on next login.`,
  });

  return NextResponse.json({ user: mapUserRow(updated) });
}

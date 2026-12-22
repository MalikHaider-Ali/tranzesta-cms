import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  appendAuditLog,
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
  requireStaffApi,
} from '@/lib/supabase/server';
import { mapUserRow } from '@/lib/supabase/mappers';

const inviteSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  role: z.enum(['Admin', 'Editor', 'Writer']).default('Writer'),
});

export async function POST(req: Request) {
  const auth = await requireStaffApi(['Admin']);
  if (!auth.ok) return auth.response;
  const { user: actor, profile: actorProfile } = auth.ctx;

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required to invite Supabase Auth users.' },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Valid name, email, and role are required.' },
      { status: 400 }
    );
  }

  const email = parsed.data.email.toLowerCase();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
  const admin = createSupabaseAdminClient();

  const { data: inviteData, error: inviteErr } = await admin.auth.admin.inviteUserByEmail(
    email,
    {
      redirectTo: `${appUrl}/login`,
      data: {
        full_name: parsed.data.name,
        role: parsed.data.role,
      },
    }
  );

  if (inviteErr || !inviteData.user) {
    return NextResponse.json(
      { error: inviteErr?.message || 'Unable to invite staff user via Supabase Auth.' },
      { status: 400 }
    );
  }

  const { data: profileRow, error: profileErr } = await admin
    .from('cms_users')
    .upsert({
      id: inviteData.user.id,
      email,
      full_name: parsed.data.name,
      role: parsed.data.role,
      disabled: false,
      mfa_enrolled: false,
      mfa_reset_required: false,
      updated_at: new Date().toISOString(),
    })
    .select('*')
    .single();

  if (profileErr || !profileRow) {
    return NextResponse.json(
      { error: profileErr?.message || 'User invited in Auth but cms_users insert failed.' },
      { status: 500 }
    );
  }

  await appendAuditLog({
    actorId: actor.id,
    actorEmail: actorProfile.email,
    actorRole: actorProfile.role,
    action: 'user.invited',
    entityType: 'user',
    entityId: inviteData.user.id,
    summary: `Sent Supabase invite email to ${email} (${parsed.data.role}).`,
  });

  return NextResponse.json({
    user: mapUserRow(profileRow),
    message: `Supabase invite email sent to ${email}. They will set a password and enroll TOTP on first login.`,
  });
}

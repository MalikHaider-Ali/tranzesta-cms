import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  appendAuditLog,
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
  requireStaffApi,
} from '@/lib/supabase/server';
import { mapUserRow } from '@/lib/supabase/mappers';

const patchUserSchema = z.object({
  role: z.enum(['Admin', 'Editor', 'Writer']).optional(),
  disabled: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi(['Admin']);
  if (!auth.ok) return auth.response;
  const { supabase, user: actor, profile: actorProfile } = auth.ctx;
  const { id } = await context.params;

  if (id === actor.id) {
    return NextResponse.json(
      { error: 'Administrators cannot change their own role or disable themselves.' },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid user update payload.' }, { status: 400 });
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (parsed.data.role !== undefined) patch.role = parsed.data.role;
  if (parsed.data.disabled !== undefined) patch.disabled = parsed.data.disabled;

  const { data: updated, error } = await supabase
    .from('cms_users')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'User not found.' },
      { status: 404 }
    );
  }

  // Enforce ban/unban inside Supabase Auth as well so tokens cannot be minted when disabled
  if (parsed.data.disabled !== undefined && isSupabaseAdminConfigured()) {
    const admin = createSupabaseAdminClient();
    await admin.auth.admin.updateUserById(id, {
      ban_duration: parsed.data.disabled ? '876000h' : 'none',
    });
  }

  await appendAuditLog({
    actorId: actor.id,
    actorEmail: actorProfile.email,
    actorRole: actorProfile.role,
    action: 'user.updated',
    entityType: 'user',
    entityId: id,
    summary: `Updated ${updated.email}: role=${updated.role}, disabled=${updated.disabled}.`,
  });

  return NextResponse.json({ user: mapUserRow(updated) });
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { appendAuditLog, requireStaffApi } from '@/lib/supabase/server';
import { mapContactRow } from '@/lib/supabase/mappers';

const patchContactSchema = z.object({
  status: z.enum(['new', 'handled']).optional(),
  internal_notes: z.string().max(4000).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi(['Admin', 'Editor']);
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = patchContactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid contact update.' }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if (parsed.data.status !== undefined) {
    patch.status = parsed.data.status;
    patch.handled_at = parsed.data.status === 'handled' ? new Date().toISOString() : null;
  }
  if (parsed.data.internal_notes !== undefined) {
    patch.internal_notes = parsed.data.internal_notes;
  }

  const { data: updated, error } = await supabase
    .from('contact_enquiries')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'Enquiry not found.' },
      { status: 404 }
    );
  }

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'contact.updated',
    entityType: 'contact',
    entityId: id,
    summary: `Marked enquiry from ${updated.name} as ${updated.status}.`,
  });

  return NextResponse.json({ contact: mapContactRow(updated) });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi(['Admin']);
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;
  const { id } = await context.params;

  const { data: existing } = await supabase
    .from('contact_enquiries')
    .select('id, name, email')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabase.from('contact_enquiries').delete().eq('id', id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (existing) {
    await appendAuditLog({
      actorId: user.id,
      actorEmail: profile.email,
      actorRole: profile.role,
      action: 'contact.deleted',
      entityType: 'contact',
      entityId: id,
      summary: `Deleted contact enquiry from ${existing.name} (${existing.email}).`,
    });
  }

  return NextResponse.json({ ok: true });
}

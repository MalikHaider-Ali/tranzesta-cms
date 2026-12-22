import { NextResponse } from 'next/server';
import { appendAuditLog, requireStaffApi } from '@/lib/supabase/server';

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi(['Admin', 'Editor']);
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;
  const { id } = await context.params;

  const { data: existing } = await supabase
    .from('redirects')
    .select('id, source_path, target_path')
    .eq('id', id)
    .maybeSingle();

  const { error } = await supabase.from('redirects').delete().eq('id', id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (existing) {
    await appendAuditLog({
      actorId: user.id,
      actorEmail: profile.email,
      actorRole: profile.role,
      action: 'redirect.deleted',
      entityType: 'redirect',
      entityId: id,
      summary: `Removed 301 redirect ${existing.source_path} -> ${existing.target_path}.`,
    });
  }

  return NextResponse.json({ ok: true });
}

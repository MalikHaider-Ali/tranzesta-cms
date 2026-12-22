import { NextResponse } from 'next/server';
import { z } from 'zod';
import { appendAuditLog, requireStaffApi } from '@/lib/supabase/server';
import { mapRedirectRow } from '@/lib/supabase/mappers';
import { validateRedirectInput } from '@/lib/security';
import type { RedirectRule } from '@/types/cms';

const createRedirectSchema = z.object({
  source_path: z.string().min(1),
  target_path: z.string().min(1),
});

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase } = auth.ctx;

  const { data, error } = await supabase
    .from('redirects')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ redirects: (data || []).map(mapRedirectRow) });
}

export async function POST(req: Request) {
  const auth = await requireStaffApi(['Admin', 'Editor']);
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;

  const body = await req.json().catch(() => null);
  const parsed = createRedirectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Both Old address and Send visitors to are required.' },
      { status: 400 }
    );
  }

  const { data: existingRows } = await supabase.from('redirects').select('*');
  const existing = (existingRows || []).map(mapRedirectRow) as RedirectRule[];

  const check = validateRedirectInput(
    parsed.data.source_path,
    parsed.data.target_path,
    existing
  );
  if (!check.valid) {
    return NextResponse.json({ error: check.error }, { status: 400 });
  }

  const { data: created, error } = await supabase
    .from('redirects')
    .insert({
      source_path: check.source,
      target_path: check.target,
      status_code: 301,
      reason: 'manual',
      created_by: profile.name,
    })
    .select('*')
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: error?.message || 'Unable to save redirect.' },
      { status: 400 }
    );
  }

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'redirect.created',
    entityType: 'redirect',
    entityId: created.id as string,
    summary: `Added 301 redirect ${check.source} -> ${check.target}.`,
  });

  return NextResponse.json({ redirect: mapRedirectRow(created) });
}

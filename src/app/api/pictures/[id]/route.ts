import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  appendAuditLog,
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
  requireStaffApi,
} from '@/lib/supabase/server';
import { mapPictureRow } from '@/lib/supabase/mappers';

const patchPictureSchema = z.object({
  alt_text: z.string().trim().min(1, 'Alt text is required.').max(400),
  caption: z.string().trim().max(500).default(''),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = patchPictureSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid metadata.' },
      { status: 400 }
    );
  }

  const { data: updated, error } = await supabase
    .from('pictures')
    .update({
      alt_text: parsed.data.alt_text,
      caption: parsed.data.caption,
    })
    .eq('id', id)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message || 'Picture not found.' },
      { status: 404 }
    );
  }

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'picture.updated',
    entityType: 'picture',
    entityId: id,
    summary: `Updated alt text/caption for ${updated.filename}.`,
  });

  return NextResponse.json({ picture: mapPictureRow(updated) });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi(['Admin', 'Editor']);
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;
  const { id } = await context.params;

  const { data: pic, error: findErr } = await supabase
    .from('pictures')
    .select('*')
    .eq('id', id)
    .single();

  if (findErr || !pic) {
    return NextResponse.json({ error: 'Picture not found.' }, { status: 404 });
  }

  // Safe delete check across all posts
  const { data: posts } = await supabase
    .from('posts')
    .select('id, h1_title, slug, featured_image_id, featured_image_url, content_html');

  const usedIn = (posts || []).filter(
    (p) =>
      p.featured_image_id === pic.id ||
      p.featured_image_url === pic.public_url ||
      (typeof p.content_html === 'string' &&
        pic.public_url &&
        p.content_html.includes(pic.public_url as string))
  );

  if (usedIn.length > 0) {
    return NextResponse.json(
      {
        error: `Safe delete blocked: picture is used in ${usedIn
          .map((p) => `"${p.h1_title}"`)
          .join(', ')}.`,
      },
      { status: 409 }
    );
  }

  if (isSupabaseAdminConfigured() && pic.storage_path) {
    const admin = createSupabaseAdminClient();
    await admin.storage.from('tranzesta-media').remove([pic.storage_path as string]);
  }

  const { error: delErr } = await supabase.from('pictures').delete().eq('id', id);
  if (delErr) {
    return NextResponse.json({ error: delErr.message }, { status: 400 });
  }

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'picture.deleted',
    entityType: 'picture',
    entityId: id,
    summary: `Safely deleted unused picture ${pic.filename}.`,
  });

  return NextResponse.json({ ok: true });
}

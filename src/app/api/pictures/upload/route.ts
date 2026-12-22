import { NextResponse } from 'next/server';
import {
  appendAuditLog,
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
  requireStaffApi,
} from '@/lib/supabase/server';
import { mapPictureRow } from '@/lib/supabase/mappers';
import { optimizeImageToWebp } from '@/lib/server-security';

export async function POST(req: Request) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase, user, profile } = auth.ctx;

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required for media uploads.' },
      { status: 503 }
    );
  }

  const formData = await req.formData().catch(() => null);
  const file = formData?.get('file');
  const altText = String(formData?.get('alt_text') ?? '').trim();
  const caption = String(formData?.get('caption') ?? '').trim();

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Select an image file to upload.' }, { status: 400 });
  }
  if (!altText) {
    return NextResponse.json(
      { error: 'Descriptive alt text is required for accessibility and SEO.' },
      { status: 400 }
    );
  }
  if (file.size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: 'Image exceeds 10MB upload limit.' }, { status: 400 });
  }

  const rawBuffer = Buffer.from(await file.arrayBuffer());
  let optimized;
  try {
    optimized = await optimizeImageToWebp(rawBuffer, file.name);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid image file.' },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const storagePath = `library/${optimized.filename}`;
  const { error: uploadErr } = await admin.storage
    .from('tranzesta-media')
    .upload(storagePath, optimized.buffer, {
      contentType: 'image/webp',
      upsert: false,
    });

  if (uploadErr) {
    return NextResponse.json({ error: uploadErr.message }, { status: 500 });
  }

  const { data: pubData } = admin.storage.from('tranzesta-media').getPublicUrl(storagePath);

  const { data: inserted, error: insertErr } = await supabase
    .from('pictures')
    .insert({
      filename: optimized.filename,
      storage_path: storagePath,
      public_url: pubData.publicUrl,
      alt_text: altText,
      caption,
      width: optimized.width,
      height: optimized.height,
      size_bytes: optimized.size_bytes,
      format: 'webp',
      uploaded_by: user.id,
    })
    .select('*')
    .single();

  if (insertErr || !inserted) {
    await admin.storage.from('tranzesta-media').remove([storagePath]);
    return NextResponse.json(
      { error: insertErr?.message || 'Unable to save picture record.' },
      { status: 500 }
    );
  }

  await appendAuditLog({
    actorId: user.id,
    actorEmail: profile.email,
    actorRole: profile.role,
    action: 'picture.uploaded',
    entityType: 'picture',
    entityId: inserted.id as string,
    summary: `Uploaded ${optimized.filename} (${optimized.width}x${optimized.height}, ${Math.round(
      optimized.size_bytes / 1024
    )}KB WebP).`,
  });

  const widthWarning =
    optimized.width < 1200
      ? `Width is ${optimized.width}px; recommended >= 1200px for featured blog headers.`
      : null;

  return NextResponse.json({
    picture: mapPictureRow(inserted, []),
    widthWarning,
  });
}

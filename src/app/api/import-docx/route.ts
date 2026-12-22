import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import mammoth from 'mammoth';
import {
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
  requireStaffApi,
} from '@/lib/supabase/server';
import { verifyDocxMagicBytes } from '@/lib/security';
import { optimizeImageToWebp, sanitizeCmsHtml } from '@/lib/server-security';
import { extractFaqSectionFromHtml } from '@/lib/faq';

export async function POST(req: Request) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth.ctx;

  const formData = await req.formData().catch(() => null);
  const file = formData?.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Upload a .docx file.' }, { status: 400 });
  }
  if (file.size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: 'DOCX file exceeds 10MB limit.' }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!verifyDocxMagicBytes(buffer)) {
    return NextResponse.json(
      { error: 'Invalid DOCX signature. File must be a valid Word .docx archive.' },
      { status: 400 }
    );
  }

  const extractedImages: Array<{ id: string; url: string; filename: string }> = [];
  const admin = isSupabaseAdminConfigured() ? createSupabaseAdminClient() : null;

  const result = await mammoth.convertToHtml(
    { buffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        try {
          const imgBuf = await image.readAsBuffer();
          const optimized = await optimizeImageToWebp(imgBuf, 'docx-embedded');
          const storagePath = `docx/${optimized.filename}`;

          let publicUrl = '';
          if (admin) {
            const { error: uploadErr } = await admin.storage
              .from('tranzesta-media')
              .upload(storagePath, optimized.buffer, {
                contentType: 'image/webp',
                upsert: false,
              });
            if (!uploadErr) {
              const { data: pub } = admin.storage
                .from('tranzesta-media')
                .getPublicUrl(storagePath);
              publicUrl = pub.publicUrl;
            }
          }

          if (!publicUrl) {
            return { src: '', alt: 'Uploaded image could not be stored.' };
          }

          const { data: picRow } = await supabase
            .from('pictures')
            .insert({
              filename: optimized.filename,
              storage_path: storagePath,
              public_url: publicUrl,
              alt_text: `Imported figure from ${file.name.replace(/\.docx$/i, '')}`,
              caption: '',
              width: optimized.width,
              height: optimized.height,
              size_bytes: optimized.size_bytes,
              format: 'webp',
              uploaded_by: user.id,
            })
            .select('id, public_url, filename')
            .single();

          if (picRow) {
            extractedImages.push({
              id: picRow.id as string,
              url: picRow.public_url as string,
              filename: picRow.filename as string,
            });
          } else {
            extractedImages.push({
              id: crypto.randomUUID(),
              url: publicUrl,
              filename: optimized.filename,
            });
          }

          return {
            src: publicUrl,
            alt: `Imported figure from ${file.name.replace(/\.docx$/i, '')}`,
          };
        } catch {
          return { src: '', alt: 'Skipped unsupported embedded image' };
        }
      }),
    }
  );

  // Demote H1 from DOCX body to H2 so the post's H1 Title remains the single H1
  const demoted = result.value
    .replace(/<h1(\b[^>]*)>/gi, '<h2$1>')
    .replace(/<\/h1>/gi, '</h2>');
  const sanitized = sanitizeCmsHtml(demoted, false);
  const faq = extractFaqSectionFromHtml(sanitized);

  return NextResponse.json({
    html: faq.bodyHtml || '<p></p>',
    faqHeading: faq.faqHeading,
    faqItems: faq.faqItems,
    hasDetectedFaq: faq.hasDetectedFaq,
    extractedImages,
  });
}

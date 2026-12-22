import { NextResponse } from 'next/server';
import {
  createSupabaseAdminClient,
  getStaffContext,
  isSupabaseAdminConfigured,
} from '@/lib/supabase/server';
import { timingSafeEqualStr } from '@/lib/server-security';
import { mergeBodyAndFaqHtml } from '@/lib/faq';
import type { FaqItem } from '@/types/cms';

export async function GET(req: Request) {
  const configuredKey = process.env.AUTOMATION_API_KEY?.trim();
  const authHeader = req.headers.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const bearerToken = match?.[1]?.trim() || '';

  const validMachineAuth =
    Boolean(configuredKey && bearerToken && timingSafeEqualStr(bearerToken, configuredKey));

  if (!validMachineAuth) {
    const staff = await getStaffContext();
    if (!staff.ok) {
      return NextResponse.json({ error: staff.reason }, { status: staff.status });
    }
  }

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('posts')
    .select('*')
    .or('status.eq.published,live_snapshot.not.is.null')
    .order('published_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const exportRows = (data || []).map((r) => (r.status === 'published' ? r : r.live_snapshot)).map((row, idx) => {
    const faqItems = Array.isArray(row.faq_items) ? (row.faq_items as FaqItem[]) : [];
    const content = mergeBodyAndFaqHtml(
      String(row.content_html || ''),
      String(row.faq_heading || 'Frequently Asked Questions'),
      faqItems
    );

    return {
      id: row.legacy_id ?? idx + 1,
      slug: row.slug,
      title: row.h1_title,
      date: (row.published_at || row.created_at || new Date().toISOString()).slice(0, 10),
      modified: (row.updated_at || new Date().toISOString()).slice(0, 10),
      excerpt: row.excerpt || '',
      content,
      cats: Array.isArray(row.categories) ? row.categories : [],
      img: row.featured_image_url || '',
      imgalt: row.featured_image_alt || '',
      imgcaption: row.featured_image_caption || '',
      metadesc: row.meta_description || '',
    };
  });

  return NextResponse.json(exportRows, {
    headers: { 'Cache-Control': 'no-store' },
  });
}

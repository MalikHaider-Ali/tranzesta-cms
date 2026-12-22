import { NextResponse } from 'next/server';
import { createSupabaseAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

function escXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function GET() {
  if (!isSupabaseAdminConfigured()) {
    return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>', {
      headers: { 'Content-Type': 'application/xml; charset=utf-8' },
    });
  }

  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from('posts')
    .select('slug, updated_at, robots')
    .eq('status', 'published')
    .order('published_at', { ascending: false });

  const indexable = (data || []).filter(
    (p) => typeof p.robots !== 'string' || !p.robots.includes('noindex')
  );

  const urls = [
    `<url><loc>https://tranzesta.com</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
    `<url><loc>https://tranzesta.com/blog</loc><changefreq>daily</changefreq><priority>0.9</priority></url>`,
    ...indexable.map(
      (p) =>
        `<url><loc>${escXml(`https://tranzesta.com/blog/${p.slug}`)}</loc><lastmod>${escXml(
          new Date(p.updated_at || Date.now()).toISOString()
        )}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`
    ),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join(
    '\n'
  )}\n</urlset>`;

  return new NextResponse(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

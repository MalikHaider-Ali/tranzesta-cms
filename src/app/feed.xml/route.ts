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
    return new NextResponse(
      '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Tranzesta Tax &amp; Accounting Blog</title><link>https://tranzesta.com/blog</link><description>Cross-border tax insights for US, UK, and UAE businesses.</description></channel></rss>',
      { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from('posts')
    .select('slug, h1_title, excerpt, meta_description, published_at, created_at, robots')
    .eq('status', 'published')
    .order('published_at', { ascending: false })
    .limit(50);

  const items = (data || [])
    .filter((p) => typeof p.robots !== 'string' || !p.robots.includes('noindex'))
    .map((p) => {
      const link = `https://tranzesta.com/blog/${p.slug}`;
      return `<item><title>${escXml(p.h1_title)}</title><link>${escXml(
        link
      )}</link><guid>${escXml(link)}</guid><pubDate>${new Date(
        p.published_at || p.created_at
      ).toUTCString()}</pubDate><description>${escXml(
        p.excerpt || p.meta_description || ''
      )}</description></item>`;
    });

  const rss = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n<channel>\n<title>Tranzesta Cross-Border Tax &amp; Accounting Insights</title>\n<link>https://tranzesta.com/blog</link>\n<description>Authoritative US, UK, and UAE cross-border accounting and tax guidance.</description>\n${items.join(
    '\n'
  )}\n</channel>\n</rss>`;

  return new NextResponse(rss, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  appendAuditLog,
  createSupabaseAdminClient,
  isSupabaseAdminConfigured,
} from '@/lib/supabase/server';
import { checkPostgresRateLimit } from '@/lib/supabase/rate-limit';

const publicContactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  topic: z.string().trim().min(2).max(160),
  lives_in: z.enum(['US', 'UK', 'UAE', 'Other']),
  message: z.string().trim().min(10).max(4000),
  source_page: z.string().trim().max(200).optional().default('/contact'),
  website_url: z.string().optional().default(''), // Honeypot field
  elapsed_ms: z.number().optional().default(3000),
  turnstile_token: z.string().optional(),
});

function resolveAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  const configured = (process.env.CONTACT_ALLOWED_ORIGINS || 'https://tranzesta.com,https://www.tranzesta.com')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      configured.push(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  return configured.includes(origin) ? origin : null;
}

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = resolveAllowedOrigin(origin);
  const headers: Record<string, string> = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  if (allowed) {
    headers['Access-Control-Allow-Origin'] = allowed;
  }
  return headers;
}

export async function OPTIONS(req: Request) {
  const origin = req.headers.get('origin');
  const allowed = resolveAllowedOrigin(origin);
  if (origin && !allowed) {
    return new NextResponse(null, { status: 403 });
  }
  return new NextResponse(null, { status: 204, headers: corsHeaders(origin) });
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (origin && !resolveAllowedOrigin(origin)) {
    return NextResponse.json(
      { error: 'Origin not allowed by Tranzesta CORS policy.' },
      { status: 403 }
    );
  }

  const headers = corsHeaders(origin);

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json(
      { error: 'Contact ingestion database is not configured.' },
      { status: 503, headers }
    );
  }

  const forwarded = req.headers.get('x-forwarded-for') || '';
  const ip = forwarded.split(',')[0]?.trim() || 'unknown';
  const ipHash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);

  const rate = await checkPostgresRateLimit(`contact:${ipHash}`, 5, 900);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many enquiries submitted. Please try again later.' },
      {
        status: 429,
        headers: { ...headers, 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = publicContactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Please complete all required fields.' },
      { status: 400, headers }
    );
  }

  const data = parsed.data;

  // Spam protection: honeypot filled or ultra-fast bot submission (<1.2s)
  if (data.website_url.trim() !== '' || data.elapsed_ms < 1200) {
    return NextResponse.json({ error: 'Submission flagged by spam filter.' }, { status: 400, headers });
  }

  // Optional Cloudflare Turnstile verification if TURNSTILE_SECRET_KEY is configured
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (turnstileSecret) {
    if (!data.turnstile_token) {
      return NextResponse.json({ error: 'Spam verification token is required.' }, { status: 400, headers });
    }
    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: turnstileSecret,
        response: data.turnstile_token,
      }),
    });
    const verifyJson = (await verifyRes.json().catch(() => ({}))) as { success?: boolean };
    if (!verifyJson.success) {
      return NextResponse.json({ error: 'Spam verification failed.' }, { status: 400, headers });
    }
  }

  const admin = createSupabaseAdminClient();
  const { data: created, error } = await admin
    .from('contact_enquiries')
    .insert({
      name: data.name,
      email: data.email.toLowerCase(),
      topic: data.topic,
      lives_in: data.lives_in,
      message: data.message,
      status: 'new',
      source_page: data.source_page || '/contact',
      ip_hash: ipHash,
    })
    .select('id')
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: 'Unable to store contact enquiry.' },
      { status: 500, headers }
    );
  }

  await appendAuditLog({
    actorId: null,
    actorEmail: data.email.toLowerCase(),
    actorRole: 'Public',
    action: 'contact.received',
    entityType: 'contact',
    entityId: created.id as string,
    summary: `New contact enquiry from ${data.name} (${data.lives_in}) on "${data.topic}".`,
  });

  return NextResponse.json({ ok: true, id: created.id }, { status: 201, headers });
}

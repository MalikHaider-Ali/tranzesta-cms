import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

const PUBLIC_PATHS = ['/login', '/sitemap.xml', '/feed.xml'];

function applySecurityHeaders(res: NextResponse) {
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  return res;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/images') ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next();
  }

  // Enforce Origin/Host & Sec-Fetch-Site CSRF protection on cookie-authenticated API mutations
  if (
    pathname.startsWith('/api/') &&
    !pathname.startsWith('/api/public/') &&
    !pathname.startsWith('/api/automation/') &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)
  ) {
    const secFetchSite = request.headers.get('sec-fetch-site');
    if (secFetchSite === 'cross-site') {
      return applySecurityHeaders(
        NextResponse.json({ error: 'Cross-site mutation blocked.' }, { status: 403 })
      );
    }
    const origin = request.headers.get('origin');
    const host = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
      .split(',')[0]
      .trim();
    if (origin && host) {
      try {
        if (new URL(origin).host !== host) {
          return applySecurityHeaders(
            NextResponse.json({ error: 'Cross-origin mutation blocked.' }, { status: 403 })
          );
        }
      } catch {
        return applySecurityHeaders(
          NextResponse.json({ error: 'Invalid Origin header.' }, { status: 403 })
        );
      }
    }
  }

  const isPublicRoute =
    PUBLIC_PATHS.some((p) => pathname === p) ||
    pathname.startsWith('/api/public/') ||
    pathname.startsWith('/api/automation/');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  // If Supabase is not configured yet, allow public routes & /api/* (which return 503 cleanly)
  if (!supabaseUrl || !supabaseAnon) {
    if (!pathname.startsWith('/api/') && !isPublicRoute) {
      return applySecurityHeaders(NextResponse.redirect(new URL('/login', request.url)));
    }
    return applySecurityHeaders(NextResponse.next());
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnon, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, {
            ...options,
            httpOnly: options?.httpOnly ?? true,
            secure: true,
            sameSite: 'lax',
          });
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isPublicRoute) {
    return applySecurityHeaders(response);
  }

  if (pathname.startsWith('/api/')) {
    return applySecurityHeaders(response);
  }

  if (!user) {
    return applySecurityHeaders(NextResponse.redirect(new URL('/login', request.url)));
  }

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== 'aal2') {
    return applySecurityHeaders(NextResponse.redirect(new URL('/login', request.url)));
  }

  return applySecurityHeaders(response);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};

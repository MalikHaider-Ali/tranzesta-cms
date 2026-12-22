import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient, type User } from '@supabase/supabase-js';
import type { UserRecord, UserRole } from '@/types/cms';

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

export function isSupabaseAdminConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export async function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) {
    throw new Error('Supabase URL and Anon Key are required.');
  }

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, {
              ...options,
              httpOnly: options?.httpOnly ?? true,
              secure: true,
              sameSite: 'lax',
            });
          }
        } catch {
          // Server Components cannot mutate cookies during render; middleware handles refresh
        }
      },
    },
  });
}

export function createSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is required on the server.');
  }
  return createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export interface StaffContext {
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
  user: User;
  profile: UserRecord;
}

export async function getStaffContext(): Promise<
  | { ok: true; ctx: StaffContext }
  | { ok: false; status: 401 | 403 | 503; reason: string }
> {
  if (!isSupabaseConfigured()) {
    return { ok: false, status: 503, reason: 'Supabase environment variables are not configured.' };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { ok: false, status: 401, reason: 'Authentication required.' };
  }

  const { data: aalData, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aalError || aalData?.currentLevel !== 'aal2') {
    return { ok: false, status: 403, reason: 'TOTP two-factor authentication (aal2) is required.' };
  }

  const { data: row, error: profileError } = await supabase
    .from('cms_users')
    .select('*')
    .eq('id', user.id)
    .single();

  if (profileError || !row) {
    return { ok: false, status: 403, reason: 'No active Tranzesta CMS staff profile found.' };
  }
  if (row.disabled) {
    return { ok: false, status: 403, reason: 'This staff account has been disabled.' };
  }
  if (row.mfa_reset_required) {
    return { ok: false, status: 403, reason: 'Administrator requested MFA re-enrolment.' };
  }

  const profile: UserRecord = {
    id: row.id,
    email: row.email,
    name: row.full_name,
    role: row.role as UserRole,
    avatar_url: row.avatar_url,
    disabled: row.disabled,
    mfa_enrolled: row.mfa_enrolled,
    mfa_reset_required: row.mfa_reset_required,
    invite_pending: false,
    last_login_at: row.last_login_at,
    created_at: row.created_at,
  };

  return { ok: true, ctx: { supabase, user, profile } };
}

export async function requireStaffApi(allowedRoles?: UserRole[]): Promise<
  | { ok: true; ctx: StaffContext }
  | { ok: false; response: NextResponse }
> {
  const result = await getStaffContext();
  if (!result.ok) {
    return {
      ok: false,
      response: NextResponse.json({ error: result.reason }, { status: result.status }),
    };
  }
  if (allowedRoles && !allowedRoles.includes(result.ctx.profile.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Role "${result.ctx.profile.role}" is not authorized for this action.` },
        { status: 403 }
      ),
    };
  }
  return { ok: true, ctx: result.ctx };
}

export async function appendAuditLog(params: {
  actorId?: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
}) {
  if (!isSupabaseAdminConfigured()) return;
  const admin = createSupabaseAdminClient();
  await admin.from('audit_logs').insert({
    actor_id: params.actorId ?? null,
    actor_email: params.actorEmail,
    actor_role: params.actorRole,
    action: params.action,
    entity_type: params.entityType,
    entity_id: params.entityId,
    summary: params.summary,
  });
}

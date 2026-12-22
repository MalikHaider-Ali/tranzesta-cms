import { createSupabaseAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

export async function checkPostgresRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  if (!isSupabaseAdminConfigured()) {
    return { allowed: false, retryAfterSec: 60 };
  }
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('check_rate_limit', {
    p_key: key,
    p_max: maxRequests,
    p_window_seconds: windowSeconds,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    // Fail closed if DB rate-limit check fails
    return { allowed: false, retryAfterSec: 30 };
  }

  const row = data[0] as { allowed: boolean; retry_after_sec: number };
  return {
    allowed: Boolean(row.allowed),
    retryAfterSec: Number(row.retry_after_sec || 30),
  };
}

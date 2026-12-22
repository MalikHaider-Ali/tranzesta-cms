'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, ShieldCheck, AlertCircle, KeyRound, CheckCircle2 } from 'lucide-react';
import { createSupabaseBrowserClient, isBrowserSupabaseConfigured } from '@/lib/supabase/client';
import { apiRequest } from '@/lib/api';

type LoginStep = 'password' | 'enroll_totp' | 'verify_totp';

export default function LoginPage() {
  const router = useRouter();
  const configured = isBrowserSupabaseConfigured();

  const [step, setStep] = useState<LoginStep>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrCodeSvgUri, setQrCodeSvgUri] = useState<string>('');
  const [totpSecret, setTotpSecret] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!configured) return;
    let active = true;
    const supabase = createSupabaseBrowserClient();

    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!active || !user) return;

      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!active) return;
      if (aal?.currentLevel === 'aal2') {
        await apiRequest('/api/auth/confirm-mfa', { method: 'POST' }).catch(() => {});
        router.replace('/');
        router.refresh();
        return;
      }

      // Authenticated at aal1 (e.g. accepted invite link or password verified): route to MFA step
      await prepareMfaStep();
    })();

    return () => {
      active = false;
    };
  }, [configured]);

  async function prepareMfaStep() {
    const supabase = createSupabaseBrowserClient();
    const { data: factorsData, error: listErr } = await supabase.auth.mfa.listFactors();
    if (listErr) {
      setError(listErr.message);
      return;
    }

    const verifiedTotp = (factorsData?.totp || []).find((f) => f.status === 'verified');
    if (verifiedTotp) {
      setFactorId(verifiedTotp.id);
      setStep('verify_totp');
      return;
    }

    // Remove stale unverified TOTP factors before creating a fresh enrollment
    for (const stale of factorsData?.all || []) {
      if (stale.factor_type === 'totp' && stale.status !== 'verified') {
        await supabase.auth.mfa.unenroll({ factorId: stale.id });
      }
    }

    const { data: enrollData, error: enrollErr } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Tranzesta CMS Authenticator',
    });

    if (enrollErr || !enrollData) {
      setError(enrollErr?.message || 'Unable to start TOTP enrollment.');
      return;
    }

    setFactorId(enrollData.id);
    setQrCodeSvgUri(enrollData.totp.qr_code);
    setTotpSecret(enrollData.totp.secret);
    setStep('enroll_totp');
  }

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    if (!configured) return;
    setError('');
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (signInErr) {
        setError(signInErr.message);
        return;
      }
      await prepareMfaStep();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyTotp(e: FormEvent) {
    e.preventDefault();
    if (!configured || !factorId) return;
    setError('');
    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: totpCode.trim(),
      });
      if (verifyErr) {
        setError(verifyErr.message || 'Invalid 6-digit authenticator code.');
        return;
      }

      await apiRequest('/api/auth/confirm-mfa', { method: 'POST' });
      router.replace('/');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'TOTP verification failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    if (!configured) return;
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    setStep('password');
    setTotpCode('');
    setFactorId(null);
    setQrCodeSvgUri('');
    setTotpSecret('');
    setError('');
  }

  return (
    <div className="min-h-screen bg-[#f1f1f1] flex flex-col">
      <header className="h-14 bg-[#181311] text-white px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="font-display font-semibold tracking-tight text-base">
            Tranzesta CMS
          </span>
          <span className="text-xs text-[#b4aaa2] hidden sm:inline">
            Cross-Border Editorial &amp; Operations
          </span>
        </div>
        <a
          href="https://tranzesta.com"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-[#d6cec7] hover:text-white transition-colors"
        >
          tranzesta.com
        </a>
      </header>

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-xl border border-[#e2dfdc] shadow-sm p-7 space-y-5">
          {!configured && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3.5 text-xs text-amber-950 space-y-1">
              <div className="font-semibold">Supabase Auth Configuration Required</div>
              <p>
                Set <code className="font-mono">NEXT_PUBLIC_SUPABASE_URL</code>,{' '}
                <code className="font-mono">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{' '}
                <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> in environment variables,
                and run <code className="font-mono">supabase/schema.sql</code> +{' '}
                <code className="font-mono">supabase/rls.sql</code>.
              </p>
            </div>
          )}

          {step === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#f6f1eb] text-[#8a5a22] flex items-center justify-center">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h1 className="text-lg font-semibold text-[#181311]">Sign in to Tranzesta CMS</h1>
                  <p className="text-xs text-[#6d625a]">
                    Invite-only Supabase Auth with mandatory TOTP 2FA (aal2)
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Work email</label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@tranzesta.com"
                  className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30 focus:border-[#8a5a22]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">Password</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30 focus:border-[#8a5a22]"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !configured}
                className="w-full py-2.5 px-4 bg-[#8a5a22] hover:bg-[#73491a] text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-60"
              >
                {busy ? 'Checking credentials...' : 'Continue to 2FA'}
              </button>
            </form>
          )}

          {step === 'enroll_totp' && (
            <form onSubmit={handleVerifyTotp} className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#f6f1eb] text-[#8a5a22] flex items-center justify-center">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div>
                  <h1 className="text-lg font-semibold text-[#181311]">Set up Authenticator App</h1>
                  <p className="text-xs text-[#6d625a]">
                    Scan this QR code in Google Authenticator, 1Password, or Authy
                  </p>
                </div>
              </div>

              <div className="bg-[#faf8f6] border border-[#e5e0db] rounded-lg p-4 flex flex-col items-center gap-3">
                {qrCodeSvgUri && (
                  <img
                    src={qrCodeSvgUri}
                    alt="Tranzesta CMS TOTP QR Code"
                    className="w-44 h-44 rounded bg-white p-1.5 border border-[#e2dfdc]"
                  />
                )}
                {totpSecret && (
                  <div className="text-[11px] font-mono text-[#5c534c] break-all text-center">
                    Manual key: {totpSecret}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">
                  Enter 6-digit verification code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  autoComplete="one-time-code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full px-3 py-2 text-center font-mono tracking-widest text-lg border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30 focus:border-[#8a5a22]"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-3 py-2.5 text-xs font-medium border border-[#dad5d0] rounded-lg text-[#433b35] hover:bg-[#f6f4f2]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || totpCode.length !== 6}
                  className="flex-1 py-2.5 px-4 bg-[#8a5a22] hover:bg-[#73491a] text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {busy ? 'Activating 2FA...' : 'Activate TOTP & Enter CMS'}
                </button>
              </div>
            </form>
          )}

          {step === 'verify_totp' && (
            <form onSubmit={handleVerifyTotp} className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#f6f1eb] text-[#8a5a22] flex items-center justify-center">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h1 className="text-lg font-semibold text-[#181311]">Two-Factor Verification</h1>
                  <p className="text-xs text-[#6d625a]">
                    Enter the 6-digit code from your authenticator app to upgrade session to{' '}
                    <code className="font-mono">aal2</code>
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3b332d] mb-1">
                  6-digit TOTP code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  autoFocus
                  maxLength={6}
                  autoComplete="one-time-code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full px-3 py-2.5 text-center font-mono tracking-widest text-lg border border-[#d6d0ca] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8a5a22]/30 focus:border-[#8a5a22]"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-3 py-2.5 text-xs font-medium border border-[#dad5d0] rounded-lg text-[#433b35] hover:bg-[#f6f4f2]"
                >
                  Use another account
                </button>
                <button
                  type="submit"
                  disabled={busy || totpCode.length !== 6}
                  className="flex-1 py-2.5 px-4 bg-[#8a5a22] hover:bg-[#73491a] text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-60"
                >
                  {busy ? 'Verifying...' : 'Verify & Open Dashboard'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

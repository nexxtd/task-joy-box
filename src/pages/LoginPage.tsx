import React, { useState, useEffect, useRef } from 'react';
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google';
import { useAuth } from '@/context/AuthContext';
import { Eye, EyeOff, Sparkles, ArrowLeft, CheckCircle } from 'lucide-react';
import { getDeviceId, getPendingReferralCode, captureReferralCode, setPendingReferralCode } from '@/lib/deviceId';
import { PasswordStrengthMeter } from '@/components/shared/PasswordStrength';

type Mode = 'login' | 'signup' | 'forgot' | 'reset';

interface Props {
  initialToken?: string;
}

// Build-time fallback only. Preferred source is GET /api/auth/google-config,
// so the frontend does NOT require a VITE_ (public-prefix) env var.
// Client IDs are public by design — they ship in the JS bundle — but fetching
// from the backend avoids the public-prefix warning and any frontend/backend drift.
const BUILD_TIME_GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined || '').trim();

const LoginPage: React.FC<Props> = ({ initialToken }) => {
  const { login, signup, loginWithGoogle, forgotPassword, resetPassword, verify2FA, resend2FA } = useAuth();
  const initialResetToken =
    initialToken ||
    (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') || '' : '');
  // Referral code from ?ref= / ?code= (or a /r/CODE link captured earlier).
  const urlReferral = typeof window !== 'undefined'
    ? (new URLSearchParams(window.location.search).get('ref') || new URLSearchParams(window.location.search).get('code') || '')
    : '';
  const [mode, setMode] = useState<Mode>(initialResetToken ? 'reset' : (urlReferral ? 'signup' : 'login'));
  const [referralCode, setReferralCode] = useState(() => (urlReferral || getPendingReferralCode()).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16));
  const [referralNote, setReferralNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (urlReferral) captureReferralCode(urlReferral); }, [urlReferral]);
  const checkReferral = async (code: string) => {
    const c = code.trim();
    if (!c) { setReferralNote(null); return; }
    try {
      const res = await fetch(`/api/referrals/public/check?code=${encodeURIComponent(c)}&deviceId=${encodeURIComponent(getDeviceId())}`);
      const data = await res.json().catch(() => ({}));
      setReferralNote(data.valid
        ? { ok: true, text: `Code applied: ${data.discountPct}% off your first paid month.` }
        : { ok: false, text: data.error || "That code can't be used." });
    } catch { setReferralNote(null); }
  };
  const referralExtra = () => ({ referralCode: referralCode.trim() || undefined, deviceId: getDeviceId() });
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [success, setSuccess] = useState('');
  const [verificationSent, setVerificationSent] = useState(false);
  const [debugLink, setDebugLink] = useState('');
  const [twoFARequired, setTwoFARequired] = useState(false);
  const [twoFAEmail, setTwoFAEmail] = useState('');
  const [twoFACode, setTwoFACode] = useState('');
  const [twoFAEmailSent, setTwoFAEmailSent] = useState(true);
  const [twoFADebugCode, setTwoFADebugCode] = useState('');
  const [resending, setResending] = useState(false);
  const googleWrapRef = useRef<HTMLDivElement>(null);
  const [googleWidth, setGoogleWidth] = useState(360);
  // null = still loading from backend; '' = configured as missing.
  const [googleClientId, setGoogleClientId] = useState<string | null>(BUILD_TIME_GOOGLE_CLIENT_ID || null);

  useEffect(() => {
    let cancelled = false;
    // Prefer the backend's configured ID so no VITE_ var (and no frontend
    // rebuild) is needed after rotating the Google OAuth client.
    fetch('/api/auth/google-config')
      .then((r) => r.json().catch(() => ({})))
      .then((data) => {
        if (cancelled) return;
        const aud = Array.isArray(data?.audiences) ? data.audiences[0] : null;
        if (typeof aud === 'string' && aud.includes('.apps.googleusercontent.com')) {
          setGoogleClientId(aud.trim());
        } else if (!BUILD_TIME_GOOGLE_CLIENT_ID) {
          setGoogleClientId('');
        }
      })
      .catch(() => {
        if (!cancelled && !BUILD_TIME_GOOGLE_CLIENT_ID) setGoogleClientId('');
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (initialToken) {
      setResetToken(initialToken);
      setMode('reset');
    }
  }, [initialToken]);

  useEffect(() => {
    const el = googleWrapRef.current;
    if (!el) return;
    const update = () => setGoogleWidth(Math.max(220, Math.floor(el.clientWidth)));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [googleClientId, mode, twoFARequired, verificationSent]);

  useEffect(() => {
    setError('');
    setSuccess('');
    setDebugLink('');
    setVerificationSent(false);
    setTwoFARequired(false);
    setTwoFADebugCode('');
    setTwoFAEmailSent(true);
  }, [mode]);

  const handleResendVerification = async () => {
    setError(''); setSuccess('');
    try {
      const res = await fetch('/api/auth/resend-verification', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to resend');
      setSuccess(data.message || 'Verification email resent. Check your inbox.');
    } catch (err: any) { setError(err.message || 'Failed to resend'); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSuccess('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res: any = await login(email, password);
        if (res?.requires2FA) {
          setTwoFARequired(true);
          setTwoFAEmail(res.email || email);
          setTwoFAEmailSent(res.emailSent !== false);
          setTwoFADebugCode(res.debugCode || '');
          setSuccess(res.message || 'Code sent to your email.');
          return;
        }
      } else if (mode === 'signup') {
        if (password !== confirmPassword) throw new Error('Passwords do not match');
        const res: any = await signup(name, email, password, referralExtra());
        if (res?.requiresVerification) setPendingReferralCode('');
        if (res?.requiresVerification) {
          setVerificationSent(true);
          setSuccess(res.message || 'Verification email sent. No account has been created yet — check your email.');
          if (res.debugLink) setDebugLink(res.debugLink);
          return;
        }
      } else if (mode === 'forgot') {
        const res = await forgotPassword(email);
        setSuccess(res.message || 'Check your email for a reset link.');
        if (res.resetToken) {
          setResetToken(res.resetToken);
          setSuccess(`Reset link generated. Click here to reset your password.`);
        }
      } else if (mode === 'reset') {
        if (password !== confirmPassword) throw new Error('Passwords do not match');
        await resetPassword(resetToken, password);
        setSuccess('Password reset successfully! You can now log in.');
        setTimeout(() => {
          setResetToken('');
          try { window.history.replaceState({}, '', '/login'); } catch {}
          setMode('login');
        }, 2000);
      }
    } catch (err: any) {
      const msg = err.message || 'Something went wrong';
      setError(msg);
      if (msg.toLowerCase().includes('verify')) setVerificationSent(true);
      if (msg.toLowerCase().includes('two-factor') || msg.toLowerCase().includes('2fa')) { setTwoFARequired(true); setTwoFAEmail(email); }
    } finally {
      setLoading(false);
    }
  };

  const handle2FASubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      await verify2FA(twoFAEmail, twoFACode);
    } catch (err: any) { setError(err.message || 'Invalid code'); } finally { setLoading(false); }
  };

  const handleResend2FA = async () => {
    setError(''); setSuccess(''); setResending(true);
    try {
      const res: any = await resend2FA(twoFAEmail);
      setTwoFAEmailSent(res.emailSent !== false);
      setTwoFADebugCode(res.debugCode || '');
      setSuccess(res.message || 'New code sent.');
    } catch (err: any) { setError(err.message || 'Failed to resend code'); } finally { setResending(false); }
  };

  const handleGoogleSuccess = async (credentialResponse: any) => {
    setError('');
    setLoading(true);
    try {
      const res: any = await loginWithGoogle(credentialResponse.credential, mode === 'signup' ? referralExtra() : { deviceId: getDeviceId() });
      setPendingReferralCode('');
      if (res?.requires2FA) {
        setTwoFARequired(true);
        setTwoFAEmail(res.email || '');
        setTwoFAEmailSent(res.emailSent !== false);
        setTwoFADebugCode(res.debugCode || '');
        setTwoFACode('');
        setSuccess(res.message || 'Code sent to your email.');
        return;
      }
    } catch (err: any) {
      setError(err.message || 'Google sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  // Client IDs are public (they ship in the JS bundle) — only the secret must stay private.
  // googleClientId === null means still loading from /api/auth/google-config.
  const googleButton = googleClientId === null ? (
    <p className="text-xs text-muted-foreground text-center">Loading Google sign-in…</p>
  ) : !googleClientId ? (
    <p className="text-xs text-destructive text-center">
      Google sign-in is not configured (backend GOOGLE_CLIENT_ID missing). Set it on the server and retry — no frontend rebuild needed.
    </p>
  ) : (
    <div ref={googleWrapRef} className="flex justify-center w-full">
      <GoogleLogin
        onSuccess={handleGoogleSuccess}
        onError={() => setError('Google sign-in failed')}
        useOneTap={false}
        theme="outline"
        size="large"
        width={String(googleWidth)}
      />
    </div>
  );

  return (
    <GoogleOAuthProvider clientId={googleClientId || BUILD_TIME_GOOGLE_CLIENT_ID || 'missing-client-id'}>
      <div className="min-h-dvh bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-md animate-page-in">
          {/* Logo */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-primary mb-4">
              <Sparkles className="w-6 h-6 text-primary-foreground" />
            </div>
            <h1 className="text-2xl font-bold text-foreground">MyPlanner</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {mode === 'login' && 'Welcome back'}
              {mode === 'signup' && 'Create your account'}
              {mode === 'forgot' && 'Reset your password'}
              {mode === 'reset' && 'Choose a new password'}
            </p>
          </div>

          <div className="bg-card border border-border rounded-2xl p-5 sm:p-8 shadow-sm">
            {/* Back button for forgot/reset */}
            {(mode === 'forgot' || mode === 'reset') && (
              <button
                type="button"
                onClick={() => {
                  if (mode === 'reset') {
                    setResetToken('');
                    try { window.history.replaceState({}, '', '/login'); } catch {}
                  }
                  setMode('login');
                }}
                className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-5 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" /> Back to login
              </button>
            )}

            {/* Success message */}
            {success && (
              <div className="flex items-start gap-3 p-3 bg-label-green/10 border border-label-green/20 rounded-lg mb-5">
                <CheckCircle className="w-4 h-4 text-label-green flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm text-foreground">{success}</p>
                  {resetToken && mode === 'forgot' && (
                    <button
                      onClick={() => setMode('reset')}
                      className="text-xs text-primary underline mt-1"
                    >
                      Click here to enter your new password
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Error message */}
            {error && (
              <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg mb-5">
                <p className="text-sm text-destructive">{error}</p>
              </div>
            )}
            {verificationSent && (mode === 'signup' || mode === 'login') && (
              <div className="mb-4 text-center">
                <button type="button" onClick={handleResendVerification} className="text-xs text-primary underline">Resend verification email</button>
                {debugLink && (
                  <div className="mt-3 p-2 bg-muted rounded-lg text-left">
                    <p className="text-[11px] text-muted-foreground">Dev link (email not delivered):</p>
                    <a href={debugLink} className="text-xs text-primary break-all underline">{debugLink}</a>
                  </div>
                )}
              </div>
            )}

            {twoFARequired && (
              <form onSubmit={handle2FASubmit} className="space-y-4 mb-4" aria-label="Enter two-factor code">
                <div className="text-center mb-1">
                  <h2 className="text-base font-bold text-foreground">Check your email for a code</h2>
                  <p className="text-xs text-muted-foreground mt-1">Enter the 6-digit code we sent to complete login. One code is sent per login attempt.</p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1.5">Two-factor code</label>
                  <input type="text" inputMode="numeric" value={twoFACode} onChange={e => setTwoFACode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" required className="w-full px-3 py-2.5 rounded-lg border border-border bg-background text-foreground text-sm tracking-widest text-center focus:outline-none focus:ring-2 focus:ring-primary/30" />
                  <p className="text-[11px] text-muted-foreground mt-1">Code sent to {twoFAEmail}</p>
                  {!twoFAEmailSent && (
                    <p className="text-[11px] text-amber-600 mt-1">Email delivery failed — check spam, or use the code shown below / click Resend.</p>
                  )}
                  {twoFADebugCode && (
                    <div className="mt-2 p-2 bg-muted rounded-lg text-center">
                      <p className="text-[11px] text-muted-foreground">Your code (email unavailable):</p>
                      <p className="text-lg font-bold tracking-[0.3em]">{twoFADebugCode}</p>
                    </div>
                  )}
                </div>
                <button type="submit" disabled={loading} className="w-full py-2.5 bg-primary text-primary-foreground text-sm font-medium rounded-lg disabled:opacity-50">{loading ? 'Verifying...' : 'Verify code'}</button>
                <div className="flex items-center justify-between">
                  <button type="button" onClick={handleResend2FA} disabled={resending} className="text-xs text-primary underline disabled:opacity-50">{resending ? 'Sending...' : 'Resend code'}</button>
                  <button type="button" onClick={() => setTwoFARequired(false)} className="text-xs text-muted-foreground underline">Back to login</button>
                </div>
              </form>
            )}

            {!twoFARequired && (
              <form onSubmit={handleSubmit} className="space-y-4">
              {/* Name (signup only) */}
              {mode === 'signup' && (
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1.5">Full Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Your name"
                    required
                    className="w-full px-3 py-2.5 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                    data-testid="input-name"
                  />
                </div>
              )}

              {/* Email */}
              {mode !== 'reset' && (
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1.5">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                    className="w-full px-3 py-2.5 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                    data-testid="input-email"
                  />
                </div>
              )}

              {/* Referral code (signup only) */}
              {mode === 'signup' && (
                <div>
                  <label htmlFor="signup-referral-code" className="flex items-center justify-between text-xs font-medium text-foreground mb-1.5">
                    <span>Referral code <span className="text-muted-foreground font-normal">(optional)</span></span>
                    <a href="/referral-terms" target="_blank" rel="noreferrer" className="text-[11px] font-normal text-primary hover:underline">Referral terms</a>
                  </label>
                  <input
                    id="signup-referral-code"
                    type="text"
                    value={referralCode}
                    onChange={e => { setReferralCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)); setReferralNote(null); }}
                    onBlur={() => checkReferral(referralCode)}
                    placeholder="e.g. ANNA2024"
                    autoComplete="off"
                    className="w-full px-3 py-2.5 rounded-lg border border-border bg-background text-foreground text-sm uppercase tracking-wide focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                    data-testid="input-referral-code"
                  />
                  {referralNote && (
                    <p className={`mt-1 text-[11px] ${referralNote.ok ? 'text-green-600 dark:text-green-400' : 'text-destructive'}`} role="status">{referralNote.text}</p>
                  )}
                </div>
              )}

              {/* Password */}
              {(mode === 'login' || mode === 'signup' || mode === 'reset') && (
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1.5">
                    {mode === 'reset' ? 'New Password' : 'Password'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      minLength={8}
                      className="w-full px-3 py-2.5 pr-10 rounded-lg border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                      data-testid="input-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(v => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                    </button>
                  </div>
                  {(mode === 'signup' || mode === 'reset') && <PasswordStrengthMeter password={password} />}
                </div>
              )}

              {/* Confirm password */}
              {(mode === 'signup' || mode === 'reset') && (
                <div>
                  <label className="block text-xs font-medium text-foreground mb-1.5">Confirm Password</label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    className={`w-full px-3 py-2.5 rounded-lg border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all ${confirmPassword && confirmPassword !== password ? 'border-destructive' : 'border-border'}`}
                    data-testid="input-confirm-password"
                  />
                  {confirmPassword && confirmPassword !== password && <p className="mt-1 text-[11px] text-destructive">Passwords don't match</p>}
                </div>
              )}

              {/* Forgot password link */}
              {mode === 'login' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setMode('forgot')}
                    className="text-xs text-primary hover:underline"
                    data-testid="link-forgot-password"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 bg-primary text-primary-foreground text-sm font-medium rounded-lg hover:bg-primary/90 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                data-testid="button-submit"
              >
                {loading ? 'Please wait...' : (
                  mode === 'login' ? 'Sign In' :
                  mode === 'signup' ? 'Create Account' :
                  mode === 'forgot' ? 'Send Reset Link' :
                  'Reset Password'
                )}
              </button>
            </form>
            )}

            {/* Google OAuth - only on login/signup */}
            {!twoFARequired && (mode === 'login' || mode === 'signup') && (
              <>
                <div className="relative my-5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-border" />
                  </div>
                  <div className="relative flex justify-center">
                    <span className="px-3 bg-card text-xs text-muted-foreground">or continue with</span>
                  </div>
                </div>
                {googleButton}
              </>
            )}

            {/* Toggle login/signup */}
            {(mode === 'login' || mode === 'signup') && (
              <p className="text-center text-xs text-muted-foreground mt-5">
                {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
                <button
                  onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}
                  className="text-primary hover:underline font-medium"
                  data-testid="link-toggle-mode"
                >
                  {mode === 'login' ? 'Sign up' : 'Sign in'}
                </button>
              </p>
            )}
          </div>

          <p className="text-center text-xs text-muted-foreground mt-4">
            Secure · Private · No spam
          </p>
        </div>
      </div>
    </GoogleOAuthProvider>
  );
};

export default LoginPage;
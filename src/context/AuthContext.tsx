import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { APP_VERSION, hasSeenVersion, setWhatsNewPending } from '@/lib/appVersion';
import { consumeVersionSessionCleared } from '@/lib/versionGate';
import { normalizePlanTier } from '@/lib/planLimits';

interface AuthUser {
  id: number;
  name: string;
  email: string;
  avatarUrl?: string | null;
  subscriptionTier?: 'free' | 'premium' | 'pro' | string;
  subscriptionStatus?: 'inactive' | 'active' | 'cancelled' | string;
  isAdmin?: boolean;
  planSource?: 'personal' | 'organization' | 'org' | 'free' | string;
  personalPlanPaused?: boolean;
  pausedPersonalTier?: string | null;
  reservedOrgTier?: string | null;
  bestOrgName?: string | null;
  archivedAttachmentCount?: number;
  oldestArchiveExpiresAt?: string | null;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<any>;
  signup: (name: string, email: string, password: string, extra?: { referralCode?: string; deviceId?: string }) => Promise<any>;
  loginWithGoogle: (credential: string, extra?: { referralCode?: string; deviceId?: string }) => Promise<void>;
  logout: () => Promise<void>;
  forgotPassword: (email: string) => Promise<{ message: string; resetToken?: string }>;
  resetPassword: (token: string, password: string) => Promise<void>;
  verify2FA: (email: string, code: string) => Promise<void>;
  resend2FA: (email: string) => Promise<{ message: string; emailSent?: boolean; debugCode?: string }>;
  toggle2FA: (enabled: boolean) => Promise<void>;
  refreshUser: () => Promise<any>;
  /**
   * True once the plan on `user` came from the server in this session (not
   * just the localStorage cache). Destructive plan rules such as auto-deleting
   * completed tasks after N days must wait for this, so a stale cached "free"
   * never deletes a Pro user's completed work.
   */
  planConfirmed: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

// 30s: Render free tier cold starts can take ~30-50s on the first request.
async function apiFetch(path: string, options?: RequestInit, timeoutMs = 30000) {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'include',
      signal: controller.signal,
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      }
    });
  } catch (e: any) {
    clearTimeout(tid);
    if (e?.name === 'AbortError') throw new Error('Request timed out');
    throw e;
  }
  clearTimeout(tid);
  
  // If the response is 401, it means the session/JWT token is invalid
  // We should clear the user data and return an error
  if (res.status === 401) {
    // Try to access the AuthContext to log out the user
    // Since we can't directly access the context here, we'll just throw an error
    // that will be caught by the calling function
    throw new Error('Not authenticated');
  }
  
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || `HTTP error! status: ${res.status}`);
  }
  const data = await res.json().catch(() => ({}));
  return data;
}

// After a successful login, flag What's New exactly once per version per
// user: returning users whose seen-version is older get `whats_new_pending`
// so the router shows /whats-new before the dashboard. First-time logins on
// this browser are marked seen silently (no prompt for brand-new accounts).
function markLoginVersion(userId?: number | string | null) {
  try {
    if (hasSeenVersion(APP_VERSION, userId)) return;
    const legacySeen = localStorage.getItem('whats_new_seen');
    const perUserSeen = userId !== undefined && userId !== null
      ? localStorage.getItem(`whats_new_seen_${userId}`)
      : null;
    if (legacySeen === null && perUserSeen === null) {
      localStorage.setItem('whats_new_seen', APP_VERSION);
      if (userId !== undefined && userId !== null) {
        localStorage.setItem(`whats_new_seen_${userId}`, APP_VERSION);
      }
      return;
    }
    setWhatsNewPending(APP_VERSION, userId);
  } catch {}
}

/**
 * Every consumer compares `user.subscriptionTier === 'pro'`, so the tier is
 * normalized once here (any casing → 'free' | 'premium' | 'pro'). A cached or
 * server value like "Pro" can then never make a paid plan look like Free.
 */
function normalizeAuthUser(u: any): AuthUser | null {
  if (!u || typeof u !== 'object') return null;
  return { ...u, subscriptionTier: normalizePlanTier(u.subscriptionTier) };
}

/** Re-check the plan at most this often when the tab regains focus. */
const FOCUS_REFRESH_MS = 30_000;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUserRaw] = useState<AuthUser | null>(() => {
    try { const c = localStorage.getItem('auth_user_cache'); return c ? normalizeAuthUser(JSON.parse(c)) : null; } catch { return null; }
  });
  const [planConfirmed, setPlanConfirmed] = useState(false);
  // Every setUser call carries a fresh server response (the cache is only read
  // by the initial state above), so a non-null user here confirms the plan.
  const setUser = useCallback((u: any) => {
    const next = u ? normalizeAuthUser(u) : null;
    setUserRaw(next);
    setPlanConfirmed(!!next);
  }, []);
  const [loading, setLoading] = useState(() => {
    try { return !localStorage.getItem('auth_user_cache'); } catch { return true; }
  });

  const lastRefreshRef = useRef(0);
  const refreshUserData = useCallback(async () => {
    lastRefreshRef.current = Date.now();
    try {
      const data = await apiFetch('/api/auth/me', undefined, 8000);
      if (data && typeof data.user === 'object' && data.user !== null) {
        setUser(data.user);
        try { localStorage.setItem('auth_user_cache', JSON.stringify(data.user)); } catch {}
        return data.user;
      } else {
        setUser(null);
        try { localStorage.removeItem('auth_user_cache'); } catch {}
        return null;
      }
    } catch (error: any) {
      if (error?.message === 'Not authenticated' || error?.message === 'Request timed out') {
        if (error?.message === 'Not authenticated') {
          try {
            localStorage.removeItem('auth_user_cache');
            localStorage.removeItem('accentColor');
            localStorage.removeItem('accentHsl');
          } catch {}
          try {
            document.body.style.fontFamily = '';
            const r = document.documentElement.style;
            r.setProperty('--primary', '0 0% 0%');
            r.setProperty('--ring', '0 0% 0%');
          } catch {}
          setUser(null);
        }
        return null;
      }
      console.error('Error fetching user info:', error);
      return null;
    }
  }, []);

  useEffect(() => {
    // Fast path: the boot version gate (main.tsx) already cleared a stale
    // post-update session and stamped the new version. Skip the /me
    // round-trip entirely so the app lands on Login within 1-2s.
    try {
      if (consumeVersionSessionCleared()) {
        setUser(null);
        setLoading(false);
        return;
      }
    } catch {}
    try {
      const stored = localStorage.getItem('app_version');
      if (stored !== APP_VERSION) {
        const hadSession = !!localStorage.getItem('auth_user_cache');
        if (stored !== null && hadSession) {
          try { localStorage.setItem('whats_new_pending', APP_VERSION); } catch {}
          try {
            localStorage.removeItem('auth_user_cache');
            localStorage.removeItem('accentColor');
            localStorage.removeItem('accentHsl');
          } catch {}
          try {
            document.body.style.fontFamily = '';
            const r = document.documentElement.style;
            r.setProperty('--primary', '0 0% 0%');
            r.setProperty('--ring', '0 0% 0%');
          } catch {}
          setUser(null);
          fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
        }
        try { localStorage.setItem('app_version', APP_VERSION); } catch {}
        if (stored !== null && hadSession) {
          setLoading(false);
          return;
        }
      }
    } catch {}
    let cancelled = false;
    // Safety fallback so a slow /api/auth/me never leaves a spinner up.
    // Cache-first initial state already renders instantly when a session exists.
    const t = setTimeout(() => { if (!cancelled) setLoading(false); }, 600);
    refreshUserData().finally(() => { if (!cancelled) setLoading(false); clearTimeout(t); });
    return () => { cancelled = true; clearTimeout(t); };
  }, [refreshUserData]);

  // Keep the plan current without a reload: when the tab regains focus (e.g.
  // after paying in a PayPal tab, or an org/admin grant) re-read /me so
  // Billing, limits and auto-delete retention all reflect the real plan.
  // Other code can also fire 'auth:refresh' after a checkout or plan change.
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === 'hidden') return;
      if (!localStorage.getItem('auth_user_cache')) return;
      if (Date.now() - lastRefreshRef.current < FOCUS_REFRESH_MS) return;
      void refreshUserData();
    };
    const onExplicit = () => { void refreshUserData(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    window.addEventListener('auth:refresh', onExplicit);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      window.removeEventListener('auth:refresh', onExplicit);
    };
  }, [refreshUserData]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (data.requires2FA) return data;
    if (data.user) {
      setUser(data.user);
      try { localStorage.setItem('auth_user_cache', JSON.stringify(data.user)); } catch {}
      try { window.dispatchEvent(new Event('language-refresh')); } catch {}
      markLoginVersion((data.user as any)?.id);
    }
    return data;
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string, extra?: { referralCode?: string; deviceId?: string }) => {
    const data = await apiFetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password, ...(extra || {}) }),
    });
    if (data.requiresVerification) return data;
    if (data.user) {
      setUser(data.user);
      try { localStorage.setItem('auth_user_cache', JSON.stringify(data.user)); } catch {}
      try { window.dispatchEvent(new Event('language-refresh')); } catch {}
      markLoginVersion((data.user as any)?.id);
    }
    return data;
  }, []);

  const loginWithGoogle = useCallback(async (credential: string, extra?: { referralCode?: string; deviceId?: string }) => {
    const data = await apiFetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential, ...(extra || {}) }),
    });
    // When 2FA is enabled, Google sign-in returns {requires2FA} with exactly
    // one emailed code instead of a session — caller shows the code entry step.
    if ((data as any)?.requires2FA) return data;
    setUser(data.user);
    try { localStorage.setItem('auth_user_cache', JSON.stringify(data.user)); } catch {}
    try { window.dispatchEvent(new Event('language-refresh')); } catch {}
    markLoginVersion((data.user as any)?.id);
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      localStorage.removeItem('auth_user_cache');
      localStorage.removeItem('accentColor');
      localStorage.removeItem('accentHsl');
      localStorage.removeItem('font');
      localStorage.removeItem('theme');
    } catch {}
    try {
      document.body.style.fontFamily = '';
      const r = document.documentElement.style;
      r.setProperty('--primary', '0 0% 0%');
      r.setProperty('--ring', '0 0% 0%');
      r.setProperty('--sidebar-primary', '0 0% 0%');
      r.setProperty('--sidebar-ring', '0 0% 0%');
    } catch {}
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch (error) {
      console.error('Error during logout:', error);
    } finally {
      setUser(null);
    }
  }, []);

  const forgotPassword = useCallback(async (email: string) => {
    return apiFetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
  }, []);

  const resetPassword = useCallback(async (token: string, password: string) => {
    await apiFetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, password }),
    });
  }, []);

  const verify2FA = useCallback(async (email: string, code: string) => {
    const data = await apiFetch('/api/auth/two-factor/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, code }),
    });
    setUser(data.user);
    try { localStorage.setItem('auth_user_cache', JSON.stringify(data.user)); } catch {}
    try { window.dispatchEvent(new Event('language-refresh')); } catch {}
    markLoginVersion((data.user as any)?.id);
    return data;
  }, []);

  const toggle2FA = useCallback(async (enabled: boolean) => {
    const data = await apiFetch('/api/auth/two-factor/enable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ enabled }),
    });
    return data;
  }, []);

  const resend2FA = useCallback(async (email: string) => {
    return apiFetch('/api/auth/two-factor/resend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
  }, []);

  // Memoized so the whole tree doesn't re-render on every provider render.
  const value = useMemo<AuthContextType>(() => ({
    user, loading, login, signup, loginWithGoogle, logout, forgotPassword, resetPassword, verify2FA, resend2FA, toggle2FA, refreshUser: refreshUserData, planConfirmed,
  }), [user, loading, planConfirmed, login, signup, loginWithGoogle, logout, forgotPassword, resetPassword, verify2FA, resend2FA, toggle2FA, refreshUserData]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
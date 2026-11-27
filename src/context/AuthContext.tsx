import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { APP_VERSION, hasSeenVersion, setWhatsNewPending } from '@/lib/appVersion';
import { consumeVersionSessionCleared } from '@/lib/versionGate';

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
}

const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

async function apiFetch(path: string, options?: RequestInit, timeoutMs = 8000) {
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

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(() => {
    try { const c = localStorage.getItem('auth_user_cache'); return c ? JSON.parse(c) : null; } catch { return null; }
  });
  const [loading, setLoading] = useState(() => {
    try { return !localStorage.getItem('auth_user_cache'); } catch { return true; }
  });

  const refreshUserData = useCallback(async () => {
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

  return (
    <AuthContext.Provider value={{ user, loading, login, signup, loginWithGoogle, logout, forgotPassword, resetPassword, verify2FA, resend2FA, toggle2FA, refreshUser: refreshUserData }}>
      {children}
    </AuthContext.Provider>
  );
};
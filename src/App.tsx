import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { notifyToast as appToast } from '@/components/shared/confirmDialog';
import { BrowserRouter, Route, Routes, Navigate, useLocation, Link } from "react-router-dom";
import { ShieldOff } from "lucide-react";
import { useFeatureEnabled, type PublicFeatureKey } from "@/hooks/usePublicSettings";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BoardProvider } from "@/context/BoardContext";
import { NotesProvider } from "@/context/NotesContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { LanguageProvider } from "@/context/LanguageContext";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import AnnouncementBanner from "@/components/shared/AnnouncementBanner";
import MascotWatcher from "@/components/mascot/MascotWatcher";
import AppLayout from "@/components/AppLayout";
import ErrorBoundary from "@/components/ErrorBoundary";
import { PageSkeleton, AppShellSkeleton } from "@/components/PageSkeleton";
import { APP_VERSION, needsWhatsNew } from "@/lib/appVersion";
import { Suspense, lazy, useEffect, useState, useRef, type ReactNode } from "react";
import { APP_PAGES, lazyPage, preloadLikelyAppPages, registerExtraPreload } from "@/lib/appPages";
import { hasCompletedTutorialLocally, markTutorialCompleted } from "@/lib/tutorialProgress";

// LoginPage (incl. Google OAuth SDK) is only needed on /login, so it stays
// out of the authenticated initial bundle.
const LoginPage = lazy(() => import("@/pages/LoginPage"));

// Route-level code splitting: each page becomes its own chunk so the
// initial bundle only contains the login shell + layout. The page registry is
// shared with the split-screen picker so pages are only declared once.
// In-app secondary routes use lazyPage so they are warmed with the main pages
// after first paint and then render synchronously (no loading gap) on click.
const AdminDashboard = lazyPage(() => import("@/pages/AdminDashboard"));
const Tutorial = lazy(() => import("@/pages/Tutorial"));
const NotFound = lazy(() => import("@/pages/NotFound"));
const WhatsNew = lazyPage(() => import("@/pages/WhatsNew"));
const VerifyEmail = lazy(() => import("@/pages/VerifyEmail"));
const ComparePlans = lazyPage(() => import("@/pages/ComparePlans"));
const Checkout = lazyPage(() => import("@/pages/Checkout"));
const CheckoutSuccess = lazyPage(() => import("@/pages/CheckoutSuccess"));
const OrgCheckout = lazyPage(() => import("@/pages/OrgCheckout"));
[ComparePlans, Checkout, AdminDashboard, OrgCheckout, CheckoutSuccess, WhatsNew].forEach(page => registerExtraPreload(page.preload));
const ReferralTerms = lazy(() => import("@/pages/ReferralTerms"));
const TermsOfServicePage = lazy(() => import("@/components/legal/TermsOfService"));
const ReferralLanding = lazy(() => import("@/pages/ReferralLanding"));
import { applyFontFamily } from "@/lib/fonts";
import { applyReduceMotion, applyStoredReduceMotion } from "@/lib/reduceMotion";
applyStoredReduceMotion();
import { useBoardContext } from "@/context/BoardContext";
import { toast } from "@/hooks/use-toast";
// Rarely-shown overlays: parsed only when actually opened.
const WhatsNewModal = lazy(() => import("@/components/WhatsNewModal"));
const EnergyPopup = lazy(() => import("@/components/EnergyPopup"));
const DeepFocusMode = lazy(() => import("@/components/DeepFocusMode"));
import { useDeepFocus } from "@/hooks/useDeepFocus";
import { applyAccentHsl, normalizeAccent } from "@/lib/accent";
import {
  buildActiveAlerts,
  deviceNotify,
  markAlertSent,
  wasAlertSent,
  normalAlertsEnabled,
  setNormalAlertsEnabled,
  smartAlertsEnabled,
  setSmartAlertsEnabled,
  NORMAL_ALERTS_CHANGED_EVENT,
  SMART_ALERTS_CHANGED_EVENT,
  NOTIFICATIONS_REFRESH_EVENT,
} from "@/lib/notifications";

// Routes that an admin can switch off in Admin > Settings > Features.
const ROUTE_FEATURES: Record<string, { feature: PublicFeatureKey; label: string }> = {
  '/ai-chat': { feature: 'ai', label: 'AI Assistant' },
  '/templates': { feature: 'templates', label: 'Templates' },
};

/** Friendly placeholder shown when a route's feature is disabled by an administrator. */
const FeatureGate = ({ path, children }: { path: string; children: ReactNode }) => {
  const isFeatureEnabled = useFeatureEnabled();
  const { user } = useAuth();
  const gate = ROUTE_FEATURES[path];
  if (!gate || isFeatureEnabled(gate.feature)) return <>{children}</>;
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6 animate-in fade-in duration-300">
      <div className="w-full max-w-md rounded-2xl border border-border/60 bg-card p-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
          <ShieldOff className="h-6 w-6 text-muted-foreground" />
        </div>
        <h1 className="truncate text-lg font-semibold">{gate.label} is unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This feature has been disabled by your administrator. Please check back later or contact support if you need it.
        </p>
        <div className="mt-6 flex items-center justify-center gap-2">
          <Link to="/" className="rounded-lg border border-border/60 px-4 py-2 text-sm font-medium transition-colors hover:bg-muted">Back to dashboard</Link>
          {(user as any)?.isAdmin && (
            <Link to="/admin" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90">Admin settings</Link>
          )}
        </div>
      </div>
    </div>
  );
};

const AppearanceSync = () => {
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 4000);
    (async () => {
      try {
        const res = await fetch("/api/settings", { credentials: "include", signal: ctrl.signal });
        clearTimeout(tid);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const { hex, hsl } = normalizeAccent(data.accentColor, data.accentHsl);
        applyAccentHsl(hsl);
        localStorage.setItem("accentColor", hex);
        localStorage.setItem("accentHsl", hsl);
        if (data.fontFamily) {
          applyFontFamily(data.fontFamily);
        }
        // Notification preferences live on the account, but the notifier runs
        // from localStorage. Mirror them so alerts follow the user across
        // devices (and so disabling them elsewhere actually takes effect).
        if (typeof data.normalAlerts === 'boolean') {
          setNormalAlertsEnabled(data.normalAlerts);
        }
        if (typeof data.smartAlerts === 'boolean') {
          setSmartAlertsEnabled(data.smartAlerts);
        }
        if (typeof data.emailNotifs === 'boolean') {
          try { localStorage.setItem('emailNotifs', String(data.emailNotifs)); } catch {}
        }
        if (typeof data.weeklyAiSummary === 'boolean') {
          try { localStorage.setItem('weeklyAiSummary', String(data.weeklyAiSummary)); } catch {}
        }
        if (typeof data.reduceMotion === 'boolean') {
          applyReduceMotion(data.reduceMotion);
        }
      } catch {
        clearTimeout(tid);
      }
    })();
    return () => { cancelled = true; ctrl.abort(); clearTimeout(tid); };
  }, [user]);

  return null;
};

const Notifier = () => {
  const { board } = useBoardContext();
  const { user } = useAuth();
  const isPaid = user?.subscriptionTier === 'pro' || user?.subscriptionTier === 'premium';
  const tasksRef = useRef(board.tasks);
  useEffect(() => { tasksRef.current = board.tasks; }, [board.tasks]);
  useEffect(() => {
    if (!user) return;
    let syncingPanel = false;
    const check = () => {
      const normalEnabled = normalAlertsEnabled();
      const smartEnabled = isPaid && smartAlertsEnabled();
      if (!normalEnabled && !smartEnabled) return;
      const tasks = tasksRef.current;
      if (!tasks.length) return;
      const hidden = typeof document !== 'undefined' && document.hidden;
      const activeAlerts = buildActiveAlerts(tasks, { normalEnabled, smartEnabled });
      if (!activeAlerts.length) return;

      // Persist active Normal + Smart AI alerts into the Notification Panel once per key/day.
      const toPersist = activeAlerts.filter(a => !wasAlertSent(`panel_${a.key}`)).slice(0, 8);
      if (toPersist.length > 0 && !syncingPanel) {
        syncingPanel = true;
        fetch('/api/notifications/sync-alerts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            alerts: toPersist.map(a => ({
              key: a.key,
              kind: a.kind,
              title: a.title,
              message: a.body,
              taskId: a.taskId,
              itemKind: a.itemKind,
            })),
          }),
        })
          .then(async res => {
            if (!res.ok) return;
            toPersist.forEach(a => markAlertSent(`panel_${a.key}`));
            const data = await res.json().catch(() => null);
            if (data?.inserted > 0) {
              window.dispatchEvent(new CustomEvent(NOTIFICATIONS_REFRESH_EVENT));
            }
          })
          .catch(() => {})
          .finally(() => { syncingPanel = false; });
      }

      const queued = activeAlerts.filter(a => !wasAlertSent(a.key));
      if (!queued.length) return;
      if (!hidden) {
        queued.slice(0, 4).forEach(a => {
          toast({ title: a.toastTitle, description: a.toastBody });
          markAlertSent(a.key);
        });
        return;
      }
      const body = queued.length === 1
        ? queued[0].body
        : `${queued.slice(0, 3).map(a => a.body).join(' · ')}${queued.length > 3 ? ` · +${queued.length - 3} more` : ''}`;
      const title = queued.length === 1 ? queued[0].title : `${queued.length} Planora Alerts`;
      const tag = queued.length === 1 ? queued[0].key : 'planora-alerts-batch';
      if (deviceNotify(title, body, tag)) {
        queued.forEach(a => markAlertSent(a.key));
      }
    };
    check();
    const timer = setInterval(check, 60000);
    const onVisibility = () => { if (!document.hidden) check(); };
    const onSmartChange = () => { if (isPaid && smartAlertsEnabled()) check(); };
    const onNormalChange = () => { if (normalAlertsEnabled()) check(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener(SMART_ALERTS_CHANGED_EVENT, onSmartChange);
    window.addEventListener(NORMAL_ALERTS_CHANGED_EVENT, onNormalChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener(SMART_ALERTS_CHANGED_EVENT, onSmartChange);
      window.removeEventListener(NORMAL_ALERTS_CHANGED_EVENT, onNormalChange);
    };
  }, [user, isPaid, board.tasks.length]);
  return null;
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Long cache windows so revisiting a page is instant (stale-while-
      // revalidate: paint from cache, refresh in background). Pages that need
      // fresher data set their own staleTime per query.
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
    mutations: {
      retry: 0,
    },
  },
});

function PublicLogin() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const resetToken = new URLSearchParams(location.search).get('token') || undefined;
  if (loading) return <AuthLoader />;
  if (user && !resetToken) {
    // New app version: show What's New once per version before the dashboard.
    if (needsWhatsNew(APP_VERSION, (user as any)?.id)) return <Navigate to="/whats-new" replace />;
    return <Navigate to="/" replace />;
  }
  return (
    <Suspense fallback={<AuthLoader />}>
      <ErrorBoundary>
        <LoginPage initialToken={resetToken} />
      </ErrorBoundary>
    </Suspense>
  );
}

function ProtectedRoutes() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const { isOpen: isDeepFocusOpen, task: deepFocusTask } = useDeepFocus();
  const isFeatureEnabled = useFeatureEnabled();
  const [maintenance, setMaintenance] = useState<{ maintenance_mode: boolean; message: string | null }>({ maintenance_mode: false, message: null });
  // Settings > Appearance can replay the tutorial without a page reload.
  const [tutorialRequested, setTutorialRequested] = useState(false);
  const [tutorialStatus, setTutorialStatus] = useState<'loading' | 'new' | 'done'>('loading');
  useEffect(() => {
    const onOpenTutorial = () => setTutorialRequested(true);
    window.addEventListener('tutorial:open', onOpenTutorial);
    return () => window.removeEventListener('tutorial:open', onOpenTutorial);
  }, []);
  useEffect(() => {
    if (!user) {
      setTutorialStatus('loading');
      return;
    }
    const userId = user.id;
    if (hasCompletedTutorialLocally(userId)) {
      setTutorialStatus('done');
      markTutorialCompleted(userId);
      return;
    }
    let cancelled = false;
    setTutorialStatus('loading');
    fetch('/api/settings', { credentials: 'include' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Settings unavailable')))
      .then(settings => {
        if (cancelled) return;
        if (settings.tutorialCompleted === true) {
          markTutorialCompleted(userId);
          setTutorialStatus('done');
        } else {
          setTutorialStatus('new');
        }
      })
      .catch(() => { if (!cancelled) setTutorialStatus('new'); });
    return () => { cancelled = true; };
  }, [user?.id]);
  // Preload the most likely next pages on idle so common navigation feels
  // instant — without downloading the whole app (antd/recharts/AI) on boot,
  // which saturated the network and made everything feel slow to load.
  useEffect(() => {
    try {
      const conn = (navigator as any)?.connection;
      // Respect data-saver / very slow connections: skip preloading entirely.
      if (conn && (conn.saveData || /2g/.test(String(conn.effectiveType || '')))) return;
    } catch {}
    // Start warming every page chunk as soon as the current page has painted
    // (window load + one idle slot inside preloadLikelyAppPages), so any
    // later click renders from memory with no loading gap.
    let cancelPreload: (() => void) | undefined;
    let t: ReturnType<typeof setTimeout> | undefined;
    const begin = () => { t = setTimeout(() => { cancelPreload = preloadLikelyAppPages(); }, 120); };
    if (document.readyState === 'complete') begin();
    else window.addEventListener('load', begin, { once: true });
    return () => { window.removeEventListener('load', begin); if (t) clearTimeout(t); cancelPreload?.(); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 4000);
    (async () => {
      try {
        const res = await fetch("/api/status", { signal: ctrl.signal });
        clearTimeout(tid);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setMaintenance(data);
      } catch {
        clearTimeout(tid);
      }
    })();
    return () => { cancelled = true; ctrl.abort(); clearTimeout(tid); };
  }, []);

  if (loading) {
    // Show the app layout straight away (sidebar + content placeholders)
    // instead of a blank screen while the session resolves from cache.
    return <AppShellSkeleton />;
  }

  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;

  if ((user as any).emailVerified === false) {
    return (
      <div className="min-h-dvh bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-card border border-border rounded-2xl p-8 shadow-sm text-center">
          <h1 className="text-lg font-bold text-foreground mb-2">Verify your email</h1>
          <p className="text-sm text-muted-foreground mb-6">We sent a verification link to <span className="font-medium text-foreground">{user.email}</span>. Please check your inbox and click the link to activate your account. The link expires in 24 hours.</p>
          <button
            onClick={async () => {
              await fetch('/api/auth/resend-verification', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email }) });
              appToast('Verification email resent if your address is registered.');
            }}
            className="w-full py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-medium mb-3"
          >
            Resend verification email
          </button>
          <button onClick={() => { localStorage.removeItem('auth_user_cache'); window.location.href = '/'; }} className="text-xs text-muted-foreground underline">Sign out</button>
        </div>
      </div>
    );
  }

  if (maintenance.maintenance_mode && !user.isAdmin) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center gap-4 bg-background px-6 text-center">
        <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        <h1 className="text-2xl font-semibold">Under Maintenance</h1>
        <p className="text-muted-foreground max-w-md">{maintenance.message || "We are currently performing scheduled maintenance. Please check back shortly."}</p>
      </div>
    );
  }

  // After login on a new version, show What's New once per version per user
  // before the dashboard (email wall + maintenance keep precedence above).
  if (needsWhatsNew(APP_VERSION, (user as any)?.id) && location.pathname !== '/whats-new') {
    return <Navigate to="/whats-new" replace />;
  }

  // Check if tutorial should be shown
  const shouldShowTutorial = !!user && (tutorialRequested || tutorialStatus === 'new');

  return (
    <BoardProvider>
      <NotesProvider>
            <Notifier />
            <AnnouncementBanner />
            <MascotWatcher userId={(user as any)?.id ?? null} />
            <AppearanceSync />
            <Suspense fallback={null}><EnergyPopup /></Suspense>
            <Suspense fallback={null}><WhatsNewModal /></Suspense>
            {shouldShowTutorial && <Suspense fallback={null}><Tutorial onClose={() => { setTutorialRequested(false); setTutorialStatus('done'); }} /></Suspense>}
            {isDeepFocusOpen && isFeatureEnabled('deepFocus') && <Suspense fallback={null}><DeepFocusMode task={deepFocusTask} /></Suspense>}
            <Routes>
              <Route element={<AppLayout />}>
                {APP_PAGES.map(page => {
                  const Page = page.component;
                  if (page.adminOnly && !(user as any)?.isAdmin) {
                    return <Route key={page.path} path={page.path} element={<Navigate to="/" replace />} />;
                  }
                  return (
                    <Route
                      key={page.path}
                      path={page.path}
                      element={
                        <ErrorBoundary resetKey={location.pathname}>
                          <FeatureGate path={page.path}>
                            <Page />
                          </FeatureGate>
                        </ErrorBoundary>
                      }
                    />
                  );
                })}
                <Route path="/whats-new" element={<ErrorBoundary resetKey={location.pathname}><WhatsNew /></ErrorBoundary>} />
                <Route path="/admin" element={<ErrorBoundary resetKey={location.pathname}><AdminDashboard /></ErrorBoundary>} />
                <Route path="/pricing/compare" element={<ErrorBoundary resetKey={location.pathname}><ComparePlans /></ErrorBoundary>} />
                <Route path="/checkout" element={<ErrorBoundary resetKey={location.pathname}><Checkout /></ErrorBoundary>} />
                <Route path="/checkout/success" element={<ErrorBoundary resetKey={location.pathname}><CheckoutSuccess /></ErrorBoundary>} />
                <Route path="/checkout/organization" element={<ErrorBoundary resetKey={location.pathname}><OrgCheckout /></ErrorBoundary>} />
              </Route>
              <Route path="*" element={<ErrorBoundary resetKey={location.pathname}><Suspense fallback={<PageLoader />}><NotFound /></Suspense></ErrorBoundary>} />
            </Routes>
      </NotesProvider>
    </BoardProvider>
  );
}

const AuthLoader = () => (
  <div className="min-h-screen bg-background flex items-center justify-center p-4" aria-hidden="true">
    <div className="w-full max-w-md space-y-6">
      <div className="flex flex-col items-center gap-3">
        <div className="w-12 h-12 rounded-xl bg-muted animate-pulse" />
        <div className="h-6 w-32 rounded bg-muted animate-pulse" />
        <div className="h-4 w-24 rounded bg-muted animate-pulse" />
      </div>
      <div className="bg-card border border-border rounded-2xl p-8 shadow-sm space-y-4">
        <div className="h-10 w-full rounded-lg bg-muted animate-pulse" />
        <div className="h-10 w-full rounded-lg bg-muted animate-pulse" />
        <div className="h-10 w-full rounded-lg bg-muted animate-pulse" />
      </div>
    </div>
  </div>
);

// Only used for routes outside the app layout (e.g. 404). Pages inside the
// layout keep the previous page visible during navigation instead.
const PageLoader = () => <PageSkeleton />;

const App = () => (
  <ThemeProvider>
    <LanguageProvider>
      <AuthProvider>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
              <Routes>
                <Route path="/verify-email" element={<ErrorBoundary variant="app"><Suspense fallback={<AuthLoader />}><VerifyEmail /></Suspense></ErrorBoundary>} />
                <Route path="/referral-terms" element={<ErrorBoundary variant="app"><Suspense fallback={<AuthLoader />}><ReferralTerms /></Suspense></ErrorBoundary>} />
                <Route path="/terms" element={<ErrorBoundary variant="app"><Suspense fallback={<AuthLoader />}><TermsOfServicePage /></Suspense></ErrorBoundary>} />
                <Route path="/r/:code" element={<ErrorBoundary variant="app"><Suspense fallback={<AuthLoader />}><ReferralLanding /></Suspense></ErrorBoundary>} />
                <Route path="/login" element={<PublicLogin />} />
                <Route path="/reset-password" element={<PublicLogin />} />
                <Route path="/*" element={<ProtectedRoutes />} />
              </Routes>
            </BrowserRouter>
          </TooltipProvider>
        </QueryClientProvider>
      </AuthProvider>
    </LanguageProvider>
  </ThemeProvider>
);

export default App;

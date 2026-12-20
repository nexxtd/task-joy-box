import React, { Suspense, useEffect } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import AppSidebar from './AppSidebar';
import MobileNav from './MobileNav';
import SplitView from './SplitView';
import GlobalSearchModal from './GlobalSearchModal';
import { loadShortcuts, matchesAnyShortcut, runShortcutAction, isShortcutCapturing } from '@/lib/shortcuts';
import { trackPageVisit } from '@/lib/usage';

const pathToPage = (pathname: string): string => {
  if (pathname === '/' || pathname === '') return 'dashboard';
  if (pathname.startsWith('/projects')) return 'projects';
  if (pathname.startsWith('/tasks')) return 'tasks';
  if (pathname.startsWith('/calendar')) return 'calendar';
  if (pathname.startsWith('/insights')) return 'insights';
  if (pathname.startsWith('/ai-chat')) return 'ai-assistant';
  if (pathname.startsWith('/notes')) return 'notes';
  if (pathname.startsWith('/documents')) return 'documents';
  if (pathname.startsWith('/support')) return 'support';
  if (pathname.startsWith('/settings')) return 'settings';
  if (pathname.startsWith('/collaboration')) return 'collaboration';
  if (pathname.startsWith('/pricing')) return 'pricing';
  if (pathname.startsWith('/admin')) return 'admin';
  return 'other';
};

const AppLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [splitHost, setSplitHost] = React.useState<HTMLDivElement | null>(null);
  // Per-page visit baseline (button presses are tracked separately per feature).
  useEffect(() => {
    try { trackPageVisit(pathToPage(location.pathname)); } catch {}
  }, [location.pathname]);
  // Global keyboard shortcuts (Settings > Shortcuts). Rebound combos apply app-wide.
  // Capture phase + stopPropagation so browser-reserved Alt combos are claimed
  // before the browser (or a child handler) swallows them — this is what made
  // shortcuts flaky on the first press.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // While Settings is capturing a new combo, never fire shortcuts.
      if (isShortcutCapturing()) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        // Allow shortcuts with modifiers even inside fields (e.g. Alt+T),
        // but never hijack plain typing.
        const hasMod = (e as KeyboardEvent).ctrlKey || (e as KeyboardEvent).metaKey || (e as KeyboardEvent).altKey;
        if (!hasMod) return;
      }
      try {
        const inGlobalSearch = Boolean(target?.closest('[aria-label="Global Search"]'));
        const list = loadShortcuts();
        const hit = matchesAnyShortcut(e, list);
        if (hit && (!inGlobalSearch || hit.action.id === 'global-search')) {
          e.preventDefault();
          e.stopPropagation();
          runShortcutAction(hit.action, (p: string) => navigate(p), hit.shortcut);
          return;
        }
        // Standard Cmd+K fallback on macOS alongside Ctrl+K default shortcut
        if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          e.stopPropagation();
          window.dispatchEvent(new CustomEvent('shortcut:global-search'));
        }
      } catch {}
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [navigate]);
  return (
    <div className="app-shell h-dvh w-full min-w-0 flex bg-background overflow-hidden">
      <div className="app-sidebar hidden md:block shrink-0">
        <AppSidebar splitControlRef={setSplitHost} />
      </div>
      {/* Both phone bars participate in layout, including the device safe areas. */}
      <MobileNav />
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        <SplitView splitHost={splitHost}>
          {/* Persistent boundary: with router transitions the previous page stays
              visible until the next page is ready, so there is no loading flash. */}
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </SplitView>
      </main>
      <GlobalSearchModal />
    </div>
  );
};

export default AppLayout;

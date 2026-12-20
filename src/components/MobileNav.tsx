import React, { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, FolderKanban, CheckSquare, CalendarDays,
  BarChart3, StickyNote, FileText, Users, CreditCard, Settings,
  X, Search, Sparkles, Wand2, LifeBuoy, ShieldCheck, Sun, Moon, LogOut, MoreHorizontal, Building2, Smile
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import { useTheme } from '@/context/ThemeContext';
import NotificationBell from '@/components/NotificationBell';
import { useFeatureEnabled } from '@/hooks/usePublicSettings';
import { preloadAppPage } from '@/lib/appPages';
import { usePetEnabled } from '@/components/mascot/useXp';

const MobileNav: React.FC = () => {
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { T, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const isFeatureEnabled = useFeatureEnabled();

  const isPremium = user?.subscriptionTier === 'pro' || user?.subscriptionTier === 'premium';
  const [managedOrgs, setManagedOrgs] = useState<Array<{ id: number; name: string; type: string; role: string }>>([]);

  const fetchManagedOrgs = useCallback(async () => {
    if (!user?.id) {
      setManagedOrgs([]);
      return;
    }
    try {
      const res = await fetch('/api/organizations', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setManagedOrgs(Array.isArray(data?.organizations) ? data.organizations : []);
      }
    } catch {}
  }, [user?.id]);

  useEffect(() => {
    fetchManagedOrgs();
    const handler = () => { fetchManagedOrgs(); };
    window.addEventListener('orgs-refresh', handler);
    return () => window.removeEventListener('orgs-refresh', handler);
  }, [fetchManagedOrgs]);

  // 4 primary tabs + More — fits 375px without crowding.
  const primaryTabs = [
    { icon: LayoutDashboard, label: T.nav_dashboard, path: '/' },
    { icon: FolderKanban, label: T.nav_projects, path: '/projects' },
    { icon: CalendarDays, label: T.nav_calendar, path: '/calendar' },
    { icon: CheckSquare, label: T.nav_tasks, path: '/tasks' },
  ];

  const petEnabled = usePetEnabled();
  const moreItems = [
    { icon: StickyNote, label: T.nav_notes, path: '/notes' },
    { icon: FileText, label: t('Documents'), path: '/documents' },
    { icon: Users, label: T.nav_collaboration, path: '/collaboration' },
    { icon: BarChart3, label: T.nav_insights, path: '/insights' },
    ...(isFeatureEnabled('ai') ? [{ icon: Wand2, label: t('AI Assistant'), path: '/ai-chat' }] : []),
    { icon: LifeBuoy, label: t('Support'), path: '/support' },
    ...(user?.isAdmin ? [{ icon: ShieldCheck, label: t('Admin Panel'), path: '/admin' }] : []),
    { icon: CreditCard, label: T.nav_pricing, path: '/pricing' },
    ...(user?.isAdmin && petEnabled ? [{ icon: Smile, label: t('Pet'), path: '/mascot' }] : []),
    { icon: Settings, label: T.nav_settings, path: '/settings' },
  ];

  // Navigation commits inside a router transition; show the tapped tab as
  // active immediately so the tap always has instant feedback.
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  useEffect(() => { setPendingPath(null); }, [location.pathname, location.search]);
  const currentPath = pendingPath ?? location.pathname;
  const isActive = (path: string) => {
    if (path === '/') return currentPath === '/';
    return currentPath.startsWith(path);
  };

  const moreActive = moreItems.some(i => isActive(i.path)) || (managedOrgs.length > 0 && currentPath.startsWith('/organizations'));

  const go = (path: string) => {
    preloadAppPage(path);
    setPendingPath(path.split('?')[0]);
    navigate(path);
    setMoreOpen(false);
  };

  const initials = user?.name
    ? user.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
    : '?';

  return (
    <>
      {/* Mobile top bar — owns the status-area space so page headers never
          slide under a floating button. Desktop keeps its sidebar. */}
      <div
        className="mobile-topbar md:hidden flex items-center gap-1 border-b border-border bg-card px-4 h-14 shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="w-7 h-7 rounded-lg bg-primary flex items-center justify-center flex-shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-primary-foreground" />
          </div>
          <span className="font-bold text-foreground text-[15px] truncate">MyPlanner</span>
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('shortcut:global-search'))}
          aria-label={t('Search')}
          className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
        >
          <Search className="size-[18px]" />
        </button>
        <NotificationBell />
        <button
          onClick={() => setMoreOpen(true)}
          aria-label="Open account menu"
          className="size-11 rounded-full bg-primary flex items-center justify-center shrink-0 overflow-hidden border-[3px] border-card"
        >
          {user?.avatarUrl ? (
            <img src={user.avatarUrl} alt={user.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
          ) : (
            <span className="text-[11px] font-bold text-primary-foreground">{initials}</span>
          )}
        </button>
      </div>

      {/* Bottom tab bar — thumb-reachable, 44px+ targets, safe-area aware */}
      <nav
        className="mobile-tabs md:hidden order-last shrink-0 border-t border-border bg-card"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        aria-label="Primary"
      >
        <div className="grid grid-cols-5 h-[60px]">
          {primaryTabs.map(item => {
            const active = isActive(item.path);
            return (
              <button
                key={item.path}
                onClick={() => go(item.path)}
                onTouchStart={() => preloadAppPage(item.path)}
                aria-current={active ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[56px] transition-colors ${
                  active ? 'text-primary' : 'text-muted-foreground'
                }`}
              >
                <item.icon className="w-5 h-5" />
                <span className="text-[10px] leading-none truncate max-w-full px-1 font-medium">
                  {item.label}
                </span>
                <div className={`w-1 h-1 rounded-full mt-0.5 ${active ? 'bg-primary' : 'bg-transparent'}`} aria-hidden="true" />
              </button>
            );
          })}
          <button
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-label="More navigation options"
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[56px] transition-colors ${
              moreActive ? 'text-primary' : 'text-muted-foreground'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span className="text-[10px] leading-none font-medium">
              {t('More')}
            </span>
            <div className={`w-1 h-1 rounded-full mt-0.5 ${moreActive ? 'bg-primary' : 'bg-transparent'}`} aria-hidden="true" />
          </button>
        </div>
      </nav>

      {/* More sheet — bottom sheet, not a full sidebar, so context is kept */}
      {moreOpen && (
        <div className="mobile-more md:hidden fixed inset-0 z-50 flex items-end justify-center">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMoreOpen(false)} />
          <div role="dialog" aria-modal="true" aria-label={t('More')} className="relative w-full max-w-md bg-card rounded-t-2xl border-t border-x border-border shadow-2xl animate-slide-up max-h-[90dvh] flex flex-col pb-[var(--sab)]">
            <div className="pt-2 pb-1 flex justify-center flex-shrink-0" aria-hidden="true">
              <div className="w-10 h-1 rounded-full bg-border" />
            </div>
            <div className="px-4 py-3 border-b border-border flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center flex-shrink-0">
                  <Sparkles className="w-4 h-4 text-primary-foreground" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-foreground text-sm truncate">{user?.name}</p>
                  <p className="text-[11px] text-muted-foreground truncate">{user?.email}</p>
                </div>
              </div>
              <button
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="p-2.5 min-w-[44px] min-h-[44px] rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto">
              {moreItems.map(item => {
                const active = isActive(item.path);
                return (
                  <button
                    key={item.path}
                    onClick={() => go(item.path)}
                    className={`w-full flex items-center gap-3 px-3 py-3 min-h-[48px] text-sm font-medium rounded-xl transition-colors ${
                      active
                        ? 'bg-primary/10 text-primary'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                    }`}
                  >
                    <item.icon className="w-5 h-5 flex-shrink-0" />
                    <span className="truncate flex-1 text-left">{item.label}</span>
                    {active && <div className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
                  </button>
                );
              })}

              {managedOrgs.length > 0 && (
                <div className="pt-3 mt-2 border-t border-border/60 space-y-0.5">
                  <div className="px-3 pb-1 text-xs font-medium text-muted-foreground">
                    {t('Organizations')}
                  </div>
                  {managedOrgs.map(org => {
                    const searchOrgId = new URLSearchParams(location.search).get('id');
                    const active = location.pathname.startsWith('/organizations') && (
                      searchOrgId === String(org.id) || (!searchOrgId && managedOrgs[0]?.id === org.id)
                    );
                    return (
                      <button
                        key={org.id}
                        onClick={() => go(`/organizations?id=${org.id}`)}
                        className={`w-full flex items-center gap-3 px-3 py-3 min-h-[48px] text-sm font-medium rounded-xl transition-colors ${
                          active
                            ? 'bg-primary/10 text-primary'
                            : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                        }`}
                      >
                        <Building2 className="w-5 h-5 flex-shrink-0" />
                        <span className="truncate">{org.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </nav>

            <div className="px-3 py-3 border-t border-border space-y-0.5 flex-shrink-0">
              <button
                onClick={() => (isPremium ? toggleTheme() : go('/pricing'))}
                className="w-full flex items-center gap-3 px-3 py-3 min-h-[48px] text-sm rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                {theme === 'dark' ? <Sun className="w-5 h-5 flex-shrink-0" /> : <Moon className="w-5 h-5 flex-shrink-0" />}
                <span className="flex-1 text-left">{theme === 'dark' ? T.nav_light_mode : T.nav_dark_mode}</span>
                {!isPremium && <Sparkles className="w-4 h-4 text-primary flex-shrink-0" />}
              </button>
              <button
                onClick={() => { setMoreOpen(false); logout(); }}
                className="w-full flex items-center gap-3 px-3 py-3 min-h-[48px] text-sm rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/5 transition-colors"
              >
                <LogOut className="w-5 h-5 flex-shrink-0" />
                <span className="flex-1 text-left">{T.sign_out}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default MobileNav;

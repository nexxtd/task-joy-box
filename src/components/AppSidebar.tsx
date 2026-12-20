import React, { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, FolderKanban, CheckSquare, CalendarDays,
  BarChart3, StickyNote, FileText, Users, CreditCard, Settings,
  ChevronLeft, ChevronRight, Sparkles, Sun, Moon, LogOut, Wand2, LifeBuoy, ShieldCheck, Building2, Search, Smile
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { useLanguage } from '@/context/LanguageContext';
import NotificationBell from '@/components/NotificationBell';
import { preloadAppPage } from '@/lib/appPages';
import { useResizablePanelWidth } from '@/hooks/useResizablePanelWidth';
import { useFeatureEnabled } from '@/hooks/usePublicSettings';
import { usePetEnabled } from '@/components/mascot/useXp';

const AppSidebar: React.FC<{ splitControlRef: React.Ref<HTMLDivElement> }> = ({ splitControlRef }) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem('app_sidebar_collapsed') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('app_sidebar_collapsed', collapsed ? '1' : '0'); } catch {}
  }, [collapsed]);
  const location = useLocation();
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { user, logout } = useAuth();
  const { T, t } = useLanguage();
  const isFeatureEnabled = useFeatureEnabled();
  const sidebarResize = useResizablePanelWidth({
    storageKey: `app_sidebar_width_${user?.id ?? 'guest'}`,
    defaultWidth: 220,
    minWidth: 168,
    maxWidth: 340,
    side: 'left',
  });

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

  const petEnabled = usePetEnabled();
  const navItems = [
    { icon: LayoutDashboard, label: T.nav_dashboard, path: '/' },
    { icon: FolderKanban, label: T.nav_projects, path: '/projects' },
    { icon: CalendarDays, label: T.nav_calendar, path: '/calendar' },
    { icon: CheckSquare, label: T.nav_tasks, path: '/tasks' },
    { icon: StickyNote, label: T.nav_notes, path: '/notes' },
    { icon: FileText, label: t('Documents'), path: '/documents' },
    { icon: Users, label: T.nav_collaboration, path: '/collaboration' },
    { icon: BarChart3, label: T.nav_insights, path: '/insights' },
    ...(isFeatureEnabled('ai') ? [{ icon: Wand2, label: t('AI Assistant'), path: '/ai-chat' }] : []),
    { icon: LifeBuoy, label: t('Support'), path: '/support' },
    ...(user?.isAdmin ? [{ icon: ShieldCheck, label: t('Admin Panel'), path: '/admin' }] : []),
  ];

  const bottomItems = [
    { icon: CreditCard, label: T.nav_pricing, path: '/pricing' },
    ...(user?.isAdmin && petEnabled ? [{ icon: Smile, label: t('Pet'), path: '/mascot' }] : []),
    { icon: Settings, label: T.nav_settings, path: '/settings' },
  ];

  // The router commits navigation inside a transition, so location only
  // changes once the next page can render. Highlight the clicked item right
  // away so the click always gets instant feedback.
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  useEffect(() => { setPendingPath(null); }, [location.pathname, location.search]);
  const go = (path: string) => {
    preloadAppPage(path);
    setPendingPath(path);
    navigate(path);
  };
  const currentPath = pendingPath ?? location.pathname;
  const isActive = (path: string) => {
    if (path === '/') return currentPath === '/';
    return currentPath.startsWith(path);
  };

  const initials = user?.name
    ? user.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
    : '?';

  return (
    <div
      style={{ width: collapsed ? 68 : sidebarResize.width }}
      className={`relative h-dvh bg-card border-r border-border flex flex-col flex-shrink-0 overflow-hidden ${
        sidebarResize.isResizing ? 'transition-none select-none' : 'transition-[width] duration-200 ease-out'
      }`}
    >
      {/* Logo */}
      <div className={`workspace-bar ${collapsed ? 'justify-center' : 'px-4 justify-between'} flex items-center gap-2 min-w-0`}>
        <div className={collapsed ? 'hidden' : 'flex items-center gap-2.5 overflow-hidden min-w-0'}>
          <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center flex-shrink-0">
            <Sparkles className="w-4 h-4 text-primary-foreground" />
          </div>
          {!collapsed && (
            <span className="font-bold text-foreground text-base whitespace-nowrap truncate min-w-0 animate-fade-in">
              MyPlanner
            </span>
          )}
        </div>
        <button
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="grid size-8 place-items-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0"
          data-testid="button-collapse-sidebar"
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      {/* Main nav */}
      <nav className="flex-1 px-2 py-3 space-y-0.5 overflow-y-auto">
        {navItems.map(item => {
          const active = isActive(item.path);
          return (
            <button
              key={item.path}
              onClick={() => go(item.path)}
              onPointerDown={() => preloadAppPage(item.path)}
              onMouseEnter={() => preloadAppPage(item.path)}
              onFocus={() => preloadAppPage(item.path)}
              title={collapsed ? item.label : undefined}
              data-testid={`nav-${item.path === '/' ? 'dashboard' : item.path.slice(1)}`}
              className={`w-full min-w-0 overflow-hidden flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg transition-colors duration-150 group font-medium ${
                active
                  ? 'bg-primary/10 text-primary border border-primary/20'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent'
              }`}
            >
              <item.icon className={`w-4 h-4 flex-shrink-0 `} />
              {!collapsed && <span className="truncate whitespace-nowrap text-left flex-1 min-w-0">{item.label}</span>}
              {active && !collapsed && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />}
            </button>
          );
        })}

        {managedOrgs.length > 0 && (
          <div className="pt-3 mt-3 border-t border-border/60 space-y-0.5">
            {!collapsed && (
              <div className="px-3 pb-1 text-xs font-medium text-muted-foreground truncate whitespace-nowrap">
                {t('Organizations')}
              </div>
            )}
            {managedOrgs.map(org => {
              const targetPath = `/organizations?id=${org.id}`;
              const searchOrgId = new URLSearchParams(location.search).get('id');
              const active = location.pathname.startsWith('/organizations') && (
                searchOrgId === String(org.id) || (!searchOrgId && managedOrgs[0]?.id === org.id)
              );
              return (
                <button
                  key={org.id}
                  onClick={() => go(targetPath)}
                  onPointerDown={() => preloadAppPage('/organizations')}
                  title={collapsed ? org.name : undefined}
                  data-testid={`nav-org-${org.id}`}
                  className={`w-full min-w-0 overflow-hidden flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-colors duration-150 group font-medium ${
                    active
                      ? 'bg-primary/10 text-primary border border-primary/20'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent'
                  }`}
                >
                  <Building2 className={`w-4 h-4 flex-shrink-0 `} />
                  {!collapsed && <span className="truncate whitespace-nowrap flex-1 min-w-0 text-left">{org.name}</span>}
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {/* Bottom */}
      <div className="px-2 py-3 border-t border-border space-y-0.5 min-w-0">
        <div className={`flex items-center gap-1 mb-1 ${collapsed ? 'flex-col' : ''}`}>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('shortcut:global-search'))}
            title={t('Global Search (Ctrl+K)')}
            className={`w-full min-w-0 overflow-hidden flex items-center ${collapsed ? 'justify-center px-2' : 'justify-between px-3'} py-2 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors gap-2`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Search className="w-4 h-4 flex-shrink-0 text-primary" />
              {!collapsed && <span className="truncate whitespace-nowrap">{t('Search')}</span>}
            </span>
            {!collapsed && sidebarResize.width >= 218 && (
              <kbd className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-border bg-background/80 text-muted-foreground shrink-0">
                Ctrl+K
              </kbd>
            )}
          </button>
          <div ref={splitControlRef} data-collapsed={collapsed} className="split-control shrink-0 empty:hidden" />
        </div>
        <div className={`flex items-center ${collapsed ? 'justify-center' : 'justify-between'} gap-2 px-1 py-1 min-w-0`}>
          {!collapsed && <span className="text-xs font-medium text-muted-foreground truncate whitespace-nowrap min-w-0">Notifications</span>}
          <NotificationBell />
        </div>
        {bottomItems.map(item => {
          const active = isActive(item.path);
          return (
            <button
              key={item.path}
              onClick={() => go(item.path)}
              onPointerDown={() => preloadAppPage(item.path)}
              onMouseEnter={() => preloadAppPage(item.path)}
              onFocus={() => preloadAppPage(item.path)}
              title={collapsed ? item.label : undefined}
              data-testid={`nav-${item.path.slice(1)}`}
              className={`w-full min-w-0 overflow-hidden flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg transition-colors duration-150 font-medium ${
                active
                  ? 'bg-primary/10 text-primary border border-primary/20'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent'
              }`}
            >
              <item.icon className="w-4 h-4 flex-shrink-0" />
              {!collapsed && <span className="truncate whitespace-nowrap text-left flex-1 min-w-0">{item.label}</span>}
            </button>
          );
        })}

        {/* Theme toggle */}
        <button
          onClick={() => isPremium ? toggleTheme() : navigate('/pricing')}
          title={collapsed ? (theme === 'dark' ? T.nav_light_mode : T.nav_dark_mode) : undefined}
          data-testid="button-toggle-theme"
          className={`w-full min-w-0 overflow-hidden flex items-center gap-2.5 px-3 py-2.5 text-sm rounded-lg transition-all duration-200 text-muted-foreground ${isPremium ? 'hover:text-foreground hover:bg-muted' : 'opacity-80 hover:bg-primary/5'}`}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 flex-shrink-0" /> : <Moon className="w-4 h-4 flex-shrink-0" />}
          {!collapsed && (
            <span className="flex items-center flex-1 min-w-0 gap-1.5">
              <span className="truncate whitespace-nowrap text-left">{theme === 'dark' ? T.nav_light_mode : T.nav_dark_mode}</span>
              {!isPremium && <Sparkles className="w-3.5 h-3.5 text-primary ml-auto flex-shrink-0" />}
            </span>
          )}
        </button>

        {/* User + Logout */}
        {user && (
          <div className={`flex items-center gap-2 px-3 py-2 mt-1 min-w-0 ${collapsed ? 'justify-center' : ''}`}>
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt={user.name} loading="lazy" decoding="async" className="w-6 h-6 rounded-full flex-shrink-0 object-cover" />
            ) : (
              <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center flex-shrink-0">
                <span className="text-[10px] font-bold text-primary-foreground">{initials}</span>
              </div>
            )}
            {!collapsed && (
              <>
                <span className="text-xs text-muted-foreground truncate whitespace-nowrap flex-1 min-w-0">{user.name}</span>
                <button
                  onClick={logout}
                  title={T.sign_out}
                  aria-label={T.sign_out}
                  data-testid="button-logout"
                  className="text-muted-foreground hover:text-destructive transition-colors shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {!collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize navigation sidebar"
          title="Drag to resize sidebar (double-click to reset)"
          onPointerDown={sidebarResize.startResize}
          onDoubleClick={sidebarResize.resetWidth}
          className="hidden md:flex absolute top-0 bottom-0 -right-1 w-2.5 cursor-col-resize z-30 items-center justify-center group/sb-resize touch-none select-none"
        >
          <div className={`h-full w-0.5 transition-colors ${sidebarResize.isResizing ? 'bg-primary' : 'bg-transparent group-hover/sb-resize:bg-primary/50'}`} />
        </div>
      )}
    </div>
  );
};

export default AppSidebar;

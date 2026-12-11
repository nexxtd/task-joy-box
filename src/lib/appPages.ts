import { createElement, lazy, useState } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import {
  BarChart3,
  Building2,
  CalendarDays,
  CheckSquare,
  CreditCard,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LifeBuoy,
  Settings,
  StickyNote,
  Users,
  Wand2,
  LayoutTemplate,
  Smile,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * Single source of truth for the app's top-level pages.
 *
 * App.tsx turns this list into routes and the split-screen picker reads the
 * same list, so a page only has to be registered once. Keep the lazy imports
 * here (not in App.tsx) so both consumers share one chunk per page.
 */
type PageModule = { default: ComponentType<any> };
type PreloadableLazy = ComponentType<any> & {
  preload: () => Promise<PageModule>;
  /** True once the chunk is in memory, so rendering it never suspends. */
  isLoaded: () => boolean;
};

/**
 * lazy() plus a cached preload() so a page chunk can be fetched before
 * navigation. Once the chunk is in memory the page renders synchronously
 * (no Suspense round-trip), so a router transition commits in the same frame
 * as the click instead of waiting a microtask + re-render for React.lazy.
 */
export const lazyPage = (loader: () => Promise<PageModule>): PreloadableLazy => {
  let pending: Promise<PageModule> | null = null;
  let loaded: PageModule | null = null;
  const load = () => {
    if (!pending) {
      pending = loader()
        .then(mod => { loaded = mod; return mod; })
        .catch(err => { pending = null; throw err; });
    }
    return pending;
  };
  const Lazy: LazyExoticComponent<ComponentType<any>> = lazy(load);
  // The render path is chosen once per mount, so a page that mounted through
  // React.lazy never swaps to the direct component (which would remount it).
  const Page = (props: any) => {
    const [direct] = useState(() => loaded);
    return direct ? createElement(direct.default, props) : createElement(Lazy, props);
  };
  Page.preload = load;
  Page.isLoaded = () => loaded !== null;
  return Page as PreloadableLazy;
};

export interface AppPageDef {
  path: string;
  /** English source label; the JSX runtime translates it on render. */
  label: string;
  icon: LucideIcon;
  component: PreloadableLazy;
  /** Offer this page in the split-screen page picker. */
  inSplitPicker?: boolean;
  /** Only show in the picker for pro/premium accounts. */
  paidOnly?: boolean;
  /** Minimum usable width in split view, including this page's own panels. */
  minSplitWidth?: number;
  /** Only site admins can open this page; everyone else is redirected home. */
  adminOnly?: boolean;
}

export const APP_PAGES: AppPageDef[] = [
  {
    path: '/',
    label: 'Dashboard',
    icon: LayoutDashboard,
    component: lazyPage(() => import('@/pages/Dashboard')),
    minSplitWidth: 560,
    inSplitPicker: true,
  },
  {
    path: '/projects',
    label: 'Projects',
    icon: FolderKanban,
    component: lazyPage(() => import('@/pages/Projects')),
    minSplitWidth: 560,
    inSplitPicker: true,
  },
  {
    path: '/tasks',
    label: 'Tasks',
    icon: CheckSquare,
    component: lazyPage(() => import('@/pages/Tasks')),
    minSplitWidth: 560,
    inSplitPicker: true,
  },
  {
    path: '/calendar',
    label: 'Calendar',
    icon: CalendarDays,
    component: lazyPage(() => import('@/pages/CalendarPage')),
    minSplitWidth: 560,
  },
  {
    path: '/insights',
    label: 'Insights',
    icon: BarChart3,
    component: lazyPage(() => import('@/pages/Insights')),
    minSplitWidth: 560,
    inSplitPicker: true,
  },
  {
    path: '/ai-chat',
    label: 'AI Assistant',
    icon: Wand2,
    component: lazyPage(() => import('@/pages/AIChat')),
    minSplitWidth: 560,
    inSplitPicker: true,
  },
  {
    path: '/notes',
    label: 'Notes',
    icon: StickyNote,
    component: lazyPage(() => import('@/pages/Notes')),
    minSplitWidth: 560,
    inSplitPicker: true,
  },
  {
    path: '/templates',
    label: 'Templates',
    icon: LayoutTemplate,
    component: lazyPage(() => import('@/pages/Templates')),
    minSplitWidth: 560,
  },
  {
    path: '/documents',
    label: 'Documents',
    icon: FileText,
    component: lazyPage(() => import('@/pages/Documents')),
    // Documents is an unbuilt coming-soon stub — keep it out of the split picker.
  },
  {
    path: '/collaboration',
    label: 'Collaboration',
    icon: Users,
    component: lazyPage(() => import('@/pages/Collaboration')),
    minSplitWidth: 560,
    paidOnly: true,
  },
  {
    path: '/organizations',
    label: 'Organizations',
    icon: Building2,
    component: lazyPage(() => import('@/pages/Organizations')),
    minSplitWidth: 560,
    inSplitPicker: true,
  },
  {
    path: '/support',
    label: 'Support',
    icon: LifeBuoy,
    component: lazyPage(() => import('@/pages/Support')),
    minSplitWidth: 560,
    inSplitPicker: true,
  },
  {
    path: '/pricing',
    label: 'Pricing',
    icon: CreditCard,
    component: lazyPage(() => import('@/pages/Pricing')),
  },
  {
    path: '/mascot',
    label: 'Pet',
    icon: Smile,
    component: lazyPage(() => import('@/pages/MascotPage')),
    minSplitWidth: 560,
    adminOnly: true,
  },
  {
    path: '/settings',
    label: 'Settings',
    icon: Settings,
    component: lazyPage(() => import('@/pages/SettingsPage')),
  },
];

export const findAppPage = (path: string): AppPageDef | undefined =>
  APP_PAGES.find(page => page.path === path);

const matchAppPage = (path: string): AppPageDef | undefined =>
  findAppPage(path) ?? APP_PAGES.find(page => page.path !== '/' && path.startsWith(page.path));

/** Fetch a page's chunk ahead of navigation (e.g. on hover) so the switch is instant. */
export const preloadAppPage = (path: string): void => {
  const page = matchAppPage(path);
  if (page) void page.component.preload().catch(() => {});
};

/**
 * Secondary routes that are not in APP_PAGES (they live in App.tsx) but are
 * still reachable from the UI. Registered here so they are warmed with the
 * rest and open instantly too.
 */
const extraPreloaders: Array<() => Promise<unknown>> = [];
export const registerExtraPreload = (load: () => Promise<unknown>): void => {
  extraPreloaders.push(load);
};

// Order = likelihood. Every page is warmed so any sidebar click is instant.
const LIKELY_NEXT_PAGES = ['/tasks', '/projects', '/notes', '/calendar', '/insights', '/ai-chat', '/settings', '/support', '/mascot', '/templates', '/organizations', '/collaboration', '/pricing', '/documents'];
/** How many chunk requests run at once while warming (keeps the API calls of the open page responsive). */
const PRELOAD_CONCURRENCY = 4;

/**
 * Warm every page chunk right after the current page has painted, a few in
 * parallel, so any sidebar click renders instantly from memory. Also warms
 * shared projects and insights caches so first renders avoid cold API
 * waterfalls. Returns a cancel function.
 */
export const preloadLikelyAppPages = (): (() => void) => {
  const ric: ((cb: () => void, opts?: { timeout: number }) => number) | undefined =
    typeof window !== 'undefined' ? (window as any).requestIdleCallback : undefined;
  const cic: ((id: number) => void) | undefined =
    typeof window !== 'undefined' ? (window as any).cancelIdleCallback : undefined;
  const queue: Array<() => Promise<unknown>> = [
    ...LIKELY_NEXT_PAGES.map(findAppPage)
      .filter((p): p is AppPageDef => !!p && !p.component.isLoaded())
      .map(p => p.component.preload),
    ...extraPreloaders,
  ];
  let handle: number | undefined;
  let cancelled = false;
  const warmSharedData = () => {
    import('@/lib/projectsCache').then(m => m.fetchProjectsCached()).catch(() => {});
    import('@/lib/insightsCache').then(m => {
      void m.fetchEnergyRemoteCached();
      void m.fetchDeepFocusTodayCached();
    }).catch(() => {});
  };
  const worker = (): void => {
    if (cancelled) return;
    const load = queue.shift();
    if (!load) return;
    load().catch(() => {}).finally(worker);
  };
  const start = () => {
    if (cancelled) return;
    warmSharedData();
    for (let i = 0; i < PRELOAD_CONCURRENCY; i++) worker();
  };
  handle = ric ? ric(start, { timeout: 300 }) : (setTimeout(start, 30) as unknown as number);
  return () => {
    cancelled = true;
    if (handle === undefined) return;
    if (ric) cic?.(handle); else clearTimeout(handle);
  };
};

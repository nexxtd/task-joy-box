import React, { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect, lazy, Suspense } from 'react';
import { useBoardContext } from '@/context/BoardContext';
import { useNotesContext } from '@/context/NotesContext';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useDeepFocus } from '@/hooks/useDeepFocus';
import { useEnergyAnalysis, isEnergyTrackerEnabled, ENERGY_SLOTS } from '@/utils/energyStats';
import {
  CheckSquare, Clock, Plus, ArrowRight, ChevronDown,
  TrendingUp, TrendingDown, Calendar, Zap, X,
  LayoutDashboard, GripVertical, FolderOpen, BarChart3, ListChecks, Sparkles,
  AlertTriangle, Flag, History, PieChart, Tags,
  StickyNote, FileText,
  Flame, Crown, Lock, CheckCircle2, Pencil, LineChart, SlidersHorizontal,
  GitCompareArrows, Gauge, ListOrdered, Siren, MessageSquareText, RefreshCw
} from 'lucide-react';
import { PRIORITY_CONFIG, Priority, Task, Label, LabelColor, DEFAULT_LABELS } from '@/types/board';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
// Heavy overlays parse only when opened — never part of first paint.
const CreateTaskModal = lazy(() => import('@/components/CreateTaskModal'));
const TagsModal = lazy(() => import('@/components/shared/TagsModal'));
import { createTag, deleteTag, fetchTags, updateTag, type SharedTag } from '@/services/tagService';
import { TagsOverviewBody } from '@/components/insights/InsightWidgets';
import { WidgetInsightBlock } from '@/components/insights/WidgetInsightBlock';
import { trackUsage, trackPageVisit } from '@/lib/usage';
import { WidgetCatalog } from '@/components/shared/WidgetCatalog';
import { PLAN_LIMITS, normalizePlanTier, getLimitButtonProps } from '@/lib/planLimits';
import '@/pages/Dashboard.css';
import { createPortal } from 'react-dom';
import { useLanguage } from '@/context/LanguageContext';
import { dateLocale, formatFullDate } from '@/i18n/format';
import { tt } from '@/i18n/translations';
import { compactWidgets, getWidgetGrab, moveWidgetFromGrab, normalizeWidget, resizeWidget, type WidgetSizeLimits } from '@/lib/widgetGeometry';
import { fetchDeepFocusTodayCached, readCachedDeepFocusToday } from '@/lib/insightsCache';
import {
  clearLayoutCustomization,
  markLayoutCustomized,
  shouldUpgradeUncustomizedLayout,
} from '@/lib/widgetDefaults';
import { WidgetMetricHeader, type WidgetMetricHeaderProps } from '@/components/shared/WidgetMetricHeader';
import { WidgetSizeProvider } from '@/components/shared/WidgetSizeContext';
import { buildAnalyticsWidgetHeader } from '@/lib/analyticsWidgetHeaders';
import { comparePeriodCounts } from '@/lib/widgetTrends';
import { widgetDensity, type WidgetDensity } from '@/lib/widgetGeometry';
import { useServerLayoutSync } from '@/lib/widgetLayoutSync';
import { preloadAppPage } from '@/lib/appPages';
import { DASHBOARD_EXTENSION_WIDGETS, findDashboardExtensionWidget, isPublicWidget } from '@/lib/dashboardWidgetRegistry';
import { buildEnergyWidgetHeader, EnergyTodayBody, revalidateEnergyHistory } from '@/components/insights/energySummary';

const SHARED_TAG_PREFIX = 'shared-tag-';

const normalizeTagName = (value: string) => value.trim().replace(/\s+/g, ' ');

const sharedTagToLabel = (tag: SharedTag): Label => ({
  id: `${SHARED_TAG_PREFIX}${tag.id}`,
  name: tag.name,
  color: tag.color as LabelColor,
});

type DashboardWidgetType =
  | 'stats' | 'tasks' | 'projects' | 'project-tasks' | 'insights'
  | 'weekly'
  | 'overdue' | 'deadlines' | 'project-progress' | 'recently-completed' | 'priority-breakdown' | 'tags-overview'
  | 'notes-overview' | 'recent-notes'
  | 'advanced-insights' | 'custom-report' | 'multi-project'
  | 'ai-score' | 'ai-prioritize' | 'ai-bottlenecks' | 'ai-weekly'
  | 'energy'
  // Widgets contributed through src/lib/dashboardWidgetRegistry.ts (XP, mascot, ...).
  | (string & {});

type DashboardWidgetTier = 'free' | 'premium' | 'pro';
type ReportMetric = 'completed' | 'created' | 'checklist';

interface DashboardWidget {
  id: string;
  type: DashboardWidgetType;
  title: string;
  col: number;
  row: number;
  w: number;
  h: number;
  projectId?: number | null;
  metric?: ReportMetric;
  range?: number;
}

interface WidgetDef {
  type: DashboardWidgetType;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  accent: string;
  w: number;
  h: number;
  tier: DashboardWidgetTier;
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
}

const CORE_WIDGET_DEFS: WidgetDef[] = [
  { type: 'stats', title: 'Stats Overview', desc: 'Tasks, completion and streak', icon: LayoutDashboard, accent: 'label-purple', w: 12, h: 2, tier: 'free', minW: 6, minH: 1, maxW: 12, maxH: 6 },
  { type: 'tasks', title: 'Tasks', desc: 'Today\'s priority tasks & quick actions', icon: ListChecks, accent: 'label-blue', w: 8, h: 4, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 9 },
  { type: 'projects', title: 'Projects', desc: 'All your active projects at a glance', icon: FolderOpen, accent: 'label-pink', w: 6, h: 4, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'project-tasks', title: 'Tasks within a Project', desc: 'Lift one project\'s tasks onto the dashboard', icon: CheckSquare, accent: 'label-red', w: 6, h: 4, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'insights', title: 'Insights', desc: 'Completion, active & completed snapshot', icon: BarChart3, accent: 'label-purple', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 10, maxH: 7 },
  { type: 'weekly', title: 'Weekly Activity', desc: 'Tasks completed across the last 7 days', icon: BarChart3, accent: 'label-blue', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 7 },
  { type: 'overdue', title: 'Overdue Tasks', desc: 'Tasks past their due date, with days overdue', icon: AlertTriangle, accent: 'label-red', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'deadlines', title: 'Upcoming Deadlines', desc: 'Tasks due in the next 3-7 days, soonest first', icon: Flag, accent: 'label-orange', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'project-progress', title: 'Project Progress', desc: 'Completion % bar per active project', icon: TrendingUp, accent: 'label-green', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'recently-completed', title: 'Recently Completed', desc: 'Latest tasks & checklist items finished', icon: History, accent: 'label-blue', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'priority-breakdown', title: 'Priority Breakdown', desc: 'Active tasks by High / Medium / Low priority', icon: PieChart, accent: 'label-purple', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 10, maxH: 7 },
  { type: 'tags-overview', title: 'Tags Overview', desc: 'Tasks grouped by tag with count per tag', icon: Tags, accent: 'label-pink', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'notes-overview', title: 'Notes Overview', desc: 'Total notes and recent activity', icon: StickyNote, accent: 'label-yellow', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 10, maxH: 7 },
  { type: 'recent-notes', title: 'Recent Notes', desc: 'Latest notes you created', icon: FileText, accent: 'label-orange', w: 6, h: 3, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'advanced-insights', title: 'Advanced Insights', desc: 'Avg completion time, busiest day, 30-day trend', icon: LineChart, accent: 'label-blue', w: 8, h: 4, tier: 'premium', minW: 3, minH: 1, maxW: 12, maxH: 9 },
  { type: 'custom-report', title: 'Custom Report Widget', desc: 'Pick a metric and date range to track', icon: SlidersHorizontal, accent: 'label-purple', w: 6, h: 4, tier: 'premium', minW: 3, minH: 1, maxW: 12, maxH: 9 },
  { type: 'multi-project', title: 'Multi-Project Comparison', desc: 'Side-by-side progress bars across projects', icon: GitCompareArrows, accent: 'label-orange', w: 12, h: 4, tier: 'premium', minW: 3, minH: 1, maxW: 12, maxH: 9 },
  { type: 'ai-score', title: 'AI Productivity Score', desc: 'AI-generated score and focus areas, live', icon: Gauge, accent: 'label-green', w: 6, h: 3, tier: 'pro', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'ai-prioritize', title: 'AI Task Prioritizer', desc: 'AI-ranked "what to do next" with reasons', icon: ListOrdered, accent: 'label-blue', w: 6, h: 4, tier: 'pro', minW: 3, minH: 1, maxW: 12, maxH: 9 },
  { type: 'ai-bottlenecks', title: 'AI Bottleneck Detector', desc: 'AI-flagged stalling tasks and why', icon: Siren, accent: 'label-red', w: 6, h: 4, tier: 'pro', minW: 3, minH: 1, maxW: 12, maxH: 9 },
  { type: 'ai-weekly', title: 'AI Weekly Summary', desc: 'Natural-language recap of your week', icon: MessageSquareText, accent: 'label-purple', w: 12, h: 4, tier: 'pro', minW: 3, minH: 1, maxW: 12, maxH: 8 },
  { type: 'energy', title: 'Energy Today', desc: 'Today\'s energy check-ins, 7-day average and best focus window', icon: Zap, accent: 'label-yellow', w: 4, h: 2, tier: 'free', minW: 3, minH: 1, maxW: 12, maxH: 6 },
];

// Core widgets + feature widgets registered in src/lib/dashboardWidgetRegistry.ts.
const WIDGET_DEFS: WidgetDef[] = [
  ...CORE_WIDGET_DEFS,
  ...DASHBOARD_EXTENSION_WIDGETS
    .filter(ext => !CORE_WIDGET_DEFS.some(core => core.type === ext.type))
    .map(({ header: _header, Body: _Body, ...def }): WidgetDef => def),
];
const PUBLIC_WIDGET_DEFS = WIDGET_DEFS.filter(isPublicWidget);


const GRID_COLS = 12;
const ROW_PX = 112;
const GAP_PX = 16;
const CELL_H = ROW_PX + GAP_PX;

const genKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface Rect {
  id?: string;
  col: number;
  row: number;
  w: number;
  h: number;
}

const intersects = (a: Rect, b: Rect) =>
  !(a.col >= b.col + b.w || a.col + a.w <= b.col || a.row >= b.row + b.h || a.row + a.h <= b.row);

const cardStyle = (accent: string, alpha = 0.06, borderAlpha = 0.18): React.CSSProperties => ({
  background: 'hsl(var(--card))',
  border: `1px solid hsl(var(--border))`,
  boxShadow: '0 12px 30px -30px hsl(228 25% 25% / 0.4)',
});

const DASHBOARD_LIMITS_MAP: Record<string, WidgetSizeLimits> = Object.fromEntries(
  WIDGET_DEFS.map(def => [def.type, { minW: def.minW, minH: def.minH, maxW: def.maxW, maxH: def.maxH }]),
);

const packLayout = (widgets: DashboardWidget[], anchoredId?: string): DashboardWidget[] =>
  compactWidgets<DashboardWidget>(widgets, anchoredId, DASHBOARD_LIMITS_MAP);

const getDashboardWidgetLimits = (type: DashboardWidgetType): WidgetSizeLimits | undefined => {
  const def = WIDGET_DEFS.find(d => d.type === type);
  if (!def) return undefined;
  return { minW: def.minW, minH: def.minH, maxW: def.maxW, maxH: def.maxH };
};

// Guarantee no two widgets intersect. If a `movedId` is supplied the moved
// widget keeps its target position and every colliding widget is pushed down
// beneath it; otherwise the whole set is packed (pulled up + pushed down).
// This is the single source of truth for non-overlapping placement and is
// applied to every layout-affecting operation and to the rendered layout.
const resolveCollisions = (widgets: DashboardWidget[], movedId?: string): DashboardWidget[] => {
  widgets = widgets.map(w => normalizeWidget(w, getDashboardWidgetLimits(w.type)));
  if (movedId) {
    const moved = widgets.find(w => w.id === movedId);
    if (!moved) return packLayout(widgets);
    const rest = widgets.filter(w => w.id !== movedId).sort((a, b) => (a.row - b.row) || (a.col - b.col));
    const placed: DashboardWidget[] = [{ ...moved }];
    for (const w of rest) {
      let cur = { ...w };
      let guard = 0;
      while (guard < 200) {
        const hit = placed.find(o => intersects(cur, o));
        if (!hit) break;
        cur.row = hit.row + hit.h;
        guard += 1;
      }
      placed.push(cur);
    }
    return placed;
  }
  return packLayout(widgets);
};

type Gesture =
  | { mode: 'move' | 'resize'; w: DashboardWidget; sx: number; sy: number; lastX: number; lastY: number; col: number; row: number; ww: number; hh: number; grabX: number; grabY: number }
  | { mode: 'panel'; def: WidgetDef; sx: number; sy: number; lastX: number; lastY: number; col: number; row: number; ww: number; hh: number; grabX: number; grabY: number };

const GRID_GAP_TOTAL = (GRID_COLS - 1) * GAP_PX;

const cellStyle = (r: Rect): React.CSSProperties => ({
  left: `calc((100% - ${GRID_GAP_TOTAL}px) * ${(r.col - 1) / GRID_COLS} + ${(r.col - 1) * GAP_PX}px)`,
  top: (r.row - 1) * CELL_H,
  width: `calc((100% - ${GRID_GAP_TOTAL}px) * ${r.w / GRID_COLS} + ${(r.w - 1) * GAP_PX}px)`,
  height: r.h * ROW_PX + (r.h - 1) * GAP_PX,
});

const DAY_MS = 24 * 60 * 60 * 1000;
const localDayKey = (d: Date) => { const c = new Date(d); c.setHours(0, 0, 0, 0); return c.getTime(); };
const dueEnd = (t: Task) => t.dueTime ? new Date(`${t.dueDate}T${t.dueTime}`) : new Date(`${t.dueDate}T23:59:59`);
const isTaskDone = (t: Task, doneColIds: string[]) => Boolean(t.completed || t.status === 'completed' || doneColIds.includes(t.columnId));

const formatShortDate = (value?: string) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
};

const timeAgo = (ts: number) => {
  const diff = Date.now() - ts;
  if (diff < 60 * 1000) return tt('just now');
  if (diff < 60 * 60 * 1000) return tt('{{count}}m ago', { count: Math.floor(diff / 60000) });
  if (diff < 24 * 60 * 60 * 1000) return tt('{{count}}h ago', { count: Math.floor(diff / 3600000) });
  return tt('{{count}}d ago', { count: Math.floor(diff / 86400000) });
};

/** Set once the widget grid has rendered this session (see firstPaintDone). */
let dashboardGridPainted = false;

const AiWidgetStatus: React.FC<{ loading?: boolean; error?: string | null; onRetry: () => void }> = ({ loading, error, onRetry }) => {
  const { t } = useLanguage();
  return (
    <div className="py-3 space-y-2.5" aria-busy={loading || undefined}>
      {loading ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-6 w-24 rounded-lg" />
            <Skeleton className="h-4 w-16 rounded-full" />
          </div>
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-4 text-center gap-2">
          <div className="w-9 h-9 rounded-full bg-destructive/10 flex items-center justify-center">
            <AlertTriangle className="w-4 h-4 text-destructive" />
          </div>
          <p className="text-xs text-muted-foreground max-w-[220px] leading-snug">{error}</p>
          <button onClick={onRetry} className="text-[11px] font-bold text-primary hover:underline">{t('Try again')}</button>
        </div>
      ) : null}
    </div>
  );
};

const MiniBars: React.FC<{ values: number[]; accent: string; active?: number; containerClass?: string }> = ({ values, accent, active, containerClass }) => {
  const max = Math.max(...values, 1);
  return (
    <div className={`flex items-end gap-[3px] ${containerClass || 'h-16'}`}>
      {values.map((v, i) => (
        <div key={i} className="flex-1 flex items-end h-full">
          <div
            className="w-full rounded-t-sm transition-all duration-500"
            style={{
              height: v > 0 ? `${Math.max(10, (v / max) * 100)}%` : '5px',
              background: active != null && i === active ? `hsl(var(--${accent}))` : `hsl(var(--${accent}) / 0.22)`,
              boxShadow: active != null && i === active ? `0 6px 14px -8px hsl(var(--${accent}) / 0.5)` : 'none',
            }}
          />
        </div>
      ))}
    </div>
  );
};

const LockedWidget: React.FC<{ tierLabel: string; onUpgrade: () => void }> = ({ tierLabel, onUpgrade }) => {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col items-center justify-center py-6 text-center gap-2">
      <div className="w-9 h-9 rounded-full bg-muted/60 flex items-center justify-center">
        <Lock className="w-4 h-4 text-muted-foreground" />
      </div>
      <p className="text-xs font-semibold text-foreground">{t('{{tier}} widget', { tier: t(tierLabel) })}</p>
      <p className="text-xs text-muted-foreground max-w-[220px] leading-snug">{t('Upgrade your plan to unlock this widget on your dashboard.')}</p>
      <button onClick={onUpgrade} className="mt-1 px-4 py-2 text-xs font-bold text-white rounded-lg bg-primary hover:bg-primary/90 transition-all">
        {t('Upgrade')}
      </button>
    </div>
  );
};

const Dashboard: React.FC = () => {
  const { board, updateTask } = useBoardContext();
  const { board: notesBoard } = useNotesContext();
  const { user } = useAuth();
  const widgetDefs = user?.isAdmin ? WIDGET_DEFS : PUBLIC_WIDGET_DEFS;
  const navigate = useNavigate();
  const { open: openDeepFocus } = useDeepFocus();
  const [showAddTask, setShowAddTask] = useState(false);
  const [viewProjectsMenuOpen, setViewProjectsMenuOpen] = useState(false);
  const shortcutBtnRef = useRef<HTMLDivElement | null>(null);
  const [shortcutMenuPos, setShortcutMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  // The shortcut menu renders in a portal on document.body, positioned from
  // the split-button rect. The sticky header's backdrop-blur creates a
  // containing block that traps non-portalled layers, and a separate
  // click-away overlay can swallow item clicks — the portal sidesteps both.
  // The dropdown is anchored to the button so its left/right edges match the
  // button exactly (same width, no wider, no offset).
  useLayoutEffect(() => {
    if (!viewProjectsMenuOpen) { setShortcutMenuPos(null); return; }
    const update = () => {
      const el = shortcutBtnRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setShortcutMenuPos({
        top: rect.bottom + 6,
        left: rect.left,
        width: rect.width,
      });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [viewProjectsMenuOpen]);
  useEffect(() => {
    if (!viewProjectsMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('[data-shortcut-menu]')) return;
      if (shortcutBtnRef.current && !shortcutBtnRef.current.contains(t as Node)) {
        setViewProjectsMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewProjectsMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [viewProjectsMenuOpen]);
  // "View X" shortcut target — defaults to Projects, persisted per user.
  // Every page except Dashboard can be picked from the arrow dropdown.
  // Picking only changes the target (no navigation); the main button navigates.
  const { language, t: tr } = useLanguage();
  const DASHBOARD_SHORTCUT_PAGES = useMemo(() => ([
    { label: 'Projects', path: '/projects' },
    { label: 'Tasks', path: '/tasks' },
    { label: 'Insights', path: '/insights' },
    { label: 'Notes', path: '/notes' },
    { label: 'Calendar', path: '/calendar' },
    { label: 'AI Assistant', path: '/ai-chat' },
    { label: 'Support', path: '/support' },
    { label: 'Settings', path: '/settings' },
  ]), []);
  const VALID_SHORTCUT_PATHS = useMemo(() => new Set(DASHBOARD_SHORTCUT_PAGES.map(p => p.path)), [DASHBOARD_SHORTCUT_PAGES]);
  const shortcutStorageKey = `dashboard_shortcut_target_${user?.id ?? 'anon'}`;
  const [dashboardShortcut, setDashboardShortcut] = useState(() => {
    try {
      const perUser = localStorage.getItem(`dashboard_shortcut_target_${user?.id ?? 'anon'}`);
      if (perUser) return perUser;
      // Migrate the legacy global key so existing picks are kept.
      const legacy = localStorage.getItem('dashboard_shortcut_target');
      if (legacy) {
        try { localStorage.setItem(`dashboard_shortcut_target_${user?.id ?? 'anon'}`, legacy); } catch {}
        return legacy;
      }
      return '/projects';
    } catch { return '/projects'; }
  });
  // Load the saved target from the account (other devices + after refresh).
  // Local storage is instant; the server value wins when it arrives.
  useEffect(() => {
    let cancelled = false;
    // Re-read the per-user key once the user id is known (covers account
    // switches on the same browser without flashing another user's pick).
    try {
      const stored = localStorage.getItem(shortcutStorageKey);
      if (stored && VALID_SHORTCUT_PATHS.has(stored)) {
        setDashboardShortcut(stored);
      }
    } catch {}
    fetch('/api/settings', { credentials: 'include' }).then(async r => {
      if (!r.ok || cancelled) return;
      try {
        const data = await r.json();
        const srv = typeof data?.dashboardShortcut === 'string' ? data.dashboardShortcut : null;
        if (srv && VALID_SHORTCUT_PATHS.has(srv)) {
          setDashboardShortcut(prev => {
            if (prev !== srv) {
              try { localStorage.setItem(shortcutStorageKey, srv); } catch {}
              try { localStorage.setItem('dashboard_shortcut_target', srv); } catch {}
              return srv;
            }
            return prev;
          });
        }
      } catch {}
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [VALID_SHORTCUT_PATHS, user?.id, shortcutStorageKey]);
  const dashboardShortcutLabel = DASHBOARD_SHORTCUT_PAGES.find(p => p.path === dashboardShortcut)?.label || 'Projects';
  const setShortcutTarget = (path: string) => {
    if (!VALID_SHORTCUT_PATHS.has(path)) return;
    setDashboardShortcut(path);
    try { localStorage.setItem(shortcutStorageKey, path); } catch {}
    try { localStorage.setItem('dashboard_shortcut_target', path); } catch {}
    // Persist to the account so it stays after refresh and on other devices.
    fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ dashboardShortcut: path }),
    }).catch(() => {});
    trackUsage('dashboard', 'view-shortcut-change');
  };
  const [deepFocusMinutes, setDeepFocusMinutes] = useState(0);
  const [sharedTags, setSharedTags] = useState<SharedTag[]>([]);
  const [tagsModalOpen, setTagsModalOpen] = useState(false);
  useEffect(() => { trackPageVisit('dashboard'); }, []);
  const [showTaskPicker, setShowTaskPicker] = useState(false);
  const [taskPickerQuery, setTaskPickerQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const tags = await fetchTags();
        if (!cancelled) setSharedTags(tags);
      } catch (error) {
        console.error('Failed to load shared tags:', error);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const allTags = useMemo<Label[]>(() => {
    const byName = new Map<string, Label>();
    DEFAULT_LABELS.forEach(label => byName.set(normalizeTagName(label.name).toLowerCase(), label));
    sharedTags.forEach(tag => byName.set(normalizeTagName(tag.name).toLowerCase(), sharedTagToLabel(tag)));
    return Array.from(byName.values());
  }, [sharedTags]);

  const deleteTagEverywhere = async (tagId: string) => {
    if (tagId.startsWith(SHARED_TAG_PREFIX)) {
      const sharedTagId = Number(tagId.slice(SHARED_TAG_PREFIX.length));
      if (!Number.isNaN(sharedTagId)) {
        try {
          await deleteTag(sharedTagId);
        } catch (error) {
          console.error('Failed to delete shared tag:', error);
          return;
        }
      }
    }

    board.tasks.forEach(t => {
      if (t.labels.some(label => label.id === tagId)) {
        updateTask(t.id, { labels: t.labels.filter(label => label.id !== tagId) });
      }
    });
  };

  const renameTagEverywhere = async (tagId: string, newName: string) => {
    const name = normalizeTagName(newName);
    if (!name) return;

    if (tagId.startsWith(SHARED_TAG_PREFIX)) {
      const sharedTagId = Number(tagId.slice(SHARED_TAG_PREFIX.length));
      if (!Number.isNaN(sharedTagId)) {
        try {
          const updated = await updateTag(sharedTagId, { name });
          setSharedTags(prev => prev.map(tag => tag.id === sharedTagId ? { ...tag, name: updated.name } : tag));
        } catch (error) {
          console.error('Failed to rename shared tag:', error);
          return;
        }
      }
    }

    board.tasks.forEach(t => {
      if (t.labels.some(label => label.id === tagId)) {
        updateTask(t.id, { labels: t.labels.map(label => label.id === tagId ? { ...label, name } : label) });
      }
    });
  };

  const changeTagColorEverywhere = async (tagId: string, color: LabelColor) => {
    if (tagId.startsWith(SHARED_TAG_PREFIX)) {
      const sharedTagId = Number(tagId.slice(SHARED_TAG_PREFIX.length));
      if (!Number.isNaN(sharedTagId)) {
        try {
          const updated = await updateTag(sharedTagId, { color });
          setSharedTags(prev => prev.map(tag => tag.id === sharedTagId ? { ...tag, color: updated.color } : tag));
        } catch (error) {
          console.error('Failed to update tag color:', error);
          return;
        }
      }
    }

    board.tasks.forEach(t => {
      if (t.labels.some(label => label.id === tagId)) {
        updateTask(t.id, { labels: t.labels.map(label => label.id === tagId ? { ...label, color } : label) });
      }
    });
  };

  const [showCustomize, setShowCustomize] = useState(false);
  const [layout, setLayout] = useState<DashboardWidget[]>([]);
  const [loadedLayoutKey, setLoadedLayoutKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const [previewLayout, setPreviewLayout] = useState<DashboardWidget[] | null>(null);
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [suppressMotion, setSuppressMotion] = useState(false);
  const [panelClosing, setPanelClosing] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollElRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const draftRef = useRef<Rect | null>(null);
  const layoutRef = useRef<DashboardWidget[]>([]);
  const bodyRefs = useRef(new Map<string, HTMLDivElement | null>());
  const panelPendingRef = useRef<{ def: WidgetDef; sx: number; sy: number; grabX: number; grabY: number } | null>(null);
  const autoScrollRaf = useRef(0);

  const layoutKey = `dash_widgets_v2_${user?.id ?? 'anon'}`;

  // First-paint deferral: the header (greeting + actions, fed by cached board
  // data) paints instantly; the heavy widget grid renders right after via an
  // idle callback (safety timeout so the skeleton can never stick).
  // Only the very first dashboard render of the session is deferred; later
  // visits render the grid immediately so navigating back is instant.
  const [firstPaintDone, setFirstPaintDone] = useState(() => dashboardGridPainted);
  useEffect(() => {
    if (firstPaintDone) { dashboardGridPainted = true; return; }
    let cancelled = false;
    const done = () => { if (!cancelled) { dashboardGridPainted = true; setFirstPaintDone(true); } };
    let ricId: number | null = null;
    let rafId = 0;
    const fallback = setTimeout(done, 800);
    try {
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
      if (typeof ric === 'function') {
        ricId = ric(done, { timeout: 600 });
      } else {
        rafId = requestAnimationFrame(() => { setTimeout(done, 0); });
      }
    } catch {
      rafId = requestAnimationFrame(() => { setTimeout(done, 0); });
    }
    return () => {
      cancelled = true;
      clearTimeout(fallback);
      if (ricId !== null) {
        try { (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(ricId); } catch {}
      }
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, []);

  // Insights is the usual next stop from the dashboard: fetch its chunk once
  // the dashboard has painted so opening it is instant.
  useEffect(() => {
    if (!firstPaintDone) return;
    const id = window.setTimeout(() => preloadAppPage('/insights'), 1500);
    return () => window.clearTimeout(id);
  }, [firstPaintDone]);

  const reportedRef = useRef(false);
  useEffect(() => {
    if (!user || reportedRef.current || layout.length === 0) return;
    reportedRef.current = true;
    const types = layout.map((w: DashboardWidget) => w.type);
    fetch('/api/dashboard/widget-usage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ widgetTypes: types }),
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, user]);

  const legacyDefaultLayout = (): DashboardWidget[] => {
    const w = (type: DashboardWidgetType, title: string, col: number, row: number, wd: number, ht: number, projectId?: number | null): DashboardWidget => ({
      id: `${type}-${row}-${col}-${genKey()}`, type, title, col, row, w: wd, h: ht, projectId,
    });
    return [
      w('stats', 'Stats Overview', 1, 1, 12, 5),
      w('tasks', 'Tasks', 1, 6, 6, 5),
      w('notes-overview', 'Notes Overview', 7, 6, 6, 5),
      w('weekly', 'Weekly Activity', 1, 11, 6, 5),
      w('tags-overview', 'Tags Overview', 7, 11, 6, 6),
      w('insights', 'Insights', 1, 16, 6, 5),
      w('projects', 'Projects', 7, 17, 6, 5),
      w('recent-notes', 'Recent Notes', 1, 21, 6, 5),
    ];
  };

  const legacyDefaultLayoutV2 = (): DashboardWidget[] => {
    const w = (type: DashboardWidgetType, title: string, col: number, row: number, wd: number, ht: number, projectId?: number | null): DashboardWidget => ({
      id: `${type}-${row}-${col}-${genKey()}`, type, title, col, row, w: wd, h: ht, projectId,
    });
    return [
      w('stats', 'Stats Overview', 1, 1, 12, 5),
      w('tasks', 'Tasks', 1, 6, 6, 6),
      w('deadlines', 'Upcoming Deadlines', 7, 6, 6, 6),
      w('projects', 'Projects', 1, 12, 6, 5),
      w('weekly', 'Weekly Activity', 7, 12, 6, 5),
      w('notes-overview', 'Notes Overview', 1, 17, 6, 5),
      w('insights', 'Insights', 7, 17, 6, 5),
    ];
  };

  // Previous compact default — kept so users who never customized get the new mix.
  const legacyDefaultLayoutV3 = (): DashboardWidget[] => {
    const w = (type: DashboardWidgetType, title: string, col: number, row: number, wd: number, ht: number, projectId?: number | null): DashboardWidget => ({
      id: `${type}-${row}-${col}-${genKey()}`, type, title, col, row, w: wd, h: ht, projectId,
    });
    return [
      w('stats', 'Stats Overview', 1, 1, 12, 3),
      w('tasks', 'Tasks', 1, 4, 6, 4),
      w('deadlines', 'Upcoming Deadlines', 7, 4, 6, 4),
      w('projects', 'Projects', 1, 8, 6, 3),
      w('weekly', 'Weekly Activity', 7, 8, 6, 3),
      w('notes-overview', 'Notes Overview', 1, 11, 6, 3),
      w('insights', 'Insights', 7, 11, 6, 3),
    ];
  };

  // Default mix of thin KPI strips and thicker list/chart widgets. Only used
  // for new users and users who never customized (see the load effect).
  const defaultLayout = (): DashboardWidget[] => {
    const w = (type: DashboardWidgetType, title: string, col: number, row: number, wd: number, ht: number, projectId?: number | null): DashboardWidget => ({
      id: `${type}-${row}-${col}-${genKey()}`, type, title, col, row, w: wd, h: ht, projectId,
    });
    return [
      w('stats', 'Stats Overview', 1, 1, 12, 2),
      w('tasks', 'Tasks', 1, 3, 8, 4),
      w('overdue', 'Overdue Tasks', 9, 3, 4, 2),
      w('deadlines', 'Upcoming Deadlines', 9, 5, 4, 2),
      w('weekly', 'Weekly Activity', 1, 7, 6, 3),
      w('projects', 'Projects', 7, 7, 6, 3),
      w('insights', 'Insights', 1, 10, 4, 1),
      w('notes-overview', 'Notes Overview', 5, 10, 4, 1),
      w('energy', 'Energy Today', 9, 10, 4, 1),
    ];
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem(layoutKey);
      if (raw) {
        const parsed = JSON.parse(raw) as DashboardWidget[];
        if (Array.isArray(parsed)) {
          const known = parsed.filter((w: DashboardWidget) => widgetDefs.some(d => d.type === w.type));
          if (parsed.length === 0 || known.length > 0) {
            const legacyLayouts = [legacyDefaultLayout(), legacyDefaultLayoutV2(), legacyDefaultLayoutV3()];
            const legacySigs = legacyLayouts.flatMap(legacyRaw => [
              legacyRaw.map(w => `${w.type}:${w.col}:${w.row}:${w.w}:${w.h}`).sort().join('|'),
              packLayout(legacyRaw).map(w => `${w.type}:${w.col}:${w.row}:${w.w}:${w.h}`).sort().join('|'),
            ]);
            // Exact geometry matches only — never wipe a layout the user arranged.
            if (shouldUpgradeUncustomizedLayout(layoutKey, known, legacySigs)) {
              setLayout(packLayout(defaultLayout()));
              setLoadedLayoutKey(layoutKey);
              return;
            }
            setLayout(packLayout(known));
            setLoadedLayoutKey(layoutKey);
            return;
          }
        }
      }
    } catch { }
    setLayout(packLayout(defaultLayout()));
    setLoadedLayoutKey(layoutKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, widgetDefs]);

  useEffect(() => {
    layoutRef.current = layout;
    if (loadedLayoutKey === layoutKey) {
      try { localStorage.setItem(layoutKey, JSON.stringify(layout)); } catch { }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, loadedLayoutKey, layoutKey]);

  // Cross-device persistence: hydrate from / save user changes to the server.
  const { markUserChange } = useServerLayoutSync<DashboardWidget>({
    serverKey: user ? 'dashboard' : undefined,
    storageKey: layoutKey,
    layout,
    setLayout,
    loaded: loadedLayoutKey === layoutKey,
    sanitize: raw => {
      const known = raw.filter(w => widgetDefs.some(d => d.type === w.type));
      return raw.length === 0 || known.length > 0 ? packLayout(known) : null;
    },
  });

  useEffect(() => {
    let cancelled = false;
    const cached = readCachedDeepFocusToday();
    if (cached && !cancelled) {
      setDeepFocusMinutes(Number(cached.minutes ?? cached.totalMinutes) || 0);
    }
    fetchDeepFocusTodayCached(false)
      .then((data: any) => {
        if (!cancelled && data) {
          setDeepFocusMinutes(Number(data.minutes ?? data.totalMinutes) || 0);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? tr('Good morning') : hour < 17 ? tr('Good afternoon') : tr('Good evening');
  const dateStr = formatFullDate(now);

  const energyAnalysis = useEnergyAnalysis();
  const hasEnergyWidget = layout.some(w => w.type === 'energy');
  useEffect(() => { if (hasEnergyWidget) void revalidateEnergyHistory(); }, [hasEnergyWidget]);
  const energyEnabled = isEnergyTrackerEnabled();
  const energyPremium = user?.subscriptionTier === 'pro' || user?.subscriptionTier === 'premium';

  const doneColIds = useMemo(() =>
    board.columns.filter(c => /done|completed|finish/i.test(c.title)).map(c => c.id),
    [board.columns]
  );

  const activeTasks = useMemo(
    () => board.tasks.filter(t => !doneColIds.includes(t.columnId) && !t.completed),
    [board.tasks, doneColIds]
  );
  const completedTasks = useMemo(
    () => board.tasks.filter(t => doneColIds.includes(t.columnId) || t.completed),
    [board.tasks, doneColIds]
  );
  const completionRate = board.tasks.length > 0
    ? Math.round((completedTasks.length / board.tasks.length) * 100)
    : 0;

  const priorityTasks = useMemo(() => activeTasks
    .filter(t => t.priority !== 'none')
    .sort((a, b) => {
      const order = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
      return order[a.priority] - order[b.priority];
    })
    .slice(0, 5), [activeTasks]);

  const pickedTasks = useMemo(() => {
    const q = taskPickerQuery.trim().toLowerCase();
    const sorted = [...activeTasks].sort((a, b) => {
      const order = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };
      return (order[a.priority] - order[b.priority]) || a.title.localeCompare(b.title);
    });
    if (!q) return sorted;
    return sorted.filter(t =>
      t.title.toLowerCase().includes(q) || (t.projectName || '').toLowerCase().includes(q)
    );
  }, [activeTasks, taskPickerQuery]);

  const projectsInfo = useMemo(() => {
    const map = new Map<number, { id: number; name: string; color: string; active: number; done: number; total: number }>();
    board.tasks.forEach(t => {
      if (t.projectId == null) return;
      const pid = t.projectId;
      const cur = map.get(pid) || { id: pid, name: t.projectName || 'Project', color: t.color || 'hsl(var(--label-blue))', active: 0, done: 0, total: 0 };
      if (t.color) cur.color = t.color;
      if (t.projectName) cur.name = t.projectName;
      cur.total += 1;
      if (doneColIds.includes(t.columnId) || t.completed) cur.done += 1;
      else cur.active += 1;
      map.set(pid, cur);
    });
    board.columns.forEach(c => {
      if (c.projectId == null) return;
      const cur = map.get(c.projectId);
      if (cur && c.color && c.color !== 'hsl(var(--muted-foreground))') cur.color = c.color;
    });
    return [...map.values()];
  }, [board, doneColIds]);

  const weekDays = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(dateLocale(), { weekday: 'narrow' });
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 1 + i)));
  }, [language]);
  const weeklyData = useMemo(() => {
    const data = new Array(7).fill(0);
    const today = new Date();
    const dayOfWeek = today.getDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const startOfWeek = new Date(today);
    startOfWeek.setHours(0, 0, 0, 0);
    startOfWeek.setDate(today.getDate() + mondayOffset);
    for (const task of board.tasks) {
      const col = board.columns.find(c => c.id === task.columnId);
      const isCompleted = Boolean(task.completed || col?.title?.toLowerCase() === 'completed');
      if (!isCompleted) continue;
      const completionSource = task.completedAt ?? task.updatedAt;
      if (!completionSource) continue;
      const completedAt = new Date(completionSource);
      if (Number.isNaN(completedAt.getTime())) continue;
      const dayStart = new Date(completedAt);
      dayStart.setHours(0, 0, 0, 0);
      const dayIndex = Math.floor((dayStart.getTime() - startOfWeek.getTime()) / (24 * 60 * 60 * 1000));
      if (dayIndex >= 0 && dayIndex <= 6) data[dayIndex] += 1;
    }
    return data;
  }, [board.tasks, board.columns]);

  const maxWeekly = Math.max(...weeklyData, 1);
  const peakDay = weeklyData.indexOf(Math.max(...weeklyData));

  const tier: DashboardWidgetTier = user?.subscriptionTier === 'pro'
    ? 'pro'
    : user?.subscriptionTier === 'premium'
      ? 'premium'
      : 'free';
  const planTier = normalizePlanTier(tier);
  const maxWidgets = PLAN_LIMITS.widgets[planTier];
  const isWidgetLimitReached = layout.length >= maxWidgets;
  const TIER_RANK: Record<DashboardWidgetTier, number> = { free: 0, premium: 1, pro: 2 };
  const canAccessTier = (widgetTier: DashboardWidgetTier) => TIER_RANK[tier] >= TIER_RANK[widgetTier];

  const streakDays = useMemo(() => {
    const days = new Set<number>();
    for (const t of board.tasks) {
      if (!isTaskDone(t, doneColIds)) continue;
      const src = t.completedAt || t.updatedAt;
      if (!src) continue;
      const d = new Date(src);
      if (Number.isNaN(d.getTime())) continue;
      days.add(localDayKey(d));
    }
    let streak = 0;
    const cursor = new Date();
    if (!days.has(localDayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
    while (days.has(localDayKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }, [board.tasks, doneColIds]);

  const overdueTasks = useMemo(
    () => activeTasks
      .filter(t => t.dueDate && !Number.isNaN(dueEnd(t).getTime()) && dueEnd(t).getTime() < Date.now())
      .sort((a, b) => dueEnd(a).getTime() - dueEnd(b).getTime()),
    [activeTasks]
  );

  const upcomingDeadlines = useMemo(
    () => activeTasks
      .filter(t => {
        if (!t.dueDate) return false;
        const due = dueEnd(t);
        if (Number.isNaN(due.getTime())) return false;
        const days = (due.getTime() - Date.now()) / DAY_MS;
        return days >= 3 && days <= 7;
      })
      .sort((a, b) => dueEnd(a).getTime() - dueEnd(b).getTime()),
    [activeTasks]
  );

  const recentlyCompleted = useMemo(() => {
    const feed: Array<{ id: string; title: string; time: number; items: string[] }> = [];
    for (const t of board.tasks) {
      if (!isTaskDone(t, doneColIds)) continue;
      const src = t.completedAt || t.updatedAt;
      if (!src) continue;
      const d = new Date(src);
      if (Number.isNaN(d.getTime())) continue;
      const items = t.checklists.flatMap(l => l.items.filter(i => i.completed).map(i => i.text));
      feed.push({ id: t.id, title: t.title, time: d.getTime(), items });
    }
    return feed.sort((a, b) => b.time - a.time).slice(0, 6);
  }, [board.tasks, doneColIds]);

  const priorityBreakdown = useMemo(() => {
    const order: Array<Exclude<Priority, 'none'>> = ['urgent', 'high', 'medium', 'low'];
    return order.map(p => ({
      priority: p,
      count: activeTasks.filter(t => t.priority === p).length,
      className: PRIORITY_CONFIG[p]?.className || 'bg-muted',
    }));
  }, [activeTasks]);

  const advancedInsights = useMemo(() => {
    const completedWithDates: Array<{ start: number; end: number; weekday: number }> = [];
    for (const t of board.tasks) {
      if (!isTaskDone(t, doneColIds)) continue;
      const endSrc = t.completedAt || t.updatedAt;
      if (!endSrc) continue;
      const end = new Date(endSrc);
      if (Number.isNaN(end.getTime())) continue;
      if (t.createdAt) {
        const start = new Date(t.createdAt);
        if (!Number.isNaN(start.getTime()) && end.getTime() >= start.getTime()) {
          completedWithDates.push({ start: start.getTime(), end: end.getTime(), weekday: end.getDay() });
        }
      }
    }
    const avgHours = completedWithDates.length > 0
      ? completedWithDates.reduce((s, c) => s + (c.end - c.start), 0) / completedWithDates.length / 3600000
      : null;
    const weekdayCounts = new Array(7).fill(0);
    for (const c of completedWithDates) weekdayCounts[c.weekday] += 1;
    const busiestIdx = weekdayCounts.indexOf(Math.max(...weekdayCounts));
    const busiestDay = Math.max(...weekdayCounts) > 0
      ? new Intl.DateTimeFormat(dateLocale(), { weekday: 'long' }).format(new Date(2024, 0, 7 + busiestIdx))
      : null;
    const trend30 = new Array(30).fill(0);
    const todayStart = localDayKey(new Date());
    for (const t of board.tasks) {
      if (!isTaskDone(t, doneColIds)) continue;
      const src = t.completedAt || t.updatedAt;
      if (!src) continue;
      const d = new Date(src);
      if (Number.isNaN(d.getTime())) continue;
      const idx = Math.floor((todayStart - localDayKey(d)) / DAY_MS);
      if (idx >= 0 && idx < 30) trend30[29 - idx] += 1;
    }
    return { avgHours, busiestDay, trend30 };
  }, [board.tasks, doneColIds, language]);

  const buildReportSeries = useCallback((metric: ReportMetric, days: number): number[] => {
    const series = new Array(days).fill(0);
    const startKey = localDayKey(new Date()) - (days - 1) * DAY_MS;
    for (const t of board.tasks) {
      const done = isTaskDone(t, doneColIds);
      if (metric === 'checklist' && done) {
        for (const l of t.checklists) {
          for (const item of l.items) {
            if (!item.completed) continue;
            const src = t.completedAt || t.updatedAt;
            if (!src) continue;
            const d = new Date(src);
            if (Number.isNaN(d.getTime())) continue;
            const k = localDayKey(d);
            if (k >= startKey && k <= startKey + (days - 1) * DAY_MS) series[(k - startKey) / DAY_MS] += 1;
          }
        }
      }
      const src = metric === 'created' ? t.createdAt : done ? (t.completedAt || t.updatedAt) : null;
      if (!src) continue;
      const d = new Date(src);
      if (Number.isNaN(d.getTime())) continue;
      const k = localDayKey(d);
      if (k >= startKey && k <= startKey + (days - 1) * DAY_MS) series[(k - startKey) / DAY_MS] += 1;
    }
    return series;
  }, [board.tasks, doneColIds]);

  const [aiState, setAiState] = useState<{ data: any; loading: boolean; error: string | null }>({ data: null, loading: false, error: null });

  const hasAiWidget = useMemo(
    () => layout.some(w => ['ai-score', 'ai-prioritize', 'ai-bottlenecks', 'ai-weekly'].includes(w.type)),
    [layout]
  );

  const loadAiWidgets = useCallback(async () => {
    if (!canAccessTier('pro')) {
      setAiState({ data: null, loading: false, error: null });
      return;
    }
    setAiState(prev => ({ ...prev, loading: true, error: null }));
    try {
      const res = await fetch('/api/ai/pro/dashboard-widgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          language,
          tasks: board.tasks.map(t => ({
            id: t.id,
            title: t.title,
            priority: t.priority,
            status: t.status || (isTaskDone(t, doneColIds) ? 'completed' : 'to_do'),
            completed: isTaskDone(t, doneColIds),
            dueDate: t.dueDate || null,
            dueTime: t.dueTime || null,
            duration: Number(t.duration) || 0,
            projectName: t.projectName || null,
            createdAt: t.createdAt || null,
            completedAt: t.completedAt || null,
            updatedAt: t.updatedAt || null,
          })),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || tr('AI request failed'));
      }
      setAiState({ data: await res.json(), loading: false, error: null });
    } catch (err) {
      setAiState(prev => ({
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : tr('AI request failed. Please try again.'),
      }));
    }
  }, [board.tasks, doneColIds, tier, language, tr]);

  useEffect(() => {
    if (hasAiWidget && firstPaintDone) loadAiWidgets();
  }, [hasAiWidget, firstPaintDone, loadAiWidgets]);

  const stats = [
    { key: 'tasksActive', label: 'Tasks Active', value: activeTasks.length, icon: CheckSquare, accent: 'label-purple' },
    { key: 'completion', label: 'Completion', value: `${completionRate}%`, icon: TrendingUp, accent: 'label-green' },
    { key: 'deepWork', label: 'Deep Work', value: `${(deepFocusMinutes / 60).toFixed(1)}h`, icon: Clock, accent: 'label-blue' },
    { key: 'streak', label: 'Daily Streak', value: `${streakDays}d`, icon: Flame, accent: 'label-orange' },
  ];

  const handleAddTask = () => {
    setShowAddTask(true);
  };

  const hasWidget = (type: DashboardWidgetType) => layout.some(w => w.type === type);

  const removeWidget = (id: string) => {
    markLayoutCustomized(layoutKey);
    markUserChange();
    setLayout(prev => packLayout(prev.filter(w => w.id !== id)));
  };
  const updateWidget = (id: string, patch: Partial<DashboardWidget>) => {
    markLayoutCustomized(layoutKey);
    markUserChange();
    setLayout(prev => resolveCollisions(prev.map(w => w.id === id ? { ...w, ...patch } : w), id));
  };

  const solveLayout = (g: NonNullable<typeof gestureRef.current>, rect: Rect) => {
    const others = layoutRef.current.filter(o => g.mode === 'panel' || o.id !== g.w.id);
    const active: DashboardWidget = g.mode === 'panel'
      ? { id: '__dragging__', type: g.def.type, title: g.def.title, col: rect.col, row: rect.row, w: rect.w, h: rect.h }
      : { ...g.w, col: rect.col, row: rect.row, w: rect.w, h: rect.h };
    // Place the dragged widget at its target first and push colliding widgets
    // down, so moving upward never fights the user.
    const rest = [...others].sort((a, b) => (a.row - b.row) || (a.col - b.col));
    const placed: DashboardWidget[] = [active];
    for (const w of rest) {
      let cur = { ...w };
      let guard = 0;
      while (guard < 200) {
        const hit = placed.find(o => intersects(cur, o));
        if (!hit) break;
        cur.row = hit.row + hit.h;
        guard += 1;
      }
      placed.push(cur);
    }
    const widgets = packLayout(placed, active.id);
    const solved = widgets.find(o => o.id === active.id) ?? active;
    return { widgets, activeRect: { col: solved.col, row: solved.row, w: solved.w, h: solved.h } };
  };

  const stopAutoScroll = () => {
    if (autoScrollRaf.current) cancelAnimationFrame(autoScrollRaf.current);
    autoScrollRaf.current = 0;
  };

  const startAutoScroll = () => {
    if (autoScrollRaf.current) return;
    const tick = () => {
      const g = gestureRef.current;
      const el = scrollElRef.current;
      if (!g || !el) { autoScrollRaf.current = 0; return; }
      const r = el.getBoundingClientRect();
      const margin = 70;
      let dy = 0;
      if (g.lastY < r.top + margin) dy = -((r.top + margin - g.lastY) / margin) * 22;
      else if (g.lastY > r.bottom - margin) dy = ((g.lastY - (r.bottom - margin)) / margin) * 22;
      if (dy !== 0) {
        el.scrollTop = clamp(el.scrollTop + dy, 0, Math.max(0, el.scrollHeight - el.clientHeight));
        onGestureMove({ clientX: g.lastX, clientY: g.lastY } as PointerEvent);
      }
      autoScrollRaf.current = requestAnimationFrame(tick);
    };
    autoScrollRaf.current = requestAnimationFrame(tick);
  };

  const onGestureMove = (e: PointerEvent) => {
    const g = gestureRef.current;
    const el = gridRef.current;
    if (!g || !el) return;
    g.lastX = e.clientX;
    g.lastY = e.clientY;
    const bounds = el.getBoundingClientRect();
    const tol = 24;
    // Allow dragging below the grid's bottom edge so widgets can be moved
    // beneath everything else (the grid grows as the drag goes further down).
    if (e.clientX < bounds.left - tol || e.clientX > bounds.right + tol) {
      cancelGesture();
      return;
    }
    let rect: Rect;
    if (g.mode === 'resize') {
      const def = WIDGET_DEFS.find(d => d.type === g.w.type);
      const limits = { minW: def?.minW, minH: def?.minH, maxW: def?.maxW, maxH: def?.maxH };
      rect = resizeWidget({ col: g.col, row: g.row, w: g.ww, h: g.hh },
        e.clientX - g.sx, e.clientY - bounds.top - g.sy, bounds.width, limits);
    } else {
      rect = moveWidgetFromGrab(e.clientX, e.clientY, bounds, { x: g.grabX, y: g.grabY },
        { col: g.col, row: g.row, w: g.ww, h: g.hh });
    }
    const { widgets, activeRect } = solveLayout(g, rect);
    draftRef.current = activeRect;
    setDraft(activeRect);
    setPreviewLayout(widgets);
  };

  const onGestureEnd = () => {
    const g = gestureRef.current;
    window.removeEventListener('pointermove', onGestureMove);
    window.removeEventListener('pointerup', onGestureEnd);
    window.removeEventListener('pointercancel', cancelGesture);
    window.removeEventListener('keydown', onGestureKey);
    stopAutoScroll();
    const finalRect = draftRef.current;
    gestureRef.current = null;
    draftRef.current = null;
    setDraft(null);
    setPreviewLayout(null);
    setActiveDragId(null);
    if (g && finalRect) {
      markLayoutCustomized(layoutKey);
      markUserChange();
      const solved = solveLayout(g, finalRect).widgets;
      if (g.mode === 'panel') {
        const def = g.def;
        const widget: DashboardWidget = { ...finalRect, id: genKey(), type: def.type, title: def.title };
        setLayout(packLayout(solved.map(item => item.id === '__dragging__' ? widget : item)));
      } else {
        setLayout(g.mode === 'resize' ? solved : packLayout(solved));
      }
    }
  };

  const cancelGesture = () => {
    const g = gestureRef.current;
    if (!g) return;
    window.removeEventListener('pointermove', onGestureMove);
    window.removeEventListener('pointerup', onGestureEnd);
    window.removeEventListener('pointercancel', cancelGesture);
    window.removeEventListener('keydown', onGestureKey);
    stopAutoScroll();
    gestureRef.current = null;
    panelPendingRef.current = null;
    draftRef.current = null;
    setDraft(null);
    setPreviewLayout(null);
    setActiveDragId(null);
    setSuppressMotion(true);
    requestAnimationFrame(() => setSuppressMotion(false));
  };

  const onGestureKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') cancelGesture();
  };

  const startGesture = (e: React.PointerEvent, widget: DashboardWidget, mode: 'move' | 'resize') => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = gridRef.current;
    if (!el || el.clientWidth <= 0) return;
    const bounds = el.getBoundingClientRect();
    const grab = getWidgetGrab(e.clientX, e.clientY, bounds, widget);
    gestureRef.current = { mode, w: widget, sx: e.clientX, sy: e.clientY - bounds.top, lastX: e.clientX, lastY: e.clientY, col: widget.col, row: widget.row, ww: widget.w, hh: widget.h, grabX: grab.x, grabY: grab.y };
    const start: Rect = { col: widget.col, row: widget.row, w: widget.w, h: widget.h };
    draftRef.current = start;
    setDraft(start);
    setActiveDragId(widget.id);
    setSuppressMotion(false);
    const solved = solveLayout(gestureRef.current, start);
    setPreviewLayout(solved.widgets);
    window.addEventListener('pointermove', onGestureMove);
    window.addEventListener('pointerup', onGestureEnd);
    window.addEventListener('pointercancel', cancelGesture);
    window.addEventListener('keydown', onGestureKey);
    startAutoScroll();
  };

  const onPanelItemPointerDown = (def: WidgetDef) => (e: React.PointerEvent) => {
    if (hasWidget(def.type)) return;
    if (e.button !== 0) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const source = e.currentTarget.getBoundingClientRect();
    panelPendingRef.current = { def, sx, sy, grabX: sx - source.left, grabY: sy - source.top };
    const onMove = (ev: PointerEvent) => {
      const p = panelPendingRef.current;
      if (!p) return;
      if (Math.hypot(ev.clientX - p.sx, ev.clientY - p.sy) < 6) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      panelPendingRef.current = null;
      setPanelClosing(true);
      window.setTimeout(() => { setShowCustomize(false); setPanelClosing(false); }, 200);
      const bounds = gridRef.current?.getBoundingClientRect();
      if (!bounds || bounds.width <= 0) return;
      const dimensions = normalizeWidget({ col: 1, row: 1, w: p.def.w, h: p.def.h }, { minW: p.def.minW, minH: p.def.minH, maxW: p.def.maxW, maxH: p.def.maxH });
      gestureRef.current = { mode: 'panel', def: p.def, sx, sy, lastX: ev.clientX, lastY: ev.clientY, col: 1, row: 1, ww: dimensions.w, hh: dimensions.h, grabX: p.grabX, grabY: p.grabY };
      setActiveDragId('__dragging__');
      setSuppressMotion(false);
      const rect = moveWidgetFromGrab(ev.clientX, ev.clientY, bounds, { x: p.grabX, y: p.grabY }, dimensions);
      const solved = solveLayout(gestureRef.current, rect);
      draftRef.current = solved.activeRect;
      setDraft(solved.activeRect);
      setPreviewLayout(solved.widgets);
      window.addEventListener('pointermove', onGestureMove);
      window.addEventListener('pointerup', onGestureEnd);
      window.addEventListener('pointercancel', cancelGesture);
      window.addEventListener('keydown', onGestureKey);
      startAutoScroll();
    };
    const onUp = () => {
      panelPendingRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const renderWidgetBody = (widget: DashboardWidget, density: WidgetDensity = 'medium') => {
    const def = WIDGET_DEFS.find(d => d.type === widget.type);
    const accent = def?.accent || 'label-blue';
    const isLarge = widget.w >= 8 || widget.h >= 6;
    if (def && !canAccessTier(def.tier)) return <LockedWidget tierLabel={def.tier === 'pro' ? 'Pro' : 'Premium'} onUpgrade={() => navigate('/pricing')} />;
    switch (widget.type) {
      case 'stats': {
        if (density === 'tiny' || density === 'small') {
          // Compact strip: the four headline numbers only (plus their trend at 2 rows).
          const compactTrend: Record<string, { text: string; up: boolean }> = {
            tasksActive: { text: overdueTasks.length > 0 ? tr('{{count}} overdue', { count: overdueTasks.length }) : tr('All on time'), up: overdueTasks.length === 0 },
            completion: { text: `${completedTasks.length}/${board.tasks.length}`, up: completionRate >= 50 },
            deepWork: { text: tr('{{min}}m today', { min: deepFocusMinutes }), up: deepFocusMinutes >= 30 },
            streak: { text: streakDays > 0 ? tr('Keep it going') : tr('Finish one task today'), up: streakDays > 0 },
          };
          return (
            <div className="grid grid-cols-4 gap-2 min-w-0">
              {stats.map(stat => {
                const Icon = stat.icon;
                const tr2 = compactTrend[stat.key];
                return (
                  <button
                    key={stat.key}
                    type="button"
                    onClick={() => navigate('/tasks')}
                    className="flex items-center gap-2 min-w-0 rounded-lg px-1.5 py-1 text-left hover:bg-muted/50 transition-colors"
                  >
                    <span className="w-7 h-7 rounded-md flex items-center justify-center shrink-0" style={{ background: `hsl(var(--${stat.accent}) / 0.12)` }}>
                      <Icon className="w-3.5 h-3.5" style={{ color: `hsl(var(--${stat.accent}))` }} />
                    </span>
                    <span className="flex flex-col min-w-0">
                      <span className="text-lg font-black text-foreground leading-none tabular-nums">{stat.value}</span>
                      <span className="text-[10px] text-muted-foreground truncate mt-0.5">{tr(stat.label)}</span>
                      {density === 'small' && tr2 && (
                        <span className={`text-[10px] font-semibold truncate ${tr2.up ? 'text-emerald-600' : 'text-amber-600'}`}>{tr2.text}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        }
        const statsDetails: Record<string, { sub: string; trend: string; trendUp: boolean | null }> = {
          tasksActive: {
            sub: tr('{{overdue}} overdue · {{upcoming}} due in 3–7d', { overdue: overdueTasks.length, upcoming: upcomingDeadlines.length }),
            trend: overdueTasks.length > 0 ? tr('{{count}} overdue dragging this', { count: overdueTasks.length }) : tr('All active tasks on time'),
            trendUp: overdueTasks.length === 0,
          },
          completion: {
            sub: `${completedTasks.length}/${board.tasks.length} · ${tr(completionRate < 50 ? 'below 50% mark' : 'above 50% mark')}`,
            trend: completionRate < 40
              ? tr('Overdue backlog slowing velocity')
              : completionRate >= 70
                ? tr('Strong execution pace')
                : tr('Steady at {{pct}}%', { pct: completionRate }),
            trendUp: completionRate >= 50,
          },
          deepWork: {
            sub: tr('{{min}}m today · {{hrs}}h total', { min: deepFocusMinutes, hrs: (deepFocusMinutes / 60).toFixed(1) }),
            trend: deepFocusMinutes >= 30 ? tr('On pace for focus goal') : tr('Log a focus block today'),
            trendUp: deepFocusMinutes >= 30,
          },
          streak: {
            sub: streakDays > 0 ? tr('{{days}}d active streak', { days: streakDays }) : tr('No streak yet'),
            trend: streakDays >= 3 ? tr('{{days}}-day closure roll', { days: streakDays }) : streakDays > 0 ? tr('One more day extends it') : tr('Finish one task today'),
            trendUp: streakDays > 0,
          },
        };
        const highActive = activeTasks.filter(t => t.priority === 'urgent' || t.priority === 'high').length;
        const unscheduledActive = activeTasks.filter(t => !t.dueDate).length;
        return (
          <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold">
                <span className="text-muted-foreground">{tr('7-day velocity')}:</span>
                <span className="rounded-full bg-primary/10 text-primary px-2 py-0.5">
                  {comparePeriodCounts(board.tasks, x => x.completedAt || x.updatedAt, 7, '', tr('vs prev 7d'), x => Boolean(x.completed)).label}
                </span>
              </div>
              <button type="button" onClick={() => navigate('/tasks')} className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1">
                {tr('Open Tasks')} <ArrowRight className="w-3 h-3" />
              </button>
            </div>
            <div className={`grid grid-cols-2 ${widget.w >= 8 ? 'lg:grid-cols-4' : ''} gap-3 mt-1`}>
              {stats.map((stat) => {
                const Icon = stat.icon;
                const det = statsDetails[stat.key] || { sub: '', trend: '', trendUp: null };
                return (
                  <div key={stat.key} className="rounded-xl p-3.5 bg-card border border-border transition-all duration-300 hover:shadow-sm flex flex-col">
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center mb-2.5" style={{ background: `hsl(var(--${stat.accent}) / 0.12)` }}>
                      <Icon className="w-4 h-4" style={{ color: `hsl(var(--${stat.accent}))` }} />
                    </div>
                    <p className="text-2xl font-black text-foreground leading-none">{stat.value}</p>
                    <p className="text-xs text-muted-foreground mt-1.5 font-medium">{tr(stat.label)}</p>
                    {widget.h > 2 && <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{det.sub}</p>}
                    <div className={`mt-2 flex items-center gap-1 text-[10px] font-bold ${det.trendUp === null ? 'text-muted-foreground' : det.trendUp ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {det.trendUp === true ? <TrendingUp className="w-3 h-3 shrink-0" /> : det.trendUp === false ? <TrendingDown className="w-3 h-3 shrink-0" /> : null}
                      <span>{det.trend}</span>
                    </div>
                  </div>
                );
              })}
            </div>
            {widget.h > 2 && (
            <WidgetInsightBlock
              heading={tr('Key insights')}
              summary={tr('{{completed}} of {{total}} tasks done ({{pct}}%), leaving {{active}} open across {{projects}} projects.', {
                completed: completedTasks.length,
                total: board.tasks.length,
                pct: completionRate,
                active: activeTasks.length,
                projects: projectsInfo.length,
              })}
              detail={tr('{{overdue}} overdue and {{urgent}} urgent/high active deliverables require attention first; {{unscheduled}} active tasks have no due date yet.', {
                overdue: overdueTasks.length,
                urgent: highActive,
                unscheduled: unscheduledActive,
              })}
              action={overdueTasks.length > 0
                ? tr('Clear {{count}} overdue deliverable(s) first to eliminate schedule drag and unblock downstream goals.', { count: overdueTasks.length })
                : tr('Protect morning focus blocks for {{count}} urgent/high priority task(s) before handling routine messages.', { count: highActive })}
              actionLabel={tr('Next action')}
              tone={overdueTasks.length > 0 ? 'warning' : 'primary'}
            />
            )}
          </div>
        );
      }
      case 'tasks': {
        const urgentCount = activeTasks.filter(t => t.priority === 'urgent').length;
        const highCount = activeTasks.filter(t => t.priority === 'high').length;
        const overduePri = priorityTasks.filter(t => t.dueDate && dueEnd(t) && dueEnd(t)!.getTime() < Date.now()).length;
        return (
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] text-muted-foreground">
                {tr('{{shown}} prioritized · {{urgent}} urgent · {{unpri}} unprioritized', {
                  shown: priorityTasks.length,
                  urgent: urgentCount,
                  unpri: Math.max(0, activeTasks.length - priorityTasks.length),
                })}
              </span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${overduePri > 0 ? 'bg-red-500/15 text-red-600' : 'bg-emerald-500/15 text-emerald-600'}`}>
                {overduePri > 0 ? tr('{{count}} overdue', { count: overduePri }) : tr('On track')}
              </span>
            </div>
            {priorityTasks.length === 0 ? (
              <div className="text-center py-6">
                <CheckSquare className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No priority tasks. Add some to get started!')}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{tr('Assign a priority to any task and it appears here ranked urgent to low.')}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {priorityTasks.map((task, i) => {
                  const col = board.columns.find(c => c.id === task.columnId);
                  const config = task.priority !== 'none' ? PRIORITY_CONFIG[task.priority] : null;
                  return (
                    <div key={task.id} className="flex items-center gap-3 p-2.5 rounded-lg cursor-pointer transition-all duration-200 hover:bg-muted/30 hover:shadow-sm animate-fade-in"
                      style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))', animationDelay: `${i * 50}ms` }}
                      onClick={() => navigate('/tasks')}
                    >
                      {config && (
                        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${config.className} text-primary-foreground`}>
                          {tr(config.label)}
                        </span>
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{task.title}</p>
                        {task.description && <p className="text-xs text-muted-foreground truncate mt-0.5">{task.description}</p>}
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-medium border border-border text-muted-foreground bg-muted/50">
                        {col?.title}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
            <WidgetInsightBlock
              heading={tr('Workload mix')}
              summary={tr('Showing top {{shown}} prioritized tasks out of {{active}} active ({{urgent}} urgent, {{high}} high).', {
                shown: priorityTasks.length,
                active: activeTasks.length,
                urgent: urgentCount,
                high: highCount,
              })}
              detail={overduePri > 0
                ? tr('{{count}} priority item(s) already passed their due date and risk cascading delays.', { count: overduePri })
                : tr('All listed top-priority deliverables remain inside their target schedule window.')}
              action={overduePri > 0
                ? tr('Launch a Deep Work block on the top overdue item right now before checking routine messages.')
                : tr('Pick the #1 task above and start a focused timer session to keep queue velocity high.')}
              actionLabel={tr('Next action')}
              tone={overduePri > 0 ? 'danger' : 'neutral'}
            />
            <button
              className="w-full mt-3 py-2 text-sm font-bold rounded-lg flex items-center justify-center gap-2 text-white transition-all duration-200 hover:scale-[1.01]"
              style={{ background: 'hsl(var(--primary))', boxShadow: '0 8px 18px -12px hsl(228 25% 25% / 0.4)' }}
              onClick={() => setShowTaskPicker(true)}
            >
              <Zap className="w-4 h-4" /> {tr('Start Deep Work')}
            </button>
          </div>
        );
      }
      case 'projects': {
        const avgProjPct = projectsInfo.length > 0 ? Math.round(projectsInfo.reduce((s, p) => s + (p.total > 0 ? p.done / p.total : 0), 0) / projectsInfo.length * 100) : 0;
        const atRisk = projectsInfo.filter(p => p.total > 0 && p.done / p.total < 0.3).length;
        const totalProjTasks = projectsInfo.reduce((s, p) => s + p.total, 0);
        const totalProjDone = projectsInfo.reduce((s, p) => s + p.done, 0);
        return (
          <div>
            {projectsInfo.length === 0 ? (
              <div className="text-center py-6">
                <FolderOpen className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No projects yet')}</p>
                <button onClick={() => navigate('/projects')} className="text-xs text-primary hover:underline mt-2">{tr('Create one')}</button>
                <p className="text-[11px] text-muted-foreground mt-2">{tr('Create a project to group tasks and track completion as a cohort.')}</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-muted-foreground">{tr('{{count}} active · avg {{pct}}%', { count: projectsInfo.length, pct: avgProjPct })}</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${atRisk > 0 ? 'bg-amber-500/15 text-amber-600' : 'bg-emerald-500/15 text-emerald-600'}`}>
                    {atRisk > 0 ? tr('{{count}} lagging', { count: atRisk }) : tr('On track')}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {projectsInfo.slice(0, isLarge ? 12 : 6).map(p => {
                    const pct = p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
                    return (
                      <button key={p.id} onClick={() => navigate('/projects')}
                        className="w-full flex items-center gap-2 p-2 rounded-lg text-left transition-all hover:bg-muted/30 hover:shadow-sm"
                        style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}
                      >
                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-medium text-foreground truncate">{p.name}</span>
                          <span className="block text-[10px] text-muted-foreground">{p.done}/{p.total} · {pct}%</span>
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border border-border text-muted-foreground bg-muted/50">
                          {tr('{{count}} active', { count: p.active })}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <WidgetInsightBlock
                  heading={tr('Breakdown')}
                  summary={tr('Across {{count}} active projects, {{done}}/{{total}} deliverables are done ({{avg}}% average project rate).', {
                    count: projectsInfo.length,
                    done: totalProjDone,
                    total: totalProjTasks,
                    avg: avgProjPct,
                  })}
                  detail={atRisk > 0
                    ? tr('{{count}} project(s) sit below 30% completion and lag the rest of your portfolio.', { count: atRisk })
                    : tr('No projects sit below the 30% threshold — portfolio execution is distributed evenly.')}
                  action={atRisk > 0
                    ? tr('Pick the lowest-completion lagging project and schedule two concrete task closures this week.')
                    : tr('Advance active milestones across remaining projects so none drift behind.')}
                  actionLabel={tr('Next action')}
                  tone={atRisk > 0 ? 'warning' : 'neutral'}
                />
              </>
            )}
          </div>
        );
      }
      case 'project-tasks': {
        const proj = projectsInfo.find(p => p.id === widget.projectId) || projectsInfo[0];
        const projTasks = proj
          ? board.tasks.filter(t => t.projectId === proj.id && !(doneColIds.includes(t.columnId) || t.completed)).slice(0, 6)
          : [];
        const totalInProj = proj ? board.tasks.filter(t => t.projectId === proj.id).length : 0;
        const doneInProj = proj ? board.tasks.filter(t => t.projectId === proj.id && isTaskDone(t, doneColIds)).length : 0;
        const pctInProj = totalInProj > 0 ? Math.round((doneInProj / totalInProj) * 100) : 0;
        const overdueInProj = proj ? board.tasks.filter(t => t.projectId === proj.id && t.dueDate && dueEnd(t) && dueEnd(t)!.getTime() < Date.now() && !isTaskDone(t, doneColIds)).length : 0;
        return (
          <div>
            {projectsInfo.length === 0 ? (
              <div className="text-center py-6">
                <p className="text-sm text-muted-foreground">{tr('No projects yet')}</p>
              </div>
            ) : (
              <>
                <div className="mb-3 pt-1">
                  <Select
                    value={String(widget.projectId ?? proj?.id ?? '')}
                    onValueChange={v => {
                      const n = Number(v);
                      updateWidget(widget.id, { projectId: Number.isFinite(n) && n > 0 ? n : null });
                    }}
                  >
                    <SelectTrigger className="w-full rounded-lg px-3 py-2 text-sm font-medium text-foreground h-auto bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {projectsInfo.map(p => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {projTasks.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-5">{tr('No open tasks in this project')}</p>
                ) : (
                  <div className="space-y-1.5">
                    {projTasks.map(t => {
                      const col = board.columns.find(c => c.id === t.columnId);
                      const cfg = t.priority !== 'none' ? PRIORITY_CONFIG[t.priority] : null;
                      return (
                        <div key={t.id} className="flex items-center gap-2 p-2 rounded-lg"
                          style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                          <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${cfg?.className || 'bg-muted'} text-primary-foreground`}>
                            {cfg ? tr(cfg.label) : tr('Open')}
                          </span>
                          <span className="flex-1 min-w-0 text-xs font-medium text-foreground truncate">{t.title}</span>
                          {col && (
                            <span className="text-[9px] font-medium px-1.5 py-0.5 rounded-full border border-border text-muted-foreground bg-muted/50">
                              {col.title}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="mt-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-bold text-foreground">
                      {tr('{{done}}/{{total}} done · {{pct}}%', { done: doneInProj, total: totalInProj, pct: pctInProj })}
                    </span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${overdueInProj > 0 ? 'bg-red-500/15 text-red-600' : 'bg-emerald-500/15 text-emerald-600'}`}>
                      {overdueInProj > 0 ? tr('{{count}} overdue', { count: overdueInProj }) : tr('On track')}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'hsl(var(--muted) / 0.6)' }}>
                    <div className="h-full rounded-full transition-all" style={{ width: `${pctInProj}%`, background: overdueInProj > 0 ? 'hsl(var(--label-red))' : 'hsl(var(--label-green))' }} />
                  </div>
                </div>
                <WidgetInsightBlock
                  heading={tr('Status')}
                  summary={tr('{{name}} sits at {{pct}}% completion with {{open}} open deliverable(s) and {{overdue}} overdue.', {
                    name: proj?.name || '',
                    pct: pctInProj,
                    open: Math.max(0, totalInProj - doneInProj),
                    overdue: overdueInProj,
                  })}
                  action={overdueInProj > 0
                    ? tr('Resolve {{count}} overdue item(s) inside {{name}} first so project milestones stay intact.', { count: overdueInProj, name: proj?.name || '' })
                    : tr('Close the highest-priority open task in {{name}} to move completion above {{target}}%.', { name: proj?.name || '', target: Math.min(100, pctInProj + 15) })}
                  actionLabel={tr('Next action')}
                  tone={overdueInProj > 0 ? 'danger' : 'neutral'}
                />
              </>
            )}
          </div>
        );
      }
      case 'insights': {
        const insightTrend = completionRate >= 50 ? 'up' : 'down';
        return (
          <div>
            <div className="flex items-center gap-4">
              <div className="relative w-20 h-20 flex-shrink-0">
                <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                  <circle cx="40" cy="40" r="32" fill="none" strokeWidth="10" style={{ stroke: `hsl(var(--${accent}) / 0.14)` }} />
                  <circle cx="40" cy="40" r="32" fill="none" strokeWidth="10" strokeLinecap="round"
                    strokeDasharray={`${(completionRate / 100) * 201} 201`} style={{ stroke: `hsl(var(--${accent}))` }} />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-sm font-black text-foreground">{completionRate}%</span>
              </div>
              <div className="flex-1 space-y-1.5">
                <p className="text-xs text-muted-foreground">
                  {tr('{{active}} active · {{done}} completed', { active: activeTasks.length, done: completedTasks.length })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {tr('{{projects}} projects · {{overdue}} overdue', { projects: projectsInfo.length, overdue: overdueTasks.length })}
                </p>
                <p className={`text-[11px] font-bold flex items-center gap-1 ${insightTrend === 'up' ? 'text-emerald-600' : 'text-amber-600'}`}>
                  {insightTrend === 'up' ? <TrendingUp className="w-3 h-3 shrink-0" /> : <TrendingDown className="w-3 h-3 shrink-0" />}
                  {insightTrend === 'up'
                    ? tr('Trending up — keep closing')
                    : tr('Trending down — {{count}} overdue dragging rate', { count: overdueTasks.length })}
                </p>
              </div>
            </div>
            <WidgetInsightBlock
              heading={tr('Key insights')}
              summary={tr('{{completed}} of {{total}} tasks done ({{pct}}%), leaving {{active}} open across {{projects}} projects.', {
                completed: completedTasks.length,
                total: board.tasks.length,
                pct: completionRate,
                active: activeTasks.length,
                projects: projectsInfo.length,
              })}
              action={overdueTasks.length > 0
                ? tr('Clear one overdue deliverable today to lift completion above {{target}}%.', { target: Math.min(100, completionRate + 5) })
                : tr('Open full Insights for deeper trend curves, bottleneck checks, and completion velocity.')}
              actionLabel={tr('Next action')}
              tone={overdueTasks.length > 0 ? 'warning' : 'primary'}
            />
            <button onClick={() => navigate('/insights')}
              className="mt-3 w-full py-2 rounded-lg text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-all hover:scale-[1.01]"
              style={{ background: 'hsl(var(--primary))' }}>
              {tr('Open full Insights')} <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        );
      }
      case 'weekly': {
        const totalWeek = weeklyData.reduce((s, v) => s + v, 0);
        const prevWeekAvg = totalWeek > 0 ? (totalWeek / 7).toFixed(1) : '0.0';
        const activeWeekDays = weeklyData.filter(v => v > 0).length;
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-muted-foreground">
                {tr('{{total}} completed · peak {{day}} ({{peakCount}})', { total: totalWeek, day: weekDays[peakDay], peakCount: weeklyData[peakDay] })}
              </span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${totalWeek > 3 ? 'bg-emerald-500/15 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>
                {totalWeek > 3 ? tr('Active week') : tr('Quiet week')}
              </span>
            </div>
            <div className="flex items-end gap-2 h-24 mt-1">
              {weekDays.map((day, i) => {
                const height = weeklyData[i] > 0 ? Math.max(10, (weeklyData[i] / maxWeekly) * 80) : 6;
                return (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1">
                    <div className="w-full">
                      <div className="w-full rounded-t-md transition-all duration-500"
                        style={{
                          height: `${height}px`,
                          background: i === peakDay
                            ? `hsl(var(--${accent}))`
                            : `hsl(var(--${accent}) / 0.20)`,
                          boxShadow: i === peakDay ? `0 8px 18px -10px hsl(var(--${accent}) / 0.45)` : 'none',
                        }}
                      />
                    </div>
                    <span className="text-[10px] text-muted-foreground">{day}</span>
                  </div>
                );
              })}
            </div>
            <WidgetInsightBlock
              heading={tr('Velocity')}
              summary={tr('Closed {{total}} task(s) across {{days}} active day(s) this week (avg {{avg}}/day).', {
                total: totalWeek,
                days: activeWeekDays,
                avg: prevWeekAvg,
              })}
              detail={totalWeek > 0
                ? tr('Peak output landed on {{day}} ({{peak}} completed).', { day: weekDays[peakDay], peak: weeklyData[peakDay] })
                : tr('No completions logged yet this week — closing one task starts the trend line.')}
              action={activeWeekDays < 4
                ? tr('Aim for one steady daily closure so work is distributed evenly across the week.')
                : tr('Keep locking a focus block during the same daily window as your peak day.')}
              actionLabel={tr('Next action')}
              tone="primary"
            />
          </div>
        );
      }
      case 'overdue': {
        const worstOverdue = overdueTasks.length > 0 ? Math.max(...overdueTasks.map(t => Math.floor((Date.now() - dueEnd(t)!.getTime()) / DAY_MS))) : 0;
        const overdueCritical = overdueTasks.filter(t => Math.floor((Date.now() - dueEnd(t)!.getTime()) / DAY_MS) >= 7).length;
        return (
          <div>
            {overdueTasks.length === 0 ? (
              <div className="text-center py-6">
                <CheckCircle2 className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: 'hsl(var(--label-green))' }} />
                <p className="text-sm text-muted-foreground">{tr('All caught up — no overdue tasks!')}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{tr('Zero overdue tasks — every scheduled deadline is currently protected from timeline drift.')}</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-muted-foreground">
                    {tr('{{count}} overdue · oldest {{days}}d late', { count: overdueTasks.length, days: worstOverdue })}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-600">
                    {tr('{{pct}}% completion', { pct: completionRate })}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {overdueTasks.slice(0, isLarge ? 10 : 5).map(t => {
                    const overdueDays = Math.max(1, Math.floor((Date.now() - dueEnd(t).getTime()) / DAY_MS));
                    const cfg = t.priority !== 'none' ? PRIORITY_CONFIG[t.priority] : null;
                    return (
                      <div key={t.id} className="flex items-center gap-2 p-2 rounded-lg"
                        style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                        <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" style={{ color: 'hsl(var(--label-red))' }} />
                        <span className="flex-1 min-w-0 text-xs font-medium text-foreground truncate">{t.title}</span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full text-white" style={{ background: 'hsl(var(--label-red))' }}>
                          {cfg ? tr(cfg.label) : tr('Open')} · {tr('{{days}}d late', { days: overdueDays })}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <WidgetInsightBlock
                  heading={tr('Schedule health')}
                  summary={tr('{{count}} overdue task(s) need triage ({{critical}} stalled 7+ days, oldest slip {{maxDays}}d).', {
                    count: overdueTasks.length,
                    critical: overdueCritical,
                    maxDays: worstOverdue,
                  })}
                  action={tr('Knock out the shortest overdue item first and set realistic target dates on blocked work.')}
                  actionLabel={tr('Next action')}
                  tone="danger"
                />
              </>
            )}
            {overdueTasks.length > 5 && (
              <p className="text-[10px] text-muted-foreground text-center mt-2">{tr('+{{count}} more overdue', { count: overdueTasks.length - 5 })}</p>
            )}
          </div>
        );
      }
      case 'deadlines': {
        const soonestDays = upcomingDeadlines.length > 0 ? Math.max(1, Math.ceil((dueEnd(upcomingDeadlines[0]).getTime() - Date.now()) / DAY_MS)) : 0;
        const urgentUpcoming = upcomingDeadlines.filter(t => t.priority === 'urgent' || t.priority === 'high').length;
        return (
          <div>
            {upcomingDeadlines.length === 0 ? (
              <div className="text-center py-6">
                <Flag className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No deadlines in the next 7 days')}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{tr('Clear runway — use it to close overdue items or plan ahead.')}</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-muted-foreground">
                    {tr('{{count}} due in 3–7 days · soonest in {{days}}d', { count: upcomingDeadlines.length, days: soonestDays })}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600">{tr('Upcoming')}</span>
                </div>
                <div className="space-y-1.5">
                  {upcomingDeadlines.slice(0, isLarge ? 10 : 5).map(t => {
                    const days = Math.max(1, Math.ceil((dueEnd(t).getTime() - Date.now()) / DAY_MS));
                    const cfg = t.priority !== 'none' ? PRIORITY_CONFIG[t.priority] : null;
                    return (
                      <div key={t.id} className="flex items-center gap-2 p-2 rounded-lg"
                        style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                        <Flag className="w-3.5 h-3.5 flex-shrink-0" style={{ color: `hsl(var(--${accent}))` }} />
                        <span className="flex-1 min-w-0 text-xs font-medium text-foreground truncate">{t.title}</span>
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${cfg?.className || 'bg-muted'} text-primary-foreground shrink-0`}>
                          {cfg ? tr(cfg.label) : ''} {days}d
                        </span>
                      </div>
                    );
                  })}
                </div>
                <WidgetInsightBlock
                  heading={tr('Schedule health')}
                  summary={tr('{{count}} tasks due in 3–7 days ({{urgent}} high/urgent priority). Front-load dependencies early so deadlines do not become overdue.', {
                    count: upcomingDeadlines.length,
                    urgent: urgentUpcoming,
                  })}
                  action={tr('Lock calendar time today for the item due in {{days}} day(s) before week-end crunch.', { days: soonestDays })}
                  actionLabel={tr('Next action')}
                  tone="warning"
                />
              </>
            )}
          </div>
        );
      }
      case 'project-progress': {
        const avgPct = projectsInfo.length > 0 ? Math.round(projectsInfo.reduce((s, p) => s + (p.total > 0 ? (p.done / p.total) * 100 : 0), 0) / projectsInfo.length) : 0;
        const strongest = projectsInfo.length > 0 ? projectsInfo.reduce((a, b) => (a.done / Math.max(1, a.total)) > (b.done / Math.max(1, b.total)) ? a : b) : null;
        const weakest = projectsInfo.length > 0 ? projectsInfo.reduce((a, b) => (a.done / Math.max(1, a.total)) < (b.done / Math.max(1, b.total)) ? a : b) : null;
        return (
          <div className="space-y-2.5 mt-1">
            {projectsInfo.length === 0 ? (
              <div className="text-center py-6">
                <FolderOpen className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No projects yet')}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{tr('Create a project and assign tasks to it to see its breakdown here.')}</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted-foreground">{tr('Avg {{pct}}% · {{count}} projects', { pct: avgPct, count: projectsInfo.length })}</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${avgPct >= 60 ? 'bg-emerald-500/15 text-emerald-600' : 'bg-amber-500/15 text-amber-600'}`}>
                    {avgPct >= 60 ? tr('On track') : tr('Lagging')}
                  </span>
                </div>
                {projectsInfo.slice(0, isLarge ? 12 : 6).map(p => {
                  const pct = p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
                  return (
                    <div key={p.id}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-foreground truncate">
                          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                          {p.name}
                        </span>
                        <span className="text-[10px] font-semibold text-muted-foreground">{pct}% · {p.done}/{p.total}</span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'hsl(var(--muted) / 0.6)' }}>
                        <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: pct >= 70 ? 'hsl(var(--label-green))' : pct >= 40 ? 'hsl(var(--label-yellow))' : 'hsl(var(--label-red))' }} />
                      </div>
                    </div>
                  );
                })}
                <WidgetInsightBlock
                  heading={tr('Breakdown')}
                  summary={strongest && weakest
                    ? tr('Leading project: {{leader}} ({{leaderPct}}%) vs trailing: {{trailer}} ({{trailerPct}}%).', {
                        leader: strongest.name,
                        leaderPct: Math.round((strongest.done / Math.max(1, strongest.total)) * 100),
                        trailer: weakest.name,
                        trailerPct: Math.round((weakest.done / Math.max(1, weakest.total)) * 100),
                      })
                    : tr('Portfolio average stands at {{pct}}%.', { pct: avgPct })}
                  action={weakest
                    ? tr('Schedule one dedicated block for {{name}} to raise overall project parity.', { name: weakest.name })
                    : tr('Keep closing open deliverables evenly across projects.')}
                  actionLabel={tr('Next action')}
                />
              </>
            )}
          </div>
        );
      }
      case 'recently-completed': {
        const totalRC = recentlyCompleted.length;
        const withItems = recentlyCompleted.filter(r => r.items.length > 0).length;
        const latest = recentlyCompleted[0];
        return (
          <div>
            {recentlyCompleted.length === 0 ? (
              <div className="text-center py-6">
                <History className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No completed tasks yet')}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{tr('Finish a task or checklist item and it appears here.')}</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-muted-foreground">
                    {tr('{{total}} recent · {{withItems}} with checklist', { total: totalRC, withItems })}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600">
                    {totalRC >= 3 ? tr('Strong') : tr('Active')}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {recentlyCompleted.map(r => (
                    <div key={r.id} className="p-2 rounded-lg"
                      style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" style={{ color: 'hsl(var(--label-green))' }} />
                        <span className="flex-1 min-w-0 text-xs font-medium text-foreground truncate">{r.title}</span>
                        <span className="text-[9px] font-medium text-muted-foreground shrink-0">{timeAgo(r.time)}</span>
                      </div>
                      {r.items.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5 pl-5">
                          {r.items.slice(0, 3).map((item, i) => (
                            <span key={i} className="text-[9px] px-1.5 py-0.5 rounded-full border border-border text-muted-foreground bg-muted/50">
                              {item}
                            </span>
                          ))}
                          {r.items.length > 3 && (
                            <span className="text-[9px] text-muted-foreground">{tr('+{{count}} more', { count: r.items.length - 3 })}</span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <WidgetInsightBlock
                  heading={tr('Velocity')}
                  summary={tr('Last {{count}} completed deliverable(s) finished ({{withItems}} including checklist closures); latest "{{title}}" {{when}}.', {
                    count: totalRC,
                    withItems,
                    title: latest.title,
                    when: timeAgo(latest.time),
                  })}
                  action={tr('Maintain daily momentum by breaking the next active task into small checkable milestones.')}
                  actionLabel={tr('Next action')}
                  tone="primary"
                />
              </>
            )}
          </div>
        );
      }
      case 'priority-breakdown': {
        const maxCount = Math.max(...priorityBreakdown.map(p => p.count), 1);
        const totalPri = priorityBreakdown.reduce((s, p) => s + p.count, 0);
        const dominant = priorityBreakdown.length > 0 ? priorityBreakdown.reduce((a, b) => a.count > b.count ? a : b) : null;
        const dominantLabel = dominant ? tr(PRIORITY_CONFIG[dominant.priority].label) : '';
        const dominantPct = dominant && totalPri > 0 ? Math.round((dominant.count / totalPri) * 100) : 0;
        const unpriCount = activeTasks.filter(t => t.priority === 'none').length;
        return (
          <div className="mt-1">
            {priorityBreakdown.every(p => p.count === 0) ? (
              <div className="text-center py-6">
                <PieChart className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No prioritized active tasks')}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{tr('Tag active tasks with priorities to see workload distribution here.')}</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-muted-foreground">{tr('{{count}} active task(s) grouped by priority', { count: totalPri })}</span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                    {dominant ? `${dominantPct}% ${dominantLabel}` : ''}
                  </span>
                </div>
                <div className="space-y-2">
                  {priorityBreakdown.map(p => {
                    const pLabel = tr(PRIORITY_CONFIG[p.priority].label);
                    return (
                      <div key={p.priority}>
                        <div className="flex items-center justify-between mb-1">
                          <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                            <span className={`w-2 h-2 rounded-full ${p.className}`} />
                            {pLabel}
                          </span>
                          <span className="text-[10px] font-semibold text-muted-foreground">{p.count} · {Math.round(p.count / totalPri * 100)}%</span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'hsl(var(--muted) / 0.6)' }}>
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${(p.count / maxCount) * 100}%`,
                              background: `hsl(var(--${accent}))`,
                              opacity: p.count === 0 ? 0.25 : 1,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <WidgetInsightBlock
                  heading={tr('Workload mix')}
                  summary={tr('Priority skew: {{dominantPct}}% of prioritized active work sits in {{dominant}} ({{count}}/{{total}} tasks). Balance deep work with quick wins to maintain flow.', {
                    dominantPct,
                    dominant: dominantLabel,
                    count: dominant?.count || 0,
                    total: totalPri,
                  })}
                  detail={unpriCount > 0 ? tr('{{count}} additional active task(s) have no priority tag yet.', { count: unpriCount }) : undefined}
                  action={tr('Close top {{dominant}} items first and triage unprioritized work during daily review.', { dominant: dominantLabel })}
                  actionLabel={tr('Next action')}
                />
              </>
            )}
          </div>
        );
      }
      case 'tags-overview': {
        return <TagsOverviewBody tasks={board.tasks} ctx={{ doneColIds }} />;
      }
      case 'notes-overview': {
        const notes = notesBoard.tasks || [];
        const recentCount = notes.filter(n => { const d = n.createdAt ? new Date(n.createdAt) : null; return d && (Date.now() - d.getTime()) / DAY_MS <= 7; }).length;
        const withMedia = notes.filter(n => (n.attachments?.length || 0) > 0 || (n.images?.length || 0) > 0).length;
        const withChecklists = notes.filter(n => (n.checklists?.length || 0) > 0).length;
        return (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-muted-foreground">
                {tr('{{total}} notes · {{recent}} in last 7 days', { total: notes.length, recent: recentCount })}
              </span>
              <button onClick={() => navigate('/notes')} className="text-[10px] font-bold text-primary hover:underline">{tr('Open Notes')}</button>
            </div>
            {notes.length === 0 ? (
              <div className="text-center py-6">
                <StickyNote className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No notes yet')}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{tr('Create a note to capture ideas and keep them in sight.')}</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-lg" style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                    <p className="text-[11px] font-medium text-muted-foreground">{tr('Total Notes')}</p>
                    <p className="text-xl font-black text-foreground mt-0.5">{notes.length}</p>
                  </div>
                  <div className="p-2.5 rounded-lg" style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                    <p className="text-[11px] font-medium text-muted-foreground">{tr('This Week')}</p>
                    <p className="text-xl font-black text-foreground mt-0.5">{recentCount}</p>
                  </div>
                </div>
                <WidgetInsightBlock
                  heading={tr('Breakdown')}
                  summary={tr('Notes library holds {{total}} notes ({{recent}} added this week, {{media}} with files/images, {{checklists}} with checklists). Convert actionable notes into tracked tasks.', {
                    total: notes.length,
                    recent: recentCount,
                    media: withMedia,
                    checklists: withChecklists,
                  })}
                  action={withChecklists > 0
                    ? tr('Review checklist notes weekly and move unfinished action items onto your main task board.')
                    : tr('Add checklists or file attachments to key notes so ideas turn into trackable work.')}
                  actionLabel={tr('Next action')}
                  tone="primary"
                />
              </>
            )}
          </div>
        );
      }
      case 'recent-notes': {
        const allNotes = notesBoard.tasks || [];
        const notes = [...allNotes].sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()).slice(0, isLarge ? 12 : 6);
        const recentWeek = allNotes.filter(n => n.createdAt && (Date.now() - new Date(n.createdAt).getTime()) <= 7 * DAY_MS).length;
        return (
          <div>
            {notes.length === 0 ? (
              <div className="text-center py-6">
                <FileText className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No recent notes')}</p>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  {notes.map(n => (
                    <button key={n.id} onClick={() => navigate('/notes')} className="w-full text-left p-2 rounded-lg hover:bg-muted/40 transition-colors" style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                      <p className="text-xs font-medium text-foreground truncate">{n.title || tr('Untitled note')}</p>
                      {n.description && <p className="text-[11px] text-muted-foreground truncate mt-0.5">{n.description}</p>}
                      <p className="text-[10px] text-muted-foreground mt-1">{n.createdAt ? new Date(n.createdAt).toLocaleDateString(dateLocale()) : ''}</p>
                    </button>
                  ))}
                </div>
                <WidgetInsightBlock
                  heading={tr('Key insights')}
                  summary={tr('Showing your {{shown}} newest note(s) out of {{total}} saved ({{week}} created in the last 7 days).', {
                    shown: notes.length,
                    total: allNotes.length,
                    week: recentWeek,
                  })}
                  action={tr('Promote actionable reference notes into structured tasks with target due dates.')}
                  actionLabel={tr('Next action')}
                />
              </>
            )}
          </div>
        );
      }
      case 'advanced-insights': {
        const total30 = advancedInsights.trend30.reduce((s, v) => s + v, 0);
        const avg = advancedInsights.avgHours;
        const trendUp = total30 > 5 && avg != null && avg < 24;
        const activeTrendDays = advancedInsights.trend30.filter(v => v > 0).length;
        return (
          <div className="space-y-2.5 mt-1">
            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-lg" style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                <p className="text-[11px] font-medium text-muted-foreground">{tr('Average completion')}</p>
                <p className="text-base font-black text-foreground mt-0.5">
                  {avg != null ? `${avg.toFixed(1)}h` : '—'}
                </p>
                <p className="text-[10px] text-muted-foreground mt-1">
                  {avg == null ? tr('No logs') : avg < 10 ? tr('Fast turnover') : avg < 48 ? tr('Moderate pace') : tr('Long cycle')}
                </p>
              </div>
              <div className="p-2.5 rounded-lg" style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                <p className="text-[11px] font-medium text-muted-foreground">{tr('Busiest day')}</p>
                <p className="text-base font-black text-foreground mt-0.5">{advancedInsights.busiestDay || '—'}</p>
                <p className="text-[10px] text-muted-foreground mt-1">
                  {advancedInsights.busiestDay ? tr('{{count}} completed in the last 30 days', { count: total30 }) : tr('No data yet')}
                </p>
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <p className="text-[11px] font-medium text-muted-foreground">{tr('30-day trend')}</p>
                <p className="text-[10px] font-semibold text-muted-foreground">
                  {tr('{{total}} completed · avg {{avg}}/day', { total: total30, avg: (total30 / 30).toFixed(1) })}
                </p>
              </div>
              <MiniBars values={advancedInsights.trend30} accent={accent} containerClass="h-12" />
            </div>
            <WidgetInsightBlock
              heading={tr('Velocity')}
              summary={tr('Completed {{total}} tasks in 30 days across {{days}} active days; peak on {{peakDate}} ({{peakCount}}).', {
                total: total30,
                days: activeTrendDays,
                peakDate: advancedInsights.busiestDay || '—',
                peakCount: Math.max(...advancedInsights.trend30, 0),
              })}
              action={trendUp
                ? tr('Cycle speed stays healthy under 24h average — keep sizing multi-hour tasks into smaller milestones.')
                : tr('Add smaller subtasks to reduce cycle time per deliverable and activate quieter weekdays.')}
              actionLabel={tr('Next action')}
              tone="primary"
            />
          </div>
        );
      }
      case 'custom-report': {
        const metric = widget.metric || 'completed';
        const range = widget.range || 14;
        const series = buildReportSeries(metric, range);
        const total = series.reduce((s, v) => s + v, 0);
        const maxSeries = Math.max(...series, 1);
        const avgPerDay = range > 0 ? (total / range).toFixed(1) : '0';
        const activeDays = series.filter(v => v > 0).length;
        const metricLabel = metric === 'created' ? tr('Created') : metric === 'checklist' ? tr('Checklist items') : tr('Completed');
        const peakIdx = series.indexOf(maxSeries);
        return (
          <div className="mt-1">
            <div className="flex gap-2 mb-3">
              <Select value={metric} onValueChange={v => updateWidget(widget.id, { metric: v as ReportMetric })}>
                <SelectTrigger className="flex-1 rounded-lg px-2 py-1.5 text-xs font-medium text-foreground h-auto">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="completed">{tr('Completed')}</SelectItem>
                  <SelectItem value="created">{tr('Created')}</SelectItem>
                  <SelectItem value="checklist">{tr('Checklist items')}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={String(range)} onValueChange={v => updateWidget(widget.id, { range: Number(v) })}>
                <SelectTrigger className="rounded-lg px-2 py-1.5 text-xs font-medium text-foreground h-auto">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="7">{tr('{{days}} days', { days: 7 })}</SelectItem>
                  <SelectItem value="14">{tr('{{days}} days', { days: 14 })}</SelectItem>
                  <SelectItem value="30">{tr('{{days}} days', { days: 30 })}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {total === 0 ? (
              <div className="text-center py-6">
                <p className="text-sm text-muted-foreground">{tr('No entries in this range yet. Pick a different metric or timeframe to explore.')}</p>
              </div>
            ) : (
              <>
                <MiniBars values={series} accent={accent} containerClass="h-14" />
                <WidgetInsightBlock
                  heading={tr('Breakdown')}
                  summary={tr('Recorded {{total}} entries across {{active}} of {{range}} days (avg {{avg}}/day).', {
                    total,
                    active: activeDays,
                    range,
                    avg: avgPerDay,
                  })}
                  detail={tr('Peak volume of {{peak}} landed on day {{day}} for {{metric}}.', {
                    peak: maxSeries,
                    day: peakIdx + 1,
                    metric: metricLabel,
                  })}
                  action={tr('Compare Completed vs Created over the same {{days}}-day window to spot scope creep early.', { days: range })}
                  actionLabel={tr('Next action')}
                  tone="primary"
                />
              </>
            )}
          </div>
        );
      }
      case 'multi-project': {
        const avgPct = projectsInfo.length > 0 ? Math.round(projectsInfo.reduce((s, p) => s + (p.total > 0 ? (p.done / p.total) * 100 : 0), 0) / projectsInfo.length) : 0;
        const spread = projectsInfo.length > 1 ? Math.max(...projectsInfo.map(p => p.total > 0 ? p.done / p.total : 0)) - Math.min(...projectsInfo.map(p => p.total > 0 ? p.done / p.total : 0)) : 0;
        const sortedProj = [...projectsInfo].sort((a, b) => (a.done / Math.max(1, a.total)) - (b.done / Math.max(1, b.total)));
        const trailer = sortedProj[0];
        const leader = sortedProj[sortedProj.length - 1];
        return (
          <div className="space-y-2.5 mt-1">
            {projectsInfo.length === 0 ? (
              <div className="text-center py-6">
                <GitCompareArrows className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No projects yet')}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{tr('Need at least two projects to compare. Create more projects and assign tasks to them.')}</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-muted-foreground">
                    {tr('{{count}} project(s) compared · average {{avg}}%', { count: projectsInfo.length, avg: avgPct })}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${spread > 0.5 ? 'bg-amber-500/15 text-amber-600' : 'bg-emerald-500/15 text-emerald-600'}`}>
                    {spread > 0.5 ? tr('Wide spread') : tr('Balanced')}
                  </span>
                </div>
                {projectsInfo.slice(0, isLarge ? 12 : 6).map(p => {
                  const pct = p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
                  const vsAvg = pct - avgPct;
                  return (
                    <div key={p.id}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="flex items-center gap-1.5 min-w-0 text-xs font-medium text-foreground truncate">
                          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: p.color }} />
                          {p.name}
                        </span>
                        <span className="text-[10px] font-semibold text-muted-foreground">
                          {p.done}/{p.total} · {pct}% <span className={vsAvg >= 0 ? 'text-emerald-600' : 'text-red-500'}>{tr('{{delta}}% vs avg', { delta: `${vsAvg >= 0 ? '+' : ''}${vsAvg}` })}</span>
                        </span>
                      </div>
                      <div className="flex gap-1 h-2 rounded-full overflow-hidden" style={{ background: 'hsl(var(--muted) / 0.6)' }}>
                        <div className="rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: vsAvg >= 0 ? 'hsl(var(--label-green))' : 'hsl(var(--label-orange))' }} />
                        <div className="rounded-full flex-1 transition-all duration-500" style={{ background: `hsl(var(--${accent}) / 0.25)` }} />
                      </div>
                    </div>
                  );
                })}
                {leader && trailer && (
                  <WidgetInsightBlock
                    heading={tr('Breakdown')}
                    summary={tr('Leading project: {{leader}} ({{leaderPct}}%) vs trailing: {{trailer}} ({{trailerPct}}%) — {{spread}}-point completion spread.', {
                      leader: leader.name,
                      leaderPct: Math.round((leader.done / Math.max(1, leader.total)) * 100),
                      trailer: trailer.name,
                      trailerPct: Math.round((trailer.done / Math.max(1, trailer.total)) * 100),
                      spread: Math.round(spread * 100),
                    })}
                    action={tr('Rebalance upcoming task intake toward {{trailer}} to narrow the completion gap.', { trailer: trailer.name })}
                    actionLabel={tr('Next action')}
                    tone={spread > 0.5 ? 'warning' : 'neutral'}
                  />
                )}
              </>
            )}
          </div>
        );
      }
      case 'ai-score': {
        if (!canAccessTier('pro')) return <LockedWidget tierLabel="Pro" onUpgrade={() => navigate('/pricing')} />;
        if (aiState.loading || aiState.error) return <AiWidgetStatus loading={aiState.loading} error={aiState.error} onRetry={loadAiWidgets} />;
        const score = aiState.data?.productivityScore;
        return (
          <div className="mt-1">
            {score ? (
              <div className="space-y-3">
                <div className="flex items-start gap-4">
                  <div className="relative w-20 h-20 flex-shrink-0">
                    <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                      <circle cx="40" cy="40" r="32" fill="none" strokeWidth="9" style={{ stroke: `hsl(var(--${accent}) / 0.14)` }} />
                      <circle cx="40" cy="40" r="32" fill="none" strokeWidth="9" strokeLinecap="round"
                        strokeDasharray={`${Math.max(0, Math.min(100, score.score)) * 2.01} 201`} style={{ stroke: `hsl(var(--${accent}))` }} />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-lg font-black text-foreground">{score.score}</span>
                  </div>
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <p className="text-xs font-semibold text-foreground">{tr('AI Productivity Score')}</p>
                    <p className="text-xs text-muted-foreground leading-snug">{score.summary}</p>
                    {score.focusAreas.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {score.focusAreas.map((f: string, i: number) => (
                          <span key={i} className="text-[9px] font-bold px-2 py-0.5 rounded-full text-primary-foreground" style={{ background: 'hsl(var(--label-orange))' }}>
                            {f}
                          </span>
                        ))}
                      </div>
                    )}
                    <button onClick={loadAiWidgets} className="flex items-center gap-1 text-[10px] font-bold text-muted-foreground hover:text-foreground transition-colors">
                      <RefreshCw className="w-3 h-3" /> {tr('Refresh')}
                    </button>
                  </div>
                </div>
                <WidgetInsightBlock
                  heading={tr('Key insights')}
                  summary={tr('Productivity score stands at {{score}}/100 with {{compRate}}% completion across {{total}} tasks ({{completed}} done, {{active}} active).', {
                    score: score.score,
                    compRate: completionRate,
                    total: board.tasks.length,
                    completed: completedTasks.length,
                    active: activeTasks.length,
                  })}
                  action={overdueTasks.length > 0
                    ? tr('Clear {{count}} overdue deliverable(s) first to eliminate schedule drag and unblock downstream goals.', { count: overdueTasks.length })
                    : tr('Protect morning focus blocks for top priority tasks while holding overdue count at zero.')}
                  actionLabel={tr('Next action')}
                  tone="primary"
                />
              </div>
            ) : (
              <AiWidgetStatus onRetry={loadAiWidgets} />
            )}
          </div>
        );
      }
      case 'ai-prioritize': {
        if (!canAccessTier('pro')) return <LockedWidget tierLabel="Pro" onUpgrade={() => navigate('/pricing')} />;
        if (aiState.loading || aiState.error) return <AiWidgetStatus loading={aiState.loading} error={aiState.error} onRetry={loadAiWidgets} />;
        const nextTasks = Array.isArray(aiState.data?.nextTasks) ? aiState.data.nextTasks : null;
        return (
          <div className="mt-1">
            {nextTasks === null ? (
              <AiWidgetStatus onRetry={loadAiWidgets} />
            ) : nextTasks.length === 0 ? (
              <div className="text-center py-6">
                <ListOrdered className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: `hsl(var(--${accent}))` }} />
                <p className="text-sm text-muted-foreground">{tr('No tasks to prioritize right now')}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{tr('Add tasks with priorities or due dates to generate an execution order.')}</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-muted-foreground">{tr('{{count}} ranked · by urgency & impact', { count: nextTasks.length })}</span>
                  <button onClick={loadAiWidgets} className="flex items-center gap-1 text-[10px] font-bold text-primary hover:underline">
                    <RefreshCw className="w-3 h-3" /> {tr('Refresh')}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {nextTasks.map((nt: { id: string; reason: string }, i: number) => {
                    const task = board.tasks.find(t => String(t.id) === String(nt.id));
                    const cfg = task && task.priority !== 'none' ? PRIORITY_CONFIG[task.priority] : null;
                    return (
                      <div key={nt.id} className="flex items-start gap-2 p-2 rounded-lg"
                        style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                        <span className="w-5 h-5 flex-shrink-0 rounded-full flex items-center justify-center text-[10px] font-black text-white mt-0.5"
                          style={{ background: `hsl(var(--${accent}))` }}>
                          {i + 1}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-semibold text-foreground truncate">{task?.title || tr('Task')}</p>
                            {cfg && <span className={`text-[8px] font-bold uppercase px-1 py-0.5 rounded ${cfg.className} text-primary-foreground shrink-0`}>{tr(cfg.label)}</span>}
                          </div>
                          <p className="text-[10px] text-muted-foreground leading-snug mt-0.5">{nt.reason}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <WidgetInsightBlock
                  heading={tr('Next action')}
                  summary={tr('Ranked #1–#{{count}} by deadline urgency, priority weight, and project momentum.', { count: nextTasks.length })}
                  action={tr('Finish #1 cleanly before context-switching to lower-ranked backlog items.')}
                  actionLabel={tr('Pattern')}
                  tone="primary"
                />
              </>
            )}
          </div>
        );
      }
      case 'ai-bottlenecks': {
        if (!canAccessTier('pro')) return <LockedWidget tierLabel="Pro" onUpgrade={() => navigate('/pricing')} />;
        if (aiState.loading || aiState.error) return <AiWidgetStatus loading={aiState.loading} error={aiState.error} onRetry={loadAiWidgets} />;
        const bottlenecks = Array.isArray(aiState.data?.bottlenecks) ? aiState.data.bottlenecks : null;
        return (
          <div className="mt-1">
            {bottlenecks === null ? (
              <AiWidgetStatus onRetry={loadAiWidgets} />
            ) : bottlenecks.length === 0 ? (
              <div className="text-center py-6">
                <Siren className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: 'hsl(var(--label-green))' }} />
                <p className="text-sm text-muted-foreground">{tr('No bottlenecks detected — the AI found no tasks that appear to be stalling.')}</p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] text-muted-foreground">{tr('{{count}} stalling task(s) flagged', { count: bottlenecks.length })}</span>
                  <button onClick={loadAiWidgets} className="flex items-center gap-1 text-[10px] font-bold text-primary hover:underline">
                    <RefreshCw className="w-3 h-3" /> {tr('Refresh')}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {bottlenecks.map((bn: { id: string; reason: string }) => {
                    const task = board.tasks.find(t => String(t.id) === String(bn.id));
                    return (
                      <div key={bn.id} className="p-2 rounded-lg"
                        style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                        <div className="flex items-center gap-2">
                          <Siren className="w-3.5 h-3.5 flex-shrink-0" style={{ color: 'hsl(var(--label-red))' }} />
                          <p className="flex-1 min-w-0 text-xs font-semibold text-foreground truncate">{task?.title || tr('Task')}</p>
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-500/15 text-red-600">{tr('Stalled')}</span>
                        </div>
                        <p className="text-[10px] text-muted-foreground leading-snug mt-1 pl-5">{bn.reason}</p>
                      </div>
                    );
                  })}
                </div>
                <WidgetInsightBlock
                  heading={tr('Risk signal')}
                  summary={tr('{{count}} flagged item(s) show overdue drift or stalled subtask activity.', { count: bottlenecks.length })}
                  action={tr('Break the top stalled task into a 10-minute next step today or re-scope what is blocked.')}
                  actionLabel={tr('Next action')}
                  tone="danger"
                />
              </>
            )}
          </div>
        );
      }
      case 'ai-weekly': {
        if (!canAccessTier('pro')) return <LockedWidget tierLabel="Pro" onUpgrade={() => navigate('/pricing')} />;
        if (aiState.loading || aiState.error) return <AiWidgetStatus loading={aiState.loading} error={aiState.error} onRetry={loadAiWidgets} />;
        const summary = aiState.data?.weeklySummary || null;
        return (
          <div className="mt-1">
            {summary === null ? (
              <AiWidgetStatus onRetry={loadAiWidgets} />
            ) : (
              <div className="space-y-3">
                <div className="flex gap-2 p-3 rounded-lg"
                  style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}>
                  <MessageSquareText className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: `hsl(var(--${accent}))` }} />
                  <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">{summary}</p>
                </div>
                <WidgetInsightBlock
                  heading={tr('Key insights')}
                  summary={tr('Weekly Executive Recap: Tracked {{total}} tasks overall with {{completed}} completed ({{compRate}}% completion rate) and {{active}} currently active.', {
                    total: board.tasks.length,
                    completed: completedTasks.length,
                    compRate: completionRate,
                    active: activeTasks.length,
                  })}
                  action={tr('Clear the oldest overdue deliverable early next week and protect peak focus blocks for high-leverage work.')}
                  actionLabel={tr('Next action')}
                  tone="primary"
                  chips={[
                    { label: `${weeklyData.reduce((s, v) => s + v, 0)} ${tr('This Week')}`, tone: 'ok' },
                    { label: `${overdueTasks.length} ${tr('Overdue')}`, tone: overdueTasks.length > 0 ? 'bad' : 'ok' },
                  ]}
                />
              </div>
            )}
          </div>
        );
      }
      case 'energy':
        return (
          <EnergyTodayBody
            analysis={energyAnalysis}
            enabled={energyEnabled}
            large={density === 'large'}
            t={tr}
            onLog={() => navigate('/settings?tab=energy')}
          />
        );
      default: {
        const ext = findDashboardExtensionWidget(widget.type);
        if (!ext) return null;
        const ExtBody = ext.Body;
        return <ExtBody w={widget.w} h={widget.h} density={density} navigate={navigate} t={tr} />;
      }
    }
  };

  // Header strip + body for one widget. Below 'medium' density only the KPI
  // strip renders (key info only); the body shows from medium size up.
  const renderWidgetContent = (widget: DashboardWidget, stacked: boolean) => {
    const def2 = WIDGET_DEFS.find(d => d.type === widget.type);
    const unlocked = !def2 || canAccessTier(def2.tier);
    const density: WidgetDensity = stacked ? 'medium' : widgetDensity(widget.w, widget.h);
    const ext = findDashboardExtensionWidget(widget.type);
    let header: WidgetMetricHeaderProps | null = null;
    if (unlocked) {
      if (ext) {
        header = ext.header?.({ w: widget.w, h: widget.h, density, navigate, t: tr }) ?? null;
      } else if (widget.type === 'energy') {
        header = buildEnergyWidgetHeader(energyAnalysis, tr, navigate, 'insights');
      } else if (widget.type !== 'stats') {
        header = buildAnalyticsWidgetHeader({
          type: widget.type,
          tasks: board.tasks,
          columns: board.columns,
          notes: notesBoard.tasks || [],
          projectId: widget.projectId,
          deepFocusMinutes,
          aiScore: aiState.data?.productivityScore?.score ?? null,
          bottleneckCount: Array.isArray(aiState.data?.bottlenecks) ? aiState.data.bottlenecks.length : null,
          navigate,
          t: tr,
        });
      }
    }
    const headerOnly = Boolean(header) && (density === 'tiny' || density === 'small');
    return (
      <WidgetSizeProvider w={stacked ? 12 : widget.w} h={stacked ? Math.max(widget.h, 4) : widget.h}>
        {header && <WidgetMetricHeader density={density} compact={density === 'small'} {...header} />}
        {!headerOnly && renderWidgetBody(widget, density)}
      </WidgetSizeProvider>
    );
  };

  // Loading and every layout mutation resolve collisions. Render that exact
  // committed geometry so a dropped module cannot jump away from its preview.
  const safeLayout = layout;

  const gridHeight = useMemo(() => {
    const src = previewLayout ?? safeLayout;
    const bottom = src.reduce((mx, w) => Math.max(mx, (w.row - 1) * CELL_H + w.h * ROW_PX + (w.h - 1) * GAP_PX), 0);
    return bottom + GAP_PX;
  }, [layout, previewLayout, safeLayout]);

  const displacedIds = useMemo(() => {
    if (!previewLayout) return new Set<string>();
    const rest = new Map(layout.map(w => [w.id, w]));
    const out = new Set<string>();
    for (const w of previewLayout) {
      const orig = rest.get(w.id);
      if (!orig) continue;
      if (orig.col !== w.col || orig.row !== w.row || orig.w !== w.w || orig.h !== w.h) out.add(w.id);
    }
    return out;
  }, [layout, previewLayout]);

  return (
    <>
      <div
        ref={scrollElRef}
        className="flex-1 overflow-y-auto"
        style={{ background: 'hsl(var(--background))' }}
      >
        <header className="sticky top-0 z-30 px-4 md:px-8 min-h-16 py-3 sm:h-16 sm:py-0 border-b border-border bg-card flex items-center justify-between gap-2 flex-shrink-0"
          style={{ borderColor: 'hsl(var(--border))' }}
        >
          <div className="flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2 min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground truncate">{greeting}, {user?.name || tr('there')}!</h1>
            <p className="hidden sm:block text-sm text-muted-foreground truncate">
              {tr('{{date}} · You have {{count}} tasks active.', { date: dateStr, count: activeTasks.length })}
            </p>
            <p className="sm:hidden text-[11px] text-muted-foreground truncate">
              {tr('{{date}} · {{count}} active', { date: dateStr, count: activeTasks.length })}
            </p>
          </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                onClick={() => setShowCustomize(true)}
                className="hidden sm:flex items-center gap-2 px-4 py-2 text-sm rounded-xl font-bold border border-border bg-muted/50 text-muted-foreground hover:text-foreground hover:bg-muted transition-all"
              >
                <LayoutDashboard className="w-4 h-4" /> {tr('Customize Dashboard')}
              </button>
              <button
                onClick={() => setShowCustomize(true)}
                aria-label={tr('Customize Dashboard')}
                className="sm:hidden p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-border bg-muted/50 text-muted-foreground"
              >
                <LayoutDashboard className="w-5 h-5" />
              </button>
              <div className="relative" ref={shortcutBtnRef}>
                <div className="flex items-stretch rounded-xl overflow-hidden border border-border bg-muted/50">
                  <button
                    type="button"
                    onClick={() => { trackUsage('dashboard', 'view-shortcut-go'); navigate(dashboardShortcut); }}
                    className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-muted-foreground hover:text-foreground hover:bg-muted transition-all min-w-0"
                    title={tr('Go to {{name}}', { name: tr(dashboardShortcutLabel) })}
                  >
                    <FolderOpen className="w-4 h-4 shrink-0" /> <span className="truncate min-w-0">{tr('View {{name}}', { name: tr(dashboardShortcutLabel) })}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); setViewProjectsMenuOpen(prev => !prev); }}
                    aria-label={tr('Choose shortcut target')}
                    aria-expanded={viewProjectsMenuOpen}
                    aria-haspopup="listbox"
                    title={tr('Choose shortcut target')}
                    className="px-2 border-l border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-all shrink-0"
                  >
                    <ChevronDown className={`w-4 h-4 transition-transform ${viewProjectsMenuOpen ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>
              {viewProjectsMenuOpen && shortcutMenuPos && typeof document !== 'undefined' && createPortal(
                <div
                  data-shortcut-menu
                  role="listbox"
                  className="fixed z-[100] bg-card border border-border rounded-lg shadow-xl p-1 overflow-hidden"
                  style={{ top: shortcutMenuPos.top, left: shortcutMenuPos.left, width: shortcutMenuPos.width }}
                  onClick={e => e.stopPropagation()}
                >
                  {DASHBOARD_SHORTCUT_PAGES.map(item => (
                    <button
                      key={item.path}
                      type="button"
                      role="option"
                      aria-selected={item.path === dashboardShortcut}
                      onClick={() => { setShortcutTarget(item.path); setViewProjectsMenuOpen(false); }}
                      title={tr(item.label)}
                      className={`w-full flex items-center h-8 px-2 text-xs rounded-md transition-all truncate min-w-0 font-medium ${item.path === dashboardShortcut ? 'text-primary bg-primary/10' : 'text-foreground hover:bg-muted'}`}
                    >
                      <span className="truncate min-w-0 flex-1 text-left">{tr(item.label)}</span>
                    </button>
                  ))}
                </div>,
                document.body
              )}
              <button
                onClick={() => { trackUsage('dashboard', 'add-task'); navigate('/tasks?create=1'); }}
                className="flex items-center gap-2 px-3 sm:px-4 py-2.5 min-h-[44px] text-sm bg-primary text-primary-foreground rounded-xl font-bold hover:bg-primary/90 transition-all"
              >
                <Plus className="w-4 h-4" /> {tr('Add Task')}
              </button>
            </div>
        </header>

        <div className="w-full px-4 md:px-8 py-6">
          {!firstPaintDone ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4" aria-busy="true">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="md:col-span-4 rounded-2xl bg-card border border-border p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <Skeleton className="w-6 h-6 rounded-md" />
                    <Skeleton className="h-3 w-28" />
                  </div>
                  <Skeleton className="h-8 w-24 mb-2" />
                  <Skeleton className="h-3 w-full mb-1.5" />
                  <Skeleton className="h-3 w-4/5" />
                </div>
              ))}
            </div>
          ) : layout.length === 0 && !previewLayout ? (
            <div ref={gridRef} className="relative text-center py-20" style={{ height: Math.max(gridHeight, 320) }}>
              <Sparkles className="w-10 h-10 mx-auto mb-3" style={{ color: 'hsl(var(--label-orange))' }} />
              <p className="text-base font-semibold text-foreground">{tr('Your dashboard is empty')}</p>
              <p className="text-sm text-muted-foreground mt-1 mb-4">{tr('Open Customize Dashboard to add widgets')}</p>
              <button
                {...getLimitButtonProps({
                  isLimitReached: isWidgetLimitReached,
                  tier: planTier,
                  defaultLabel: tr('Add widgets'),
                  onAction: () => { trackUsage('dashboard', 'customize'); setShowCustomize(true); },
                  onNavigatePricing: () => navigate('/pricing'),
                })}
                className={`px-5 py-2.5 rounded-xl text-sm font-bold transition-all ${
                  isWidgetLimitReached
                    ? 'bg-muted text-muted-foreground hover:bg-muted/80'
                    : 'text-white bg-primary hover:bg-primary/90'
                }`}
              />
            </div>
          ) : (
            <>
            {/* Desktop drag grid — hidden on phones (see stacked list below).
                The 12-column absolute layout squishes unreadably at 375px. */}
            <div
              ref={gridRef}
              className="relative hidden md:block dashboard-grid-desktop"
              style={{ height: gridHeight }}
            >
              {(previewLayout ?? safeLayout).map(widget => {
                const def = widgetDefs.find(d => d.type === widget.type);
                if (!def) return null;
                const accent = def?.accent || 'label-blue';
                const isDisplaced = displacedIds.has(widget.id);
                return (
                  <div
                    key={widget.id}
                    data-density={widgetDensity(widget.w, widget.h)}
                    className={`dashboard-widget relative group/widget rounded-2xl flex flex-col ${widget.type === 'project-tasks' ? 'overflow-visible' : 'overflow-hidden'} ${isDisplaced ? 'animate-widget-flash' : ''} ${activeDragId === widget.id ? 'z-10' : ''}`}
                    style={{
                      position: 'absolute',
                      ...cellStyle(widget),
                      background: cardStyle(accent).background,
                      border: activeDragId === widget.id ? '2px dashed hsl(var(--primary) / 0.55)' : cardStyle(accent).border,
                      boxShadow: cardStyle(accent).boxShadow,
                      transition: suppressMotion || activeDragId === widget.id
                        ? 'none'
                        : 'left 180ms cubic-bezier(0.22, 1, 0.36, 1), top 180ms cubic-bezier(0.22, 1, 0.36, 1), width 180ms cubic-bezier(0.22, 1, 0.36, 1), height 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  >
                    <div className="flex items-center justify-between px-4 pt-3 pb-1 select-none shrink-0">
                      <div className={`dashboard-widget-leading-actions flex items-center gap-0.5 min-w-0 transition-opacity ${draft ? 'pointer-events-none opacity-0' : 'opacity-0 group-hover/widget:opacity-100'}`}>
                        <button
                          onPointerDown={e => startGesture(e, widget, 'move')}
                          className="dashboard-widget-move p-1.5 rounded-md hover:bg-black/5 cursor-grab active:cursor-grabbing touch-none"
                          title={tr('Move')}
                          aria-label={tr('Move')}
                        >
                          <GripVertical className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                        </button>
                        {widget.type === 'tags-overview' && (
                          <button
                            onClick={() => setTagsModalOpen(true)}
                            className="p-1.5 rounded-md text-muted-foreground hover:bg-muted"
                            title={tr('Edit tags')}
                            aria-label={tr('Edit tags')}
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <div className="dashboard-widget-heading flex items-center gap-2 min-w-0">
                        <div className="w-6 h-6 flex-shrink-0 rounded-md flex items-center justify-center" style={{ background: `hsl(var(--${accent}) / 0.15)` }}>
                          {def && <def.icon className="w-3.5 h-3.5" style={{ color: `hsl(var(--${accent}))` }} />}
                        </div>
                        <h3 className="dashboard-widget-title text-xs font-semibold text-foreground truncate">{tt(widget.title)}</h3>
                      </div>
                      <div className={`dashboard-widget-actions flex items-center gap-0.5 transition-opacity ${draft ? 'pointer-events-none opacity-0' : 'opacity-0 group-hover/widget:opacity-100'}`}>
                        <button
                          onClick={() => removeWidget(widget.id)}
                          className="p-1.5 rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-500"
                          title={tr('Remove')}
                          aria-label={tr('Remove')}
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <div
                      ref={(el) => { if (el) bodyRefs.current.set(widget.id, el); else bodyRefs.current.delete(widget.id); }}
                      onWheel={(e) => {
                        const el = bodyRefs.current.get(widget.id);
                        if (!el) return;
                        const canScrollDown = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
                        const canScrollUp = el.scrollTop > 1;
                        if ((e.deltaY > 0 && canScrollDown) || (e.deltaY < 0 && canScrollUp)) {
                          e.preventDefault();
                          e.stopPropagation();
                          el.scrollBy({ top: e.deltaY, behavior: 'auto' });
                        }
                      }}
                      className={`dashboard-widget-body px-4 min-h-0 flex-1 ${widget.h <= 1 ? 'pb-2' : 'pb-4'} ${widget.type === 'project-tasks' ? 'overflow-visible pt-1' : 'overflow-y-auto'}`}
                    >
                      {renderWidgetContent(widget, false)}
                    </div>
                    <div
                      onPointerDown={e => startGesture(e, widget, 'resize')}
                      className="dashboard-widget-resize absolute bottom-1 right-1 w-4 h-4 cursor-se-resize touch-none rounded-br-lg opacity-0 group-hover/widget:opacity-100"
                      style={{ background: 'linear-gradient(135deg, transparent 42%, hsl(0 0% 40% / 0.35))' }}
                      title={tr('Resize')}
                    />
                  </div>
                );
              })}
            </div>
            {/* Phone: same widgets as a plain vertical stack — no drag grid,
                no absolute positioning, full-width cards. */}
            <div className="md:hidden space-y-4">
              {safeLayout.map(widget => {
                const def = widgetDefs.find(d => d.type === widget.type);
                if (!def) return null;
                const accent = def?.accent || 'label-blue';
                return (
                  <section
                    key={widget.id}
                    aria-label={tt(widget.title)}
                    className="rounded-2xl flex flex-col overflow-hidden"
                    style={{
                      background: cardStyle(accent).background,
                      border: cardStyle(accent).border,
                      boxShadow: cardStyle(accent).boxShadow,
                    }}
                  >
                    <div className="flex items-center gap-2 px-4 pt-3 pb-1">
                      <div className="w-6 h-6 flex-shrink-0 rounded-md flex items-center justify-center" style={{ background: `hsl(var(--${accent}) / 0.15)` }}>
                        {def && <def.icon className="w-3.5 h-3.5" style={{ color: `hsl(var(--${accent}))` }} />}
                      </div>
                      <h3 className="text-xs font-semibold text-foreground truncate flex-1">{tt(widget.title)}</h3>
                      <button
                        onClick={() => removeWidget(widget.id)}
                        className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-500"
                        title={tr('Remove')}
                        aria-label={tr('Remove')}
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="px-4 pb-4 pt-1">
                      {renderWidgetContent(widget, true)}
                    </div>
                  </section>
                );
              })}
            </div>
            </>
          )}
        </div>
      </div>

      {showCustomize && (
        <WidgetCatalog<WidgetDef>
          definitions={widgetDefs}
          surface="dashboard"
          closing={panelClosing}
          hasWidget={hasWidget}
          canAccessTier={canAccessTier}
          widgetCount={layout.length}
          maxWidgets={maxWidgets}
          currentTier={planTier}
          onStartDrag={onPanelItemPointerDown}
          onAdd={definition => {
            if (!canAccessTier(definition.tier)) return;
            markLayoutCustomized(layoutKey);
            markUserChange();
            setLayout(previous => {
              if (previous.some(widget => widget.type === definition.type)) return previous;
              const row = previous.reduce((bottom, widget) => Math.max(bottom, widget.row + widget.h), 1);
              return packLayout([...previous, {
                id: genKey(), type: definition.type, title: definition.title,
                col: 1, row, w: definition.w, h: definition.h,
              }]);
            });
          }}
          onClose={() => setShowCustomize(false)}
          onUpgrade={() => navigate('/pricing')}
          onReset={() => { clearLayoutCustomization(layoutKey); markUserChange(); setLayout(packLayout(defaultLayout())); setShowCustomize(false); }}
        />
      )}

      {tagsModalOpen && (
        <Suspense fallback={null}>
          <TagsModal
            open={tagsModalOpen}
            onClose={() => setTagsModalOpen(false)}
            title={tr('Tags')}
            tags={allTags}
            selectedIds={[]}
            onToggle={() => {}}
            onCreate={async (name, color) => {
              const tag = await createTag({ name, color });
              setSharedTags(prev => prev.some(t => t.id === tag.id) ? prev : [...prev, tag]);
            }}
            onDelete={deleteTagEverywhere}
            onRename={renameTagEverywhere}
            onColorChange={changeTagColorEverywhere}
            emptyText={tr('No tags yet. Create one below.')}
          />
        </Suspense>
      )}

      {showTaskPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowTaskPicker(false)} />
          <div className="relative w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl max-h-[80vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                  <Zap className="w-4 h-4 text-primary" /> {tr('Start Deep Work')}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">{tr('Pick a task to focus on')}</p>
              </div>
              <button onClick={() => setShowTaskPicker(false)} aria-label={tr('Close task picker')} title={tr('Close task picker')} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground transition-colors shrink-0">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-3 border-b border-border shrink-0">
              <input
                autoFocus
                value={taskPickerQuery}
                onChange={e => setTaskPickerQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') setShowTaskPicker(false);
                }}
                placeholder={tr('Search tasks…')}
                aria-label={tr('Search tasks')}
                className="w-full bg-muted/40 border border-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary/30"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5 min-h-0">
              {pickedTasks.length === 0 ? (
                <div className="text-center py-10">
                  <CheckSquare className="w-8 h-8 opacity-40 mx-auto mb-2" style={{ color: 'hsl(var(--label-blue))' }} />
                  <p className="text-sm text-muted-foreground">
                    {activeTasks.length === 0 ? tr('No active tasks. Add some to get started!') : tr('No tasks match your search')}
                  </p>
                </div>
              ) : (
                pickedTasks.map(task => {
                  const cfg = task.priority !== 'none' ? PRIORITY_CONFIG[task.priority] : null;
                  return (
                    <button
                      key={task.id}
                      onClick={() => {
                        setTaskPickerQuery('');
                        setShowTaskPicker(false);
                        navigate('/tasks');
                        openDeepFocus(task);
                      }}
                      className="w-full flex items-center gap-2.5 p-2.5 rounded-lg text-left transition-all hover:bg-muted/40 hover:shadow-sm"
                      style={{ background: 'hsl(var(--muted) / 0.35)', border: '1px solid hsl(var(--border))' }}
                    >
                      {cfg ? (
                        <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${cfg.className} text-primary-foreground shrink-0`}>{tr(cfg.label)}</span>
                      ) : (
                        <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">{tr('Open')}</span>
                      )}
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-medium text-foreground truncate">{task.title}</span>
                        {task.projectName && <span className="block text-[11px] text-muted-foreground truncate">{task.projectName}</span>}
                      </span>
                      <Zap className="w-3.5 h-3.5 text-muted-foreground/50 shrink-0" />
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {showAddTask && (
        <Suspense fallback={null}>
          <CreateTaskModal open={showAddTask} onClose={() => setShowAddTask(false)} />
        </Suspense>
      )}
    </>
  );
};

export default Dashboard;

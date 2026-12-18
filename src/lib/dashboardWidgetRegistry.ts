import type React from 'react';
import type { WidgetMetricHeaderProps } from '@/components/shared/WidgetMetricHeader';
import type { WidgetDensity } from '@/lib/widgetGeometry';
import { Flame, Sparkles } from 'lucide-react';
import { MascotStreakBody, XpTodayBody } from '@/components/mascot/XpWidgets';

/**
 * Extension point for Dashboard widgets owned by other features
 * (e.g. XP / mascot / streak widgets).
 *
 * To add a widget: import your component here and append an entry to
 * DASHBOARD_EXTENSION_WIDGETS. The Dashboard merges these after its core
 * widgets at module load, so they appear in the Customize catalog, use the
 * same grid rules (sizes, packing, server-saved layout) and the same
 * density tiers as core widgets. Types must be unique and must not clash
 * with core Dashboard widget types.
 */
export type DashboardWidgetTier = 'free' | 'premium' | 'pro';

export interface DashboardWidgetRenderContext {
  /** Current box size in grid columns / rows. */
  w: number;
  h: number;
  /** Content tier for this size — show only key info at 'tiny' / 'small'. */
  density: WidgetDensity;
  navigate: (path: string) => void;
  t: (phrase: string, vars?: Record<string, string | number>) => string;
}

export interface DashboardExtensionWidget {
  type: string;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  accent: string;
  /** Default size when added. */
  w: number;
  h: number;
  tier: DashboardWidgetTier;
  /** Per-widget limits; minimum 3 columns x 1 row. */
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
  /** Optional KPI strip (headline, trend, breakdown, link) shown above the body. */
  header?: (ctx: DashboardWidgetRenderContext) => WidgetMetricHeaderProps | null;
  /** Widget body. With a header, it is only rendered from 'medium' density up. */
  Body: React.ComponentType<DashboardWidgetRenderContext>;
}

export const DASHBOARD_EXTENSION_WIDGETS: DashboardExtensionWidget[] = [
  { type: 'mascot-streak', title: 'Planora & Streak', desc: 'Your pet, level bar and daily streak', icon: Flame, accent: 'label-orange', w: 4, h: 2, tier: 'free', minW: 3, minH: 1, maxW: 8, maxH: 4, Body: MascotStreakBody },
  { type: 'xp-today', title: 'XP Today', desc: "Today's XP from tasks, notes, checklists and focus", icon: Sparkles, accent: 'label-purple', w: 4, h: 2, tier: 'free', minW: 3, minH: 1, maxW: 8, maxH: 4, Body: XpTodayBody },
];

export function findDashboardExtensionWidget(type: string): DashboardExtensionWidget | undefined {
  return DASHBOARD_EXTENSION_WIDGETS.find(widget => widget.type === type);
}

/** The Dashboard and Insights both hydrate old widget IDs from local and server layouts. */
export function isPublicWidget(widget: { type: string }): boolean {
  return widget.type !== 'mascot-streak' && widget.type !== 'xp-today' && widget.type !== 'xp-weekly';
}

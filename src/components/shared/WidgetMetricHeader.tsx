import React from 'react';
import { ArrowRight, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import './WidgetMetricHeader.css';

export interface WidgetBreakdownItem {
  label: string;
  value: string | number;
  tone?: 'default' | 'ok' | 'warn' | 'bad' | 'primary';
}

export interface WidgetMetricHeaderProps {
  headline: string | number;
  headlineLabel?: string;
  trend?: {
    label: string;
    direction?: 'up' | 'down' | 'flat';
    positiveIsGood?: boolean;
  };
  breakdown?: WidgetBreakdownItem[];
  linkLabel?: string;
  onLinkClick?: () => void;
  compact?: boolean;
  /** 'tiny' renders a single KPI row (1-row widgets); 'small' caps the breakdown. */
  density?: 'tiny' | 'small' | 'medium' | 'large';
}

const ITEM_TONE: Record<NonNullable<WidgetBreakdownItem['tone']>, string> = {
  default: 'text-foreground',
  ok: 'text-emerald-700 dark:text-emerald-400',
  warn: 'text-amber-700 dark:text-amber-400',
  bad: 'text-red-600 dark:text-red-400',
  primary: 'text-primary',
};

/**
 * Standardized KPI strip rendered inside Dashboard, Insights, and Project Home widgets:
 * displays a prominent headline metric, trend vs last period, concise breakdown pills,
 * and a direct action link to the underlying items. Adapts to the widget width.
 */
export const WidgetMetricHeader: React.FC<WidgetMetricHeaderProps> = ({
  headline,
  headlineLabel,
  trend,
  breakdown = [],
  linkLabel,
  onLinkClick,
  compact = false,
  density,
}) => {
  const dir = trend?.direction ?? 'flat';
  const goodUp = trend?.positiveIsGood ?? true;
  const trendCls =
    dir === 'flat'
      ? 'bg-muted/70 text-muted-foreground'
      : (dir === 'up' && goodUp) || (dir === 'down' && !goodUp)
        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
        : 'bg-red-500/10 text-red-600 dark:text-red-400';

  const TrendIcon = dir === 'up' ? TrendingUp : dir === 'down' ? TrendingDown : Minus;

  if (density === 'tiny') {
    return (
      <div className="flex items-center gap-2 min-w-0 h-full">
        <span className="text-2xl font-black tracking-tight text-foreground tabular-nums leading-none shrink-0">{headline}</span>
        <div className="flex flex-col min-w-0 flex-1 gap-0.5">
          {headlineLabel && <span className="text-xs font-medium text-muted-foreground truncate leading-tight">{headlineLabel}</span>}
          {trend && (
            <span className={`inline-flex items-center gap-1 self-start max-w-full rounded-full px-1.5 py-px text-[10px] font-semibold ${trendCls}`}>
              <TrendIcon className="w-3 h-3 shrink-0" />
              <span className="truncate">{trend.label}</span>
            </span>
          )}
        </div>
        {linkLabel && onLinkClick && (
          <button
            type="button"
            onClick={onLinkClick}
            title={linkLabel}
            aria-label={linkLabel}
            className="widget-link inline-grid place-items-center size-8 shrink-0 rounded-lg text-primary bg-primary/5 hover:bg-primary/10"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }
  const maxItems = density === 'small' ? 3 : compact ? 2 : density === 'large' ? 6 : 4;

  return (
    <div className="widget-metrics">
      <div className="flex items-center justify-between gap-x-2 gap-y-1 flex-wrap">
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-2xl leading-8 font-bold tracking-tight text-foreground tabular-nums">{headline}</span>
          {headlineLabel && <span className="text-[13px] font-medium text-muted-foreground">{headlineLabel}</span>}
        </div>
        {linkLabel && onLinkClick && (
          <button
            type="button"
            onClick={onLinkClick}
            className="widget-link inline-flex items-center justify-center gap-1 min-h-8 text-xs font-semibold text-primary hover:underline"
          >
            <span>{linkLabel}</span>
            <ArrowRight className="size-3.5 shrink-0" />
          </button>
        )}
      </div>
      {(trend || breakdown.length > 0) && (
        <div className="widget-breakdown mt-2 flex flex-wrap gap-1.5">
          {trend && (
            <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${trendCls}`}>
              <TrendIcon className="size-3.5 shrink-0" />
              <span>{trend.label}</span>
            </span>
          )}
          {breakdown.slice(0, maxItems).map((item, idx) => (
            <span
              key={`${item.label}-${idx}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/50 px-2 py-1 text-[11px] font-medium text-muted-foreground"
            >
              <span>{item.label}</span>
              <span className={`text-xs font-bold tabular-nums ${ITEM_TONE[item.tone ?? 'default']}`}>{item.value}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};


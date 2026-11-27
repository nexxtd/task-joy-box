import React from 'react';
import { ArrowRight, TrendingDown, TrendingUp, Minus } from 'lucide-react';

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
  ok: 'text-emerald-600 dark:text-emerald-400',
  warn: 'text-amber-600 dark:text-amber-400',
  bad: 'text-red-600 dark:text-red-400',
  primary: 'text-primary',
};

/**
 * Standardized KPI strip rendered inside Dashboard, Insights, and Project Home widgets:
 * displays a prominent headline metric, trend vs last period, concise breakdown pills,
 * and a direct action link to the underlying items. Adapts cleanly to compact sizes.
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
        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
        : 'bg-red-500/12 text-red-600 dark:text-red-400';

  const TrendIcon = dir === 'up' ? TrendingUp : dir === 'down' ? TrendingDown : Minus;

  if (density === 'tiny') {
    return (
      <div className="flex items-center gap-2 min-w-0 h-full">
        <span className="text-2xl font-black tracking-tight text-foreground tabular-nums leading-none shrink-0">{headline}</span>
        <div className="flex flex-col min-w-0 flex-1 gap-0.5">
          {headlineLabel && <span className="text-[11px] font-medium text-muted-foreground truncate leading-tight">{headlineLabel}</span>}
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
            className="shrink-0 p-1.5 rounded-md text-primary hover:bg-primary/10"
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }
  const maxPills = density === 'small' ? 3 : compact ? 2 : density === 'large' ? 6 : 4;

  return (
    <div className="space-y-2 mb-3">
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-2xl font-black tracking-tight text-foreground tabular-nums">
            {headline}
          </span>
          {headlineLabel && (
            <span className="text-[11px] font-medium text-muted-foreground truncate">{headlineLabel}</span>
          )}
        </div>
        {linkLabel && onLinkClick && (
          <button
            type="button"
            onClick={onLinkClick}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline shrink-0"
          >
            <span>{linkLabel}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        )}
      </div>

      <div className="flex items-center flex-wrap gap-1.5">
        {trend && (
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${trendCls}`}>
            <TrendIcon className="w-3 h-3 shrink-0" />
            <span>{trend.label}</span>
          </span>
        )}
        {breakdown.slice(0, maxPills).map((item, idx) => (
          <span
            key={`${item.label}-${idx}`}
            className="inline-flex items-center gap-1 rounded-md bg-muted/50 px-1.5 py-0.5 text-[10px] text-muted-foreground"
          >
            <span>{item.label}:</span>
            <span className={`font-bold tabular-nums ${ITEM_TONE[item.tone ?? 'default']}`}>{item.value}</span>
          </span>
        ))}
      </div>
    </div>
  );
};


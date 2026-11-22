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

  return (
    <div className={compact ? 'space-y-1.5 mb-2' : 'space-y-2 mb-3'}>
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className={`${compact ? 'text-xl' : 'text-2xl'} font-black tracking-tight text-foreground tabular-nums`}>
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
        {breakdown.slice(0, compact ? 2 : 4).map((item, idx) => (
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


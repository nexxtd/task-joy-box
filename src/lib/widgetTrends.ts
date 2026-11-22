import { Task } from '@/types/board';

export interface PeriodTrend {
  current: number;
  previous: number;
  delta: number;
  pct: number | null;
  direction: 'up' | 'down' | 'flat';
  label: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parses valid timestamp ms or returns null cleanly. */
export function parseTs(value?: string | null): number | null {
  if (!value) return null;
  const ts = new Date(value).getTime();
  return Number.isFinite(ts) ? ts : null;
}

/** Compares counts between [now - days, now] and [now - 2*days, now - days]. */
export function comparePeriodCounts(
  items: Task[],
  getDate: (task: Task) => string | undefined | null,
  windowDays = 7,
  unitLabel = '',
  periodLabel = 'vs prev period',
  predicate: (task: Task) => boolean = () => true,
): PeriodTrend {
  const now = Date.now();
  const curStart = now - windowDays * DAY_MS;
  const prevStart = now - windowDays * 2 * DAY_MS;
  let current = 0;
  let previous = 0;

  for (const item of items) {
    if (!predicate(item)) continue;
    const ts = parseTs(getDate(item));
    if (ts === null) continue;
    if (ts >= curStart && ts <= now) current += 1;
    else if (ts >= prevStart && ts < curStart) previous += 1;
  }

  const delta = current - previous;
  const pct = previous > 0 ? Math.round((delta / previous) * 100) : current > 0 ? 100 : 0;
  const direction: PeriodTrend['direction'] = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  const sign = delta > 0 ? '+' : '';
  const deltaText = unitLabel ? `${sign}${delta}${unitLabel}` : `${sign}${delta}`;
  const label = delta === 0 && previous === 0
    ? `0 ${periodLabel}`
    : `${deltaText} ${periodLabel}`;

  return { current, previous, delta, pct, direction, label };
}

/** Formats a numeric period comparison from pre-computed current vs previous values. */
export function buildDeltaTrend(
  current: number,
  previous: number,
  suffix = '%',
  periodLabel = 'vs prev',
  higherIsBetter = true,
): PeriodTrend {
  const delta = Math.round(current - previous);
  const pct = previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
  const direction: PeriodTrend['direction'] = delta > 0
    ? (higherIsBetter ? 'up' : 'down')
    : delta < 0
      ? (higherIsBetter ? 'down' : 'up')
      : 'flat';
  const sign = delta > 0 ? '+' : '';
  return {
    current,
    previous,
    delta,
    pct,
    direction,
    label: `${sign}${delta}${suffix} ${periodLabel}`.trim(),
  };
}


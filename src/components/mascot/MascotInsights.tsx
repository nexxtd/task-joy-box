import React, { useEffect, useMemo, useState } from 'react';
import { Flame, Snowflake, Trophy, TrendingUp, TrendingDown, Minus, Sparkles, CheckSquare, StickyNote, ListChecks, Timer } from 'lucide-react';
import { useXpSummary } from './useXp';
import { LevelBar } from './XpWidgets';
import { mascotStage, nextMascotStage } from '../../../shared/mascots';
import './mascot.css';

interface XpHistory {
  days: number;
  today: string;
  daily: Array<{ date: string; xp: number }>;
  bySource: Record<'tasks' | 'notes' | 'checklists' | 'focus', { xp: number; count: number }>;
}

const RANGES = [7, 30, 90] as const;
const SOURCES: Array<{ key: keyof XpHistory['bySource']; label: string; color: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }> }> = [
  { key: 'tasks', label: 'Tasks', color: '#3b82f6', icon: CheckSquare },
  { key: 'notes', label: 'Notes', color: '#eab308', icon: StickyNote },
  { key: 'checklists', label: 'Checklists', color: '#22c55e', icon: ListChecks },
  { key: 'focus', label: 'Focus', color: '#14b8a6', icon: Timer },
];

function useXpHistory(days: number) {
  const [data, setData] = useState<XpHistory | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    setError(false);
    fetch('/api/xp/history?days=' + days + '&tz=' + new Date().getTimezoneOffset(), { credentials: 'include' })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((d: XpHistory) => { if (alive) setData(d); })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [days]);
  return { data, error };
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Top of the mascot page: streak hero, level progress and XP trends. */
export const MascotInsights: React.FC = () => {
  const { summary: s, error } = useXpSummary();
  const [range, setRange] = useState<(typeof RANGES)[number]>(30);
  // Always fetch at least 14 days so week-over-week works on the 7-day view.
  const { data: hist, error: histError } = useXpHistory(Math.max(14, range));

  const stats = useMemo(() => {
    if (!hist) return null;
    const daily = hist.daily.slice(-range);
    const last7 = sum(hist.daily.slice(-7).map(d => d.xp));
    const prev7 = sum(hist.daily.slice(-14, -7).map(d => d.xp));
    const total = sum(daily.map(d => d.xp));
    const best = daily.reduce((b, d) => (d.xp > b.xp ? d : b), { date: '', xp: 0 });
    const activeDays = daily.filter(d => d.xp > 0).length;
    const change = prev7 > 0 ? Math.round(((last7 - prev7) / prev7) * 100) : last7 > 0 ? 100 : 0;
    return { daily, last7, prev7, total, best, activeDays, avg: Math.round(total / Math.max(1, daily.length)), change };
  }, [hist, range]);

  if (!s) {
    return <div className="rounded-xl border border-border/60 bg-card p-5 text-sm text-muted-foreground min-h-[220px]">{error ? "Couldn't load your XP. It will retry shortly." : 'Loading your progress…'}</div>;
  }

  const stage = mascotStage(s.level);
  const next = nextMascotStage(s.level);
  const toNext = s.nextLevelXp != null ? Math.max(0, s.nextLevelXp - s.totalXp) : 0;
  const max = stats ? Math.max(1, ...stats.daily.map(d => d.xp)) : 1;
  const sourceTotal = hist ? Math.max(1, sum(SOURCES.map(x => hist.bySource[x.key].xp))) : 1;
  const TrendIcon = !stats || stats.change === 0 ? Minus : stats.change > 0 ? TrendingUp : TrendingDown;

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.4fr)]">
      {/* Streak hero */}
      <section className="rounded-xl border border-border/60 bg-card p-5 min-w-0" aria-label="Streak">
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><Flame className="w-4 h-4 text-orange-500" />Streak</h2>
        <p className="text-sm text-muted-foreground">Days in a row you finished something.</p>
        <div className="mt-3 flex items-end gap-2">
          <span className="text-5xl font-semibold tracking-tight tabular-nums leading-none text-foreground">{s.streak}</span>
          <span className="pb-1 text-sm font-medium text-muted-foreground">day{s.streak === 1 ? '' : 's'}</span>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {s.activeToday ? "Today's done. Come back tomorrow to keep it going." : s.streakAtRisk ? 'Finish one task, note, checklist or focus session today to keep it.' : 'Finish something today to start a new streak.'}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-border/60 px-3 py-2 min-w-0">
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground"><Trophy className="w-3 h-3" />Longest</div>
            <div className="text-lg font-semibold tabular-nums text-foreground">{s.longestStreak}</div>
          </div>
          <div className="rounded-lg border border-border/60 px-3 py-2 min-w-0" title="A freeze covers one missed day">
            <div className="flex items-center gap-1 text-[11px] text-muted-foreground"><Snowflake className="w-3 h-3" style={{ color: '#38bdf8' }} />Freezes left</div>
            <div className="text-lg font-semibold tabular-nums text-foreground">{s.freezesLeft}<span className="text-xs font-medium text-muted-foreground">/{s.freezesPerMonth}</span></div>
          </div>
        </div>
      </section>

      {/* Level */}
      <section className="rounded-xl border border-border/60 bg-card p-5 min-w-0 flex flex-col" aria-label="Level">
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><Sparkles className="w-4 h-4 text-primary" />Level</h2>
        <p className="text-sm text-muted-foreground">XP from finished work levels you and your mascot up.</p>
        <div className="mt-3 flex items-end gap-3">
          <span className="text-5xl font-semibold tracking-tight tabular-nums leading-none text-foreground">{s.level}</span>
          <span className="pb-1 text-sm font-medium text-primary">{stage.label}</span>
        </div>
        <div className="mt-4"><LevelBar s={s} /></div>
        <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg border border-border/60 px-3 py-2"><dt className="text-muted-foreground">Total XP</dt><dd className="text-base font-semibold tabular-nums text-foreground">{s.totalXp.toLocaleString()}</dd></div>
          <div className="rounded-lg border border-border/60 px-3 py-2"><dt className="text-muted-foreground">Today</dt><dd className="text-base font-semibold tabular-nums text-foreground">+{s.todayXp}</dd></div>
        </dl>
        <p className="mt-auto pt-3 text-xs text-muted-foreground">
          {s.nextLevelXp != null ? toNext + ' XP to level ' + (s.level + 1) + '. ' : 'Max level reached. '}
          {next ? 'Your mascot grows into ' + next.label + ' at level ' + next.fromLevel + '.' : 'Your mascot is fully grown.'}
        </p>
      </section>

      {/* Trends */}
      <section className="rounded-xl border border-border/60 bg-card p-5 min-w-0 md:col-span-2 xl:col-span-1 flex flex-col" aria-label="XP trends">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground">XP trends</h2>
            {!stats && <p className="text-sm text-muted-foreground">How much you got done each day.</p>}
            {stats && (
              <p className="text-sm text-muted-foreground inline-flex items-center gap-1 flex-wrap">
                <TrendIcon className={'w-3.5 h-3.5 ' + (stats.change > 0 ? 'text-green-600' : stats.change < 0 ? 'text-red-500' : '')} />
                {stats.last7} XP this week ({stats.change > 0 ? '+' : ''}{stats.change}% vs last week)
              </p>
            )}
          </div>
          <div className="inline-flex rounded-lg bg-muted/60 p-0.5" role="group" aria-label="Range">
            {RANGES.map(r => (
              <button key={r} type="button" onClick={() => setRange(r)} aria-pressed={range === r}
                className={'px-2.5 py-1 text-xs font-medium rounded-md transition-colors ' + (range === r ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                {r}d
              </button>
            ))}
          </div>
        </div>
        {histError ? (
          <p className="mt-4 text-xs text-muted-foreground">Couldn't load your XP history.</p>
        ) : !stats ? (
          <div className="mt-4 h-[236px] rounded-lg bg-muted/40" />
        ) : (
          <>
            <div className="mt-4 flex items-end gap-[2px] h-32" aria-hidden="true">
              {stats.daily.map(d => (
                <div key={d.date} className="flex-1 h-full flex items-end min-w-0" title={d.date + ': ' + d.xp + ' XP'}>
                  <span className="w-full rounded-t-sm" style={{ height: Math.max(3, (d.xp / max) * 100) + '%', background: d.date === hist!.today ? 'hsl(var(--primary))' : 'hsl(var(--primary) / .45)', opacity: d.xp ? 1 : 0.3 }} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
              <span>{new Date(stats.daily[0].date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              <span>Today</span>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg border border-border/60 px-3 py-2 min-w-0"><dt className="text-muted-foreground truncate">Avg / day</dt><dd className="font-semibold tabular-nums text-foreground">{stats.avg}</dd></div>
              <div className="rounded-lg border border-border/60 px-3 py-2 min-w-0"><dt className="text-muted-foreground truncate">Best day</dt><dd className="font-semibold tabular-nums text-foreground">{stats.best.xp}</dd></div>
              <div className="rounded-lg border border-border/60 px-3 py-2 min-w-0"><dt className="text-muted-foreground truncate">Active days</dt><dd className="font-semibold tabular-nums text-foreground">{stats.activeDays}/{stats.daily.length}</dd></div>
            </dl>
            {hist && (
              <div className="mt-3">
                <div className="flex h-2 rounded-full overflow-hidden bg-muted">
                  {SOURCES.map(x => hist.bySource[x.key].xp > 0 && <span key={x.key} style={{ flex: hist.bySource[x.key].xp, background: x.color }} />)}
                </div>
                <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                  {SOURCES.map(x => {
                    const Icon = x.icon;
                    return <li key={x.key} className="inline-flex items-center gap-1"><Icon className="w-3 h-3" style={{ color: x.color }} />{x.label} {Math.round((hist.bySource[x.key].xp / sourceTotal) * 100)}%</li>;
                  })}
                </ul>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};

export default MascotInsights;

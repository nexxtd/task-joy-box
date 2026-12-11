import React, { useEffect, useMemo, useState } from 'react';
import { Flame, Snowflake, Sparkles, CheckSquare, StickyNote, ListChecks, Timer, Trophy } from 'lucide-react';
import Mascot from './MascotFigure';
import { useXpSummary, type XpSummary } from './useXp';
import { pickMascotMessage, fetchReferralMessage } from './mascotMessages';
import { useBoardContext } from '@/context/BoardContext';
import { useAuth } from '@/context/AuthContext';
import { mascotName } from '../../../shared/mascots';
import type { DashboardWidgetRenderContext } from '@/lib/dashboardWidgetRegistry';
import './mascot.css';

const XP_COLOR = 'hsl(var(--primary))';
const FOCUS_COLOR = '#14b8a6';

function localKey(d = new Date()) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

export const LevelBar: React.FC<{ s: XpSummary; compact?: boolean }> = ({ s, compact }) => {
  const pct = Math.round((s.levelProgress || 0) * 100);
  const toNext = s.nextLevelXp != null ? Math.max(0, s.nextLevelXp - s.totalXp) : 0;
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-xs mb-1">
        <span className="font-bold text-foreground truncate">Level {s.level}</span>
        {!compact && <span className="text-muted-foreground tabular-nums truncate">{toNext} XP to level {s.level + 1}</span>}
      </div>
      <div className="xp-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={'Level ' + s.level + ' progress'}>
        <span style={{ width: pct + '%', background: XP_COLOR }} />
      </div>
    </div>
  );
};

const Loading: React.FC<{ error?: string | null }> = ({ error }) => (
  <div className="h-full flex items-center justify-center text-xs text-muted-foreground p-2 text-center">
    {error ? "Couldn't load your XP. It will retry shortly." : 'Loading…'}
  </div>
);

/** Dashboard: mascot + message + level bar + streak. */
export const MascotStreakBody: React.FC<DashboardWidgetRenderContext> = ({ density, navigate }) => {
  const { summary: s, error } = useXpSummary();
  const { board } = useBoardContext();
  const isAdmin = Boolean(useAuth().user?.isAdmin);
  const [referral, setReferral] = useState<string | null>(null);
  useEffect(() => { let alive = true; fetchReferralMessage().then(m => { if (alive) setReferral(m); }); return () => { alive = false; }; }, []);
  const dueTodayOpen = useMemo(() => {
    const today = localKey();
    return (board?.tasks || []).filter(t => !(t.completed || t.status === 'completed') && !t.archived && typeof t.dueDate === 'string' && t.dueDate.slice(0, 10) === today).length;
  }, [board?.tasks]);
  if (!s) return <Loading error={error} />;
  const msg = pickMascotMessage(s, { dueTodayOpen, referral });
  const tiny = density === 'tiny';
  const size = tiny ? 44 : density === 'small' ? 56 : density === 'medium' ? 76 : 96;
  return (
    <div className="xp-widget">
      <div className="flex items-center gap-3 h-full min-w-0 xp-stack-sm">
        {isAdmin ? (
          <button type="button" onClick={() => navigate('/mascot')} className="flex-shrink-0 self-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title={'Open ' + mascotName(s.mascot) + "'s page"}>
            <Mascot config={s.mascot} level={s.level} size={size} mood={msg.mood} />
          </button>
        ) : (
          <div className="flex-shrink-0 self-center">
            <Mascot config={s.mascot} level={s.level} size={size} mood={msg.mood} />
          </div>
        )}
        <div className="flex-1 min-w-0 flex flex-col gap-2">
          {!tiny && <div className="mascot-bubble xp-hide-xs" key={msg.text}>{msg.text}</div>}
          <LevelBar s={s} compact={tiny || density === 'small'} />
          <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
            <span className="inline-flex items-center gap-1 font-semibold text-foreground" title="Days in a row with a finished task, note, checklist or focus session">
              <Flame className="w-3.5 h-3.5" style={{ color: s.streak > 0 ? '#f97316' : undefined }} />
              {s.streak} day{s.streak === 1 ? '' : 's'}
            </span>
            {!tiny && (
              <span className="inline-flex items-center gap-1 xp-hide-sm" title="Streak freezes left this month (covers one missed day)">
                <Snowflake className="w-3.5 h-3.5" style={{ color: '#38bdf8' }} />{s.freezesLeft}
              </span>
            )}
            {(density === 'medium' || density === 'large') && (
              <span className="inline-flex items-center gap-1 xp-hide-sm"><Trophy className="w-3.5 h-3.5" />Best {s.longestStreak}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const ROWS: Array<{ key: keyof XpSummary['todayBreakdown']; label: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>; color: string }> = [
  { key: 'tasks', label: 'Tasks', icon: CheckSquare, color: '#3b82f6' },
  { key: 'notes', label: 'Notes', icon: StickyNote, color: '#eab308' },
  { key: 'checklists', label: 'Checklists', icon: ListChecks, color: '#22c55e' },
  { key: 'focus', label: 'Focus', icon: Timer, color: FOCUS_COLOR },
];

/** Dashboard: today's XP split into tasks / notes / checklists / focus. */
export const XpTodayBody: React.FC<DashboardWidgetRenderContext> = ({ density }) => {
  const { summary: s, error } = useXpSummary();
  if (!s) return <Loading error={error} />;
  const max = Math.max(1, ...ROWS.map(r => s.todayBreakdown[r.key]));
  const tiny = density === 'tiny';
  return (
    <div className="xp-widget">
      <div className="flex items-baseline gap-2 mb-2">
        <Sparkles className="w-4 h-4 self-center" style={{ color: XP_COLOR }} />
        <span className="text-2xl font-black tabular-nums text-foreground">{s.todayXp}</span>
        <span className="text-xs text-muted-foreground">XP today</span>
      </div>
      {tiny ? (
        <div className="flex h-2 rounded-full overflow-hidden bg-muted" aria-hidden="true">
          {ROWS.map(r => s.todayBreakdown[r.key] > 0 && <span key={r.key} style={{ flex: s.todayBreakdown[r.key], background: r.color }} />)}
        </div>
      ) : (
        <ul className="space-y-1.5">
          {ROWS.map(r => {
            const v = s.todayBreakdown[r.key];
            const Icon = r.icon;
            return (
              <li key={r.key} className="flex items-center gap-2 text-xs min-w-0">
                <Icon className="w-3.5 h-3.5 flex-shrink-0" style={{ color: r.color }} />
                <span className="w-16 flex-shrink-0 text-muted-foreground truncate xp-hide-xs">{r.label}</span>
                <span className="flex-1 xp-bar min-w-[24px]" style={{ height: 6 }}><span style={{ width: Math.round((v / max) * 100) + '%', background: r.color }} /></span>
                <span className="w-9 text-right tabular-nums font-semibold text-foreground">{v}</span>
              </li>
            );
          })}
        </ul>
      )}
      {density === 'large' && (
        <p className="mt-2 text-[11px] text-muted-foreground">Daily caps: notes + checklists {s.caps.notesChecklists} XP, focus {s.caps.focus} XP.</p>
      )}
    </div>
  );
};

/** Insights: XP next to focus minutes for the last 7 days. */
export const WeeklyXpFocusCard: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { summary: s, error } = useXpSummary();
  if (!s) return error ? null : <div className={'rounded-2xl border border-border bg-card p-4 text-xs text-muted-foreground ' + className}>Loading XP…</div>;
  const maxXp = Math.max(1, ...s.weekly.map(d => d.xp));
  const maxFocus = Math.max(1, ...s.weekly.map(d => d.focusMinutes));
  const totalXp = s.weekly.reduce((a, d) => a + d.xp, 0);
  const totalFocus = s.weekly.reduce((a, d) => a + d.focusMinutes, 0);
  return (
    <section className={'rounded-2xl border border-border bg-card p-4 ' + className} aria-label="XP and focus this week">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-foreground">XP and focus this week</h3>
          <p className="text-xs text-muted-foreground">{totalXp} XP · {totalFocus} focus min · level {s.level}</p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: XP_COLOR }} />XP</span>
          <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: FOCUS_COLOR }} />Focus min</span>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1.5 sm:gap-3 items-end h-28">
        {s.weekly.map(d => {
          const label = new Date(d.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' });
          return (
            <div key={d.date} className="flex flex-col items-center gap-1 h-full min-w-0" title={d.date + ': ' + d.xp + ' XP, ' + d.focusMinutes + ' focus min'}>
              <div className="flex-1 w-full flex items-end justify-center gap-0.5 sm:gap-1">
                <span className="w-1/3 max-w-[14px] rounded-t" style={{ height: Math.max(2, (d.xp / maxXp) * 100) + '%', background: XP_COLOR, opacity: d.xp ? 1 : 0.25 }} />
                <span className="w-1/3 max-w-[14px] rounded-t" style={{ height: Math.max(2, (d.focusMinutes / maxFocus) * 100) + '%', background: FOCUS_COLOR, opacity: d.focusMinutes ? 1 : 0.25 }} />
              </div>
              <span className={'text-[10px] ' + (d.date === s.today ? 'font-bold text-foreground' : 'text-muted-foreground')}>{label}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
};

/** Insights grid widget: XP next to focus minutes for the last 7 days, sized to its box. */
export const WeeklyXpFocusBody: React.FC<DashboardWidgetRenderContext> = ({ density }) => {
  const { summary: s, error } = useXpSummary();
  if (!s) return <Loading error={error} />;
  const maxXp = Math.max(1, ...s.weekly.map(d => d.xp));
  const maxFocus = Math.max(1, ...s.weekly.map(d => d.focusMinutes));
  const totalXp = s.weekly.reduce((a, d) => a + d.xp, 0);
  const totalFocus = s.weekly.reduce((a, d) => a + d.focusMinutes, 0);
  const tiny = density === 'tiny';
  return (
    <div className="xp-widget h-full flex flex-col min-h-0">
      <div className="flex items-baseline justify-between gap-3 flex-wrap min-w-0">
        <p className="text-xs text-muted-foreground truncate">
          <span className="text-base font-black tabular-nums text-foreground">{totalXp}</span> XP · <span className="font-semibold text-foreground tabular-nums">{totalFocus}</span> focus min{!tiny && <> · level {s.level}</>}
        </p>
        {(density === 'medium' || density === 'large') && (
          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: XP_COLOR }} />XP</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: FOCUS_COLOR }} />Focus min</span>
          </div>
        )}
      </div>
      {!tiny && (
        <div className="grid grid-cols-7 gap-1.5 sm:gap-3 items-end flex-1 min-h-[56px] mt-2">
          {s.weekly.map(d => {
            const label = new Date(d.date + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' });
            return (
              <div key={d.date} className="flex flex-col items-center gap-1 h-full min-w-0" title={d.date + ': ' + d.xp + ' XP, ' + d.focusMinutes + ' focus min'}>
                <div className="flex-1 w-full flex items-end justify-center gap-0.5 sm:gap-1">
                  <span className="w-1/3 max-w-[14px] rounded-t" style={{ height: Math.max(2, (d.xp / maxXp) * 100) + '%', background: XP_COLOR, opacity: d.xp ? 1 : 0.25 }} />
                  <span className="w-1/3 max-w-[14px] rounded-t" style={{ height: Math.max(2, (d.focusMinutes / maxFocus) * 100) + '%', background: FOCUS_COLOR, opacity: d.focusMinutes ? 1 : 0.25 }} />
                </div>
                <span className={'text-[10px] ' + (d.date === s.today ? 'font-bold text-foreground' : 'text-muted-foreground')}>{label}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/** Profile: level + longest streak. */
export const XpProfileBadge: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { summary: s } = useXpSummary();
  // Same-height placeholder while loading, so the cards below don't jump.
  if (!s) return <div aria-hidden className={'h-[86px] rounded-xl border border-border bg-muted/30 animate-pulse ' + className} />;
  return (
    <div className={'flex items-center gap-3 p-4 bg-card border border-border rounded-xl min-w-0 ' + className}>
      <Mascot config={s.mascot} level={s.level} size={52} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-x-4 gap-y-1 flex-wrap text-sm">
          <span className="font-bold text-foreground">Level {s.level}</span>
          <span className="text-muted-foreground tabular-nums">{s.totalXp} XP</span>
          <span className="inline-flex items-center gap-1 text-muted-foreground"><Trophy className="w-3.5 h-3.5" />Longest streak {s.longestStreak} day{s.longestStreak === 1 ? '' : 's'}</span>
        </div>
        <div className="mt-2"><LevelBar s={s} compact /></div>
      </div>
    </div>
  );
};

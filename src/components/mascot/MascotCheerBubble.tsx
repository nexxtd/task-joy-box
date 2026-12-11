import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import Mascot from './MascotFigure';
import { requestXpRefresh, useXpSummary } from './useXp';
import { MASCOT_CHEER_EVENT, PROACTIVE_KINDS, cheer, cheerLine, type CheerDetail, type CheerLine } from './mascotCheer';
import { useBoardContext } from '@/context/BoardContext';
import { useAuth } from '@/context/AuthContext';
import { mascotName } from '../../../shared/mascots';
import './mascot.css';

const SHOW_MS = 5500;
/** Minimum gap between two proactive cheers (any kind) per reminder frequency. */
const PROACTIVE_GAP_MS: Record<string, number> = { low: 45 * 60_000, normal: 15 * 60_000, high: 5 * 60_000 };
/** Finishing this many tasks within COMBO_WINDOW_MS earns a combo cheer. */
const COMBO_MIN = 3;
const COMBO_WINDOW_MS = 10 * 60_000;
/** Idle nudge spacing per reminder frequency. */
const IDLE_MS: Record<string, number> = { low: 4 * 3600_000, normal: 2 * 3600_000, high: 3600_000 };

function dayKey(d = new Date()) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function lsGet(k: string) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }

/**
 * Global cheer bubble (mounted once by MascotWatcher). Watches for finished
 * tasks (instantly, from the board), finished notes/checklists/focus and
 * streak changes (from the XP summary), and greets you once a day. Fixed
 * position, so it never moves the page.
 */
export const MascotCheerBubble: React.FC<{ userId: number | string }> = ({ userId }) => {
  const { summary } = useXpSummary();
  const isAdmin = Boolean(useAuth().user?.isAdmin);
  const { board } = useBoardContext();
  const [line, setLine] = useState<(CheerLine & { id: number; kind: string; xp?: number }) | null>(null);
  const hideTimer = useRef<number>();
  const lastShown = useRef(0);
  const lastProactive = useRef(Number(lsGet('mascot:lastProactive:' + userId)) || 0);
  const summaryRef = useRef(summary);
  summaryRef.current = summary;
  const nudge = summary?.nudgeFrequency || 'normal';

  const today = dayKey();
  const dueTodayOpen = useMemo(() => (board?.tasks || []).filter((t: any) => !(t.completed || t.status === 'completed') && !t.archived && typeof t.dueDate === 'string' && t.dueDate.slice(0, 10) === today).length, [board?.tasks, today]);
  const dueRef = useRef(dueTodayOpen);
  dueRef.current = dueTodayOpen;

  const show = useCallback((d: CheerDetail) => {
    const proactive = PROACTIVE_KINDS.includes(d.kind);
    const now = Date.now();
    if (proactive) {
      if (nudge === 'off') return;
      if (now - lastProactive.current < (PROACTIVE_GAP_MS[nudge] ?? PROACTIVE_GAP_MS.normal) || now - lastShown.current < 60_000) return;
      const h = new Date().getHours();
      if (h < 8 || h >= 22) return;
      lastProactive.current = now;
      lsSet('mascot:lastProactive:' + userId, String(now));
    }
    if (d.kind === 'xp') {
      // XP that lands while a cheer is up joins it instead of stacking a second message.
      if (now - lastShown.current < SHOW_MS) {
        setLine(l => (l && l.kind !== 'focus-done' ? { ...l, xp: (l.xp || 0) + (d.amount || 0) } : l));
        return;
      }
    }
    lastShown.current = now;
    const next = cheerLine(d, summaryRef.current, { dueTodayOpen: dueRef.current });
    setLine({ ...next, id: now, kind: d.kind });
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setLine(null), SHOW_MS);
  }, [nudge, userId]);

  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<CheerDetail>).detail; if (d?.kind) show(d); };
    window.addEventListener(MASCOT_CHEER_EVENT, on);
    return () => window.removeEventListener(MASCOT_CHEER_EVENT, on);
  }, [show]);
  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  // Finished tasks: cheer right away (the XP lands a moment later and joins the bubble).
  const doneIds = useRef<{ board: string | null; ids: Set<string> } | null>(null);
  const recentDone = useRef<number[]>([]);
  useEffect(() => {
    const tasks = (board?.tasks || []) as Array<{ id: string; title?: string; completed?: boolean; status?: string }>;
    const ids = new Set(tasks.filter(t => t.completed || t.status === 'completed').map(t => t.id));
    const bid = (board as any)?.id ?? null;
    const prev = doneIds.current;
    doneIds.current = { board: bid, ids };
    if (!prev || prev.board !== bid || tasks.length === 0) return;
    const fresh = tasks.filter(t => ids.has(t.id) && !prev.ids.has(t.id));
    const now = Date.now();
    if (fresh.length) {
      recentDone.current = [...recentDone.current.filter(t => now - t < COMBO_WINDOW_MS), ...fresh.map(() => now)];
    }
    const streakOfDone = recentDone.current.length;
    if (fresh.length === 1 && streakOfDone >= COMBO_MIN) cheer('combo', { amount: streakOfDone });
    else if (fresh.length === 1) cheer('task', { title: fresh[0].title });
    else if (fresh.length > 1 && fresh.length <= 20) cheer('task', { text: fresh.length + ' tasks done at once. Impressive!' });
    if (fresh.length) requestXpRefresh(2000);
  }, [board]);

  // XP summary changes: notes, checklists, focus and the streak.
  const prevSummary = useRef(summary);
  useEffect(() => {
    const prev = prevSummary.current;
    prevSummary.current = summary;
    if (!prev || !summary || prev.today !== summary.today) return;
    const b0 = prev.todayBreakdown, b1 = summary.todayBreakdown;
    if (!prev.activeToday && summary.activeToday && lsGet('mascot:streakCheer:' + userId) !== summary.today) {
      lsSet('mascot:streakCheer:' + userId, summary.today);
      window.setTimeout(() => cheer('streak'), SHOW_MS + 400);
    }
    const gained = summary.totalXp - prev.totalXp;
    const recent = Date.now() - lastShown.current < SHOW_MS;
    if (recent) { if (gained > 0) cheer('xp', { amount: gained }); }
    else if (b1.notes > b0.notes) cheer('note');
    else if (b1.checklists > b0.checklists) cheer('checklist');
    else if (gained > 0) cheer('xp', { amount: gained });
    if (summary.level === prev.level && summary.nextLevelXp != null) {
      const toNext = summary.nextLevelXp - summary.totalXp;
      const key = 'mascot:nearLevel:' + userId;
      if (toNext > 0 && toNext <= 15 && lsGet(key) !== String(summary.level)) {
        lsSet(key, String(summary.level));
        window.setTimeout(() => cheer('level-near'), SHOW_MS + 800);
      }
    }
  }, [summary, userId]);

  // Daily greeting (once per day) and gentle idle nudges.
  useEffect(() => {
    if (!summary) return;
    const key = 'mascot:greeted:' + userId;
    if (lsGet(key) === today) return;
    const t = window.setTimeout(() => {
      lsSet(key, today);
      cheer(new Date().getHours() < 12 ? 'morning' : 'welcome');
    }, 4000);
    return () => window.clearTimeout(t);
  }, [!!summary, userId, today]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (nudge === 'off') return;
    const gap = IDLE_MS[nudge] || IDLE_MS.normal;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const key = 'mascot:idle:' + userId;
      const last = Number(lsGet(key)) || 0;
      if (Date.now() - last < gap || Date.now() - lastShown.current < gap / 2) return;
      const s = summaryRef.current;
      if (!s || (s.activeToday && dueRef.current === 0)) return;
      lsSet(key, String(Date.now()));
      cheer('idle');
    }, 5 * 60_000);
    return () => window.clearInterval(id);
  }, [nudge, userId]);

  // Page visits: a short page-specific hello, at most once per page per day,
  // and only within the proactive gap for the chosen reminder frequency.
  const { pathname } = useLocation();
  useEffect(() => {
    if (nudge === 'off' || !summaryRef.current) return;
    const page = '/' + (pathname.split('/')[1] || '');
    if (page === '/' || page === '/login' || page === '/signup') return;
    const key = 'mascot:visit:' + userId + ':' + page;
    if (lsGet(key) === today) return;
    const t = window.setTimeout(() => {
      if (document.visibilityState !== 'visible') return;
      const before = lastProactive.current;
      cheer('visit', { page });
      if (lastProactive.current !== before) lsSet(key, today);
    }, 1500);
    return () => window.clearTimeout(t);
  }, [pathname, nudge, userId, today]);

  if (!line || !summary) return null;
  return (
    <div className="mascot-cheer-pop fixed right-4 bottom-[76px] md:bottom-5 z-[70] w-[min(320px,calc(100vw-2rem))] rounded-xl border border-border/60 bg-card p-3 shadow-lg" role="status" aria-live="polite" key={line.id}>
      <div className="flex items-center gap-3">
        {isAdmin ? (
          <Link to="/mascot" className="flex-shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" title={'Open ' + mascotName(summary.mascot) + "'s page"} onClick={() => setLine(null)}>
            <Mascot config={summary.mascot} level={summary.level} size={52} mood={line.mood} />
          </Link>
        ) : (
          <div className="flex-shrink-0">
            <Mascot config={summary.mascot} level={summary.level} size={52} mood={line.mood} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-foreground">{mascotName(summary.mascot)}</p>
          <p className="text-sm text-foreground/90 leading-snug">{line.text}</p>
          {line.xp ? <p className="mt-0.5 text-xs font-semibold text-primary tabular-nums">+{line.xp} XP</p> : null}
        </div>
        <button type="button" onClick={() => setLine(null)} className="self-start flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Dismiss">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

export default MascotCheerBubble;

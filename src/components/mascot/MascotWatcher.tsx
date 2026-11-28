import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Mascot from './MascotFigure';
import { refreshXp, useXpSummary, XP_AWARDED_EVENT, type XpSummary } from './useXp';
import { unlocksAtLevel, mascotName } from '../../../shared/mascots';
import { toast } from '@/hooks/use-toast';
import { NOTIFICATIONS_REFRESH_EVENT } from '@/lib/notifications';
import './mascot.css';

interface Props { userId?: number | string | null }

const POLL_MS = 30_000;
const NUDGE_MS = 10 * 60_000;

/** Level-up popup. Closes on button, Escape or click outside. */
export const LevelUpPopup: React.FC<{ summary: XpSummary; level: number; onClose: () => void }> = ({ summary, level, onClose }) => {
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    btnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const unlocks = unlocksAtLevel(level, summary.tier);
  return createPortal(
    <div className="levelup-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }} role="presentation">
      <div className="levelup-card rounded-2xl border border-border bg-card p-6 text-center shadow-xl" role="dialog" aria-modal="true" aria-labelledby="levelup-title">
        <div className="flex justify-center mb-2"><Mascot config={summary.mascot} level={level} size={120} mood="cheer" /></div>
        <h2 id="levelup-title" className="text-xl font-black text-foreground">Level {level}!</h2>
        <p className="text-sm text-muted-foreground mt-1">{mascotName(summary.mascot)} is proud of you. Keep it going.</p>
        {unlocks.length > 0 && (
          <div className="mt-3 rounded-xl bg-muted/60 p-3 text-left">
            <p className="text-xs font-semibold text-foreground mb-1">Unlocked</p>
            <ul className="text-xs text-muted-foreground list-disc pl-4 space-y-0.5">{unlocks.map(u => <li key={u}>{u}</li>)}</ul>
          </div>
        )}
        <button ref={btnRef} type="button" onClick={onClose} className="mt-4 w-full rounded-xl bg-primary text-primary-foreground py-2.5 text-sm font-bold hover:opacity-90 transition-opacity">
          Nice
        </button>
      </div>
    </div>,
    document.body,
  );
};

/**
 * Global, render-light XP watcher (mounted once in App):
 * keeps the XP summary fresh, shows the level-up popup, small "+XP" toasts
 * and asks the server whether a mascot reminder is due.
 */
export const MascotWatcher: React.FC<Props> = ({ userId }) => {
  const { summary } = useXpSummary();
  const [levelUp, setLevelUp] = useState<number | null>(null);
  const lastTotal = useRef<number | null>(null);
  const suppressUntil = useRef(0);
  const storageKey = 'xp:lastLevel:' + (userId ?? 'anon');

  // Poll while visible + refresh on focus.
  useEffect(() => {
    if (!userId) return;
    let timer: number | undefined;
    const tick = () => { if (document.visibilityState === 'visible') void refreshXp(false); };
    const onVis = () => { if (document.visibilityState === 'visible') void refreshXp(false); };
    timer = window.setInterval(tick, POLL_MS);
    window.addEventListener('focus', onVis);
    document.addEventListener('visibilitychange', onVis);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', onVis); document.removeEventListener('visibilitychange', onVis); };
  }, [userId]);

  // Level-up + XP delta toasts.
  useEffect(() => {
    if (!summary || !userId) return;
    let stored = NaN;
    try { stored = Number(localStorage.getItem(storageKey)); } catch { /* ignore */ }
    if (!Number.isFinite(stored) || stored <= 0) {
      try { localStorage.setItem(storageKey, String(summary.level)); } catch { /* ignore */ }
    } else if (summary.level > stored) {
      setLevelUp(summary.level);
      try { localStorage.setItem(storageKey, String(summary.level)); } catch { /* ignore */ }
    } else if (summary.level < stored) {
      try { localStorage.setItem(storageKey, String(summary.level)); } catch { /* ignore */ }
    }
    const prev = lastTotal.current;
    lastTotal.current = summary.totalXp;
    if (prev != null && summary.totalXp > prev && Date.now() > suppressUntil.current) {
      toast({ title: '+' + (summary.totalXp - prev) + ' XP', description: mascotName(summary.mascot) + ': nice work.', duration: 2500 });
    }
  }, [summary, userId, storageKey]);

  // Explicit awards (Deep Focus): "Nice. +35 XP."
  useEffect(() => {
    const onAward = (e: Event) => {
      const amount = Number((e as CustomEvent).detail?.amount) || 0;
      suppressUntil.current = Date.now() + 15_000;
      if (amount > 0) toast({ title: 'Nice. +' + amount + ' XP.', duration: 3000 });
      void refreshXp().then(s => { if (s) lastTotal.current = s.totalXp; });
    };
    window.addEventListener(XP_AWARDED_EVENT, onAward);
    return () => window.removeEventListener(XP_AWARDED_EVENT, onAward);
  }, []);

  // Mascot reminders (server decides; frequency set on the mascot page).
  const checkNudge = useCallback(async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      const res = await fetch('/api/xp/nudge/check', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tz: new Date().getTimezoneOffset() }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.nudge?.message) {
        toast({ title: mascotName(summary?.mascot), description: data.nudge.message, duration: 6000 });
        window.dispatchEvent(new Event(NOTIFICATIONS_REFRESH_EVENT));
      }
    } catch { /* offline: try later */ }
  }, [summary?.mascot]);
  useEffect(() => {
    if (!userId) return;
    const first = window.setTimeout(() => { void checkNudge(); }, 20_000);
    const id = window.setInterval(() => { void checkNudge(); }, NUDGE_MS);
    return () => { window.clearTimeout(first); window.clearInterval(id); };
  }, [userId, checkNudge]);

  if (!userId || !summary || levelUp == null) return null;
  return <LevelUpPopup summary={summary} level={levelUp} onClose={() => setLevelUp(null)} />;
};

export default MascotWatcher;

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Mascot from './MascotFigure';
import { refreshXp, useXpSummary, XP_AWARDED_EVENT, XP_REFRESH_EVENT, type XpSummary } from './useXp';
import { unlocksAtLevel, mascotName } from '../../../shared/mascots';
import MascotCheerBubble from './MascotCheerBubble';
import { cheer } from './mascotCheer';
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
      <div className="levelup-card relative rounded-2xl border border-border bg-card p-6 text-center shadow-xl" role="dialog" aria-modal="true" aria-labelledby="levelup-title">
        <div className="levelup-confetti" aria-hidden="true">
          {Array.from({ length: 18 }).map((_, i) => (
            <i key={i} style={{ left: ((i * 37) % 100) + '%', background: ['#f97316', '#facc15', '#22c55e', '#3b82f6', '#ec4899'][i % 5], animationDelay: (i % 6) * 0.12 + 's' }} />
          ))}
        </div>
        <div className="flex justify-center mb-2">{/* Snapshot + CSS hop instead of a second live WebGL canvas (the mascot page already runs one). */}
          <Mascot config={summary.mascot} level={level} size={150} mood="cheer" /></div>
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
 * Admin-only Pet page preview:
 * keeps the XP summary fresh, shows the level-up popup, the mascot's cheer bubble
 * and asks the server whether a mascot reminder is due.
 */
export const MascotWatcher: React.FC<Props> = ({ userId }) => {
  const { summary } = useXpSummary();
  const [levelUp, setLevelUp] = useState<number | null>(null);
  const lastTotal = useRef<number | null>(null);
  const storageKey = 'xp:lastLevel:' + (userId ?? 'anon');

  // Poll while visible + refresh on focus.
  useEffect(() => {
    if (!userId) return;
    let timer: number | undefined;
    const tick = () => { if (document.visibilityState === 'visible') void refreshXp(false); };
    const onVis = () => { if (document.visibilityState === 'visible') void refreshXp(false); };
    const onRefresh = () => { void refreshXp(); };
    window.addEventListener(XP_REFRESH_EVENT, onRefresh);
    timer = window.setInterval(tick, POLL_MS);
    window.addEventListener('focus', onVis);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(XP_REFRESH_EVENT, onRefresh);
      window.removeEventListener('focus', onVis);
      document.removeEventListener('visibilitychange', onVis);
    };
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
    // "+N XP" feedback now comes from the mascot's cheer bubble (MascotCheerBubble).
    lastTotal.current = summary.totalXp;
  }, [summary, userId, storageKey]);

  // Explicit awards (Deep Focus): "Nice. +35 XP."
  useEffect(() => {
    const onAward = (e: Event) => {
      const amount = Number((e as CustomEvent).detail?.amount) || 0;
      cheer('focus-done', { amount });
      void refreshXp().then(s => { if (s) lastTotal.current = s.totalXp; });
    };
    window.addEventListener(XP_AWARDED_EVENT, onAward);
    return () => window.removeEventListener(XP_AWARDED_EVENT, onAward);
  }, []);

  // Mascot reminders (server decides; frequency set on the mascot page).
  const petOn = summary?.petEnabled !== false;
  const checkNudge = useCallback(async () => {
    if (document.visibilityState !== 'visible' || !petOn) return;
    try {
      const res = await fetch('/api/xp/nudge/check', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tz: new Date().getTimezoneOffset() }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.nudge?.message) {
        cheer('custom', { text: String(data.nudge.message) });
      }
    } catch { /* offline: try later */ }
  }, [petOn]);
  useEffect(() => {
    if (!userId) return;
    const first = window.setTimeout(() => { void checkNudge(); }, 20_000);
    const id = window.setInterval(() => { void checkNudge(); }, NUDGE_MS);
    return () => { window.clearTimeout(first); window.clearInterval(id); };
  }, [userId, checkNudge]);

  if (!userId) return null;
  return (
    <>
      {petOn && <MascotCheerBubble userId={userId} />}
      {summary && petOn && levelUp != null && <LevelUpPopup summary={summary} level={levelUp} onClose={() => setLevelUp(null)} />}
    </>
  );
};

export default MascotWatcher;

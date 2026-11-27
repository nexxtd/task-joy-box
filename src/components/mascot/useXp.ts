import { useEffect, useSyncExternalStore } from 'react';
import type { MascotConfig, MascotTier, NudgeFrequency } from '../../../shared/mascots';

export interface XpSummary {
  totalXp: number;
  level: number;
  levelProgress: number;
  currentLevelXp: number;
  nextLevelXp: number | null;
  xpIntoLevel: number;
  todayXp: number;
  todayBreakdown: { tasks: number; notes: number; checklists: number; focus: number };
  caps: { notesChecklists: number; focus: number };
  streak: number;
  longestStreak: number;
  freezesLeft: number;
  freezesPerMonth: number;
  frozenDays: string[];
  activeToday: boolean;
  streakAtRisk: boolean;
  focusMinutesToday: number;
  sessionsToday: number;
  tasksCompletedToday: number;
  weekly: Array<{ date: string; xp: number; focusMinutes: number }>;
  today: string;
  tier: MascotTier;
  mascot: MascotConfig;
  nudgeFrequency: NudgeFrequency;
}

export const XP_REFRESH_EVENT = 'xp:refresh';
/** Fired with detail { amount, source } when the client learns XP was just granted (e.g. Deep Focus). */
export const XP_AWARDED_EVENT = 'xp:awarded';

interface Store { summary: XpSummary | null; error: string | null; loading: boolean }
let store: Store = { summary: null, error: null, loading: false };
const listeners = new Set<() => void>();
let inflight: Promise<XpSummary | null> | null = null;
let lastFetch = 0;

function emit(next: Partial<Store>) {
  store = { ...store, ...next };
  listeners.forEach(l => l());
}

export function getXpSnapshot(): Store { return store; }

export function setXpSummary(patch: Partial<XpSummary>) {
  if (!store.summary) return;
  emit({ summary: { ...store.summary, ...patch } });
}

export function refreshXp(force = true): Promise<XpSummary | null> {
  if (inflight) return inflight;
  if (!force && store.summary && Date.now() - lastFetch < 10_000) return Promise.resolve(store.summary);
  emit({ loading: true });
  inflight = fetch('/api/xp/summary?tz=' + new Date().getTimezoneOffset(), { credentials: 'include' })
    .then(async res => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = (await res.json()) as XpSummary;
      lastFetch = Date.now();
      emit({ summary: data, error: null, loading: false });
      return data;
    })
    .catch(err => {
      emit({ error: err instanceof Error ? err.message : 'Failed to load XP', loading: false });
      return null;
    })
    .finally(() => { inflight = null; });
  return inflight;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

if (typeof window !== 'undefined') {
  window.addEventListener(XP_REFRESH_EVENT, () => { void refreshXp(); });
}

/** Shared XP summary for every mascot surface (one request, many readers). */
export function useXpSummary(): Store {
  const s = useSyncExternalStore(subscribe, getXpSnapshot, getXpSnapshot);
  useEffect(() => { void refreshXp(false); }, []);
  return s;
}

/** Ask every XP surface to reload shortly (gives the debounced snapshot save time to land). */
export function requestXpRefresh(delayMs = 1500) {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => window.dispatchEvent(new Event(XP_REFRESH_EVENT)), delayMs);
}

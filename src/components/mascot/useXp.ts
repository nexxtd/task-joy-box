import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '@/context/AuthContext';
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
  /** false when the user switched the pet off (no bubble, reminders or pet surfaces). */
  petEnabled?: boolean;
}

export const XP_REFRESH_EVENT = 'xp:refresh';
/** Fired with detail { amount, source } when the client learns XP was just granted (e.g. Deep Focus). */
export const XP_AWARDED_EVENT = 'xp:awarded';

interface Store { summary: XpSummary | null; error: string | null; loading: boolean }
const emptyStore: Store = { summary: null, error: null, loading: false };
let store: Store = emptyStore;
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
      if (mascotState && (mascotState.tier !== data.tier || mascotState.level !== data.level || JSON.stringify(mascotState.mascot) !== JSON.stringify(data.mascot))) {
        void loadMascotState(true);
      }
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

/** Shared XP summary for every mascot surface (one request, many readers). */
export function useXpSummary(): Store {
  const { user, planConfirmed } = useAuth();
  const canPreview = user?.isAdmin === true && planConfirmed;
  const s = useSyncExternalStore(subscribe, getXpSnapshot, getXpSnapshot);
  useEffect(() => {
    if (canPreview) void refreshXp(false);
  }, [canPreview, user?.id]);
  return canPreview ? s : emptyStore;
}

// ---------- Mascot (single source of truth for the character + outfit) ----------

/** /api/xp/mascot payload: what's saved, what's shown (locked choices removed), plan and level. */
export interface MascotState { stored: MascotConfig; mascot: MascotConfig; tier: MascotTier; level: number; nudgeFrequency?: NudgeFrequency; petEnabled?: boolean }

let mascotState: MascotState | null = null;
let mascotInflight: Promise<MascotState | null> | null = null;
const mascotListeners = new Set<() => void>();
function emitMascot() { mascotListeners.forEach(l => l()); }

/**
 * Publish a mascot change to every renderer at once: the wardrobe, the page
 * header, Deep Focus, dashboard widgets, popups and toasts all read the XP
 * summary's mascot, so it is patched here instead of waiting for a refetch.
 */
export function applyMascotState(next: MascotState) {
  mascotState = next;
  emitMascot();
  if (store.summary) {
    emit({ summary: { ...store.summary, mascot: next.mascot, tier: next.tier, ...(next.nudgeFrequency ? { nudgeFrequency: next.nudgeFrequency } : {}), ...(typeof next.petEnabled === 'boolean' ? { petEnabled: next.petEnabled } : {}) } });
  }
}

export function loadMascotState(force = false): Promise<MascotState | null> {
  if (mascotInflight) return mascotInflight;
  if (mascotState && !force) return Promise.resolve(mascotState);
  mascotInflight = fetch('/api/xp/mascot', { credentials: 'include' })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() as Promise<MascotState>; })
    .then(d => { applyMascotState(d); return d; })
    .catch(() => null)
    .finally(() => { mascotInflight = null; });
  return mascotInflight;
}

function subscribeMascot(cb: () => void) { mascotListeners.add(cb); return () => { mascotListeners.delete(cb); }; }
const getMascot = () => mascotState;

/**
 * Wardrobe state. Renders instantly from the cached state (or, on first open,
 * from the XP summary, which already carries the shown mascot, plan and level)
 * and refreshes in the background, so the page never waits behind a spinner.
 */
export function useMascotState(): { state: MascotState | null; error: boolean } {
  const cached = useSyncExternalStore(subscribeMascot, getMascot, getMascot);
  const { summary, error } = useSyncExternalStore(subscribe, getXpSnapshot, getXpSnapshot);
  useEffect(() => { void loadMascotState(true); void refreshXp(false); }, []);
  if (cached) return { state: cached, error: false };
  if (summary) return { state: { stored: summary.mascot, mascot: summary.mascot, tier: summary.tier, level: summary.level, nudgeFrequency: summary.nudgeFrequency, petEnabled: summary.petEnabled }, error: false };
  return { state: null, error: !!error };
}

/** Ask every XP surface to reload shortly (gives the debounced snapshot save time to land). */
export function requestXpRefresh(delayMs = 1500) {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => window.dispatchEvent(new Event(XP_REFRESH_EVENT)), delayMs);
}

/** Only the admin preview may load a pet. Wait for its setting before showing it. */
export function usePetEnabled(): boolean {
  const { summary } = useXpSummary();
  return !!summary && summary.petEnabled !== false;
}

/** Turn every pet feature on or off for this account. */
export async function setPetEnabled(enabled: boolean): Promise<void> {
  const prev = store.summary?.petEnabled;
  setXpSummary({ petEnabled: enabled });
  try {
    const res = await fetch('/api/xp/mascot', {
      method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ petEnabled: enabled }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || 'Save failed');
    if (data?.mascot) applyMascotState({ ...(data as MascotState), petEnabled: enabled });
  } catch (e) {
    setXpSummary({ petEnabled: prev });
    throw e;
  }
}

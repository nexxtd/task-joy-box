/**
 * Shared client cache for Insights & Energy analytics endpoints so the
 * Insights and Dashboard pages paint metrics immediately without re-fetching
 * or blocking behind spinners on every visit.
 */
export interface CachedDeepFocusToday {
  minutes: number;
  totalMinutes: number;
  sessionsCompleted: number;
}

const ENERGY_REMOTE_KEY = 'energy_remote_cache_v1';
const ENERGY_AI_CACHE_KEY = 'energy_ai_cache_v1';
const DEEP_FOCUS_CACHE_KEY = 'deep_focus_today_cache_v1';
const TTL_MS = 60_000;

let memEnergyRemote: { ts: number; grouped: any[] } | null = null;
let energyInFlight: Promise<any[] | null> | null = null;

let memDeepFocus: { ts: number; data: CachedDeepFocusToday } | null = null;
let deepFocusInFlight: Promise<CachedDeepFocusToday | null> | null = null;

/** Synchronously reads cached AI deep energy analyses keyed by range/language. */
export function readEnergyAiCache(): Record<string, any> {
  try {
    const raw = sessionStorage.getItem(ENERGY_AI_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Persists a single AI deep energy analysis entry cleanly in session cache. */
export function writeEnergyAiCache(key: string, value: any): void {
  try {
    const prev = readEnergyAiCache();
    prev[key] = value;
    sessionStorage.setItem(ENERGY_AI_CACHE_KEY, JSON.stringify(prev));
  } catch { /* ignore */ }
}

/** Synchronously returns cached remote energy logs if present. */
export function readCachedEnergyRemote(): any[] | null {
  if (memEnergyRemote) return memEnergyRemote.grouped;
  try {
    const raw = sessionStorage.getItem(ENERGY_REMOTE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.grouped)) {
      memEnergyRemote = { ts: Number(parsed.ts) || 0, grouped: parsed.grouped };
      return memEnergyRemote.grouped;
    }
  } catch { /* ignore */ }
  return null;
}

/** Fetches /api/energy with short TTL caching and request deduplication. */
export async function fetchEnergyRemoteCached(force = false): Promise<any[] | null> {
  const existing = readCachedEnergyRemote();
  if (!force && memEnergyRemote && Date.now() - memEnergyRemote.ts < TTL_MS) {
    return memEnergyRemote.grouped;
  }
  if (energyInFlight && !force) return energyInFlight;

  const req = (async () => {
    try {
      const res = await fetch('/api/energy', { credentials: 'include' });
      if (!res.ok) return existing;
      const data = await res.json().catch(() => null);
      if (Array.isArray(data?.grouped)) {
        const entry = { ts: Date.now(), grouped: data.grouped };
        memEnergyRemote = entry;
        try { sessionStorage.setItem(ENERGY_REMOTE_KEY, JSON.stringify(entry)); } catch {}
        return data.grouped;
      }
      return existing;
    } catch {
      return existing;
    } finally {
      if (energyInFlight === req) energyInFlight = null;
    }
  })();

  energyInFlight = req;
  return req;
}

/** Drops cached/in-flight remote energy logs so the next read sees a fresh save. */
export function invalidateEnergyRemoteCache(): void {
  memEnergyRemote = null;
  energyInFlight = null;
  try { sessionStorage.removeItem(ENERGY_REMOTE_KEY); } catch { /* ignore */ }
}

/** Synchronously reads today's deep focus stats cache if available. */
export function readCachedDeepFocusToday(): CachedDeepFocusToday | null {
  if (memDeepFocus) return memDeepFocus.data;
  try {
    const raw = sessionStorage.getItem(DEEP_FOCUS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.data && typeof parsed.data.totalMinutes === 'number') {
      memDeepFocus = { ts: Number(parsed.ts) || 0, data: parsed.data };
      return memDeepFocus.data;
    }
  } catch { /* ignore */ }
  return null;
}

/** Fetches /api/deep-focus/sessions/today with short TTL cache and deduplication. */
export async function fetchDeepFocusTodayCached(force = false): Promise<CachedDeepFocusToday | null> {
  const existing = readCachedDeepFocusToday();
  if (!force && memDeepFocus && Date.now() - memDeepFocus.ts < TTL_MS) {
    return memDeepFocus.data;
  }
  if (deepFocusInFlight) return deepFocusInFlight;

  const req = (async () => {
    try {
      const res = await fetch('/api/deep-focus/sessions/today', { credentials: 'include' });
      if (!res.ok) return existing;
      const json = await res.json().catch(() => null);
      if (!json) return existing;
      const payload: CachedDeepFocusToday = {
        minutes: Number(json.minutes ?? json.totalMinutes) || 0,
        totalMinutes: Number(json.totalMinutes ?? json.minutes) || 0,
        sessionsCompleted: Number(json.sessionsCompleted) || 0,
      };
      memDeepFocus = { ts: Date.now(), data: payload };
      try { sessionStorage.setItem(DEEP_FOCUS_CACHE_KEY, JSON.stringify(memDeepFocus)); } catch {}
      return payload;
    } catch {
      return existing;
    } finally {
      if (deepFocusInFlight === req) deepFocusInFlight = null;
    }
  })();

  deepFocusInFlight = req;
  return req;
}

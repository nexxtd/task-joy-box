  import { useEffect, useMemo, useState } from 'react';
import { invalidateEnergyRemoteCache } from '@/lib/insightsCache';

export type EnergyLevel = 'low' | 'medium' | 'high';
export type EnergySlot = 'morning' | 'midday' | 'afternoon';

export interface EnergyEntry {
  date: string;
  morning?: EnergyLevel;
  midday?: EnergyLevel;
  afternoon?: EnergyLevel;
  evening?: EnergyLevel;
  note?: string;
}

export const ENERGY_STORAGE_KEY = 'energy_history';
export const ENERGY_ENABLED_KEY = 'energyTrackerEnabled';
export const ENERGY_UPDATED_EVENT = 'energy-history-updated';

export const ENERGY_SLOTS: Array<{ id: EnergySlot; label: string; hour: number; window: string; accent: string }> = [
  { id: 'morning', label: 'Morning', hour: 8, window: '8am–12pm', accent: 'label-yellow' },
  { id: 'midday', label: 'Midday', hour: 12, window: '12pm–4pm', accent: 'label-orange' },
  { id: 'afternoon', label: 'Afternoon', hour: 16, window: '4pm onward', accent: 'label-blue' },
];

export const energyLevelValue = (level?: EnergyLevel): number =>
  level === 'high' ? 3 : level === 'medium' ? 2 : level === 'low' ? 1 : 0;

export const energyLevelColor = (level: EnergyLevel): string =>
  level === 'high'
    ? 'hsl(var(--label-green))'
    : level === 'medium'
      ? 'hsl(var(--label-yellow))'
      : 'hsl(var(--label-red))';

export const energyLocalDayKey = (d: Date = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const isEnergyTrackerEnabled = (): boolean =>
  localStorage.getItem(ENERGY_ENABLED_KEY) !== 'false';

export const isEnergyPremiumTier = (tier?: string): boolean => tier === 'pro' || tier === 'premium';

export function readEnergyHistory(): EnergyEntry[] {
  try {
    const raw = localStorage.getItem(ENERGY_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as EnergyEntry[]) : [];
  } catch {
    return [];
  }
}

export interface EnergySlotStat {
  avg: number;
  logged: number;
}

export interface EnergyAnalysis {
  daysLogged: number;
  checksCount: number;
  today: Record<EnergySlot, EnergyLevel | null>;
  slots: Record<EnergySlot, EnergySlotStat>;
  peak: EnergySlot | null;
  trough: EnergySlot | null;
  trendDelta: number;
}

export function buildEnergyAnalysis(entries: EnergyEntry[]): EnergyAnalysis {
  const now = new Date();
  const todayKey = energyLocalDayKey(now);
  const sevenAgo = energyLocalDayKey(new Date(now.getTime() - 6 * 86400000));
  const fourteenAgo = energyLocalDayKey(new Date(now.getTime() - 13 * 86400000));

  const todayEntry = entries.find(e => e.date === todayKey);
  const today: Record<EnergySlot, EnergyLevel | null> = {
    morning: todayEntry?.morning ?? null,
    midday: todayEntry?.midday ?? null,
    afternoon: todayEntry?.afternoon ?? null,
  };

  const recent = entries.filter(e => e.date >= sevenAgo && e.date <= todayKey);
  const prevWindow = entries.filter(e => e.date >= fourteenAgo && e.date < sevenAgo);

  const slots: Record<EnergySlot, EnergySlotStat> = {
    morning: { avg: 0, logged: 0 },
    midday: { avg: 0, logged: 0 },
    afternoon: { avg: 0, logged: 0 },
  };
  const daySet = new Set<string>();
  let checksCount = 0;
  let sum = 0;
  let count = 0;

  recent.forEach(entry => {
    daySet.add(entry.date);
    (['morning', 'midday', 'afternoon'] as EnergySlot[]).forEach(slot => {
      const v = energyLevelValue(entry[slot]);
      if (v === 0) return;
      slots[slot].avg += v;
      slots[slot].logged += 1;
      sum += v;
      count += 1;
      checksCount += 1;
    });
  });
  (['morning', 'midday', 'afternoon'] as EnergySlot[]).forEach(slot => {
    if (slots[slot].logged > 0) slots[slot].avg /= slots[slot].logged;
  });

  let prevSum = 0;
  let prevCount = 0;
  prevWindow.forEach(entry => {
    (['morning', 'midday', 'afternoon'] as EnergySlot[]).forEach(slot => {
      const v = energyLevelValue(entry[slot]);
      if (v > 0) {
        prevSum += v;
        prevCount += 1;
      }
    });
  });
  const avgAll = count > 0 ? sum / count : 0;
  const prevAvgAll = prevCount > 0 ? prevSum / prevCount : avgAll;

  const loggedSlots = (['morning', 'midday', 'afternoon'] as EnergySlot[]).filter(s => slots[s].logged > 0);
  let peak: EnergySlot | null = null;
  let trough: EnergySlot | null = null;
  if (loggedSlots.length > 0) {
    peak = loggedSlots.reduce((best, s) => (slots[s].avg > slots[best].avg ? s : best), loggedSlots[0]);
    trough = loggedSlots.reduce((worst, s) => (slots[s].avg < slots[worst].avg ? s : worst), loggedSlots[0]);
  }

  return {
    daysLogged: daySet.size,
    checksCount,
    today,
    slots,
    peak,
    trough,
    trendDelta: prevCount > 0 ? avgAll - prevAvgAll : 0,
  };
}

/* ------------------------------------------------------------------ *
 * Single write path for energy check-ins.
 * localStorage is the optimistic copy; the server (/api/energy) is the
 * source of truth. Slots saved locally but not yet confirmed by the server
 * are tracked as "pending" so a stale GET can never overwrite a fresh log.
 * ------------------------------------------------------------------ */
const ENERGY_PENDING_KEY = 'energy_pending_v1';
const ENERGY_SLOT_IDS: EnergySlot[] = ['morning', 'midday', 'afternoon'];

type PendingMap = Record<string, EnergyLevel>; // key: `${date}:${slot}`

function readPendingEnergy(): PendingMap {
  try {
    const raw = localStorage.getItem(ENERGY_PENDING_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePendingEnergy(map: PendingMap) {
  try {
    if (Object.keys(map).length === 0) localStorage.removeItem(ENERGY_PENDING_KEY);
    else localStorage.setItem(ENERGY_PENDING_KEY, JSON.stringify(map));
  } catch { /* ignore */ }
}

function writeEnergyHistory(entries: EnergyEntry[]) {
  try {
    localStorage.setItem(ENERGY_STORAGE_KEY, JSON.stringify(entries));
  } catch { /* ignore quota */ }
}

const notifyEnergyUpdated = () => window.dispatchEvent(new Event(ENERGY_UPDATED_EVENT));

/**
 * Merge server rows into the local copy. The server wins for every slot
 * except ones still pending upload, which keep their newer local value.
 */
export function mergeEnergyWithRemote<T extends EnergyEntry>(local: T[], remote: T[]): T[] {
  const pending = readPendingEnergy();
  const byDate = new Map<string, T>();
  for (const item of local) if (item?.date) byDate.set(item.date, { ...item });
  for (const item of remote) {
    if (!item?.date) continue;
    const prev = byDate.get(item.date);
    const next = { ...(prev || {}), date: item.date } as T;
    for (const slot of ENERGY_SLOT_IDS) {
      const pendingLevel = pending[`${item.date}:${slot}`];
      const value = pendingLevel ?? item[slot] ?? prev?.[slot];
      if (value) (next as EnergyEntry)[slot] = value;
    }
    byDate.set(item.date, next);
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

async function postEnergySlot(date: string, slot: EnergySlot, level: EnergyLevel): Promise<boolean> {
  try {
    const res = await fetch('/api/energy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ date, timeSlot: slot, energyLevel: level }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Uploads every pending slot; confirmed ones are cleared. Returns true when nothing is left pending. */
export async function flushPendingEnergy(): Promise<boolean> {
  const pending = readPendingEnergy();
  const keys = Object.keys(pending);
  if (keys.length === 0) return true;
  const results = await Promise.all(keys.map(async key => {
    const [date, slot] = key.split(':') as [string, EnergySlot];
    const level = pending[key];
    return { key, level, ok: await postEnergySlot(date, slot, level) };
  }));
  const latest = readPendingEnergy();
  let changed = false;
  for (const r of results) {
    // Only clear if the user didn't log a different value while the request ran.
    if (r.ok && latest[r.key] === r.level) { delete latest[r.key]; changed = true; }
  }
  if (changed) {
    writePendingEnergy(latest);
    invalidateEnergyRemoteCache();
    notifyEnergyUpdated();
  }
  return Object.keys(latest).length === 0;
}

/**
 * Logs one or more slots for a day: updates the local copy immediately,
 * notifies every listener (charts, stats, dashboard), then persists to the server.
 */
export async function saveEnergyLevels(
  date: string,
  levels: Partial<Record<EnergySlot, EnergyLevel>>,
): Promise<boolean> {
  const slots = ENERGY_SLOT_IDS.filter(slot => levels[slot]);
  if (slots.length === 0) return true;
  const history = readEnergyHistory();
  const existing = history.find(e => e.date === date) || { date };
  const updated: EnergyEntry = { ...existing, ...levels, date };
  const next = [...history.filter(e => e.date !== date), updated].sort((a, b) => a.date.localeCompare(b.date));
  writeEnergyHistory(next);
  const pending = readPendingEnergy();
  for (const slot of slots) pending[`${date}:${slot}`] = levels[slot]!;
  writePendingEnergy(pending);
  invalidateEnergyRemoteCache();
  notifyEnergyUpdated();
  return flushPendingEnergy();
}

export function useEnergyAnalysis(): EnergyAnalysis {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const handler = () => setTick(t => t + 1);
    const onStorage = (e: StorageEvent) => { if (!e.key || e.key === ENERGY_STORAGE_KEY) handler(); };
    window.addEventListener(ENERGY_UPDATED_EVENT, handler);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ENERGY_UPDATED_EVENT, handler);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return useMemo(() => buildEnergyAnalysis(readEnergyHistory()), [tick]);
}
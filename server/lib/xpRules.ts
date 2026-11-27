// Pure XP / level / streak rules. No DB imports so they can be unit-tested.

export type XpSourceType = 'task' | 'subtask' | 'note' | 'checklist' | 'focus';

export interface XpConfig {
  task: number;
  subtask: number;
  note: number;
  checklist: number;
  checklistMinItems: number;
  focusPerMinute: number;
  focusBonus: number;
  focusMinMinutes: number;
  instantTickSeconds: number;
  /** Notes + checklists share this daily cap. */
  capNotesChecklists: number;
  /** Deep Focus has its own daily cap (per-minute + bonus). */
  capFocus: number;
  /** Cumulative XP needed to reach level index+1 (first entry is 0 = level 1). */
  levelThresholds: number[];
  freezes: { free: number; premium: number; pro: number };
}

export const DEFAULT_LEVEL_THRESHOLDS = [0, 50, 120, 220, 350, 520, 740, 1000, 1300, 1650, 2050, 2500, 3000, 3600, 4300, 5100, 6000, 7000, 8100, 9300];

export const DEFAULT_XP_CONFIG: XpConfig = {
  task: 10,
  subtask: 5,
  note: 5,
  checklist: 10,
  checklistMinItems: 3,
  focusPerMinute: 1,
  focusBonus: 10,
  focusMinMinutes: 5,
  instantTickSeconds: 60,
  capNotesChecklists: 50,
  capFocus: 150,
  levelThresholds: DEFAULT_LEVEL_THRESHOLDS,
  freezes: { free: 1, premium: 2, pro: 4 },
};

export interface XpAward { sourceType: XpSourceType; sourceId: string; base: number }
export interface XpRevoke { sourceType: XpSourceType; sourceId: string }
export interface XpDiff { awards: XpAward[]; revokes: XpRevoke[] }

const isDone = (t: any) => Boolean(t && (t.completed === true || t.status === 'completed'));
const isNoteFinished = (n: any) => Boolean(n && (n.finished === true || isDone(n)));

function toMs(value: unknown): number {
  if (value == null || value === '') return NaN;
  if (typeof value === 'number') return value;
  return Date.parse(String(value));
}

/** True when the item was created so recently that ticking it earns nothing. */
export function isInstantTick(item: any, nowMs: number, cfg: Pick<XpConfig, 'instantTickSeconds'>): boolean {
  const created = toMs(item?.createdAt);
  if (!Number.isFinite(created)) return false;
  return nowMs - created < cfg.instantTickSeconds * 1000;
}

function flattenSubtasks(list: any, out = new Map<string, boolean>()): Map<string, boolean> {
  if (!Array.isArray(list)) return out;
  for (const s of list) {
    if (!s || typeof s !== 'object' || s.id == null) continue;
    out.set(String(s.id), s.completed === true);
    if (Array.isArray(s.children)) flattenSubtasks(s.children, out);
  }
  return out;
}

export function isChecklistDone(cl: any, minItems: number): boolean {
  const items = Array.isArray(cl?.items) ? cl.items : [];
  return items.length >= minItems && items.every((i: any) => i && i.completed === true);
}

function checklistMap(item: any, minItems: number): Map<string, boolean> {
  const out = new Map<string, boolean>();
  if (!Array.isArray(item?.checklists)) return out;
  for (const cl of item.checklists) {
    if (!cl || cl.id == null) continue;
    out.set(String(cl.id), isChecklistDone(cl, minItems));
  }
  return out;
}

/**
 * Compares the previously stored snapshot with the incoming one and returns
 * XP awards (not-done -> done) and revocations (done -> not done).
 * Items absent from the previous snapshot never earn (created and ticked in
 * one go), items deleted from the new snapshot keep their XP.
 */
export function diffSnapshotXp(kind: 'task' | 'note', prevItems: any[] | null | undefined, nextItems: any[] | null | undefined, nowMs: number, cfg: XpConfig): XpDiff {
  const awards: XpAward[] = [];
  const revokes: XpRevoke[] = [];
  if (!Array.isArray(prevItems) || !Array.isArray(nextItems)) return { awards, revokes };
  const prevById = new Map<string, any>();
  for (const p of prevItems) if (p && p.id != null) prevById.set(String(p.id), p);

  for (const next of nextItems) {
    if (!next || next.id == null) continue;
    const id = String(next.id);
    const prev = prevById.get(id);
    if (!prev) continue;
    const instant = isInstantTick(next, nowMs, cfg);

    // Whole task / note
    if (kind === 'task') {
      const was = isDone(prev), now = isDone(next);
      if (!was && now && !instant) awards.push({ sourceType: 'task', sourceId: id, base: cfg.task });
      if (was && !now) revokes.push({ sourceType: 'task', sourceId: id });

      const prevSubs = flattenSubtasks(prev.subtasks);
      const nextSubs = flattenSubtasks(next.subtasks);
      for (const [sid, done] of nextSubs) {
        if (!prevSubs.has(sid)) continue;
        const wasSub = prevSubs.get(sid)!;
        const key = id + '/' + sid;
        if (!wasSub && done && !instant) awards.push({ sourceType: 'subtask', sourceId: key, base: cfg.subtask });
        if (wasSub && !done) revokes.push({ sourceType: 'subtask', sourceId: key });
      }
    } else {
      const was = isNoteFinished(prev), now = isNoteFinished(next);
      if (!was && now && !instant) awards.push({ sourceType: 'note', sourceId: id, base: cfg.note });
      if (was && !now) revokes.push({ sourceType: 'note', sourceId: id });
    }

    // Checklists (tasks and notes): all items ticked, at least N items.
    const prevCl = checklistMap(prev, cfg.checklistMinItems);
    const nextCl = checklistMap(next, cfg.checklistMinItems);
    for (const [cid, done] of nextCl) {
      if (!prevCl.has(cid)) continue;
      const wasDone = prevCl.get(cid)!;
      const key = kind + ':' + id + '/' + cid;
      if (!wasDone && done && !instant) awards.push({ sourceType: 'checklist', sourceId: key, base: cfg.checklist });
      if (wasDone && !done) revokes.push({ sourceType: 'checklist', sourceId: key });
    }
  }
  return { awards, revokes };
}

export type CapGroup = 'notesChecklists' | 'focus' | null;
export function capGroupOf(type: XpSourceType): CapGroup {
  if (type === 'note' || type === 'checklist') return 'notesChecklists';
  if (type === 'focus') return 'focus';
  return null;
}

/** Clamp an award to what's left of today's cap. */
export function applyCap(base: number, usedToday: number, cap: number | null): number {
  if (cap == null || !Number.isFinite(cap)) return Math.max(0, base);
  return Math.max(0, Math.min(base, cap - usedToday));
}

/** Deep Focus award before capping. null = session too short to count at all. */
export function focusAward(minutes: number, completed: boolean, cfg: XpConfig): { perMinute: number; bonus: number; total: number } | null {
  const m = Math.max(0, Math.floor(Number(minutes) || 0));
  if (m < cfg.focusMinMinutes) return null;
  const perMinute = m * cfg.focusPerMinute;
  const bonus = completed ? cfg.focusBonus : 0;
  return { perMinute, bonus, total: perMinute + bonus };
}

export interface LevelInfo { level: number; levelProgress: number; currentLevelXp: number; nextLevelXp: number | null; xpIntoLevel: number }

export function levelFromXp(totalXp: number, thresholds: number[] = DEFAULT_LEVEL_THRESHOLDS): LevelInfo {
  const t = [...thresholds].filter(n => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (t.length === 0 || t[0] !== 0) t.unshift(0);
  const xp = Math.max(0, totalXp);
  let idx = 0;
  while (idx + 1 < t.length && xp >= t[idx + 1]) idx++;
  // Beyond the configured table keep adding levels with the last step size.
  let current = t[idx];
  let next: number | null = idx + 1 < t.length ? t[idx + 1] : null;
  let level = idx + 1;
  if (next == null) {
    const step = t.length > 1 ? Math.max(1, t[t.length - 1] - t[t.length - 2]) : 100;
    const extra = Math.floor((xp - current) / step);
    level += extra;
    current += extra * step;
    next = current + step;
  }
  const span = next - current;
  return { level, currentLevelXp: current, nextLevelXp: next, xpIntoLevel: xp - current, levelProgress: span > 0 ? Math.min(1, (xp - current) / span) : 1 };
}

export function parseThresholds(raw: string | null | undefined): number[] | null {
  if (!raw) return null;
  const nums = String(raw).split(/[\s,]+/).map(Number).filter(n => Number.isFinite(n) && n >= 0);
  if (nums.length < 2) return null;
  return nums;
}

// ---------- Days & streaks ----------

export function localDayKey(ms: number, tzOffsetMin: number): string {
  return new Date(ms - tzOffsetMin * 60000).toISOString().slice(0, 10);
}

export function shiftDay(day: string, delta: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export interface StreakResult {
  streak: number;
  longestStreak: number;
  freezesUsed: number;
  freezesLeft: number;
  frozenDays: string[];
  activeToday: boolean;
  /** Streak > 0 and nothing done today yet. */
  atRisk: boolean;
}

/**
 * Streak = consecutive active days ending today (or yesterday, since today
 * isn't over). A single missed day can be bridged by a freeze; each 30-day
 * window counted back from today grants `freezesPerWindow` freezes. Two
 * missed days in a row always break the streak. Frozen days keep the streak
 * alive but don't add to the count.
 */
export function computeStreak(activeDaysIn: Iterable<string>, today: string, freezesPerWindow: number): StreakResult {
  const active = new Set(activeDaysIn);
  const activeToday = active.has(today);
  const windowOf = (day: string) => {
    const diff = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(day + 'T00:00:00Z')) / 86400000);
    return Math.floor(diff / 30);
  };
  const usedPerWindow = new Map<number, number>();
  const frozenDays: string[] = [];
  let streak = 0;
  let cursor = activeToday ? today : shiftDay(today, -1);
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (active.has(cursor)) { streak++; cursor = shiftDay(cursor, -1); continue; }
    const older = shiftDay(cursor, -1);
    const w = windowOf(cursor);
    const used = usedPerWindow.get(w) || 0;
    const canBridge = streak > 0 || (!activeToday && cursor === shiftDay(today, -1));
    if (canBridge && active.has(older) && used < freezesPerWindow) {
      usedPerWindow.set(w, used + 1);
      frozenDays.push(cursor);
      cursor = older;
      continue;
    }
    break;
  }
  // Longest run without freezes over the whole history; the current streak may beat it.
  const sorted = [...active].sort();
  let longest = 0, run = 0, prev: string | null = null;
  for (const d of sorted) {
    run = prev && shiftDay(prev, 1) === d ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = d;
  }
  longest = Math.max(longest, streak);
  const freezesUsed = usedPerWindow.get(0) || 0;
  return {
    streak,
    longestStreak: longest,
    freezesUsed,
    freezesLeft: Math.max(0, freezesPerWindow - freezesUsed),
    frozenDays,
    activeToday,
    atRisk: streak > 0 && !activeToday,
  };
}

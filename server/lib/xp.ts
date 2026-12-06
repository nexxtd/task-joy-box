import { pool } from '../db.js';
import { getSetting, getSettingNumber } from './settings.js';
import { resolveEffectiveUserPlan } from './orgLifecycle.js';
import {
  DEFAULT_XP_CONFIG, XpConfig, XpSourceType, XpAward, diffSnapshotXp, capGroupOf, applyCap, focusAward,
  levelFromXp, parseThresholds, localDayKey, shiftDay, computeStreak,
} from './xpRules.js';
import {
  DEFAULT_MASCOT, MascotConfig, MascotTier, NudgeFrequency, NUDGE_DAILY_LIMIT, NUDGE_FREQUENCIES,
  normalizeMascotTier, sanitizeMascotConfig, effectiveMascot, mascotName, isMascotSpecies, wearableById,
} from '../../shared/mascots.js';

// ---------- Tables (created lazily so no migration step is needed) ----------

let ensured: Promise<void> | null = null;
export function ensureXpTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS xp_ledger (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source_type TEXT NOT NULL,
          source_id TEXT NOT NULL,
          amount INTEGER NOT NULL DEFAULT 0,
          day TEXT NOT NULL,
          meta TEXT,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS xp_ledger_source_uidx ON xp_ledger(user_id, source_type, source_id);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS xp_ledger_user_day_idx ON xp_ledger(user_id, day);`);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS xp_profiles (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          mascot TEXT NOT NULL DEFAULT '{}',
          tz_offset INTEGER NOT NULL DEFAULT 0,
          longest_streak INTEGER NOT NULL DEFAULT 0,
          nudge_frequency TEXT NOT NULL DEFAULT 'normal',
          nudge_day TEXT,
          nudge_count INTEGER NOT NULL DEFAULT 0,
          nudge_keys TEXT NOT NULL DEFAULT '[]',
          updated_at TIMESTAMP NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`ALTER TABLE xp_profiles ADD COLUMN IF NOT EXISTS pet_enabled BOOLEAN NOT NULL DEFAULT TRUE;`);
    })().catch(err => { ensured = null; throw err; });
  }
  return ensured;
}

// ---------- Config ----------

export async function loadXpConfig(): Promise<XpConfig> {
  const d = DEFAULT_XP_CONFIG;
  const [task, subtask, note, checklist, minItems, perMin, bonus, minMin, instant, capNc, capF, levels, fzFree, fzPrem, fzPro] = await Promise.all([
    getSettingNumber('xp.task', d.task),
    getSettingNumber('xp.subtask', d.subtask),
    getSettingNumber('xp.noteFinished', d.note),
    getSettingNumber('xp.checklist', d.checklist),
    getSettingNumber('xp.minChecklistItems', d.checklistMinItems),
    getSettingNumber('xp.focusPerMinute', d.focusPerMinute),
    getSettingNumber('xp.focusBonus', d.focusBonus),
    getSettingNumber('xp.minFocusMinutes', d.focusMinMinutes),
    getSettingNumber('xp.instantTickSeconds', d.instantTickSeconds),
    getSettingNumber('xp.dailyCapNotesChecklists', d.capNotesChecklists),
    getSettingNumber('xp.dailyCapFocus', d.capFocus),
    getSetting('xp.levelThresholds', ''),
    getSettingNumber('streak.freezes.free', d.freezes.free),
    getSettingNumber('streak.freezes.premium', d.freezes.premium),
    getSettingNumber('streak.freezes.pro', d.freezes.pro),
  ]);
  return {
    task, subtask, note, checklist,
    checklistMinItems: minItems,
    focusPerMinute: perMin,
    focusBonus: bonus,
    focusMinMinutes: minMin,
    instantTickSeconds: instant,
    capNotesChecklists: capNc,
    capFocus: capF,
    levelThresholds: parseThresholds(levels) || d.levelThresholds,
    freezes: { free: fzFree, premium: fzPrem, pro: fzPro },
  };
}

// ---------- Profile helpers ----------

interface ProfileRow {
  mascot: string; tz_offset: number; longest_streak: number; nudge_frequency: string; pet_enabled?: boolean | null;
  nudge_day: string | null; nudge_count: number; nudge_keys: string;
}

async function getProfile(userId: number): Promise<ProfileRow> {
  await ensureXpTables();
  await pool.query('INSERT INTO xp_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
  const { rows } = await pool.query('SELECT * FROM xp_profiles WHERE user_id = $1', [userId]);
  return rows[0] as ProfileRow;
}

export function normalizeTz(raw: unknown): number | null {
  const n = Number(raw);
  return Number.isFinite(n) && Math.abs(n) <= 14 * 60 ? Math.round(n) : null;
}

async function userTz(userId: number, override?: number | null): Promise<number> {
  if (override != null) {
    await ensureXpTables();
    await pool.query(
      `INSERT INTO xp_profiles (user_id, tz_offset) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET tz_offset = EXCLUDED.tz_offset`,
      [userId, override],
    );
    return override;
  }
  const p = await getProfile(userId);
  return Number(p.tz_offset) || 0;
}

// Short cache: the XP summary is polled every 30 s. The mascot endpoints read
// the plan fresh, so a Pro upgrade unlocks every character immediately instead
// of leaving the old (Free) choice on screen for a minute.
const tierCache = new Map<number, { tier: MascotTier; ts: number }>();
export function clearMascotTierCache(userId?: number) {
  if (userId == null) tierCache.clear(); else tierCache.delete(userId);
}
export async function userMascotTier(userId: number, fresh = false): Promise<MascotTier> {
  const hit = tierCache.get(userId);
  if (!fresh && hit && Date.now() - hit.ts < 15_000) return hit.tier;
  let tier: MascotTier = 'free';
  try {
    const plan = await resolveEffectiveUserPlan(userId);
    tier = // Same rule as /api/auth/me (which the rest of the app reads): the effective tier counts unless the plan is inactive.
    tier = normalizeMascotTier(plan.tier, String(plan.status) !== 'inactive');
  } catch { tier = 'free'; }
  tierCache.set(userId, { tier, ts: Date.now() });
  return tier;
}

// ---------- Awarding ----------

const CAP_TYPES: Record<'notesChecklists' | 'focus', XpSourceType[]> = {
  notesChecklists: ['note', 'checklist'],
  focus: ['focus'],
};

async function usedToday(userId: number, day: string, types: XpSourceType[]): Promise<number> {
  const { rows } = await pool.query(
    'SELECT COALESCE(SUM(amount), 0)::int AS used FROM xp_ledger WHERE user_id = $1 AND day = $2 AND source_type = ANY($3)',
    [userId, day, types],
  );
  return Number(rows[0]?.used) || 0;
}

/** Inserts one ledger row (idempotent per source). Returns the XP actually granted, or null when it already existed. */
export async function awardXp(userId: number, award: XpAward, cfg: XpConfig, opts: { tz?: number; meta?: unknown } = {}): Promise<number | null> {
  await ensureXpTables();
  const tz = opts.tz ?? await userTz(userId);
  const day = localDayKey(Date.now(), tz);
  const group = capGroupOf(award.sourceType);
  let amount = Math.max(0, Math.round(award.base));
  if (group) {
    const cap = group === 'focus' ? cfg.capFocus : cfg.capNotesChecklists;
    amount = applyCap(amount, await usedToday(userId, day, CAP_TYPES[group]), cap);
  }
  const { rows } = await pool.query(
    `INSERT INTO xp_ledger (user_id, source_type, source_id, amount, day, meta)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, source_type, source_id) DO NOTHING
     RETURNING amount`,
    [userId, award.sourceType, award.sourceId, amount, day, opts.meta == null ? null : JSON.stringify(opts.meta)],
  );
  return rows.length ? Number(rows[0].amount) : null;
}

/** Removes a ledger row, so undo takes back exactly what was granted. */
export async function revokeXp(userId: number, sourceType: XpSourceType, sourceId: string): Promise<number> {
  await ensureXpTables();
  const { rows } = await pool.query(
    'DELETE FROM xp_ledger WHERE user_id = $1 AND source_type = $2 AND source_id = $3 RETURNING amount',
    [userId, sourceType, sourceId],
  );
  return rows.reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0);
}

/** Reads the items of the latest stored task/note snapshot (call BEFORE inserting the new one). */
export async function loadLatestSnapshotItems(kind: 'task' | 'note', userId: number): Promise<any[] | null> {
  const table = kind === 'task' ? 'board_snapshots' : 'note_snapshots';
  try {
    const { rows } = await pool.query(`SELECT snapshot FROM ${table} WHERE user_id = $1 ORDER BY updated_at DESC, id DESC LIMIT 1`, [userId]);
    if (!rows.length) return null;
    const parsed = JSON.parse(rows[0].snapshot);
    return Array.isArray(parsed?.tasks) ? parsed.tasks : null;
  } catch {
    return null;
  }
}

/**
 * Awards / revokes XP for completions found by diffing two snapshots.
 * Never throws: XP must never break a save.
 */
export async function applySnapshotXp(userId: number, kind: 'task' | 'note', prevItems: any[] | null, nextItems: any[] | null): Promise<{ delta: number }> {
  try {
    if (!prevItems || !nextItems) return { delta: 0 };
    const cfg = await loadXpConfig();
    const diff = diffSnapshotXp(kind, prevItems, nextItems, Date.now(), cfg);
    if (!diff.awards.length && !diff.revokes.length) return { delta: 0 };
    const tz = await userTz(userId);
    let delta = 0;
    for (const r of diff.revokes) delta -= await revokeXp(userId, r.sourceType, r.sourceId);
    for (const a of diff.awards) delta += (await awardXp(userId, a, cfg, { tz })) || 0;
    return { delta };
  } catch (err) {
    console.error('XP snapshot award failed:', err);
    return { delta: 0 };
  }
}

/** Deep Focus: per-minute XP (+ bonus for a full session), focus cap applies. */
export async function recordFocusXp(userId: number, sessionId: string | number, minutes: number, completed: boolean): Promise<{ awarded: number; minutes: number; bonus: number }> {
  try {
    const cfg = await loadXpConfig();
    const calc = focusAward(minutes, completed, cfg);
    if (!calc) return { awarded: 0, minutes: Math.floor(minutes) || 0, bonus: 0 };
    const awarded = await awardXp(userId, { sourceType: 'focus', sourceId: String(sessionId), base: calc.total }, cfg, {
      meta: { minutes: Math.floor(minutes), bonus: calc.bonus, completed },
    });
    return { awarded: awarded || 0, minutes: Math.floor(minutes), bonus: calc.bonus };
  } catch (err) {
    console.error('XP focus award failed:', err);
    return { awarded: 0, minutes: Math.floor(minutes) || 0, bonus: 0 };
  }
}

// ---------- Summary ----------

const STREAK_TYPES: XpSourceType[] = ['task', 'note', 'checklist', 'focus'];

function parseDbTime(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  const s = String(value).replace(' ', 'T');
  return Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + 'Z');
}

export async function getXpSummary(userId: number, tzOverride?: number | null) {
  await ensureXpTables();
  const tz = await userTz(userId, tzOverride ?? null);
  const [cfg, profile, tier] = await Promise.all([loadXpConfig(), getProfile(userId), userMascotTier(userId)]);
  const today = localDayKey(Date.now(), tz);
  const weekStart = shiftDay(today, -6);

  const [totalRes, todayRes, daysRes, weekRes, focusRes] = await Promise.all([
    pool.query('SELECT COALESCE(SUM(amount), 0)::int AS total FROM xp_ledger WHERE user_id = $1', [userId]),
    pool.query('SELECT source_type, COALESCE(SUM(amount), 0)::int AS xp, COUNT(*)::int AS n FROM xp_ledger WHERE user_id = $1 AND day = $2 GROUP BY source_type', [userId, today]),
    pool.query('SELECT DISTINCT day FROM xp_ledger WHERE user_id = $1 AND source_type = ANY($2)', [userId, STREAK_TYPES]),
    pool.query('SELECT day, COALESCE(SUM(amount), 0)::int AS xp FROM xp_ledger WHERE user_id = $1 AND day >= $2 GROUP BY day', [userId, weekStart]),
    pool.query("SELECT duration_minutes, completed, created_at FROM deep_focus_sessions WHERE user_id = $1 AND created_at >= NOW() - INTERVAL '9 days'", [userId]).catch(() => ({ rows: [] as any[] })),
  ]);

  const totalXp = Number(totalRes.rows[0]?.total) || 0;
  const lvl = levelFromXp(totalXp, cfg.levelThresholds);
  const byType = new Map<string, { xp: number; n: number }>();
  for (const r of todayRes.rows) byType.set(r.source_type, { xp: Number(r.xp) || 0, n: Number(r.n) || 0 });
  const xpOf = (t: string) => byType.get(t)?.xp || 0;
  const todayBreakdown = {
    tasks: xpOf('task') + xpOf('subtask'),
    notes: xpOf('note'),
    checklists: xpOf('checklist'),
    focus: xpOf('focus'),
  };
  const todayXp = todayBreakdown.tasks + todayBreakdown.notes + todayBreakdown.checklists + todayBreakdown.focus;

  const freezesAllowed = cfg.freezes[tier] ?? cfg.freezes.free;
  const streakInfo = computeStreak(daysRes.rows.map((r: any) => String(r.day)), today, freezesAllowed);
  let longestStreak = Math.max(Number(profile.longest_streak) || 0, streakInfo.longestStreak);
  if (longestStreak > (Number(profile.longest_streak) || 0)) {
    await pool.query('UPDATE xp_profiles SET longest_streak = $2 WHERE user_id = $1', [userId, longestStreak]).catch(() => {});
  }

  const focusByDay = new Map<string, number>();
  let sessionsToday = 0;
  for (const s of focusRes.rows) {
    const ms = parseDbTime(s.created_at);
    if (!Number.isFinite(ms)) continue;
    const day = localDayKey(ms, tz);
    focusByDay.set(day, (focusByDay.get(day) || 0) + (Number(s.duration_minutes) || 0));
    if (day === today) sessionsToday++;
  }
  const xpByDay = new Map<string, number>(weekRes.rows.map((r: any) => [String(r.day), Number(r.xp) || 0]));
  const weekly = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDay(weekStart, i);
    return { date, xp: xpByDay.get(date) || 0, focusMinutes: focusByDay.get(date) || 0 };
  });

  const stored = sanitizeMascotConfig(safeJson(profile.mascot));
  return {
    totalXp,
    level: lvl.level,
    levelProgress: lvl.levelProgress,
    currentLevelXp: lvl.currentLevelXp,
    nextLevelXp: lvl.nextLevelXp,
    xpIntoLevel: lvl.xpIntoLevel,
    todayXp,
    todayBreakdown,
    caps: { notesChecklists: cfg.capNotesChecklists, focus: cfg.capFocus },
    streak: streakInfo.streak,
    longestStreak,
    freezesLeft: streakInfo.freezesLeft,
    freezesPerMonth: freezesAllowed,
    frozenDays: streakInfo.frozenDays,
    activeToday: streakInfo.activeToday,
    streakAtRisk: streakInfo.atRisk,
    focusMinutesToday: focusByDay.get(today) || 0,
    sessionsToday,
    tasksCompletedToday: byType.get('task')?.n || 0,
    weekly,
    today,
    tier,
    mascot: effectiveMascot(stored, tier, lvl.level),
    nudgeFrequency: normalizeNudge(profile.nudge_frequency),
    petEnabled: profile.pet_enabled !== false,
  };
}

function safeJson(raw: unknown): unknown {
  try { return JSON.parse(String(raw || '{}')); } catch { return {}; }
}

function normalizeNudge(raw: unknown): NudgeFrequency {
  return NUDGE_FREQUENCIES.includes(raw as NudgeFrequency) ? (raw as NudgeFrequency) : 'normal';
}

// ---------- History (trends on the mascot page) ----------

/** Daily XP for the last `days` days (oldest first) plus a per-source split of the period. */
export async function getXpHistory(userId: number, daysIn: unknown, tzOverride?: number | null) {
  await ensureXpTables();
  const days = Math.max(7, Math.min(365, Math.round(Number(daysIn) || 30)));
  const tz = await userTz(userId, tzOverride ?? null);
  const today = localDayKey(Date.now(), tz);
  const start = shiftDay(today, -(days - 1));
  const { rows } = await pool.query(
    'SELECT day, source_type, COALESCE(SUM(amount), 0)::int AS xp, COUNT(*)::int AS n FROM xp_ledger WHERE user_id = $1 AND day >= $2 GROUP BY day, source_type',
    [userId, start],
  );
  const byDay = new Map<string, number>();
  const bySource: Record<string, { xp: number; count: number }> = { tasks: { xp: 0, count: 0 }, notes: { xp: 0, count: 0 }, checklists: { xp: 0, count: 0 }, focus: { xp: 0, count: 0 } };
  const bucket = (t: string) => (t === 'task' || t === 'subtask' ? 'tasks' : t === 'note' ? 'notes' : t === 'checklist' ? 'checklists' : t === 'focus' ? 'focus' : null);
  for (const r of rows) {
    const xpv = Number(r.xp) || 0;
    byDay.set(String(r.day), (byDay.get(String(r.day)) || 0) + xpv);
    const b = bucket(String(r.source_type));
    if (b) { bySource[b].xp += xpv; bySource[b].count += Number(r.n) || 0; }
  }
  const daily = Array.from({ length: days }, (_, i) => {
    const date = shiftDay(start, i);
    return { date, xp: byDay.get(date) || 0 };
  });
  return { days, today, daily, bySource };
}

// ---------- Mascot ----------

export async function getMascotState(userId: number) {
  const [profile, tier, cfg, totalRes] = await Promise.all([
    getProfile(userId),
    // Always the current plan: what the wardrobe unlocks must match what Billing says.
    userMascotTier(userId, true),
    loadXpConfig(),
    ensureXpTables().then(() => pool.query('SELECT COALESCE(SUM(amount), 0)::int AS total FROM xp_ledger WHERE user_id = $1', [userId])),
  ]);
  const level = levelFromXp(Number(totalRes.rows[0]?.total) || 0, cfg.levelThresholds).level;
  const raw = safeJson(profile.mascot);
  const stored = raw && typeof raw === 'object' && Object.keys(raw as object).length ? sanitizeMascotConfig(raw) : { ...DEFAULT_MASCOT };
  return { stored, mascot: effectiveMascot(stored, tier, level), tier, level, nudgeFrequency: normalizeNudge(profile.nudge_frequency), petEnabled: profile.pet_enabled !== false };
}

export async function saveMascot(userId: number, body: unknown): Promise<{ ok: true; state: Awaited<ReturnType<typeof getMascotState>> } | { ok: false; status: number; error: string }> {
  const state = await getMascotState(userId);
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const update: Record<string, unknown> = {};
  const MASCOT_KEYS = ['species', 'hat', 'top', 'bottom', 'feet', 'accessory'] as const;
  if (b.mascot !== undefined || MASCOT_KEYS.some(k => b[k] !== undefined)) {
    const raw = (b.mascot && typeof b.mascot === 'object' ? b.mascot : b) as Record<string, unknown>;
    const src: Record<string, unknown> = {};
    for (const k of MASCOT_KEYS) if (raw[k] !== undefined) src[k] = raw[k];
    // Reject ids that don't exist (stored legacy ids are migrated by sanitizeMascotConfig instead).
    if (src.species !== undefined && src.species !== state.stored.species && !isMascotSpecies(src.species)) {
      return { ok: false, status: 400, error: 'Unknown pet character' };
    }
    for (const k of MASCOT_KEYS) {
      if (k === 'species' || src[k] === undefined || src[k] === null) continue;
      const item = typeof src[k] === 'string' ? wearableById(src[k] as string) : undefined;
      if (!item || item.slot !== k) return { ok: false, status: 400, error: 'Unknown wardrobe item' };
    }
    const next: MascotConfig = sanitizeMascotConfig({ ...state.stored, ...src });
    const eff = effectiveMascot(next, state.tier, state.level);
    // Only validate what changed: a choice that got locked when a plan ended may stay stored.
    const lockedChange = MASCOT_KEYS.some(k => next[k] !== state.stored[k] && eff[k] !== next[k]);
    if (lockedChange) {
      return { ok: false, status: 403, error: 'That choice is locked. Level up or upgrade your plan to unlock it.' };
    }
    update.mascot = JSON.stringify(next);
  }
  if (b.nudgeFrequency !== undefined) {
    if (!NUDGE_FREQUENCIES.includes(b.nudgeFrequency as NudgeFrequency)) return { ok: false, status: 400, error: 'Invalid nudge frequency' };
    update.nudge_frequency = b.nudgeFrequency;
  }
  if (b.petEnabled !== undefined) {
    if (typeof b.petEnabled !== 'boolean') return { ok: false, status: 400, error: 'petEnabled must be true or false' };
    update.pet_enabled = b.petEnabled;
  }
  const keys = Object.keys(update);
  if (keys.length) {
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
    await pool.query(`UPDATE xp_profiles SET ${sets}, updated_at = NOW() WHERE user_id = $1`, [userId, ...keys.map(k => update[k])]);
  }
  return { ok: true, state: await getMascotState(userId) };
}

// ---------- Nudges (mascot reminders delivered as notifications) ----------

export async function checkNudge(userId: number, tzOverride?: number | null): Promise<{ nudge: { kind: string; message: string } | null }> {
  const summary = await getXpSummary(userId, tzOverride);
  if (!summary.petEnabled) return { nudge: null };
  const freq = summary.nudgeFrequency;
  const limit = NUDGE_DAILY_LIMIT[freq];
  if (!limit) return { nudge: null };
  const tz = await userTz(userId);
  const hour = new Date(Date.now() - tz * 60000).getUTCHours();
  if (hour < 8 || hour >= 22) return { nudge: null };

  const profile = await getProfile(userId);
  const sameDay = profile.nudge_day === summary.today;
  const count = sameDay ? Number(profile.nudge_count) || 0 : 0;
  if (count >= limit) return { nudge: null };
  const sent: string[] = sameDay ? (safeJson(profile.nudge_keys) as string[]) || [] : [];
  const sentSet = new Set(Array.isArray(sent) ? sent : []);

  let pick: { kind: string; key: string; message: string } | null = null;
  if (summary.streakAtRisk && hour >= 18) {
    pick = { kind: 'streak', key: 'streak', message: `Your ${summary.streak}-day streak ends at midnight. One small task keeps it going.` };
  }
  if (!pick || sentSet.has(pick.key)) {
    pick = null;
    const items = await loadLatestSnapshotItems('task', userId);
    const open = (items || []).filter((t: any) => t && !t.archived && !(t.completed || t.status === 'completed') && String(t.dueDate || '').slice(0, 10) === summary.today);
    const next = open.find((t: any) => !sentSet.has('due:' + t.id));
    if (next) {
      const title = String(next.title || 'A task').slice(0, 60);
      pick = open.length === 1
        ? { kind: 'due', key: 'due:' + next.id, message: `"${title}" is due today. One task left. You've got this.` }
        : { kind: 'due', key: 'due:' + next.id, message: `"${title}" is due today. Ready to start it?` };
    }
  }
  if (!pick && summary.sessionsToday === 0 && hour >= 10 && hour < 17 && !sentSet.has('focus')) {
    pick = { kind: 'focus', key: 'focus', message: 'Time for a Deep Focus session? Even 25 minutes counts.' };
  }
  if (!pick) return { nudge: null };

  sentSet.add(pick.key);
  await pool.query(
    'UPDATE xp_profiles SET nudge_day = $2, nudge_count = $3, nudge_keys = $4 WHERE user_id = $1',
    [userId, summary.today, count + 1, JSON.stringify([...sentSet])],
  );
  await pool.query(
    'INSERT INTO user_notifications (user_id, type, title, message, data) VALUES ($1, $2, $3, $4, $5)',
    [userId, 'mascot', mascotName(summary.mascot), pick.message, JSON.stringify({ kind: pick.kind })],
  ).catch(err => console.error('mascot nudge notification failed', err));
  return { nudge: { kind: pick.kind, message: pick.message } };
}

/**
 * Admin-editable system settings (stored in the `system_settings` table).
 *
 * Server code reads them with getSetting / getSettingNumberOrZero / getSettingJson
 * from server/lib/settings.ts, e.g.
 *   await getSettingNumberOrZero(SETTINGS_KEYS.xpTask, SETTINGS_DEFAULTS[SETTINGS_KEYS.xpTask])
 * or simply `await getTypedSetting(SETTINGS_KEYS.xpTask)` which applies the default for you.
 *
 * The Admin Panel > Settings page uses the same keys and defaults, so values
 * written there are exactly what the referral / XP / pricing code reads.
 */
export const SETTINGS_KEYS = {
  // Referrals & credits
  referralFriendDiscountPct: 'referral.friendDiscountPct',
  referralCreditsPerReferral: 'referral.creditsPerReferral',
  referralCreatorCutPct: 'referral.creatorCutPct',
  referralCreatorEarningMonths: 'referral.creatorEarningMonths',
  referralMinPayoutUsd: 'referral.minPayoutUsd',
  // XP
  xpSubtask: 'xp.subtask',
  xpTask: 'xp.task',
  xpNoteFinished: 'xp.noteFinished',
  xpChecklist: 'xp.checklist',
  xpFocusPerMinute: 'xp.focusPerMinute',
  xpFocusBonus: 'xp.focusBonus',
  xpDailyCapNotesChecklists: 'xp.dailyCapNotesChecklists',
  xpDailyCapFocus: 'xp.dailyCapFocus',
  xpMinFocusMinutes: 'xp.minFocusMinutes',
  xpMinChecklistItems: 'xp.minChecklistItems',
  xpLevelThresholds: 'xp.levelThresholds',
  // Streaks
  streakFreezesFree: 'streak.freezes.free',
  streakFreezesPremium: 'streak.freezes.premium',
  streakFreezesPro: 'streak.freezes.pro',
} as const;

export type SettingsKey = (typeof SETTINGS_KEYS)[keyof typeof SETTINGS_KEYS];

/** Default level thresholds: total XP needed to reach level index+1 (level 1 = 0 XP). */
export const DEFAULT_LEVEL_THRESHOLDS: number[] = [0, 50, 150, 300, 500, 800, 1200, 1700, 2300, 3000, 4000, 5200, 6600, 8200, 10000];

export const SETTINGS_DEFAULTS: {
  [K in SettingsKey]: K extends 'xp.levelThresholds' ? number[] : number;
} = {
  'referral.friendDiscountPct': 10,
  'referral.creditsPerReferral': 10,
  'referral.creatorCutPct': 10,
  'referral.creatorEarningMonths': 12,
  'referral.minPayoutUsd': 50,
  'xp.subtask': 5,
  'xp.task': 10,
  'xp.noteFinished': 5,
  'xp.checklist': 10,
  'xp.focusPerMinute': 1,
  'xp.focusBonus': 10,
  'xp.dailyCapNotesChecklists': 100,
  'xp.dailyCapFocus': 240,
  'xp.minFocusMinutes': 5,
  'xp.minChecklistItems': 3,
  'xp.levelThresholds': DEFAULT_LEVEL_THRESHOLDS,
  'streak.freezes.free': 1,
  'streak.freezes.premium': 3,
  'streak.freezes.pro': 5,
};

/**
 * Per-plan limit overrides (Admin > Settings > Plans & limits). Key format:
 * `limits.<tier>.<name>`; an empty value means "use the built-in default"
 * (server/lib/tier.ts SERVER_PLAN_LIMITS), 0 means unlimited.
 * Read on the server with getPlanLimit(name, tier) from server/lib/settings.ts.
 */
export const PLAN_LIMIT_NAMES = ['activeTasks', 'activeNotes', 'projects', 'tags', 'taskTemplates', 'aiDailyMessages'] as const;
export type PlanLimitName = (typeof PLAN_LIMIT_NAMES)[number];
export const planLimitKey = (tier: 'free' | 'premium' | 'pro', name: PlanLimitName) => `limits.${tier}.${name}`;

/** Converts a stored string back into the setting's typed value, falling back to the default. */
export function parseSettingValue<K extends SettingsKey>(key: K, raw: string | null | undefined): (typeof SETTINGS_DEFAULTS)[K] {
  const def = SETTINGS_DEFAULTS[key];
  if (raw == null || raw === '') return def;
  if (Array.isArray(def)) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.every((n) => typeof n === 'number' && Number.isFinite(n))) {
        return parsed as (typeof SETTINGS_DEFAULTS)[K];
      }
    } catch { /* fall through */ }
    return def;
  }
  const n = Number(raw);
  return (Number.isFinite(n) && n >= 0 ? n : def) as (typeof SETTINGS_DEFAULTS)[K];
}

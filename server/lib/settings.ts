import { db } from '../db.js';
import { systemSettings } from '../../shared/schema.js';
import { eq } from 'drizzle-orm';
import { SETTINGS_DEFAULTS, parseSettingValue, planLimitKey, type SettingsKey, type PlanLimitName } from '../../shared/settingsKeys.js';

// Cached reads of system_settings so hot paths (auth, payments, boards) don't
// hit the DB on every request. Admins bump the cache via invalidateSettingCache
// whenever they PATCH a setting.
const cache = new Map<string, { value: string; ts: number }>();
const TTL = 30_000;

export async function getSetting(key: string, def = ''): Promise<string> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < TTL) return hit.value;
  try {
    const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, key)).limit(1);
    const value = row?.value ?? def;
    cache.set(key, { value, ts: Date.now() });
    return value;
  } catch {
    return def;
  }
}

export async function getSettingNumber(key: string, def: number): Promise<number> {
  const raw = await getSetting(key);
  if (raw === '') return def;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : def;
}

export async function getSettingBoolean(key: string, def = false): Promise<boolean> {
  const raw = await getSetting(key);
  if (raw === '') return def;
  return raw === 'true';
}

/** Like getSettingNumber but 0 is a valid stored value (e.g. "0 XP" or "no freezes"). */
export async function getSettingNumberOrZero(key: string, def: number): Promise<number> {
  const raw = await getSetting(key);
  if (raw === '') return def;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : def;
}

/** Reads a JSON-encoded setting (e.g. xp.levelThresholds), returning def on missing/invalid JSON. */
export async function getSettingJson<T>(key: string, def: T): Promise<T> {
  const raw = await getSetting(key);
  if (raw === '') return def;
  try { return JSON.parse(raw) as T; } catch { return def; }
}

/** Typed read of a key from shared/settingsKeys.ts with its default applied. */
export async function getTypedSetting<K extends SettingsKey>(key: K): Promise<(typeof SETTINGS_DEFAULTS)[K]> {
  return parseSettingValue(key, await getSetting(key));
}

/**
 * Admin override for a plan limit (Admin > Settings > Plans & limits).
 * Returns `fallback` when nothing is stored; a stored 0 means unlimited (Infinity).
 */
export async function getPlanLimit(name: PlanLimitName, tier: 'free' | 'premium' | 'pro', fallback: number): Promise<number> {
  const raw = await getSetting(planLimitKey(tier, name));
  if (raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n === 0 ? Infinity : n;
}

export function invalidateSettingCache(): void {
  cache.clear();
}

/**
 * Express middleware that answers 403 when an admin has switched a whole
 * feature off (Admin > Settings > Feature toggles). Flags default to ON.
 */
export function requireFeatureEnabled(flagKey: string, label: string) {
  return async (_req: any, res: any, next: () => void) => {
    try {
      if (!(await getSettingBoolean(flagKey, true))) {
        res.status(403).json({ error: `${label} is currently disabled by the administrator.`, code: 'FEATURE_DISABLED', feature: flagKey });
        return;
      }
    } catch {
      // Never block traffic because the settings table is unreachable.
    }
    next();
  };
}

/** Validates a password against the admin password policy. Returns an error message or null. */
export async function validatePasswordPolicy(password: string): Promise<string | null> {
  const [minLength, needUpper, needNumber, needSymbol] = await Promise.all([
    getSettingNumber('min_password_length', 8),
    getSettingBoolean('password_require_uppercase', false),
    getSettingBoolean('password_require_number', false),
    getSettingBoolean('password_require_symbol', false),
  ]);
  if (password.length < minLength) return `Password must be at least ${minLength} characters`;
  if (needUpper && !/[A-Z]/.test(password)) return 'Password must contain at least one uppercase letter';
  if (needNumber && !/\d/.test(password)) return 'Password must contain at least one number';
  if (needSymbol && !/[^A-Za-z0-9]/.test(password)) return 'Password must contain at least one symbol';
  return null;
}

/** Returns an error when the admin restricted sign-ups to specific email domains. */
export async function checkSignupEmailDomain(email: string): Promise<string | null> {
  const raw = (await getSetting('signup_allowed_domains', '')).trim();
  if (!raw) return null;
  const allowed = raw.split(/[\s,]+/).map(d => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  if (allowed.length === 0) return null;
  const domain = email.split('@')[1]?.toLowerCase() || '';
  return allowed.includes(domain) ? null : 'Sign-ups are restricted to approved email domains.';
}

const ALLOWED_DEFAULT_THEMES = new Set(['system', 'light', 'dark']);
const ALLOWED_DEFAULT_ACCENTS = new Set(['#000000', '#2563eb', '#7c3aed', '#059669', '#d97706', '#dc2626', '#db2777']);

/** Appearance defaults applied to brand-new accounts (Admin > Settings > Appearance defaults). */
export async function getNewUserAppearanceDefaults(): Promise<{ theme?: string; accentColor?: string }> {
  const [theme, accent] = await Promise.all([
    getSetting('default_theme', ''),
    getSetting('default_accent_color', ''),
  ]);
  const out: { theme?: string; accentColor?: string } = {};
  if (ALLOWED_DEFAULT_THEMES.has(theme)) out.theme = theme;
  if (ALLOWED_DEFAULT_ACCENTS.has(accent.toLowerCase())) out.accentColor = accent;
  return out;
}

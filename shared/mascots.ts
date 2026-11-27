// Mascot catalogue shared by the server (validation) and the client (pickers).
// Pure data + rules: no imports, so both tsconfigs can include it.

export type MascotTier = 'free' | 'premium' | 'pro';
export type MascotSpecies = 'fox' | 'owl' | 'cat' | 'bunny' | 'panda';
export type MascotLook = 'none' | 'scarf' | 'cap' | 'glasses' | 'flower' | 'headphones' | 'bowtie' | 'crown';
export type MascotMood = 'happy' | 'calm' | 'cheer' | 'sleepy' | 'focus';

export interface MascotCatalogItem<T extends string> {
  id: T;
  label: string;
  /** Level that unlocks it (for plans that unlock by levelling). */
  level: number;
  /** Lowest plan that can ever use it. Pro unlocks everything regardless of level. */
  tier: MascotTier;
}

export const MASCOT_SPECIES: MascotCatalogItem<MascotSpecies>[] = [
  { id: 'fox', label: 'Fox', level: 1, tier: 'free' },
  { id: 'owl', label: 'Owl', level: 3, tier: 'premium' },
  { id: 'cat', label: 'Cat', level: 5, tier: 'premium' },
  { id: 'bunny', label: 'Bunny', level: 7, tier: 'premium' },
  { id: 'panda', label: 'Panda', level: 10, tier: 'premium' },
];

export const MASCOT_LOOKS: MascotCatalogItem<MascotLook>[] = [
  { id: 'none', label: 'No accessory', level: 1, tier: 'free' },
  { id: 'scarf', label: 'Scarf', level: 2, tier: 'free' },
  { id: 'cap', label: 'Cap', level: 4, tier: 'free' },
  { id: 'glasses', label: 'Glasses', level: 6, tier: 'free' },
  { id: 'flower', label: 'Flower', level: 8, tier: 'premium' },
  { id: 'headphones', label: 'Headphones', level: 9, tier: 'premium' },
  { id: 'bowtie', label: 'Bow tie', level: 11, tier: 'premium' },
  { id: 'crown', label: 'Crown', level: 15, tier: 'premium' },
];

export const MASCOT_MOODS: MascotCatalogItem<MascotMood>[] = [
  { id: 'happy', label: 'Happy', level: 1, tier: 'free' },
  { id: 'calm', label: 'Calm', level: 1, tier: 'free' },
  { id: 'cheer', label: 'Cheerful', level: 5, tier: 'free' },
  { id: 'focus', label: 'Focused', level: 12, tier: 'premium' },
  { id: 'sleepy', label: 'Sleepy', level: 14, tier: 'premium' },
];

export const MASCOT_COLORS = ['#f97316', '#ef4444', '#f59e0b', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899', '#64748b', '#78350f'];

export interface MascotConfig {
  name: string;
  species: MascotSpecies;
  color: string;
  look: MascotLook;
  mood: MascotMood;
}

export const DEFAULT_MASCOT: MascotConfig = {
  name: 'Planora',
  species: 'fox',
  color: '#f97316',
  look: 'none',
  mood: 'happy',
};

const TIER_RANK: Record<MascotTier, number> = { free: 0, premium: 1, pro: 2 };

export function normalizeMascotTier(tier: unknown, active = true): MascotTier {
  if (!active) return 'free';
  const t = String(tier || '').toLowerCase();
  if (t === 'pro' || t === 'max' || t === 'enterprise' || t === 'family') return 'pro';
  if (t === 'premium' || t === 'plus') return 'premium';
  return 'free';
}

/** Can a user on `tier` at `level` use this catalogue item? */
export function isMascotItemUnlocked(item: MascotCatalogItem<string>, tier: MascotTier, level: number): boolean {
  if (tier === 'pro') return true;
  if (item.level <= 1 && item.tier === 'free') return true; // the original mascot and basics are always kept
  if (TIER_RANK[tier] < TIER_RANK[item.tier]) return false;
  return level >= item.level;
}

/** Describes why an item is locked, for UI badges. */
export function mascotLockReason(item: MascotCatalogItem<string>, tier: MascotTier, level: number): string | null {
  if (isMascotItemUnlocked(item, tier, level)) return null;
  if (TIER_RANK[tier] < TIER_RANK[item.tier]) return item.tier === 'premium' ? `Premium · level ${item.level}` : 'Pro';
  return `Level ${item.level}`;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Sanitises an arbitrary payload into a valid config (no plan checks). */
export function sanitizeMascotConfig(raw: unknown): MascotConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.replace(/[\x00-\x1f]/g, '').trim().slice(0, 24) : '';
  const species = MASCOT_SPECIES.some(s => s.id === r.species) ? (r.species as MascotSpecies) : DEFAULT_MASCOT.species;
  const look = MASCOT_LOOKS.some(s => s.id === r.look) ? (r.look as MascotLook) : DEFAULT_MASCOT.look;
  const mood = MASCOT_MOODS.some(s => s.id === r.mood) ? (r.mood as MascotMood) : DEFAULT_MASCOT.mood;
  const color = typeof r.color === 'string' && HEX.test(r.color) ? r.color.toLowerCase() : DEFAULT_MASCOT.color;
  return { name: name || DEFAULT_MASCOT.name, species, color, look, mood };
}

/**
 * What the user actually sees: locked choices (e.g. after a paid plan ended)
 * fall back to the original fox / no accessory, while the stored choice is
 * kept so it returns when the plan is renewed.
 */
export function effectiveMascot(stored: MascotConfig, tier: MascotTier, level: number): MascotConfig {
  const sp = MASCOT_SPECIES.find(i => i.id === stored.species);
  const lk = MASCOT_LOOKS.find(i => i.id === stored.look);
  const md = MASCOT_MOODS.find(i => i.id === stored.mood);
  return {
    ...stored,
    species: sp && isMascotItemUnlocked(sp, tier, level) ? stored.species : DEFAULT_MASCOT.species,
    look: lk && isMascotItemUnlocked(lk, tier, level) ? stored.look : DEFAULT_MASCOT.look,
    mood: md && isMascotItemUnlocked(md, tier, level) ? stored.mood : DEFAULT_MASCOT.mood,
  };
}

/** Items newly unlocked when reaching `level` (for the level-up popup). */
export function unlocksAtLevel(level: number, tier: MascotTier): string[] {
  const out: string[] = [];
  const groups: Array<[string, MascotCatalogItem<string>[]]> = [['mascot', MASCOT_SPECIES], ['look', MASCOT_LOOKS], ['mood', MASCOT_MOODS]];
  for (const [kind, list] of groups) {
    for (const item of list) {
      if (item.level === level && item.level > 1) {
        const usable = tier === 'pro' || TIER_RANK[tier] >= TIER_RANK[item.tier];
        out.push(`${item.label} ${kind}${usable ? '' : ' (' + (item.tier === 'premium' ? 'Premium' : 'Pro') + ')'}`);
      }
    }
  }
  return out;
}

export type NudgeFrequency = 'off' | 'low' | 'normal' | 'high';
export const NUDGE_FREQUENCIES: NudgeFrequency[] = ['off', 'low', 'normal', 'high'];
export const NUDGE_DAILY_LIMIT: Record<NudgeFrequency, number> = { off: 0, low: 1, normal: 3, high: 6 };

// Mascot catalogue shared by the server (validation) and the client (pickers).
// Pure data + rules: no imports, so both tsconfigs can include it.
//
// The mascot is a fixed animal character that grows with your level (it gets
// bigger and gains details at each evolution stage). What you customise is its
// wardrobe (hats, tops, bottoms, shoes, accessories); every wearable unlocks at
// an XP level. Plans decide which animals you can pick: Free keeps the red
// panda, Premium unlocks its animals as you level up, Pro unlocks every animal.
// When a paid plan ends you keep the red panda and the rest lock again.

export type MascotTier = 'free' | 'premium' | 'pro';
export type MascotSpecies =
  | 'red-panda'
  | 'otter' | 'owl' | 'axolotl' | 'corgi' | 'cat'
  | 'capybara' | 'octopus' | 'beaver' | 'fox' | 'dragon';
export type MascotMood = 'happy' | 'calm' | 'cheer' | 'sleepy' | 'focus';
export type WearableSlot = 'hat' | 'top' | 'bottom' | 'feet' | 'accessory';

export interface MascotCatalogItem<T extends string> {
  id: T;
  label: string;
  /** Level that unlocks it. */
  level: number;
  /** Lowest plan that can ever use it. */
  tier: MascotTier;
}

export interface MascotSpeciesItem extends MascotCatalogItem<MascotSpecies> {
  /** Fixed character name (not customisable). */
  name: string;
  /** Animal name, e.g. "Red Panda". */
  animal: string;
  blurb: string;
  /** Main fur/skin colour (UI accents and the no-WebGL fallback). */
  color: string;
  accent: string;
}

export interface WearableItem extends MascotCatalogItem<string> {
  slot: WearableSlot;
  /** Main colour used to draw it. */
  color: string;
  /** Optional second colour (trim, stripes, laces...). */
  accent?: string;
}

export const MASCOT_SPECIES: MascotSpeciesItem[] = [
  // Free
  { id: 'red-panda', name: 'Maple', animal: 'Red Panda', label: 'Maple the Red Panda', blurb: 'Cosy, curious and always up for a plan.', level: 1, tier: 'free', color: '#c8552b', accent: '#fff4e6' },
  // Premium: unlock by levelling up
  { id: 'otter', name: 'Pebble', animal: 'Otter', label: 'Pebble the Otter', blurb: 'Holds on to every task, paw in paw.', level: 3, tier: 'premium', color: '#8a5a3b', accent: '#ecd5b0' },
  { id: 'owl', name: 'Hoot', animal: 'Owl', label: 'Hoot the Owl', blurb: 'Wise about deadlines, up late for the big ones.', level: 6, tier: 'premium', color: '#8b6340', accent: '#f1e2c4' },
  { id: 'axolotl', name: 'Lotl', animal: 'Axolotl', label: 'Lotl the Axolotl', blurb: 'Smiles through every to-do list.', level: 9, tier: 'premium', color: '#f7a8c8', accent: '#e8487c' },
  { id: 'corgi', name: 'Biscuit', animal: 'Corgi', label: 'Biscuit the Corgi', blurb: 'Short legs, big goals.', level: 12, tier: 'premium', color: '#e3893d', accent: '#fff8ee' },
  { id: 'cat', name: 'Miso', animal: 'Cat', label: 'Miso the Cat', blurb: 'Naps between focus sessions. Earned them.', level: 15, tier: 'premium', color: '#a3a7b3', accent: '#f4a3b5' },
  // Pro: every animal from day one
  { id: 'capybara', name: 'Yuzu', animal: 'Capybara', label: 'Yuzu the Capybara', blurb: 'Calm under any workload.', level: 1, tier: 'pro', color: '#a8743f', accent: '#5c3b1e' },
  { id: 'octopus', name: 'Inky', animal: 'Octopus', label: 'Inky the Octopus', blurb: 'Eight arms, zero dropped tasks.', level: 1, tier: 'pro', color: '#9b6cf0', accent: '#c9b2ff' },
  { id: 'beaver', name: 'Timber', animal: 'Beaver', label: 'Timber the Beaver', blurb: 'Builds big things one log at a time.', level: 1, tier: 'pro', color: '#7d4f2e', accent: '#d9b48a' },
  { id: 'fox', name: 'Ember', animal: 'Fox', label: 'Ember the Fox', blurb: 'Quick, clever and always on time.', level: 1, tier: 'pro', color: '#ec7a2e', accent: '#fffaf2' },
  { id: 'dragon', name: 'Ziggy', animal: 'Dragon', label: 'Ziggy the Dragon', blurb: 'Guards your goals and breathes fire at deadlines.', level: 1, tier: 'pro', color: '#3fae6a', accent: '#f5d77a' },
];

export const MASCOT_SPECIES_IDS: MascotSpecies[] = MASCOT_SPECIES.map(s => s.id);

export function isMascotSpecies(id: unknown): id is MascotSpecies {
  return typeof id === 'string' && MASCOT_SPECIES.some(s => s.id === id);
}

// Older saves: the planner characters (book, notebook, ...) and earlier
// animal ids/spellings. Anything without an exact match becomes the red panda.
const LEGACY_SPECIES: Record<string, MascotSpecies> = {
  redpanda: 'red-panda', red_panda: 'red-panda', 'red panda': 'red-panda', panda: 'red-panda',
  kitten: 'cat', kitty: 'cat', dog: 'corgi', puppy: 'corgi', capy: 'capybara',
};

/** Maps any saved species id onto the current roster (unknown ids fall back to the red panda). */
export function migrateSpeciesId(id: unknown): MascotSpecies {
  if (isMascotSpecies(id)) return id;
  const k = typeof id === 'string' ? id.trim().toLowerCase() : '';
  if (isMascotSpecies(k)) return k;
  return LEGACY_SPECIES[k] || 'red-panda';
}

export const WEARABLE_SLOTS: Array<{ id: WearableSlot; label: string }> = [
  { id: 'hat', label: 'Hats' },
  { id: 'top', label: 'Tops' },
  { id: 'bottom', label: 'Bottoms' },
  { id: 'feet', label: 'Shoes' },
  { id: 'accessory', label: 'Accessories' },
];

export const WEARABLES: WearableItem[] = [
  // Hats
  { id: 'beanie', slot: 'hat', label: 'Cosy beanie', level: 2, tier: 'free', color: '#ef4444', accent: '#fecaca' },
  { id: 'cap', slot: 'hat', label: 'Baseball cap', level: 4, tier: 'free', color: '#2563eb', accent: '#1e3a8a' },
  { id: 'gradcap', slot: 'hat', label: 'Graduation cap', level: 7, tier: 'free', color: '#1f2937', accent: '#facc15' },
  { id: 'tophat', slot: 'hat', label: 'Top hat', level: 10, tier: 'free', color: '#111827', accent: '#b91c1c' },
  { id: 'wizard', slot: 'hat', label: 'Wizard hat', level: 13, tier: 'premium', color: '#4c1d95', accent: '#facc15' },
  { id: 'crown', slot: 'hat', label: 'Golden crown', level: 16, tier: 'premium', color: '#facc15', accent: '#dc2626' },
  // Tops
  { id: 'tee', slot: 'top', label: 'Plain tee', level: 1, tier: 'free', color: '#f8fafc', accent: '#cbd5e1' },
  { id: 'hoodie', slot: 'top', label: 'Hoodie', level: 3, tier: 'free', color: '#64748b', accent: '#334155' },
  { id: 'stripes', slot: 'top', label: 'Striped shirt', level: 5, tier: 'free', color: '#ffffff', accent: '#1d4ed8' },
  { id: 'sweater', slot: 'top', label: 'Knit sweater', level: 8, tier: 'free', color: '#16a34a', accent: '#bbf7d0' },
  { id: 'blazer', slot: 'top', label: 'Blazer', level: 11, tier: 'free', color: '#1e293b', accent: '#f8fafc' },
  { id: 'cape', slot: 'top', label: 'Hero cape', level: 14, tier: 'premium', color: '#dc2626', accent: '#facc15' },
  { id: 'tux', slot: 'top', label: 'Tuxedo', level: 18, tier: 'premium', color: '#0f172a', accent: '#ffffff' },
  // Bottoms
  { id: 'shorts', slot: 'bottom', label: 'Shorts', level: 2, tier: 'free', color: '#0ea5e9', accent: '#0369a1' },
  { id: 'jeans', slot: 'bottom', label: 'Jeans', level: 5, tier: 'free', color: '#1d4ed8', accent: '#93c5fd' },
  { id: 'skirt', slot: 'bottom', label: 'Pleated skirt', level: 8, tier: 'free', color: '#db2777', accent: '#9d174d' },
  { id: 'cargo', slot: 'bottom', label: 'Cargo pants', level: 11, tier: 'free', color: '#65a30d', accent: '#3f6212' },
  { id: 'suitpants', slot: 'bottom', label: 'Suit trousers', level: 15, tier: 'premium', color: '#111827', accent: '#374151' },
  // Shoes
  { id: 'sneakers', slot: 'feet', label: 'Sneakers', level: 3, tier: 'free', color: '#f8fafc', accent: '#ef4444' },
  { id: 'boots', slot: 'feet', label: 'Hiking boots', level: 6, tier: 'free', color: '#92400e', accent: '#451a03' },
  { id: 'slippers', slot: 'feet', label: 'Bunny slippers', level: 9, tier: 'free', color: '#fbcfe8', accent: '#ffffff' },
  { id: 'rockets', slot: 'feet', label: 'Rocket boots', level: 17, tier: 'premium', color: '#94a3b8', accent: '#f97316' },
  // Accessories
  { id: 'glasses', slot: 'accessory', label: 'Reading glasses', level: 2, tier: 'free', color: '#1f2937' },
  { id: 'bowtie', slot: 'accessory', label: 'Bow tie', level: 4, tier: 'free', color: '#7c3aed', accent: '#5b21b6' },
  { id: 'headphones', slot: 'accessory', label: 'Headphones', level: 7, tier: 'free', color: '#334155', accent: '#14b8a6' },
  { id: 'scarf', slot: 'accessory', label: 'Winter scarf', level: 9, tier: 'free', color: '#dc2626', accent: '#fef2f2' },
  { id: 'backpack', slot: 'accessory', label: 'Backpack', level: 12, tier: 'free', color: '#f59e0b', accent: '#b45309' },
  { id: 'medal', slot: 'accessory', label: 'Gold medal', level: 15, tier: 'premium', color: '#facc15', accent: '#2563eb' },
  { id: 'aura', slot: 'accessory', label: 'Sparkle aura', level: 20, tier: 'premium', color: '#a78bfa', accent: '#fde68a' },
];

/** Evolution stages: the character grows and gains details as you level. */
export interface MascotStage { stage: 1 | 2 | 3 | 4; label: string; fromLevel: number; scale: number }
export const MASCOT_STAGES: MascotStage[] = [
  { stage: 1, label: 'Cub', fromLevel: 1, scale: 0.8 },
  { stage: 2, label: 'Explorer', fromLevel: 5, scale: 0.9 },
  { stage: 3, label: 'Planner', fromLevel: 10, scale: 1 },
  { stage: 4, label: 'Legend', fromLevel: 15, scale: 1.12 },
];

export function mascotStage(level: number): MascotStage {
  let out = MASCOT_STAGES[0];
  for (const s of MASCOT_STAGES) if (level >= s.fromLevel) out = s;
  return out;
}

export function nextMascotStage(level: number): MascotStage | null {
  return MASCOT_STAGES.find(s => s.fromLevel > level) || null;
}

export interface MascotConfig {
  species: MascotSpecies;
  hat: string | null;
  top: string | null;
  bottom: string | null;
  feet: string | null;
  accessory: string | null;
}

export const DEFAULT_MASCOT: MascotConfig = {
  species: 'red-panda',
  hat: null,
  top: null,
  bottom: null,
  feet: null,
  accessory: null,
};

const TIER_RANK: Record<MascotTier, number> = { free: 0, premium: 1, pro: 2 };
const TIER_LABEL: Record<MascotTier, string> = { free: 'Free', premium: 'Premium', pro: 'Pro' };

export function normalizeMascotTier(tier: unknown, active = true): MascotTier {
  if (!active) return 'free';
  const t = String(tier || '').toLowerCase();
  if (t === 'pro' || t === 'max' || t === 'enterprise' || t === 'family') return 'pro';
  if (t === 'premium' || t === 'plus') return 'premium';
  return 'free';
}

export function speciesInfo(id: string | null | undefined): MascotSpeciesItem {
  return MASCOT_SPECIES.find(s => s.id === id) || MASCOT_SPECIES[0];
}

/** Fixed display name of the character (e.g. "Maple"). */
export function mascotName(config: Partial<MascotConfig> | null | undefined): string {
  return speciesInfo(config?.species).name;
}

export function wearableById(id: string | null | undefined): WearableItem | undefined {
  return id ? WEARABLES.find(w => w.id === id) : undefined;
}

/**
 * Characters: Pro unlocks every character; otherwise the plan must reach the
 * character's tier and the user its level. The red panda is always kept.
 * Wearables: unlocked by level for everyone (some need Premium or higher).
 */
export function isMascotItemUnlocked(item: MascotCatalogItem<string>, tier: MascotTier, level: number): boolean {
  const isWearable = (item as WearableItem).slot !== undefined;
  if (!isWearable) {
    if (tier === 'pro') return true;
    if (item.level <= 1 && item.tier === 'free') return true;
  }
  if (TIER_RANK[tier] < TIER_RANK[item.tier]) return false;
  return level >= item.level;
}

/** Describes why an item is locked, for UI badges. */
export function mascotLockReason(item: MascotCatalogItem<string>, tier: MascotTier, level: number): string | null {
  if (isMascotItemUnlocked(item, tier, level)) return null;
  if (TIER_RANK[tier] < TIER_RANK[item.tier]) {
    return item.tier === 'pro' ? 'Pro' : TIER_LABEL[item.tier] + ' · level ' + item.level;
  }
  return 'Level ' + item.level;
}

const SLOTS: WearableSlot[] = ['hat', 'top', 'bottom', 'feet', 'accessory'];

// Older saves used { look: 'cap' | 'crown' | ... } for the outfit.
const LEGACY_LOOK: Record<string, [WearableSlot, string]> = {
  cap: ['hat', 'cap'], crown: ['hat', 'crown'], glasses: ['accessory', 'glasses'],
  headphones: ['accessory', 'headphones'], bowtie: ['accessory', 'bowtie'], scarf: ['accessory', 'scarf'],
};

/** Sanitises an arbitrary payload into a valid config (no plan checks). */
export function sanitizeMascotConfig(raw: unknown): MascotConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const species = migrateSpeciesId(r.species);
  const out: MascotConfig = { ...DEFAULT_MASCOT, species };
  for (const slot of SLOTS) {
    const v = r[slot];
    const item = typeof v === 'string' ? wearableById(v) : undefined;
    out[slot] = item && item.slot === slot ? item.id : null;
  }
  const legacy = typeof r.look === 'string' ? LEGACY_LOOK[r.look] : undefined;
  if (legacy && r[legacy[0]] === undefined) out[legacy[0]] = legacy[1];
  return out;
}

/**
 * What the user actually sees: locked choices (e.g. after a paid plan ended)
 * fall back to the red panda / nothing worn, while the stored choice is
 * kept so it returns when the plan is renewed.
 */
export function effectiveMascot(stored: MascotConfig, tier: MascotTier, level: number): MascotConfig {
  const sp = MASCOT_SPECIES.find(i => i.id === stored.species);
  const out: MascotConfig = { ...stored, species: sp && isMascotItemUnlocked(sp, tier, level) ? stored.species : DEFAULT_MASCOT.species };
  for (const slot of SLOTS) {
    const item = wearableById(stored[slot]);
    out[slot] = item && isMascotItemUnlocked(item, tier, level) ? item.id : null;
  }
  return out;
}

/** Items newly unlocked when reaching `level` (for the level-up popup). */
export function unlocksAtLevel(level: number, tier: MascotTier): string[] {
  const out: string[] = [];
  const groups: Array<[string, MascotCatalogItem<string>[]]> = [['character', MASCOT_SPECIES], ['wardrobe', WEARABLES]];
  for (const [kind, list] of groups) {
    for (const item of list) {
      if (item.level === level && item.level > 1) {
        const usable = TIER_RANK[tier] >= TIER_RANK[item.tier] || (kind === 'character' && tier === 'pro');
        out.push(item.label + (kind === 'character' ? ' (character)' : '') + (usable ? '' : ' (' + TIER_LABEL[item.tier] + ')'));
      }
    }
  }
  const stage = MASCOT_STAGES.find(s => s.fromLevel === level && level > 1);
  if (stage) out.unshift('Your mascot evolved: ' + stage.label);
  return out;
}

export type NudgeFrequency = 'off' | 'low' | 'normal' | 'high';
export const NUDGE_FREQUENCIES: NudgeFrequency[] = ['off', 'low', 'normal', 'high'];
export const NUDGE_DAILY_LIMIT: Record<NudgeFrequency, number> = { off: 0, low: 1, normal: 3, high: 6 };

// Pure referral / creator-program rules. No DB access so they can be unit
// tested directly (see referralRules.test.ts). server/lib/referrals.ts wires
// these into the database.

export const DAY_MS = 24 * 60 * 60 * 1000;

export const REFERRAL_DEFAULTS = {
  friendDiscountPct: 10,
  creditsPerReferral: 10,
  creatorCutPct: 10,
  creatorEarningMonths: 12,
  minPayoutUsd: 50,
  holdDays: 30,
} as const;

export const REFERRAL_SETTING_KEYS = {
  friendDiscountPct: 'referral.friendDiscountPct',
  creditsPerReferral: 'referral.creditsPerReferral',
  creatorCutPct: 'referral.creatorCutPct',
  creatorEarningMonths: 'referral.creatorEarningMonths',
  minPayoutUsd: 'referral.minPayoutUsd',
  holdDays: 'referral.holdDays',
  leaderboardEnabled: 'referral.leaderboardEnabled',
  termsText: 'referral.termsText',
  programEnabled: 'referral.enabled',
} as const;

export const DEFAULT_REWARDS = [
  { name: '7 days Premium', tier: 'premium', days: 7, cost: 20 },
  { name: '1 month Premium', tier: 'premium', days: 30, cost: 50 },
  { name: '1 month Pro', tier: 'pro', days: 30, cost: 100 },
] as const;

// Words a custom code may not contain. Rude words plus anything that could be
// mistaken for an official / staff account.
const OFFICIAL_WORDS = [
  'admin', 'administrator', 'support', 'official', 'planora', 'myplanner', 'staff', 'team',
  'moderator', 'mod', 'help', 'helpdesk', 'security', 'billing', 'system', 'root', 'owner',
  'founder', 'ceo', 'employee', 'verified', 'service', 'noreply', 'payment', 'refund',
];
const RUDE_WORDS = [
  'fuck', 'fuk', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'asshole', 'bastard',
  'slut', 'whore', 'nigger', 'nigga', 'fag', 'faggot', 'retard', 'rape', 'porn', 'sex',
  'nazi', 'hitler', 'penis', 'vagina', 'boob', 'tits', 'wank', 'twat', 'piss', 'damn',
];

/** Undo common digit-for-letter swaps so "ADM1N" or "SH1T" are still caught. */
function deLeet(s: string): string {
  return s
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b');
}

export function normalizeCode(raw: unknown): string {
  return String(raw ?? '').trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Checks the shape and wording of a custom code. Returns an error message or
 * null when the code is acceptable. Uniqueness is checked against the DB.
 */
export function validateCustomCodeFormat(raw: unknown): string | null {
  const code = normalizeCode(raw);
  if (!code) return 'Enter a code.';
  if (!/^[A-Z0-9]+$/.test(code)) return 'Use letters and numbers only.';
  if (code.length < 4) return 'Codes must be at least 4 characters.';
  if (code.length > 16) return 'Codes can be at most 16 characters.';
  const lower = code.toLowerCase();
  const variants = [lower, deLeet(lower)];
  for (const v of variants) {
    if (RUDE_WORDS.some(w => v.includes(w))) return 'That code is not allowed.';
    if (OFFICIAL_WORDS.some(w => (w.length <= 3 ? v === w : v.includes(w)))) {
      return 'That code looks official and is not allowed.';
    }
  }
  return null;
}

const RANDOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Random code like "K7QX9M2P" (no 0/O/1/I to avoid confusion). */
export function generateRandomCode(length = 8, rand: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < length; i++) out += RANDOM_ALPHABET[Math.floor(rand() * RANDOM_ALPHABET.length)];
  return out;
}

export function roundUsd(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Price after the friend discount (first paid month only). */
export function applyFriendDiscount(priceUsd: number, pct: number): { discountUsd: number; finalUsd: number } {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  const discountUsd = roundUsd((Number(priceUsd) || 0) * p / 100);
  return { discountUsd, finalUsd: roundUsd((Number(priceUsd) || 0) - discountUsd) };
}

/** Creator earning for one actual payment (after discount). */
export function computeCreatorEarning(amountPaidUsd: number, cutPct: number): number {
  if (!(amountPaidUsd > 0) || !(cutPct > 0)) return 0;
  return roundUsd(amountPaidUsd * cutPct / 100);
}

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  // Clamp month overflow (Jan 31 + 1 month -> Feb 28/29).
  if (d.getUTCDate() < day) d.setUTCDate(0);
  return d;
}

/** True while a payment still earns the creator a cut. */
export function isWithinEarningWindow(firstPaymentAt: Date | string | null | undefined, months: number, paymentAt: Date = new Date()): boolean {
  if (!firstPaymentAt) return true; // this IS the first payment
  const start = new Date(firstPaymentAt);
  if (Number.isNaN(start.getTime())) return false;
  return paymentAt.getTime() < addMonths(start, Math.max(0, months)).getTime();
}

export function earningAvailableAt(paidAt: Date, holdDays: number): Date {
  return new Date(paidAt.getTime() + Math.max(0, holdDays) * DAY_MS);
}

export type EarningStatus = 'held' | 'payable' | 'paid' | 'reversed';

export function resolveEarningStatus(status: EarningStatus, availableAt: Date | string, now: Date = new Date()): EarningStatus {
  if (status !== 'held') return status;
  return new Date(availableAt).getTime() <= now.getTime() ? 'payable' : 'held';
}

export function isPayoutEligible(payableUsd: number, minPayoutUsd: number): boolean {
  return roundUsd(payableUsd) > 0 && roundUsd(payableUsd) >= roundUsd(minPayoutUsd);
}

export function canAffordReward(balance: number, cost: number): boolean {
  return Number.isFinite(cost) && cost > 0 && balance >= cost;
}

/**
 * New end date when a reward of `days` is added: stacks on top of time the
 * user already has, otherwise starts now.
 */
export function stackRewardEnd(currentEndsAt: string | Date | null | undefined, days: number, now: Date = new Date()): Date {
  const cur = currentEndsAt ? new Date(currentEndsAt).getTime() : NaN;
  const base = Number.isFinite(cur) && cur > now.getTime() ? cur : now.getTime();
  return new Date(base + Math.max(0, days) * DAY_MS);
}

/** Credits a referral is worth: only at the friend's first payment and only once. */
export function creditsForPayment(opts: { isFirstPayment: boolean; alreadyAwarded: number; creditsPerReferral: number; blocked: boolean }): number {
  if (opts.blocked || !opts.isFirstPayment || opts.alreadyAwarded > 0) return 0;
  return Math.max(0, Math.floor(opts.creditsPerReferral));
}

export type DeviceCheckInput = {
  deviceId: string | null | undefined;
  referrerDeviceIds: string[];
  deviceAlreadyReferredUserId: number | null;
  referredUserId: number | null;
  deviceAccountOwnerUserId: number | null;
};

/** Device lock. Returns a block reason or null. */
export function checkDeviceLock(i: DeviceCheckInput): string | null {
  const d = (i.deviceId || '').trim();
  if (!d) return null;
  if (i.referrerDeviceIds.includes(d)) return 'Same device as the code owner';
  if (i.deviceAlreadyReferredUserId && i.deviceAlreadyReferredUserId !== i.referredUserId) return 'Device was already referred';
  if (i.deviceAccountOwnerUserId && i.referredUserId && i.deviceAccountOwnerUserId !== i.referredUserId) return 'Device already created another account';
  return null;
}

export const DEVICE_BLOCK_MESSAGE = "This code can't be used on this device.";

export type CodeUseInput = {
  codeExists: boolean;
  codeStatus: string | null;
  ownerUserId: number | null;
  ownerBanned?: boolean;
  userId: number | null;
  alreadyReferred: boolean;
  hasPaidBefore: boolean;
};

/** Rules shared by signup and checkout. Returns an error message or null. */
export function checkCodeUse(i: CodeUseInput): string | null {
  if (!i.codeExists || !i.ownerUserId) return "That code doesn't exist.";
  if (i.codeStatus === 'retired') return "That code is no longer active.";
  if (i.codeStatus === 'paused' || i.codeStatus === 'banned' || i.ownerBanned) return 'That code is not active right now.';
  if (i.userId && i.ownerUserId === i.userId) return "You can't use your own code.";
  if (i.alreadyReferred) return 'You have already used a referral code.';
  if (i.hasPaidBefore) return 'Referral discounts only apply to your first plan purchase.';
  return null;
}

export function monthStart(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export type LeaderRow = { userId: number; name: string | null; paidFriends: number; showName: boolean };

/** Ranks by paid friends (ties share rank) and hides names of users who did not opt in. */
export function rankLeaderboard(rows: LeaderRow[], viewerId: number | null): Array<{ rank: number; userId: number; displayName: string; paidFriends: number; isYou: boolean }> {
  const sorted = [...rows].filter(r => r.paidFriends > 0).sort((a, b) => b.paidFriends - a.paidFriends || a.userId - b.userId);
  let lastCount = -1;
  let lastRank = 0;
  return sorted.map((r, idx) => {
    const rank = r.paidFriends === lastCount ? lastRank : idx + 1;
    lastCount = r.paidFriends;
    lastRank = rank;
    const isYou = viewerId != null && r.userId === viewerId;
    return { rank, userId: r.userId, displayName: r.showName || isYou ? (r.name || 'User') : 'Hidden user', paidFriends: r.paidFriends, isYou };
  });
}

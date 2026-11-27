export type BillingPeriod = 'monthly' | 'yearly';
export type PlanType = 'personal' | 'family' | 'school';
export type PaidTier = 'premium' | 'pro';

export const FAMILY_MONTHLY_PRICE = 14.99;
export const FAMILY_SEATS = 5;
export const YEARLY_DISCOUNT_MULTIPLIER = 0.8;

export function normalizeBillingPeriod(value: unknown): BillingPeriod {
  return String(value || '').toLowerCase() === 'yearly' ? 'yearly' : 'monthly';
}

export function normalizePlanType(value: unknown): PlanType {
  const v = String(value || 'personal').toLowerCase();
  if (v === 'family') return 'family';
  if (v === 'school') return 'school';
  return 'personal';
}

/**
 * Volume pricing per seat/month for School plans:
 *  <= 20 seats  -> $4.00/seat
 *  <= 50 seats  -> $3.50/seat
 *  <= 100 seats -> $3.00/seat
 *  <= 250 seats -> $2.50/seat
 *  > 250 seats  -> $2.00/seat
 */
export function getSchoolPerSeatMonthlyRate(seats: number): number {
  const n = Math.max(1, Math.round(Number(seats) || 1));
  if (n <= 20) return 4.0;
  if (n <= 50) return 3.5;
  if (n <= 100) return 3.0;
  if (n <= 250) return 2.5;
  return 2.0;
}

export interface CheckoutPricingInput {
  tier: PaidTier;
  planType: PlanType;
  billingPeriod: BillingPeriod;
  seats?: number;
  personalUnitMonthly: number;
  familyMonthly?: number;
}

export interface CheckoutPricingResult {
  tier: PaidTier;
  planType: PlanType;
  billingPeriod: BillingPeriod;
  seats: number;
  perSeatMonthly: number;
  monthlyBeforeDiscount: number;
  monthlyEquivalent: number;
  totalDueNow: number;
  durationDays: number;
}

export function calculateCheckoutPricing(input: CheckoutPricingInput): CheckoutPricingResult {
  const billingPeriod = normalizeBillingPeriod(input.billingPeriod);
  const planType = normalizePlanType(input.planType);
  const effectiveTier: PaidTier = planType === 'family' ? 'pro' : input.tier;

  let seats = 1;
  let perSeatMonthly = Math.max(0, Number(input.personalUnitMonthly) || 0);
  let monthlyBeforeDiscount = perSeatMonthly;

  if (planType === 'family') {
    seats = FAMILY_SEATS;
    monthlyBeforeDiscount = Math.max(0, Number(input.familyMonthly ?? FAMILY_MONTHLY_PRICE));
    perSeatMonthly = Math.round((monthlyBeforeDiscount / FAMILY_SEATS) * 100) / 100;
  } else if (planType === 'school') {
    seats = Math.max(5, Math.min(1000, Math.round(Number(input.seats) || 10)));
    const baseSeat = getSchoolPerSeatMonthlyRate(seats);
    perSeatMonthly = effectiveTier === 'premium' ? Math.round(baseSeat * 0.6 * 100) / 100 : baseSeat;
    monthlyBeforeDiscount = Math.round(perSeatMonthly * seats * 100) / 100;
  }

  const discount = billingPeriod === 'yearly' ? YEARLY_DISCOUNT_MULTIPLIER : 1;
  const monthlyEquivalent = Math.round(monthlyBeforeDiscount * discount * 100) / 100;
  const totalDueNow = billingPeriod === 'yearly'
    ? Math.round(monthlyEquivalent * 12 * 100) / 100
    : monthlyEquivalent;
  const durationDays = billingPeriod === 'yearly' ? 365 : 30;

  return {
    tier: effectiveTier,
    planType,
    billingPeriod,
    seats,
    perSeatMonthly: Math.round(perSeatMonthly * discount * 100) / 100,
    monthlyBeforeDiscount: Math.round(monthlyBeforeDiscount * 100) / 100,
    monthlyEquivalent,
    totalDueNow,
    durationDays,
  };
}

/**
 * Apply a percentage or fixed-amount coupon discount, clamped cleanly at $0.
 */
export function applyCouponDiscount(
  baseAmount: number,
  discountType: string,
  discountValue: number
): number {
  const safeBase = Math.max(0, Number(baseAmount) || 0);
  const val = Math.max(0, Number(discountValue) || 0);
  if (discountType === 'percentage') {
    return Math.max(0, Math.round(safeBase * (1 - val / 100) * 100) / 100);
  }
  return Math.max(0, Math.round((safeBase - val) * 100) / 100);
}


// ─────────────────────────────────────────────────────────────────────────────
// Personal plans (Free / Premium / Pro), currency conversion and plan changes.
// Everything below is pure so it can be unit-tested and shared by the pricing,
// checkout and billing routes — the same numbers show up everywhere.
// ─────────────────────────────────────────────────────────────────────────────

export type PersonalTier = 'free' | 'premium' | 'pro';

/** USD base prices. Admins can override them (system_settings price_<tier>_<period>). */
export const DEFAULT_PLAN_PRICES_USD: Record<PaidTier, Record<BillingPeriod, number>> = {
  premium: { monthly: 4.99, yearly: 39.99 },
  pro: { monthly: 7.99, yearly: 64.99 },
};

export const PERSONAL_TIER_RANK: Record<PersonalTier, number> = { free: 0, premium: 1, pro: 2 };

export function normalizePersonalTier(value: unknown): PersonalTier {
  const v = String(value || '').toLowerCase();
  return v === 'pro' ? 'pro' : v === 'premium' ? 'premium' : 'free';
}

/** Currencies PayPal can charge in (so the price shown is the price charged). */
export const PAYPAL_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'AUD', 'CAD', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF',
  'ILS', 'JPY', 'HKD', 'SGD', 'MXN', 'BRL', 'MYR', 'PHP', 'THB', 'TWD', 'CNY',
] as const;

/** PayPal rejects decimals for these. */
export const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'HUF', 'TWD']);

/** Static fallback rates (units per 1 USD) used when no live rate has been fetched yet. */
export const FALLBACK_FX_RATES: Record<string, number> = {
  USD: 1, EUR: 0.92, GBP: 0.79, AUD: 1.53, CAD: 1.37, NZD: 1.66, CHF: 0.88, SEK: 10.6, NOK: 10.8,
  DKK: 6.9, PLN: 3.98, CZK: 23.2, HUF: 360, ILS: 3.7, JPY: 150, HKD: 7.8, SGD: 1.35, MXN: 17.2,
  BRL: 5.0, MYR: 4.7, PHP: 56, THB: 36, TWD: 32, CNY: 7.2,
};

export const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$', EUR: '€', GBP: '£', AUD: 'A$', CAD: 'C$', NZD: 'NZ$', CHF: 'CHF ', SEK: 'kr ', NOK: 'kr ',
  DKK: 'kr ', PLN: 'zł ', CZK: 'Kč ', HUF: 'Ft ', ILS: '₪', JPY: '¥', HKD: 'HK$', SGD: 'S$', MXN: 'MX$',
  BRL: 'R$', MYR: 'RM ', PHP: '₱', THB: '฿', TWD: 'NT$', CNY: 'CN¥',
};

export function currencyDecimals(currency: string): number {
  return ZERO_DECIMAL_CURRENCIES.has(String(currency).toUpperCase()) ? 0 : 2;
}

/** Rounds a money amount to what the currency allows (2 decimals, or whole units). */
export function roundMoney(amount: number, currency = 'USD'): number {
  const d = currencyDecimals(currency);
  const f = 10 ** d;
  const n = Number(amount) || 0;
  return Math.round((n + Number.EPSILON) * f) / f;
}

/** Amount in minor units (cents) for storage; whole units for zero-decimal currencies. */
export function toMinor(amount: number, currency = 'USD'): number {
  return Math.round(roundMoney(amount, currency) * 10 ** currencyDecimals(currency));
}

export function fromMinor(minor: number, currency = 'USD'): number {
  return roundMoney((Number(minor) || 0) / 10 ** currencyDecimals(currency), currency);
}

/**
 * Rounds a converted price to a clean ".99"-style number:
 *  - 2-decimal currencies: nearest whole unit minus 0.01 (36.79 -> 36.99, 4.59 -> 4.99)
 *  - zero-decimal currencies: up to a clean step, minus 1 (748 -> 749, 1796 -> 1799)
 */
export function roundToCleanPrice(amount: number, currency = 'USD'): number {
  const x = Math.max(0, Number(amount) || 0);
  if (x === 0) return 0;
  if (currencyDecimals(currency) === 0) {
    const step = x < 100 ? 1 : x < 1000 ? 10 : x < 10000 ? 100 : 1000;
    if (step === 1) return Math.max(1, Math.round(x));
    return Math.max(step - 1, Math.ceil(x / step) * step - 1);
  }
  return roundMoney(Math.max(0.99, Math.round(x) - 0.01), currency);
}

/** Converts a USD base price into a currency. USD stays exact; others round to a clean price. */
export function convertPrice(usd: number, rate: number, currency: string, override?: number | null): number {
  const cur = String(currency || 'USD').toUpperCase();
  if (override != null && Number.isFinite(Number(override)) && Number(override) > 0) return roundMoney(Number(override), cur);
  if (cur === 'USD') return roundMoney(usd, 'USD');
  const r = Number(rate) > 0 ? Number(rate) : (FALLBACK_FX_RATES[cur] ?? 1);
  return roundToCleanPrice(usd * r, cur);
}

export function formatMoney(amount: number, currency = 'USD'): string {
  const cur = String(currency).toUpperCase();
  const d = currencyDecimals(cur);
  const sym = CURRENCY_SYMBOLS[cur] ?? `${cur} `;
  return `${sym}${roundMoney(amount, cur).toFixed(d)}`;
}

export interface CodeDiscount {
  kind: 'coupon' | 'referral' | 'creator';
  label: string;
  /** Percentage off (0-100). */
  pct?: number | null;
  /** Fixed amount off in USD (converted with the same rate as the plan). */
  amountUsd?: number | null;
}

/**
 * Discount (in the plan's currency) a code gives on a charge. Discounts come off the
 * converted price. Referral / creator codes only cover the first month, so on a yearly
 * charge they discount one month's share of it.
 */
export function discountAmount(base: number, discount: CodeDiscount | null | undefined, opts: {
  currency: string; rate: number; period: BillingPeriod;
}): number {
  if (!discount) return 0;
  const safeBase = Math.max(0, Number(base) || 0);
  let off = 0;
  if (discount.pct != null && Number(discount.pct) > 0) {
    const pct = Math.min(100, Number(discount.pct));
    const portion = (discount.kind !== 'coupon' && opts.period === 'yearly') ? safeBase / 12 : safeBase;
    off = portion * pct / 100;
  } else if (discount.amountUsd != null && Number(discount.amountUsd) > 0) {
    const cur = String(opts.currency).toUpperCase();
    off = cur === 'USD' ? Number(discount.amountUsd) : Number(discount.amountUsd) * (Number(opts.rate) || 1);
  }
  return roundMoney(Math.min(safeBase, off), opts.currency);
}

/** One code per purchase: the bigger discount wins. */
export function pickBestDiscount(base: number, candidates: Array<CodeDiscount | null | undefined>, opts: {
  currency: string; rate: number; period: BillingPeriod;
}): CodeDiscount | null {
  let best: CodeDiscount | null = null;
  let bestOff = 0;
  for (const c of candidates) {
    if (!c) continue;
    const off = discountAmount(base, c, opts);
    if (off > bestOff) { best = c; bestOff = off; }
  }
  return best;
}

export const DAY_IN_MS = 24 * 60 * 60 * 1000;

export function addPeriod(fromMs: number, period: BillingPeriod): number {
  const d = new Date(fromMs);
  if (period === 'yearly') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.getTime();
}

export type PlanChangeKind = 'new' | 'upgrade' | 'downgrade' | 'same' | 'cancel';

export interface PlanChangeInput {
  currentTier: PersonalTier;
  currentPeriod: BillingPeriod;
  /** What the current plan costs per period, in the target currency. */
  currentPrice: number;
  /** Current period window (ms). Omit / null when there is no active paid plan. */
  periodStartMs?: number | null;
  periodEndMs?: number | null;
  newTier: PersonalTier;
  newPeriod: BillingPeriod;
  /** Full price of the new plan per period, in the target currency (before discounts). */
  newPrice: number;
  currency: string;
  nowMs: number;
}

export interface PlanChangeResult {
  kind: PlanChangeKind;
  /** Amount due today before any code discount. */
  chargeToday: number;
  /** Unused value of the current plan that was credited (0 when nothing credited). */
  credit: number;
  /** When the change takes effect (ms). */
  effectiveAtMs: number;
  /** End of the (new) paid period after the change (ms). */
  periodEndMs: number;
  /** Price charged at the next renewal (full price of the resulting plan). */
  renewalPrice: number;
  /** True when the new plan starts a fresh billing period now. */
  restartsPeriod: boolean;
}

/**
 * Plan change rules:
 *  - no active paid plan: pay the full new price, period starts now.
 *  - upgrade (higher tier, or monthly -> yearly): immediate.
 *      same period length: pay the price difference for the days left, renewal date unchanged.
 *      period changes: a new period starts now and the unused part of the current plan is credited
 *      (credit beyond the new price extends the new period instead of being lost).
 *  - downgrade (lower tier, or yearly -> monthly): takes effect at period end, nothing charged, no refund.
 *  - moving to Free: cancel at period end.
 */
export function computePlanChange(input: PlanChangeInput): PlanChangeResult {
  const cur = String(input.currency || 'USD').toUpperCase();
  const now = input.nowMs;
  const newPrice = roundMoney(Math.max(0, input.newPrice), cur);
  const hasActive = input.currentTier !== 'free'
    && input.periodEndMs != null && input.periodEndMs > now;

  if (input.newTier === 'free') {
    const end = hasActive ? (input.periodEndMs as number) : now;
    return { kind: 'cancel', chargeToday: 0, credit: 0, effectiveAtMs: end, periodEndMs: end, renewalPrice: 0, restartsPeriod: false };
  }

  if (!hasActive) {
    return {
      kind: 'new', chargeToday: newPrice, credit: 0, effectiveAtMs: now,
      periodEndMs: addPeriod(now, input.newPeriod), renewalPrice: newPrice, restartsPeriod: true,
    };
  }

  const end = input.periodEndMs as number;
  const start = input.periodStartMs != null && input.periodStartMs < end
    ? input.periodStartMs
    : (() => { const d = new Date(end); if (input.currentPeriod === 'yearly') d.setUTCFullYear(d.getUTCFullYear() - 1); else d.setUTCMonth(d.getUTCMonth() - 1); return d.getTime(); })();
  const total = Math.max(1, end - start);
  const remaining = Math.min(1, Math.max(0, (end - now) / total));
  const curRank = PERSONAL_TIER_RANK[input.currentTier];
  const newRank = PERSONAL_TIER_RANK[input.newTier];

  if (curRank === newRank && input.currentPeriod === input.newPeriod) {
    return { kind: 'same', chargeToday: 0, credit: 0, effectiveAtMs: now, periodEndMs: end, renewalPrice: newPrice, restartsPeriod: false };
  }

  const isUpgrade = newRank > curRank
    || (newRank === curRank && input.currentPeriod === 'monthly' && input.newPeriod === 'yearly');

  if (!isUpgrade) {
    return { kind: 'downgrade', chargeToday: 0, credit: 0, effectiveAtMs: end, periodEndMs: end, renewalPrice: newPrice, restartsPeriod: false };
  }

  const currentPrice = Math.max(0, Number(input.currentPrice) || 0);
  if (input.currentPeriod === input.newPeriod) {
    const diff = Math.max(0, (newPrice - currentPrice) * remaining);
    return {
      kind: 'upgrade', chargeToday: roundMoney(diff, cur), credit: roundMoney(currentPrice * remaining, cur),
      effectiveAtMs: now, periodEndMs: end, renewalPrice: newPrice, restartsPeriod: false,
    };
  }

  const credit = roundMoney(currentPrice * remaining, cur);
  const charge = roundMoney(Math.max(0, newPrice - credit), cur);
  let newEnd = addPeriod(now, input.newPeriod);
  if (credit > newPrice && newPrice > 0) {
    const extraMs = ((credit - newPrice) / newPrice) * (newEnd - now);
    newEnd = Math.round(newEnd + extraMs);
  }
  return { kind: 'upgrade', chargeToday: charge, credit, effectiveAtMs: now, periodEndMs: newEnd, renewalPrice: newPrice, restartsPeriod: true };
}

/** Yearly saving vs paying monthly for 12 months, in whole percent. */
export function yearlySavingsPct(monthly: number, yearly: number): number {
  if (!(monthly > 0) || !(yearly > 0)) return 0;
  return Math.max(0, Math.round((1 - yearly / (monthly * 12)) * 100));
}

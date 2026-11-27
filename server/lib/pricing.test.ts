import { describe, expect, it } from 'vitest';
import {
  FAMILY_MONTHLY_PRICE,
  FAMILY_SEATS,
  applyCouponDiscount,
  calculateCheckoutPricing,
  getSchoolPerSeatMonthlyRate,
} from './pricing';

describe('server pricing engine', () => {
  it('computes School tiered per-seat monthly rates across all volume brackets', () => {
    expect(getSchoolPerSeatMonthlyRate(5)).toBe(4.0);
    expect(getSchoolPerSeatMonthlyRate(20)).toBe(4.0);
    expect(getSchoolPerSeatMonthlyRate(21)).toBe(3.5);
    expect(getSchoolPerSeatMonthlyRate(50)).toBe(3.5);
    expect(getSchoolPerSeatMonthlyRate(51)).toBe(3.0);
    expect(getSchoolPerSeatMonthlyRate(100)).toBe(3.0);
    expect(getSchoolPerSeatMonthlyRate(101)).toBe(2.5);
    expect(getSchoolPerSeatMonthlyRate(250)).toBe(2.5);
    expect(getSchoolPerSeatMonthlyRate(251)).toBe(2.0);
    expect(getSchoolPerSeatMonthlyRate(500)).toBe(2.0);
  });

  it('applies yearly 20% discount and 365-day duration on Personal plans', () => {
    const monthly = calculateCheckoutPricing({
      tier: 'pro',
      planType: 'personal',
      billingPeriod: 'monthly',
      personalUnitMonthly: 10,
    });
    expect(monthly.totalDueNow).toBe(10);
    expect(monthly.monthlyEquivalent).toBe(10);
    expect(monthly.durationDays).toBe(30);
    expect(monthly.seats).toBe(1);

    const yearly = calculateCheckoutPricing({
      tier: 'pro',
      planType: 'personal',
      billingPeriod: 'yearly',
      personalUnitMonthly: 10,
    });
    expect(yearly.monthlyBeforeDiscount).toBe(10);
    expect(yearly.monthlyEquivalent).toBe(8);
    expect(yearly.totalDueNow).toBe(96);
    expect(yearly.durationDays).toBe(365);
  });

  it('uses fixed 5-seat Pro pricing for Family plans', () => {
    const familyMonthly = calculateCheckoutPricing({
      tier: 'premium', // Family always grants Pro tier
      planType: 'family',
      billingPeriod: 'monthly',
      seats: 2,
      personalUnitMonthly: 9.99,
      familyMonthly: FAMILY_MONTHLY_PRICE,
    });
    expect(familyMonthly.tier).toBe('pro');
    expect(familyMonthly.seats).toBe(FAMILY_SEATS);
    expect(familyMonthly.totalDueNow).toBe(FAMILY_MONTHLY_PRICE);

    const familyYearly = calculateCheckoutPricing({
      tier: 'pro',
      planType: 'family',
      billingPeriod: 'yearly',
      personalUnitMonthly: 9.99,
    });
    expect(familyYearly.seats).toBe(FAMILY_SEATS);
    expect(familyYearly.monthlyEquivalent).toBe(11.99);
    expect(familyYearly.totalDueNow).toBe(143.88);
  });

  it('clamps School seats to [5, 1000] and prices Premium at 60% of Pro rate', () => {
    const schoolMin = calculateCheckoutPricing({
      tier: 'pro',
      planType: 'school',
      billingPeriod: 'monthly',
      seats: 1,
      personalUnitMonthly: 10,
    });
    expect(schoolMin.seats).toBe(5);
    expect(schoolMin.perSeatMonthly).toBe(4.0);
    expect(schoolMin.totalDueNow).toBe(20);

    const schoolPremium = calculateCheckoutPricing({
      tier: 'premium',
      planType: 'school',
      billingPeriod: 'monthly',
      seats: 60,
      personalUnitMonthly: 10,
    });
    // >50 & <=100 seats -> $3.00 base * 0.6 = $1.80/seat -> $108 total
    expect(schoolPremium.perSeatMonthly).toBe(1.8);
    expect(schoolPremium.totalDueNow).toBe(108);
  });

  it('supports $0 coupons (100% off or fixed discount exceeding total) and partial discounts', () => {
    expect(applyCouponDiscount(14.99, 'percentage', 100)).toBe(0);
    expect(applyCouponDiscount(14.99, 'fixed', 25)).toBe(0);
    expect(applyCouponDiscount(20, 'percentage', 25)).toBe(15);
    expect(applyCouponDiscount(20, 'fixed', 5.5)).toBe(14.5);
  });
});


import {
  roundToCleanPrice,
  convertPrice,
  computePlanChange,
  discountAmount,
  pickBestDiscount,
  roundMoney,
  toMinor,
  fromMinor,
  yearlySavingsPct,
  DEFAULT_PLAN_PRICES_USD,
} from './pricing';

describe('currency conversion and clean rounding', () => {
  it('rounds 2-decimal currencies to the nearest .99', () => {
    expect(roundToCleanPrice(36.79, 'EUR')).toBe(36.99);
    expect(roundToCleanPrice(4.59, 'EUR')).toBe(4.99);
    expect(roundToCleanPrice(12.22, 'AUD')).toBe(11.99);
    expect(roundToCleanPrice(0.3, 'GBP')).toBe(0.99);
  });

  it('rounds zero-decimal currencies to clean whole numbers', () => {
    expect(roundToCleanPrice(748.5, 'JPY')).toBe(749);
    expect(roundToCleanPrice(1796.4, 'HUF')).toBe(1799);
    expect(roundToCleanPrice(23950, 'JPY')).toBe(23999);
  });

  it('keeps USD exact and honours manual overrides', () => {
    expect(convertPrice(4.99, 1, 'USD')).toBe(4.99);
    expect(convertPrice(39.99, 0.92, 'EUR')).toBe(36.99);
    expect(convertPrice(4.99, 0.92, 'EUR', 3.49)).toBe(3.49);
    expect(convertPrice(7.99, 150, 'JPY')).toBe(1199);
  });

  it('converts minor units consistently', () => {
    expect(toMinor(4.99, 'USD')).toBe(499);
    expect(toMinor(749, 'JPY')).toBe(749);
    expect(fromMinor(3699, 'EUR')).toBe(36.99);
    expect(roundMoney(1.005, 'USD')).toBe(1.01);
  });

  it('yearly plans save about two months', () => {
    expect(yearlySavingsPct(DEFAULT_PLAN_PRICES_USD.premium.monthly, DEFAULT_PLAN_PRICES_USD.premium.yearly)).toBe(33);
    expect(yearlySavingsPct(DEFAULT_PLAN_PRICES_USD.pro.monthly, DEFAULT_PLAN_PRICES_USD.pro.yearly)).toBe(32);
  });
});

describe('code discounts', () => {
  const opts = { currency: 'USD', rate: 1, period: 'monthly' as const };
  it('takes percentage and fixed discounts off the converted price', () => {
    expect(discountAmount(10, { kind: 'coupon', label: 'X', pct: 25 }, opts)).toBe(2.5);
    expect(discountAmount(36.99, { kind: 'coupon', label: 'X', amountUsd: 5 }, { currency: 'EUR', rate: 0.9, period: 'monthly' })).toBe(4.5);
    expect(discountAmount(3, { kind: 'coupon', label: 'X', amountUsd: 5 }, opts)).toBe(3);
  });
  it('limits referral discounts to the first month on yearly plans', () => {
    expect(discountAmount(60, { kind: 'referral', label: 'R', pct: 20 }, { ...opts, period: 'yearly' })).toBe(1);
    expect(discountAmount(60, { kind: 'coupon', label: 'C', pct: 20 }, { ...opts, period: 'yearly' })).toBe(12);
  });
  it('picks the bigger discount when several codes apply', () => {
    const a = { kind: 'coupon' as const, label: 'A', pct: 10 };
    const b = { kind: 'coupon' as const, label: 'B', amountUsd: 3 };
    expect(pickBestDiscount(20, [a, b], opts)?.label).toBe('B');
    expect(pickBestDiscount(50, [a, b], opts)?.label).toBe('A');
    expect(pickBestDiscount(50, [null, undefined], opts)).toBeNull();
  });
});

describe('plan change proration', () => {
  const day = 24 * 60 * 60 * 1000;
  const start = Date.UTC(2026, 10, 1);
  const end = start + 30 * day;
  const base = { currentPeriod: 'monthly' as const, periodStartMs: start, periodEndMs: end, currency: 'USD' };

  it('charges the full price when there is no active plan', () => {
    const r = computePlanChange({ ...base, currentTier: 'free', currentPrice: 0, periodStartMs: null, periodEndMs: null, newTier: 'premium', newPeriod: 'monthly', newPrice: 4.99, nowMs: start });
    expect(r.kind).toBe('new');
    expect(r.chargeToday).toBe(4.99);
    expect(r.restartsPeriod).toBe(true);
  });

  it('prorates an upgrade within the same period length', () => {
    const r = computePlanChange({ ...base, currentTier: 'premium', currentPrice: 5, newTier: 'pro', newPeriod: 'monthly', newPrice: 15, nowMs: start + 15 * day });
    expect(r.kind).toBe('upgrade');
    expect(r.chargeToday).toBe(5);
    expect(r.periodEndMs).toBe(end);
    expect(r.renewalPrice).toBe(15);
  });

  it('credits the unused month when moving monthly to yearly', () => {
    const r = computePlanChange({ ...base, currentTier: 'pro', currentPrice: 8, newTier: 'pro', newPeriod: 'yearly', newPrice: 64.99, nowMs: start + 15 * day });
    expect(r.kind).toBe('upgrade');
    expect(r.credit).toBe(4);
    expect(r.chargeToday).toBe(60.99);
    expect(r.restartsPeriod).toBe(true);
    expect(r.periodEndMs).toBeGreaterThan(start + 360 * day);
  });

  it('schedules downgrades for period end with nothing charged', () => {
    const r = computePlanChange({ ...base, currentTier: 'pro', currentPrice: 7.99, newTier: 'premium', newPeriod: 'monthly', newPrice: 4.99, nowMs: start + 3 * day });
    expect(r.kind).toBe('downgrade');
    expect(r.chargeToday).toBe(0);
    expect(r.effectiveAtMs).toBe(end);
    const y2m = computePlanChange({ ...base, currentTier: 'pro', currentPeriod: 'yearly', currentPrice: 64.99, newTier: 'pro', newPeriod: 'monthly', newPrice: 7.99, nowMs: start + 3 * day });
    expect(y2m.kind).toBe('downgrade');
  });

  it('cancels at period end when moving to Free', () => {
    const r = computePlanChange({ ...base, currentTier: 'premium', currentPrice: 4.99, newTier: 'free', newPeriod: 'monthly', newPrice: 0, nowMs: start + day });
    expect(r.kind).toBe('cancel');
    expect(r.effectiveAtMs).toBe(end);
    expect(r.chargeToday).toBe(0);
  });

  it('extends the period instead of losing credit larger than the new price', () => {
    const yStart = start;
    const yEnd = start + 365 * day;
    const r = computePlanChange({ currentTier: 'premium', currentPeriod: 'yearly', currentPrice: 39.99, periodStartMs: yStart, periodEndMs: yEnd, newTier: 'pro', newPeriod: 'monthly', newPrice: 7.99, currency: 'USD', nowMs: yStart + 10 * day });
    expect(r.kind).toBe('upgrade');
    expect(r.chargeToday).toBe(0);
    expect(r.periodEndMs).toBeGreaterThan(yStart + 40 * day);
  });
});

import { Router, Request, Response } from 'express';
import { db } from '../db.js';
import {
  users, coupons, couponRedemptions, pendingPayments, transactions, systemSettings,
  billingSubscriptions, billingReceipts, fxRates, type UpdateUser,
} from '../../shared/schema.js';
import { and, desc, eq, sql } from 'drizzle-orm';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/admin.js';
import { getSetting, getSettingBoolean, getSettingNumber, invalidateSettingCache } from '../lib/settings.js';
import { reconcileUserOrgState, resolveEffectiveUserPlan } from '../lib/orgLifecycle.js';
import { tierRank } from '../lib/tier.js';
import { capturePayPalOrder, createPayPalOrder, isPayPalConfigured } from '../lib/paypal.js';
import { ensureBillingSchema, ensureReferralSchema, requireSchema } from '../lib/schemaGuards.js';
import {
  type BillingPeriod, type PaidTier, type PersonalTier, type CodeDiscount,
  DEFAULT_PLAN_PRICES_USD, PAYPAL_CURRENCIES, FALLBACK_FX_RATES, CURRENCY_SYMBOLS,
  normalizeBillingPeriod, normalizePersonalTier, convertPrice, currencyDecimals, roundMoney,
  toMinor, fromMinor, computePlanChange, discountAmount, pickBestDiscount, yearlySavingsPct,
} from '../lib/pricing.js';

// ─────────────────────────────────────────────────────────────────────────────
// Content (admin-editable, stored in system_settings.pricing_content as JSON)
// ─────────────────────────────────────────────────────────────────────────────

export interface PlanContent { name: string; description: string; features: string[]; badge?: string }
export interface CompareRow { label: string; free: string; premium: string; pro: string }
export interface CompareGroup { heading: string; rows: CompareRow[] }
export interface PricingContent {
  headline: string;
  subheadline: string;
  plans: Record<PersonalTier, PlanContent>;
  faq: Array<{ q: string; a: string }>;
  compare: CompareGroup[];
}

export const DEFAULT_PRICING_CONTENT: PricingContent = {
  headline: 'Plans that grow with you',
  subheadline: 'Start free. Upgrade when you need more room, AI help and files.',
  plans: {
    free: {
      name: 'Free',
      description: 'The essentials for getting organised.',
      features: ['25 active tasks and 25 active notes', 'Up to 5 projects (10 people, 10 columns)', '20 sub-tasks and 20 checklist items per task', '5 task and 5 note templates', '8 dashboard and insights widgets', '10 tags and 3 custom shortcuts', 'Normal alerts and normal support'],
    },
    premium: {
      name: 'Premium',
      description: 'More room, files and an AI assistant.',
      badge: 'Most popular',
      features: ['100 active tasks and 100 active notes', 'Up to 15 projects (15 people, 15 columns)', 'Files and images, 15 each, up to 10 MB', 'AI assistant, 20 messages a day, 10 chats', '14 dashboard and insights widgets, CSV export', 'Full colours with light and dark mode', 'Smart alerts, email notifications and energy tracker', '15 tags, 10 shortcuts and priority support'],
    },
    pro: {
      name: 'Pro',
      description: 'No limits, full AI and priority support.',
      features: ['Unlimited tasks, notes and templates', 'Up to 20 projects with unlimited chat history', 'Files and images, 25 each, up to 25 MB', 'AI task and note builders and analysis', 'AI assistant, 100 messages a day, file attachments', 'Unlimited widgets, CSV and PDF export', 'Weekly AI summary emails', '25 tags, unlimited shortcuts and priority support'],
    },
  },
  faq: [
    { q: 'Can I get a refund?', a: 'If something is wrong with a payment, contact support within 14 days and we will sort it out. Downgrades and cancellations do not refund the current period.' },
    { q: 'How do I cancel?', a: 'Go to Settings > Billing and choose Cancel plan. You keep your plan until the end of the period you paid for, then move to Free.' },
    { q: 'Can I switch plans?', a: 'Yes. Upgrades start right away and you only pay the difference for the days left. Downgrades start at the end of your current period.' },
    { q: 'How do codes work?', a: 'Enter a referral, creator or coupon code in the code box. One code per purchase; if more than one applies, the bigger discount wins. Referral and creator codes only work on your first plan purchase.' },
  ],
  compare: [
    { heading: 'General', rows: [
      { label: 'Tags', free: '10', premium: '15', pro: '25' },
      { label: 'Support', free: 'Normal', premium: 'Priority', pro: 'Priority' },
      { label: 'Priority badge on support tickets', free: 'no', premium: 'yes', pro: 'yes' },
    ] },
    { heading: 'Dashboard page', rows: [
      { label: 'Dashboard modules', free: 'Free modules', premium: 'Premium modules', pro: 'All modules' },
      { label: 'Max widgets', free: '8', premium: '14', pro: 'Unlimited' },
    ] },
    { heading: 'Project page', rows: [
      { label: 'Projects', free: '5', premium: '15', pro: '20' },
      { label: 'People per project', free: '10', premium: '15', pro: '20' },
      { label: 'Columns per project', free: '10', premium: '15', pro: '20' },
      { label: 'Project chat history kept', free: '30 days', premium: '1 year', pro: 'Unlimited' },
    ] },
    { heading: 'Task page', rows: [
      { label: 'Active tasks', free: '25', premium: '100', pro: 'Unlimited' },
      { label: 'Sub-tasks per task', free: '20', premium: '40', pro: '60' },
      { label: 'Checklist items per task', free: '20', premium: '40', pro: '60' },
      { label: 'Task templates', free: '5', premium: '15', pro: 'Unlimited' },
      { label: 'Completed tasks auto-delete after', free: '5 days', premium: '30 days', pro: 'Never' },
      { label: 'Files and images', free: 'no', premium: 'yes', pro: 'yes' },
      { label: 'Files and images per task', free: 'no', premium: '15 each', pro: '25 each' },
      { label: 'Max file size', free: 'no', premium: '10 MB', pro: '25 MB' },
      { label: 'Task analysis', free: 'no', premium: 'no', pro: 'yes' },
      { label: 'AI task builder', free: 'no', premium: 'no', pro: 'yes' },
    ] },
    { heading: 'Note page', rows: [
      { label: 'Active notes', free: '25', premium: '100', pro: 'Unlimited' },
      { label: 'Note templates', free: '5', premium: '15', pro: 'Unlimited' },
      { label: 'Completed notes auto-delete after', free: '5 days', premium: '30 days', pro: 'Never' },
      { label: 'Files and images', free: 'no', premium: 'yes', pro: 'yes' },
      { label: 'Files and images per note', free: 'no', premium: '15 each', pro: '25 each' },
      { label: 'Max file size', free: 'no', premium: '10 MB', pro: '25 MB' },
      { label: 'Note analysis', free: 'no', premium: 'no', pro: 'yes' },
      { label: 'AI note builder', free: 'no', premium: 'no', pro: 'yes' },
    ] },
    { heading: 'Insights page', rows: [
      { label: 'Insights modules', free: 'Free modules', premium: 'Premium modules', pro: 'All modules' },
      { label: 'Max widgets', free: '8', premium: '14', pro: 'Unlimited' },
      { label: 'Export report', free: 'no', premium: 'CSV', pro: 'CSV and PDF' },
    ] },
    { heading: 'AI assistant', rows: [
      { label: 'AI assistant page', free: 'no', premium: 'yes', pro: 'yes' },
      { label: 'Daily message limit', free: 'no', premium: '20', pro: '100' },
      { label: 'Chats', free: 'no', premium: '10', pro: 'Unlimited' },
      { label: 'Can create, edit and delete tasks and notes for you', free: 'no', premium: 'yes', pro: 'yes' },
      { label: 'Attach files and images to chats', free: 'no', premium: 'no', pro: 'yes' },
    ] },
    { heading: 'Settings', rows: [
      { label: 'Appearance colours', free: 'Default colours', premium: 'Full, with light and dark', pro: 'Full, with light and dark' },
      { label: 'Alerts', free: 'Normal', premium: 'Smart', pro: 'Smart' },
      { label: 'Email notifications', free: 'no', premium: 'yes', pro: 'yes' },
      { label: 'Energy tracker', free: 'no', premium: 'yes', pro: 'yes' },
      { label: 'Custom shortcuts', free: '3', premium: '10', pro: 'Unlimited' },
      { label: 'Weekly AI summary emails', free: 'no', premium: 'no', pro: 'yes' },
    ] },
  ],
};

/** The compare table and plan cards shipped before the planner plans doc. Stored
 *  content that still matches these was never customised, so the current
 *  defaults are served instead. */
const LEGACY_COMPARE: CompareGroup[] = [
    { heading: 'Tasks and notes', rows: [
      { label: 'Active tasks', free: '25', premium: '100', pro: 'Unlimited' },
      { label: 'Active notes', free: '25', premium: '100', pro: 'Unlimited' },
      { label: 'Templates', free: '5', premium: '15', pro: 'Unlimited' },
      { label: 'Sub-tasks per task', free: '20', premium: '40', pro: '60' },
      { label: 'Files and images', free: 'no', premium: '10 MB each', pro: '25 MB each' },
    ] },
    { heading: 'Projects', rows: [
      { label: 'Projects', free: '5', premium: '15', pro: '20' },
      { label: 'Members per project', free: '10', premium: '15', pro: '20' },
      { label: 'Project chat history', free: '30 days', premium: '1 year', pro: 'Unlimited' },
    ] },
    { heading: 'AI', rows: [
      { label: 'AI assistant', free: 'no', premium: '20 a day', pro: '100 a day' },
      { label: 'AI task and note builders', free: 'no', premium: 'no', pro: 'yes' },
      { label: 'Task and note analysis', free: 'no', premium: 'no', pro: 'yes' },
      { label: 'Weekly AI summary', free: 'no', premium: 'no', pro: 'yes' },
    ] },
    { heading: 'Insights and alerts', rows: [
      { label: 'Dashboard widgets', free: '8', premium: '14', pro: 'Unlimited' },
      { label: 'Smart alerts', free: 'no', premium: 'yes', pro: 'yes' },
      { label: 'Email notifications', free: 'no', premium: 'yes', pro: 'yes' },
      { label: 'Insights export', free: 'no', premium: 'CSV', pro: 'CSV and PDF' },
    ] },
    { heading: 'Support', rows: [
      { label: 'Support', free: 'Normal', premium: 'Priority', pro: 'Priority with badge' },
    ] },
  ];
const LEGACY_FEATURES: Record<PersonalTier, string[]> = {
  free: ['25 active tasks and 25 active notes', 'Up to 5 projects', '10 tags and 5 templates', 'Dashboard and insights (8 widgets)', 'Normal alerts'],
  premium: ['100 active tasks and 100 active notes', 'Up to 15 projects', 'Files and images (10 MB each)', 'AI assistant, 20 messages a day', 'Smart alerts and email notifications', 'CSV insights export'],
  pro: ['Unlimited tasks, notes and templates', 'Up to 20 projects', 'Files and images (25 MB each)', 'AI builders, analysis and 100 messages a day', 'Weekly AI summary email', 'Priority support'],
};

/** Swap untouched legacy defaults for the current ones. */
export function upgradeLegacyDefaults(c: PricingContent): PricingContent {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const compare = same(c.compare, LEGACY_COMPARE) ? DEFAULT_PRICING_CONTENT.compare : c.compare;
  const plans = { ...c.plans };
  (['free', 'premium', 'pro'] as PersonalTier[]).forEach((t) => {
    if (same(plans[t].features, LEGACY_FEATURES[t])) plans[t] = { ...plans[t], features: DEFAULT_PRICING_CONTENT.plans[t].features };
  });
  return { ...c, compare, plans };
}

const CONTENT_KEY = 'pricing_content';
const PAID_TIERS: PaidTier[] = ['premium', 'pro'];
const PERIODS: BillingPeriod[] = ['monthly', 'yearly'];
const priceKey = (tier: PaidTier, period: BillingPeriod) => 'price_' + tier + '_' + period;

function sanitizeText(v: unknown, max = 300): string {
  return String(v ?? '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, max);
}

export function sanitizeContent(raw: any): PricingContent {
  const d = DEFAULT_PRICING_CONTENT;
  const plans = {} as Record<PersonalTier, PlanContent>;
  (['free', 'premium', 'pro'] as PersonalTier[]).forEach((t) => {
    const p = raw?.plans?.[t] || {};
    plans[t] = {
      name: sanitizeText(p.name, 40) || d.plans[t].name,
      description: sanitizeText(p.description, 160),
      features: Array.isArray(p.features) ? p.features.map((f: unknown) => sanitizeText(f, 120)).filter(Boolean).slice(0, 10) : d.plans[t].features,
      badge: sanitizeText(p.badge, 30) || undefined,
    };
  });
  const faq = Array.isArray(raw?.faq)
    ? raw.faq.map((f: any) => ({ q: sanitizeText(f?.q, 200), a: sanitizeText(f?.a, 1200) })).filter((f: any) => f.q).slice(0, 20)
    : d.faq;
  const compare = Array.isArray(raw?.compare)
    ? raw.compare.map((g: any) => ({
        heading: sanitizeText(g?.heading, 80),
        rows: Array.isArray(g?.rows) ? g.rows.map((r: any) => ({
          label: sanitizeText(r?.label, 100), free: sanitizeText(r?.free, 60), premium: sanitizeText(r?.premium, 60), pro: sanitizeText(r?.pro, 60),
        })).filter((r: any) => r.label).slice(0, 40) : [],
      })).filter((g: any) => g.heading).slice(0, 20)
    : d.compare;
  return {
    headline: sanitizeText(raw?.headline, 120) || d.headline,
    subheadline: sanitizeText(raw?.subheadline, 240),
    plans, faq, compare,
  };
}

async function getContent(): Promise<PricingContent> {
  const raw = await getSetting(CONTENT_KEY, '');
  if (!raw) return DEFAULT_PRICING_CONTENT;
  try { return upgradeLegacyDefaults(sanitizeContent(JSON.parse(raw))); } catch { return DEFAULT_PRICING_CONTENT; }
}

async function upsertSetting(key: string, value: string, description?: string) {
  await db.insert(systemSettings).values({ key, value, description: description ?? null })
    .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: sql`now()` } });
  invalidateSettingCache();
}

export async function getUsdPrices(): Promise<Record<PaidTier, Record<BillingPeriod, number>>> {
  const out = {} as Record<PaidTier, Record<BillingPeriod, number>>;
  for (const t of PAID_TIERS) {
    out[t] = {} as Record<BillingPeriod, number>;
    for (const p of PERIODS) out[t][p] = await getSettingNumber(priceKey(t, p), DEFAULT_PLAN_PRICES_USD[t][p]);
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Exchange rates
// ─────────────────────────────────────────────────────────────────────────────

interface RateRow { currency: string; rate: number; enabled: boolean; overrides: Record<string, number>; source: string; updatedAt: string | null }

function parseOverrides(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(o || {})) if (Number(v) > 0) out[k] = Number(v);
    return out;
  } catch { return {}; }
}

let ratesCache: { rows: Map<string, RateRow>; ts: number } | null = null;
let lastAutoRefreshAttempt = 0;
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

async function loadRates(): Promise<Map<string, RateRow>> {
  if (ratesCache && Date.now() - ratesCache.ts < 60_000) return ratesCache.rows;
  const map = new Map<string, RateRow>();
  try {
    const rows = await db.select().from(fxRates);
    for (const r of rows) {
      map.set(r.currency, {
        currency: r.currency, rate: Number(r.rate) || FALLBACK_FX_RATES[r.currency] || 1, enabled: r.enabled,
        overrides: parseOverrides(r.overrides), source: r.source || 'fallback', updatedAt: r.updatedAt,
      });
    }
    const missing = PAYPAL_CURRENCIES.filter((c) => !map.has(c));
    if (missing.length) {
      await db.insert(fxRates).values(missing.map((c) => ({ currency: c, rate: String(FALLBACK_FX_RATES[c] ?? 1), enabled: true, source: 'fallback' })))
        .onConflictDoNothing();
      for (const c of missing) map.set(c, { currency: c, rate: FALLBACK_FX_RATES[c] ?? 1, enabled: true, overrides: {}, source: 'fallback', updatedAt: null });
    }
  } catch {
    // Table missing (first boot before initDatabase) — fall back to the static table.
    for (const c of PAYPAL_CURRENCIES) map.set(c, { currency: c, rate: FALLBACK_FX_RATES[c] ?? 1, enabled: true, overrides: {}, source: 'fallback', updatedAt: null });
  }
  const usd = map.get('USD');
  if (usd) { usd.rate = 1; usd.enabled = true; }
  ratesCache = { rows: map, ts: Date.now() };
  maybeAutoRefresh(map);
  return map;
}

function maybeAutoRefresh(map: Map<string, RateRow>) {
  if (process.env.NODE_ENV === 'test') return;
  if (Date.now() - lastAutoRefreshAttempt < 60 * 60 * 1000) return;
  const stale = [...map.values()].some((r) => r.currency !== 'USD' && (r.source === 'fallback' || !r.updatedAt || Date.now() - new Date(r.updatedAt).getTime() > MONTH_MS));
  if (!stale) return;
  lastAutoRefreshAttempt = Date.now();
  void refreshRates().catch((e) => console.warn('FX auto-refresh failed:', e?.message || e));
}

/** Pulls fresh USD rates. Uses EXCHANGE_RATE_API_KEY if set, otherwise the free no-key open.er-api.com feed. */
export async function refreshRates(): Promise<{ updated: number; source: string }> {
  const key = (process.env.EXCHANGE_RATE_API_KEY || '').trim();
  const url = key ? 'https://v6.exchangerate-api.com/v6/' + encodeURIComponent(key) + '/latest/USD' : 'https://open.er-api.com/v6/latest/USD';
  const source = key ? 'exchangerate-api.com' : 'open.er-api.com';
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  let data: any;
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error('FX source returned ' + res.status);
    data = await res.json();
  } finally { clearTimeout(t); }
  const rates = data?.rates || data?.conversion_rates;
  if (!rates || typeof rates !== 'object') throw new Error('FX source returned no rates');
  let updated = 0;
  for (const c of PAYPAL_CURRENCIES) {
    const r = Number(rates[c]);
    if (!(r > 0)) continue;
    await db.insert(fxRates).values({ currency: c, rate: String(r), enabled: true, source, updatedAt: new Date().toISOString() })
      .onConflictDoUpdate({ target: fxRates.currency, set: { rate: String(r), source, updatedAt: sql`now()` } });
    updated++;
  }
  ratesCache = null;
  return { updated, source };
}

async function resolveCurrency(requested: unknown): Promise<{ code: string; rate: number; overrides: Record<string, number> }> {
  const map = await loadRates();
  const want = String(requested || 'USD').toUpperCase();
  const row = map.get(want);
  if (row && row.enabled) return { code: want, rate: row.rate, overrides: row.overrides };
  return { code: 'USD', rate: 1, overrides: map.get('USD')?.overrides || {} };
}

export async function convertedPrices(currency: string, rate: number, overrides: Record<string, number>) {
  const usd = await getUsdPrices();
  const out = {} as Record<PaidTier, Record<BillingPeriod, number>>;
  for (const t of PAID_TIERS) {
    out[t] = {} as Record<BillingPeriod, number>;
    for (const p of PERIODS) out[t][p] = convertPrice(usd[t][p], rate, currency, overrides[t + ':' + p]);
  }
  return { usd, prices: out };
}

// ─────────────────────────────────────────────────────────────────────────────
// Code validation (coupons here, referral / creator codes via server/lib/referrals)
// ─────────────────────────────────────────────────────────────────────────────

export type CodeReason = 'invalid' | 'expired' | 'used' | 'wrong_plan' | 'device' | 'not_first' | 'limit';
export type CodeResult =
  | { ok: true; kind: 'coupon' | 'referral' | 'creator'; code: string; label: string; discountPct: number | null; discountAmountUsd: number | null; couponId?: number; duration?: string; durationMonths?: number | null; allowedPlans?: string[] }
  | { ok: false; reason: CodeReason; error: string };

function couponAllowedPlans(c: typeof coupons.$inferSelect): string[] {
  const raw = (c.allowedPlans || c.restrictedToPlan || '').toLowerCase();
  return raw.split(/[\s,|]+/).map((s) => s.replace(/plan$/, '').trim()).filter(Boolean);
}

async function isFirstPurchase(userId: number): Promise<boolean> {
  const [sub] = await db.select({ f: billingSubscriptions.firstPurchaseAt }).from(billingSubscriptions).where(eq(billingSubscriptions.userId, userId)).limit(1);
  if (sub?.f) return false;
  const [tx] = await db.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.status, 'completed'))).limit(1);
  return !tx;
}

async function validateReferralViaModule(code: string, userId: number, deviceId: string): Promise<CodeResult | null> {
  try {
    const modPath = '../lib/referrals.js';
    const mod: any = await import(/* @vite-ignore */ modPath);
    if (typeof mod?.validateReferralCode !== 'function') return null;
    const r: any = await mod.validateReferralCode(code, userId, deviceId);
    if (!r) return null;
    if (r.ok === false || r.valid === false) {
      if (!r.error && !r.reason) return null;
      const reason = (['expired', 'used', 'device', 'not_first', 'invalid'].includes(r.reason) ? r.reason : 'invalid') as CodeReason;
      return { ok: false, reason, error: r.error || 'This code is not valid' };
    }
    const kind = r.kind === 'creator' ? 'creator' : 'referral';
    const pct = Number(r.discountPct ?? r.pct ?? 0) || null;
    const amount = Number(r.amount ?? r.discountAmount ?? 0) || null;
    return { ok: true, kind, code: code.toUpperCase(), label: r.label || code.toUpperCase(), discountPct: pct, discountAmountUsd: amount };
  } catch {
    return null;
  }
}

export async function validateCode(params: { code: string; userId: number | null; deviceId?: string; tier: PersonalTier; period: BillingPeriod }): Promise<CodeResult> {
  const code = sanitizeText(params.code, 64).toUpperCase();
  if (!code) return { ok: false, reason: 'invalid', error: 'Enter a code' };
  const deviceId = sanitizeText(params.deviceId, 128);

  const [coupon] = await db.select().from(coupons).where(eq(coupons.code, code)).limit(1);
  if (coupon) {
    if (!(await getSettingBoolean('enable_coupons', true))) return { ok: false, reason: 'invalid', error: 'Codes are not accepted right now' };
    const now = new Date().toISOString();
    if (!coupon.active) return { ok: false, reason: 'expired', error: 'This code has expired' };
    if (coupon.startDate && coupon.startDate > now) return { ok: false, reason: 'invalid', error: 'This code is not active yet' };
    if (coupon.expiresAt && coupon.expiresAt < now) return { ok: false, reason: 'expired', error: 'This code has expired' };
    if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses) return { ok: false, reason: 'limit', error: 'This code has been fully used' };
    const allowed = couponAllowedPlans(coupon);
    if (allowed.length && !allowed.includes(params.tier) && !allowed.includes('all')) {
      const names = allowed.map((a) => a.charAt(0).toUpperCase() + a.slice(1)).join(' or ');
      return { ok: false, reason: 'wrong_plan', error: 'This code only works on the ' + names + ' plan' };
    }
    if (params.userId && coupon.restrictedToEmail) {
      const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, params.userId)).limit(1);
      if (!u || u.email.toLowerCase() !== coupon.restrictedToEmail.trim().toLowerCase()) return { ok: false, reason: 'invalid', error: 'This code is not valid for your account' };
    }
    if (coupon.oneTimePerUser) {
      if (params.userId) {
        const [mine] = await db.select({ id: couponRedemptions.id }).from(couponRedemptions)
          .where(and(eq(couponRedemptions.couponId, coupon.id), eq(couponRedemptions.userId, params.userId))).limit(1);
        if (mine) return { ok: false, reason: 'used', error: "You've already used this code" };
      }
      if (deviceId) {
        const [dev] = await db.select({ id: couponRedemptions.id, userId: couponRedemptions.userId }).from(couponRedemptions)
          .where(and(eq(couponRedemptions.couponId, coupon.id), eq(couponRedemptions.deviceId, deviceId))).limit(1);
        if (dev && dev.userId !== params.userId) return { ok: false, reason: 'device', error: 'This code has already been used on this device' };
      }
    }
    const pct = coupon.discountType === 'percentage' ? coupon.discountValue : null;
    const amount = coupon.discountType === 'percentage' ? null : coupon.discountValue;
    const off = pct != null ? pct + '% off' : '$' + amount + ' off';
    const duration = coupon.duration || 'once';
    return {
      ok: true, kind: 'coupon', code: coupon.code, label: coupon.code + ' (' + off + ')', discountPct: pct, discountAmountUsd: amount,
      couponId: coupon.id, duration, durationMonths: coupon.durationMonths ?? null, allowedPlans: allowed,
    };
  }

  const ref = params.userId ? await validateReferralViaModule(code, params.userId, deviceId) : null;
  if (ref) {
    if (ref.ok && params.userId && !(await isFirstPurchase(params.userId))) {
      return { ok: false, reason: 'not_first', error: 'Referral and creator codes only work on your first plan purchase' };
    }
    return ref;
  }
  return { ok: false, reason: 'invalid', error: "We couldn't find that code" };
}

function toDiscount(r: CodeResult | null | undefined): CodeDiscount | null {
  if (!r || !r.ok) return null;
  return { kind: r.kind, label: r.label, pct: r.discountPct, amountUsd: r.discountAmountUsd };
}

// ─────────────────────────────────────────────────────────────────────────────
// Quotes
// ─────────────────────────────────────────────────────────────────────────────

type SubRow = typeof billingSubscriptions.$inferSelect;

async function getSub(userId: number): Promise<SubRow | null> {
  try {
    const [s] = await db.select().from(billingSubscriptions).where(eq(billingSubscriptions.userId, userId)).limit(1);
    return s || null;
  } catch { return null; }
}

/** Personal plan state (falls back to users.* for plans bought before billing_subscriptions existed). */
async function currentPlanState(userId: number) {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  const sub = await getSub(userId);
  const now = Date.now();
  const endsAt = u?.subscriptionEndsAt ? new Date(u.subscriptionEndsAt).getTime() : null;
  const userTier = normalizePersonalTier(u?.subscriptionTier);
  const active = userTier !== 'free' && u?.subscriptionStatus === 'active' && (endsAt == null || endsAt > now);
  const tier: PersonalTier = active ? userTier : 'free';
  const period: BillingPeriod = sub && sub.tier === tier ? normalizeBillingPeriod(sub.period) : 'monthly';
  const periodEndMs = active ? (sub?.currentPeriodEnd && sub.tier === tier ? new Date(sub.currentPeriodEnd).getTime() : endsAt) : null;
  const periodStartMs = active && sub?.currentPeriodStart && sub.tier === tier ? new Date(sub.currentPeriodStart).getTime() : null;
  return { user: u, sub, tier, period, periodEndMs, periodStartMs, active };
}

function continuingCoupon(sub: SubRow | null, period: BillingPeriod): CodeDiscount | null {
  if (!sub || sub.discountKind !== 'coupon') return null;
  if (!sub.discountForever && !((sub.discountMonthsLeft ?? 0) > 0)) return null;
  if (period === 'yearly' && !sub.discountForever && (sub.discountMonthsLeft ?? 0) < 12) return null;
  return { kind: 'coupon', label: sub.discountLabel || 'Coupon', pct: sub.discountPct, amountUsd: sub.discountAmountUsd ? Number(sub.discountAmountUsd) : null };
}

async function carriedCouponFor(sub: SubRow | null, tier: PersonalTier, period: BillingPeriod): Promise<CodeDiscount | null> {
  const c = continuingCoupon(sub, period);
  if (!c || !sub?.discountCouponId) return c;
  try {
    const [row] = await db.select().from(coupons).where(eq(coupons.id, sub.discountCouponId)).limit(1);
    if (row) {
      const allowed = couponAllowedPlans(row);
      if (allowed.length && !allowed.includes(tier) && !allowed.includes('all')) return null;
    }
  } catch { /* keep discount */ }
  return c;
}

export interface Quote {
  kind: 'new' | 'upgrade' | 'downgrade' | 'same' | 'cancel';
  email: string;
  currency: string;
  symbol: string;
  decimals: number;
  tier: PersonalTier;
  period: BillingPeriod;
  planName: string;
  price: number;
  chargeToday: number;
  credit: number;
  discount: { kind: string; label: string; code?: string; amount: number; continues: boolean } | null;
  codeError: string | null;
  codeReason: CodeReason | null;
  total: number;
  effectiveAt: string;
  periodEnd: string;
  renewalDate: string;
  renewalPrice: number;
  restartsPeriod: boolean;
  current: { tier: PersonalTier; period: BillingPeriod; price: number; periodEnd: string | null };
  firstPurchase: boolean;
  _code?: CodeResult | null;
  _deviceId?: string;
}

export async function buildQuote(userId: number, input: { tier: unknown; period: unknown; currency: unknown; code?: unknown; deviceId?: unknown }): Promise<Quote> {
  const tier = normalizePersonalTier(input.tier);
  const period = normalizeBillingPeriod(input.period);
  const cur = await resolveCurrency(input.currency);
  const { prices } = await convertedPrices(cur.code, cur.rate, cur.overrides);
  const content = await getContent();
  const state = await currentPlanState(userId);
  const newPrice = tier === 'free' ? 0 : prices[tier][period];
  let currentPrice = state.tier === 'free' ? 0 : prices[state.tier][state.period];
  if (state.sub && state.sub.tier === state.tier && state.sub.currency === cur.code && state.sub.priceMinor > 0) {
    currentPrice = fromMinor(state.sub.priceMinor, cur.code);
  }
  const change = computePlanChange({
    currentTier: state.tier, currentPeriod: state.period, currentPrice,
    periodStartMs: state.periodStartMs, periodEndMs: state.periodEndMs,
    newTier: tier, newPeriod: period, newPrice, currency: cur.code, nowMs: Date.now(),
  });

  const deviceId = sanitizeText(input.deviceId, 128);
  const rawCode = sanitizeText(input.code, 64);
  const codeRes = rawCode && tier !== 'free' ? await validateCode({ code: rawCode, userId, deviceId, tier, period }) : null;
  const firstPurchase = await isFirstPurchase(userId).catch(() => false);
  const opts = { currency: cur.code, rate: cur.rate, period };
  const entered = toDiscount(codeRes);
  const carried = await carriedCouponFor(state.sub, tier, period);
  const charging = change.kind === 'new' || change.kind === 'upgrade';
  const base = charging ? change.chargeToday : change.renewalPrice;
  const best = pickBestDiscount(base, [entered, carried], opts);
  const off = best ? discountAmount(base, best, opts) : 0;
  const enteredWon = !!best && best === entered;
  const cr: any = enteredWon ? codeRes : null;
  const continues = !!best && best.kind === 'coupon' && (enteredWon
    ? cr?.duration === 'forever' || (cr?.duration === 'months' && (cr?.durationMonths ?? 0) > (period === 'yearly' ? 12 : 1))
    : true);
  const renewalOff = continues && best
    ? discountAmount(change.renewalPrice, best, opts)
    : (carried ? discountAmount(change.renewalPrice, carried, opts) : 0);

  return {
    kind: change.kind,
    email: state.user?.email || '',
    currency: cur.code,
    symbol: CURRENCY_SYMBOLS[cur.code] ?? cur.code + ' ',
    decimals: currencyDecimals(cur.code),
    tier, period,
    planName: content.plans[tier].name,
    price: newPrice,
    chargeToday: change.chargeToday,
    credit: change.credit,
    discount: best && (charging || continues) ? { kind: best.kind, label: best.label, code: enteredWon && codeRes?.ok ? codeRes.code : undefined, amount: charging ? off : 0, continues } : null,
    codeError: codeRes && !codeRes.ok ? codeRes.error : null,
    codeReason: codeRes && !codeRes.ok ? codeRes.reason : null,
    total: charging ? roundMoney(Math.max(0, change.chargeToday - off), cur.code) : 0,
    effectiveAt: new Date(change.effectiveAtMs).toISOString(),
    periodEnd: new Date(change.periodEndMs).toISOString(),
    renewalDate: new Date(change.periodEndMs).toISOString(),
    renewalPrice: roundMoney(Math.max(0, change.renewalPrice - renewalOff), cur.code),
    restartsPeriod: change.restartsPeriod,
    current: { tier: state.tier, period: state.period, price: currentPrice, periodEnd: state.periodEndMs ? new Date(state.periodEndMs).toISOString() : null },
    firstPurchase,
    _code: enteredWon ? codeRes : null,
    _deviceId: deviceId,
  };
}

function publicQuote(q: Quote) {
  const { _code, _deviceId, ...rest } = q;
  void _code; void _deviceId;
  return rest;
}

// ─────────────────────────────────────────────────────────────────────────────
// Fulfilment
// ─────────────────────────────────────────────────────────────────────────────

function receiptNumber(): string {
  const d = new Date();
  const ymd = d.getUTCFullYear().toString() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
  return 'R-' + ymd + '-' + Math.random().toString(36).slice(2, 8).toUpperCase();
}

async function fulfil(userId: number, q: Quote, provider: string, providerTransactionId: string): Promise<number> {
  const nowIso = new Date().toISOString();
  const code = q._code && q._code.ok ? q._code : null;
  let receiptId = 0;
  await db.transaction(async (tx) => {
    const [existing] = await tx.select().from(billingSubscriptions).where(eq(billingSubscriptions.userId, userId)).limit(1);
    const periodStart = q.restartsPeriod || !existing?.currentPeriodStart ? nowIso : existing.currentPeriodStart;
    let discount: Partial<typeof billingSubscriptions.$inferInsert> = {};
    if (code && code.kind === 'coupon' && (code.duration === 'forever' || code.duration === 'months')) {
      const used = q.period === 'yearly' ? 12 : 1;
      discount = {
        discountKind: 'coupon', discountLabel: code.label, discountPct: code.discountPct, discountAmountUsd: code.discountAmountUsd != null ? String(code.discountAmountUsd) : null,
        discountCouponId: code.couponId ?? null, discountForever: code.duration === 'forever',
        discountMonthsLeft: code.duration === 'months' ? Math.max(0, (code.durationMonths ?? 1) - used) : null,
      };
    } else if (code) {
      // Once-only coupons and referral / creator codes don't carry over to renewals.
      discount = { discountKind: null, discountLabel: null, discountPct: null, discountAmountUsd: null, discountCouponId: null, discountForever: false, discountMonthsLeft: null };
    } else if (existing?.discountKind === 'coupon' && q.discount && q.restartsPeriod && !existing.discountForever && (existing.discountMonthsLeft ?? 0) > 0) {
      discount = { discountMonthsLeft: Math.max(0, (existing.discountMonthsLeft ?? 0) - (q.period === 'yearly' ? 12 : 1)) };
    }
    const values = {
      userId, tier: q.tier, period: q.period, currency: q.currency, priceMinor: toMinor(q.price, q.currency), status: 'active',
      currentPeriodStart: periodStart, currentPeriodEnd: q.periodEnd, cancelAtPeriodEnd: false, pendingTier: null, pendingPeriod: null,
      firstPurchaseAt: existing?.firstPurchaseAt || nowIso, updatedAt: nowIso, ...discount,
    };
    if (existing) await tx.update(billingSubscriptions).set(values).where(eq(billingSubscriptions.userId, userId));
    else await tx.insert(billingSubscriptions).values(values);

    await tx.update(users).set({
      subscriptionTier: q.tier, subscriptionStatus: 'active', subscriptionEndsAt: q.periodEnd,
      pausedPersonalTier: null, pausedPersonalStatus: null, pausedPersonalRemainingMs: null, pausedPersonalAt: null,
    } as UpdateUser).where(eq(users.id, userId));

    if (code && code.kind === 'coupon' && code.couponId) {
      await tx.insert(couponRedemptions).values({ couponId: code.couponId, userId, deviceId: q._deviceId || null });
      const [upd] = await tx.update(coupons).set({ usedCount: sql`${coupons.usedCount} + 1` })
        .where(eq(coupons.id, code.couponId)).returning({ usedCount: coupons.usedCount, maxUses: coupons.maxUses });
      if (upd && upd.maxUses !== null && upd.usedCount >= upd.maxUses) await tx.update(coupons).set({ active: false }).where(eq(coupons.id, code.couponId));
    }

    await tx.insert(transactions).values({
      userId, amount: toMinor(q.total, q.currency), currency: q.currency, status: 'completed', provider,
      providerTransactionId, couponId: code && code.kind === 'coupon' ? code.couponId ?? null : null,
    }).onConflictDoNothing({ target: transactions.providerTransactionId });

    const [rec] = await tx.insert(billingReceipts).values({
      userId, number: receiptNumber(), description: (q.kind === 'upgrade' ? 'Upgrade to ' : '') + q.planName + ' (' + q.period + ')',
      tier: q.tier, period: q.period, currency: q.currency,
      subtotalMinor: toMinor(q.restartsPeriod ? q.price : q.chargeToday, q.currency),
      discountMinor: toMinor(q.discount?.amount || 0, q.currency),
      creditMinor: toMinor(q.restartsPeriod ? Math.min(q.credit, q.price) : 0, q.currency),
      amountMinor: toMinor(q.total, q.currency),
      codeLabel: q.discount?.label || null, provider, providerTransactionId, status: 'paid',
    }).returning({ id: billingReceipts.id });
    receiptId = rec.id;
  });

  // Referral / creator tracking runs on EVERY payment (credits on the first,
  // creator earnings on each payment in the earning window). Idempotent per transaction id.
  {
    try {
      const modPath = '../lib/referrals.js';
      const mod: any = await import(/* @vite-ignore */ modPath);
      const fn = mod?.recordReferralPurchase;
      const refCode = code && (code.kind === 'referral' || code.kind === 'creator') ? code.code : null;
      if (typeof fn === 'function') await fn({ code: refCode, userId, deviceId: q._deviceId, amountUsd: q.total, currency: q.currency, tier: q.tier, period: q.period, paymentId: providerTransactionId });
    } catch (e) { console.warn('Referral redemption hook failed:', (e as any)?.message || e); }
  }
  await reconcileUserOrgState(userId).catch(() => {});
  return receiptId;
}

/** Applies scheduled changes whose period has ended (downgrade / cancel). */
async function applyDueChanges(userId: number): Promise<void> {
  const sub = await getSub(userId);
  if (!sub || !sub.currentPeriodEnd || sub.status !== 'active') return;
  if (new Date(sub.currentPeriodEnd).getTime() > Date.now()) return;
  const nowIso = new Date().toISOString();
  if (sub.cancelAtPeriodEnd) {
    await db.update(billingSubscriptions).set({ tier: 'free', status: 'canceled', cancelAtPeriodEnd: false, pendingTier: null, pendingPeriod: null, updatedAt: nowIso })
      .where(eq(billingSubscriptions.userId, userId));
  } else if (sub.pendingTier) {
    // The lower plan is what renews; it needs a payment before it is active again.
    await db.update(billingSubscriptions).set({ tier: sub.pendingTier, period: sub.pendingPeriod || sub.period, status: 'renewal_due', pendingTier: null, pendingPeriod: null, priceMinor: 0, updatedAt: nowIso })
      .where(eq(billingSubscriptions.userId, userId));
  } else {
    await db.update(billingSubscriptions).set({ status: 'renewal_due', updatedAt: nowIso }).where(eq(billingSubscriptions.userId, userId));
  }
}

function getAppBaseUrl(req: Request): string {
  const f = process.env.FRONTEND_URL || '';
  if (f) return f.replace(/\/$/, '');
  return req.protocol + '://' + req.get('host');
}

async function startPayment(req: AuthRequest, q: Quote): Promise<{ completed: true; receiptId: number } | { approvalUrl: string; paymentId: string }> {
  const userId = req.userId!;
  if (q.total <= 0) {
    const receiptId = await fulfil(userId, q, q.discount ? 'code' : 'credit', 'FREE-' + userId + '-' + Date.now());
    return { completed: true, receiptId };
  }
  if (!isPayPalConfigured()) {
    throw Object.assign(new Error('Payments are not set up on this server yet. Please try again later.'), { status: 503 });
  }
  const base = getAppBaseUrl(req);
  const back = '/checkout?plan=' + q.tier + '&period=' + q.period + '&currency=' + q.currency;
  const { approvalUrl, paymentId } = await createPayPalOrder({
    amount: q.total.toFixed(q.decimals),
    currency: q.currency,
    returnUrl: base + '/api/pricing/execute',
    cancelUrl: base + back + '&status=cancelled',
    description: q.planName + ' plan (' + q.period + ')',
  });
  const meta = JSON.stringify(q);
  await db.insert(pendingPayments).values({
    userId, orderId: paymentId, tier: q.tier, planType: 'personal|' + q.period, seats: 1,
    couponId: q._code && q._code.ok && q._code.kind === 'coupon' ? q._code.couponId ?? null : null,
    amountCents: toMinor(q.total, q.currency), currency: q.currency, meta, status: 'pending',
  }).onConflictDoUpdate({ target: pendingPayments.orderId, set: { meta, amountCents: toMinor(q.total, q.currency), currency: q.currency, status: 'pending' } });
  return { approvalUrl, paymentId };
}

function sendError(res: Response, e: any, fallback: string) {
  const status = Number(e?.status) || 500;
  if (status >= 500) console.error(fallback, e);
  res.status(status).json({ error: e?.status ? (e?.message || fallback) : fallback });
}

function formatReceipt(r: typeof billingReceipts.$inferSelect) {
  return {
    id: r.id, number: r.number, description: r.description, tier: r.tier, period: r.period, currency: r.currency,
    subtotal: fromMinor(r.subtotalMinor, r.currency), discount: fromMinor(r.discountMinor, r.currency), credit: fromMinor(r.creditMinor, r.currency),
    amount: fromMinor(r.amountMinor, r.currency), codeLabel: r.codeLabel, provider: r.provider, status: r.status, createdAt: r.createdAt,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// /api/pricing
// ─────────────────────────────────────────────────────────────────────────────

const router = Router();
// Billing tables aren't created by the slim Vercel bootstrap; make sure they exist.
router.use(requireSchema(ensureBillingSchema, ensureReferralSchema));

router.get('/plans', async (req: Request, res: Response) => {
  try {
    const cur = await resolveCurrency(req.query.currency);
    const map = await loadRates();
    const { usd, prices } = await convertedPrices(cur.code, cur.rate, cur.overrides);
    const content = await getContent();
    const plans = (['free', 'premium', 'pro'] as PersonalTier[]).map((t) => ({
      id: t,
      ...content.plans[t],
      popular: t === 'premium',
      prices: t === 'free' ? { monthly: 0, yearly: 0 } : prices[t],
      usd: t === 'free' ? { monthly: 0, yearly: 0 } : usd[t],
      savePct: t === 'free' ? 0 : yearlySavingsPct(prices[t].monthly, prices[t].yearly),
    }));
    const enabled = [...map.values()].filter((r) => r.enabled).map((r) => ({ code: r.currency, symbol: CURRENCY_SYMBOLS[r.currency] ?? r.currency + ' ' }));
    res.json({
      currency: cur.code, symbol: CURRENCY_SYMBOLS[cur.code] ?? cur.code + ' ', decimals: currencyDecimals(cur.code),
      currencies: enabled, plans, headline: content.headline, subheadline: content.subheadline, faq: content.faq, compare: content.compare,
      codesEnabled: await getSettingBoolean('enable_coupons', true),
      ratesUpdatedAt: map.get(cur.code)?.updatedAt || null,
    });
  } catch (e) { sendError(res, e, 'Failed to load plans'); }
});

router.post('/validate-code', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const tierIn = normalizePersonalTier(req.body?.plan);
    const tier: PersonalTier = tierIn === 'free' ? 'premium' : tierIn;
    const period = normalizeBillingPeriod(req.body?.period);
    const result = await validateCode({ code: String(req.body?.code || ''), userId: req.userId!, deviceId: req.body?.deviceId, tier, period });
    if (!result.ok) return res.json({ ok: false, error: result.error, reason: result.reason });
    const cur = await resolveCurrency(req.body?.currency);
    const { prices } = await convertedPrices(cur.code, cur.rate, cur.overrides);
    const base = prices[tier as PaidTier][period];
    const amount = discountAmount(base, toDiscount(result), { currency: cur.code, rate: cur.rate, period });
    res.json({
      ok: true, kind: result.kind, code: result.code, label: result.label,
      discountPct: result.discountPct, amount: result.discountAmountUsd, discountAmount: amount,
      newPrice: roundMoney(Math.max(0, base - amount), cur.code), currency: cur.code, error: null,
    });
  } catch (e) { sendError(res, e, 'Failed to check code'); }
});

router.post('/quote', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const q = await buildQuote(req.userId!, { tier: req.body?.plan, period: req.body?.period, currency: req.body?.currency, code: req.body?.code, deviceId: req.body?.deviceId });
    res.json(publicQuote(q));
  } catch (e) { sendError(res, e, 'Failed to price this plan'); }
});

router.post('/checkout', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!req.body?.acceptTerms) return res.status(400).json({ error: 'Please accept the terms to continue' });
    const q = await buildQuote(req.userId!, { tier: req.body?.plan, period: req.body?.period, currency: req.body?.currency, code: req.body?.code, deviceId: req.body?.deviceId });
    if (q.codeError) return res.status(400).json({ error: q.codeError, reason: q.codeReason });
    if (q.kind === 'same') return res.status(400).json({ error: "You're already on this plan" });
    if (q.kind === 'downgrade' || q.kind === 'cancel') return res.status(400).json({ error: 'Downgrades are scheduled from Settings > Billing', kind: q.kind });
    res.json(await startPayment(req, q));
  } catch (e) { sendError(res, e, 'Failed to start checkout'); }
});

router.get('/execute', requireAuth, async (req: AuthRequest, res: Response) => {
  const base = getAppBaseUrl(req);
  const orderId = String(req.query.token || req.query.paymentId || '');
  if (!orderId) return res.redirect(base + '/checkout?status=failed&reason=missing');
  const [intent] = await db.select().from(pendingPayments).where(eq(pendingPayments.orderId, orderId)).limit(1);
  if (!intent || intent.userId !== req.userId || !intent.meta) return res.redirect(base + '/checkout?status=failed&reason=session');
  let q: Quote;
  try { q = JSON.parse(intent.meta) as Quote; } catch { return res.redirect(base + '/checkout?status=failed&reason=session'); }
  const back = base + '/checkout?plan=' + q.tier + '&period=' + q.period + '&currency=' + q.currency;
  if (intent.status === 'paid') {
    const [r] = await db.select({ id: billingReceipts.id }).from(billingReceipts).where(eq(billingReceipts.providerTransactionId, orderId)).limit(1);
    return res.redirect(base + '/checkout/success' + (r ? '?receipt=' + r.id : ''));
  }
  // Claim the intent first so a double redirect can't fulfil twice.
  const claimed = await db.update(pendingPayments).set({ status: 'processing' })
    .where(and(eq(pendingPayments.orderId, orderId), eq(pendingPayments.status, 'pending'))).returning({ id: pendingPayments.id });
  if (!claimed.length) return res.redirect(back + '&status=failed&reason=processing');
  try {
    await capturePayPalOrder(orderId);
  } catch (e) {
    console.error('PayPal capture failed:', e);
    await db.update(pendingPayments).set({ status: 'failed' }).where(eq(pendingPayments.orderId, orderId));
    return res.redirect(back + '&status=failed&reason=declined');
  }
  try {
    const receiptId = await fulfil(req.userId!, q, 'paypal', orderId);
    await db.update(pendingPayments).set({ status: 'paid' }).where(eq(pendingPayments.orderId, orderId));
    res.redirect(base + '/checkout/success?receipt=' + receiptId);
  } catch (e) {
    console.error('Fulfilment failed after capture:', e);
    await db.update(pendingPayments).set({ status: 'captured_unfulfilled' }).where(eq(pendingPayments.orderId, orderId));
    res.redirect(back + '&status=failed&reason=fulfil');
  }
});

router.get('/receipts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid receipt' });
  const [r] = await db.select().from(billingReceipts).where(and(eq(billingReceipts.id, id), eq(billingReceipts.userId, req.userId!))).limit(1);
  if (!r) return res.status(404).json({ error: 'Receipt not found' });
  res.json(formatReceipt(r));
});

// Monthly FX refresh: call from a scheduler with the x-cron-secret header.
router.post('/cron/refresh-rates', async (req: any, res: Response) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers['x-cron-secret'] !== secret) return res.status(401).json({ error: 'Unauthorized cron' });
  try { res.json({ ok: true, ...(await refreshRates()) }); } catch (e: any) { res.status(502).json({ error: e?.message || 'FX refresh failed' }); }
});

// ── Admin ────────────────────────────────────────────────────────────────────

router.get('/admin', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const map = await loadRates();
    const usd = await getUsdPrices();
    const currencies = [...map.values()].sort((a, b) => a.currency.localeCompare(b.currency)).map((r) => {
      const converted: Record<string, number> = {};
      const auto: Record<string, number> = {};
      for (const t of PAID_TIERS) for (const p of PERIODS) {
        converted[t + ':' + p] = convertPrice(usd[t][p], r.rate, r.currency, r.overrides[t + ':' + p]);
        auto[t + ':' + p] = convertPrice(usd[t][p], r.rate, r.currency);
      }
      return { code: r.currency, symbol: CURRENCY_SYMBOLS[r.currency] ?? r.currency + ' ', rate: r.rate, enabled: r.enabled, overrides: r.overrides, converted, auto, source: r.source, updatedAt: r.updatedAt };
    });
    res.json({ content: await getContent(), defaults: DEFAULT_PRICING_CONTENT, prices: usd, currencies, fxKeyConfigured: !!process.env.EXCHANGE_RATE_API_KEY });
  } catch (e) { sendError(res, e, 'Failed to load pricing settings'); }
});

router.put('/admin/content', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const content = sanitizeContent(req.body?.content);
    await upsertSetting(CONTENT_KEY, JSON.stringify(content), 'Pricing page, FAQ and compare table content');
    res.json({ ok: true, content });
  } catch (e) { sendError(res, e, 'Failed to save pricing content'); }
});

router.put('/admin/prices', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    for (const t of PAID_TIERS) for (const p of PERIODS) {
      const v = Number(req.body?.prices?.[t]?.[p]);
      if (!(v > 0) || v > 10000) return res.status(400).json({ error: 'Enter a valid price for ' + t + ' ' + p });
    }
    for (const t of PAID_TIERS) for (const p of PERIODS) {
      await upsertSetting(priceKey(t, p), String(roundMoney(Number(req.body.prices[t][p]), 'USD')), 'USD base price');
    }
    res.json({ ok: true, prices: await getUsdPrices() });
  } catch (e) { sendError(res, e, 'Failed to save prices'); }
});

router.post('/admin/rates/refresh', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try { res.json({ ok: true, ...(await refreshRates()) }); } catch (e: any) { res.status(502).json({ error: 'Could not refresh rates: ' + (e?.message || 'unknown error') }); }
});

router.patch('/admin/currencies/:code', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const code = String(req.params.code || '').toUpperCase();
    if (!(PAYPAL_CURRENCIES as readonly string[]).includes(code)) return res.status(400).json({ error: 'Unsupported currency' });
    await loadRates();
    const [row] = await db.select().from(fxRates).where(eq(fxRates.currency, code)).limit(1);
    if (!row) return res.status(404).json({ error: 'Currency not found' });
    const set: Partial<typeof fxRates.$inferInsert> = {};
    if (typeof req.body?.enabled === 'boolean') {
      if (code === 'USD' && !req.body.enabled) return res.status(400).json({ error: 'USD is the base currency and stays on' });
      set.enabled = req.body.enabled;
    }
    if (req.body?.overrides && typeof req.body.overrides === 'object') {
      const cur = parseOverrides(row.overrides);
      for (const [k, v] of Object.entries(req.body.overrides)) {
        if (!/^(premium|pro):(monthly|yearly)$/.test(k)) continue;
        if (v === null || v === '' || Number(v) <= 0) delete cur[k];
        else cur[k] = roundMoney(Number(v), code);
      }
      set.overrides = JSON.stringify(cur);
    }
    if (Object.keys(set).length) await db.update(fxRates).set(set).where(eq(fxRates.currency, code));
    ratesCache = null;
    res.json({ ok: true });
  } catch (e) { sendError(res, e, 'Failed to update currency'); }
});

function couponPayload(body: any) {
  const pct = body?.discountType === 'percentage';
  const value = Math.round(Number(body?.discountValue));
  if (!Number.isFinite(value) || value <= 0 || (pct && value > 100)) throw Object.assign(new Error('Enter a valid discount'), { status: 400 });
  const duration = ['once', 'months', 'forever'].includes(body?.duration) ? body.duration : 'once';
  const plans = Array.isArray(body?.allowedPlans) ? body.allowedPlans.filter((p: string) => ['premium', 'pro'].includes(p)) : [];
  return {
    discountType: pct ? 'percentage' : 'fixed',
    discountValue: value,
    duration,
    durationMonths: duration === 'months' ? Math.max(1, Math.min(36, Math.round(Number(body?.durationMonths) || 1))) : null,
    allowedPlans: plans.length ? plans.join(',') : null,
    restrictedToPlan: null,
    expiresAt: body?.expiresAt ? String(body.expiresAt) : null,
    maxUses: body?.maxUses ? Math.max(1, Math.round(Number(body.maxUses))) : null,
    oneTimePerUser: body?.oneTimePerUser !== false,
    active: body?.active !== false,
  };
}

router.get('/admin/coupons', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try { res.json(await db.select().from(coupons).orderBy(desc(coupons.createdAt))); } catch (e) { sendError(res, e, 'Failed to load coupons'); }
});

router.post('/admin/coupons', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const code = sanitizeText(req.body?.code, 40).toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) return res.status(400).json({ error: 'Codes use 3-40 letters, numbers, - or _' });
    const [dupe] = await db.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, code)).limit(1);
    if (dupe) return res.status(409).json({ error: 'That code already exists' });
    const [row] = await db.insert(coupons).values({ code, ...couponPayload(req.body) }).returning();
    res.json(row);
  } catch (e) { sendError(res, e, 'Failed to create coupon'); }
});

router.patch('/admin/coupons/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const [row] = await db.update(coupons).set(couponPayload(req.body)).where(eq(coupons.id, id)).returning();
    if (!row) return res.status(404).json({ error: 'Coupon not found' });
    res.json(row);
  } catch (e) { sendError(res, e, 'Failed to update coupon'); }
});

router.delete('/admin/coupons/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const [used] = await db.select({ id: couponRedemptions.id }).from(couponRedemptions).where(eq(couponRedemptions.couponId, id)).limit(1);
    if (used) {
      // Keep purchase history intact: redeemed coupons are switched off instead of deleted.
      await db.update(coupons).set({ active: false }).where(eq(coupons.id, id));
      return res.json({ ok: true, deactivated: true });
    }
    await db.delete(coupons).where(eq(coupons.id, id));
    res.json({ ok: true });
  } catch (e) { sendError(res, e, 'Failed to delete coupon'); }
});

export default router;

// ─────────────────────────────────────────────────────────────────────────────
// /api/billing
// ─────────────────────────────────────────────────────────────────────────────

export const billingRouter = Router();
billingRouter.use(requireAuth);
billingRouter.use(requireSchema(ensureBillingSchema, ensureReferralSchema));

billingRouter.get('/summary', async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    await applyDueChanges(userId);
    const state = await currentPlanState(userId);
    const cur = await resolveCurrency(req.query.currency || state.sub?.currency);
    const { prices } = await convertedPrices(cur.code, cur.rate, cur.overrides);
    const content = await getContent();
    const sub = state.sub;
    let price = state.tier === 'free' ? 0 : prices[state.tier][state.period];
    let priceCurrency = cur.code;
    if (sub && sub.tier === state.tier && sub.priceMinor > 0 && state.active) {
      price = fromMinor(sub.priceMinor, sub.currency);
      priceCurrency = sub.currency;
    }
    const renewTier = normalizePersonalTier(sub?.pendingTier || state.tier);
    const renewPeriod = normalizeBillingPeriod(sub?.pendingPeriod || state.period);
    const carried = await carriedCouponFor(sub, renewTier, renewPeriod);
    const renewBase = renewTier === 'free' ? 0 : prices[renewTier][renewPeriod];
    const renewalPrice = roundMoney(renewBase - (carried ? discountAmount(renewBase, carried, { currency: cur.code, rate: cur.rate, period: renewPeriod }) : 0), cur.code);
    const receipts = await db.select().from(billingReceipts).where(eq(billingReceipts.userId, userId)).orderBy(desc(billingReceipts.createdAt)).limit(50);
    // Billing used to look only at the personal paid subscription, so a plan
    // that comes from an organization, a trial, or a personal plan paused
    // behind an org plan showed "Free" while /api/auth/me (and every limit)
    // said Pro. Use the same effective-plan resolver as the rest of the app
    // and tell the client where the plan comes from.
    let managed: { source: string; tier: PersonalTier; orgName: string | null } | null = null;
    try {
      const eff = await resolveEffectiveUserPlan(userId);
      const effTier = normalizePersonalTier(eff.tier);
      if (tierRank(effTier) > tierRank(state.tier)) {
        const source = eff.source === 'organization' ? 'organization' : eff.status === 'trialing' ? 'trial' : 'granted';
        managed = { source, tier: effTier, orgName: eff.bestOrgName ?? null };
      }
    } catch { /* fall back to the personal plan */ }
    res.json({
      email: state.user?.email || '',
      tier: managed ? managed.tier : state.tier,
      planName: content.plans[managed ? managed.tier : state.tier].name,
      managed,
      personalTier: state.tier,
      period: state.period,
      price, priceCurrency,
      currency: cur.code,
      symbol: CURRENCY_SYMBOLS[cur.code] ?? cur.code + ' ',
      active: state.active,
      renewalDate: state.periodEndMs ? new Date(state.periodEndMs).toISOString() : null,
      renewalPrice,
      cancelAtPeriodEnd: !!sub?.cancelAtPeriodEnd && state.active,
      pending: sub?.pendingTier && state.active
        ? { tier: sub.pendingTier, period: sub.pendingPeriod || sub.period, planName: content.plans[normalizePersonalTier(sub.pendingTier)].name, effectiveAt: sub.currentPeriodEnd }
        : null,
      renewalDue: sub?.status === 'renewal_due' && !state.active && sub.tier !== 'free' ? { tier: sub.tier, period: sub.period } : null,
      discount: sub?.discountKind && carried ? { label: sub.discountLabel, kind: sub.discountKind, monthsLeft: sub.discountMonthsLeft, forever: sub.discountForever } : null,
      receipts: receipts.map(formatReceipt),
      paypalConfigured: isPayPalConfigured(),
    });
  } catch (e) { sendError(res, e, 'Failed to load billing'); }
});

async function ensureSubRow(userId: number) {
  const state = await currentPlanState(userId);
  if (!state.active) throw Object.assign(new Error("You don't have an active paid plan"), { status: 400 });
  const end = state.periodEndMs ? new Date(state.periodEndMs).toISOString() : null;
  if (!state.sub) {
    await db.insert(billingSubscriptions).values({ userId, tier: state.tier, period: state.period, currency: 'USD', priceMinor: 0, status: 'active', currentPeriodEnd: end })
      .onConflictDoNothing();
  } else if (state.sub.tier !== state.tier || state.sub.status !== 'active') {
    await db.update(billingSubscriptions).set({ tier: state.tier, status: 'active', currentPeriodEnd: end }).where(eq(billingSubscriptions.userId, userId));
  }
  return state;
}

billingRouter.post('/change-plan', async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const q = await buildQuote(userId, { tier: req.body?.plan, period: req.body?.period, currency: req.body?.currency, code: req.body?.code, deviceId: req.body?.deviceId });
    if (q.codeError) return res.status(400).json({ error: q.codeError, reason: q.codeReason });
    const nowIso = new Date().toISOString();
    if (q.kind === 'cancel') {
      await ensureSubRow(userId);
      await db.update(billingSubscriptions).set({ cancelAtPeriodEnd: true, pendingTier: null, pendingPeriod: null, updatedAt: nowIso }).where(eq(billingSubscriptions.userId, userId));
      return res.json({ ok: true, scheduled: true, kind: 'cancel', effectiveAt: q.effectiveAt });
    }
    if (q.kind === 'same') {
      // Picking the current plan again undoes a scheduled downgrade / cancellation.
      await db.update(billingSubscriptions).set({ cancelAtPeriodEnd: false, pendingTier: null, pendingPeriod: null, updatedAt: nowIso }).where(eq(billingSubscriptions.userId, userId));
      return res.json({ ok: true, kind: 'same' });
    }
    if (q.kind === 'downgrade') {
      await ensureSubRow(userId);
      await db.update(billingSubscriptions).set({ pendingTier: q.tier, pendingPeriod: q.period, cancelAtPeriodEnd: false, updatedAt: nowIso }).where(eq(billingSubscriptions.userId, userId));
      return res.json({ ok: true, scheduled: true, kind: 'downgrade', effectiveAt: q.effectiveAt });
    }
    if (!req.body?.acceptTerms) return res.status(400).json({ error: 'Please accept the terms to continue' });
    const out = await startPayment(req, q);
    res.json({ ok: true, kind: q.kind, ...out });
  } catch (e) { sendError(res, e, 'Failed to change plan'); }
});

billingRouter.post('/cancel', async (req: AuthRequest, res: Response) => {
  try {
    const state = await ensureSubRow(req.userId!);
    await db.update(billingSubscriptions).set({ cancelAtPeriodEnd: true, pendingTier: null, pendingPeriod: null, updatedAt: new Date().toISOString() }).where(eq(billingSubscriptions.userId, req.userId!));
    res.json({ ok: true, effectiveAt: state.periodEndMs ? new Date(state.periodEndMs).toISOString() : null });
  } catch (e) { sendError(res, e, 'Failed to cancel plan'); }
});

billingRouter.post('/resume', async (req: AuthRequest, res: Response) => {
  try {
    await db.update(billingSubscriptions).set({ cancelAtPeriodEnd: false, pendingTier: null, pendingPeriod: null, updatedAt: new Date().toISOString() }).where(eq(billingSubscriptions.userId, req.userId!));
    res.json({ ok: true });
  } catch (e) { sendError(res, e, 'Failed to update plan'); }
});

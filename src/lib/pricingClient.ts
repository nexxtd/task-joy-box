import { detectCurrency } from '@/lib/location';

export type PlanTier = 'free' | 'premium' | 'pro';
export type BillingPeriod = 'monthly' | 'yearly';

export interface PlanInfo {
  id: PlanTier;
  name: string;
  description: string;
  features: string[];
  badge?: string;
  popular?: boolean;
  prices: Record<BillingPeriod, number>;
  usd: Record<BillingPeriod, number>;
  savePct: number;
}

export interface CompareGroup { heading: string; rows: Array<{ label: string; free: string; premium: string; pro: string }> }

export interface PlansResponse {
  currency: string;
  symbol: string;
  decimals: number;
  currencies: Array<{ code: string; symbol: string }>;
  plans: PlanInfo[];
  headline: string;
  subheadline: string;
  faq: Array<{ q: string; a: string }>;
  compare: CompareGroup[];
  codesEnabled: boolean;
  ratesUpdatedAt: string | null;
}

export interface Quote {
  kind: 'new' | 'upgrade' | 'downgrade' | 'same' | 'cancel';
  email: string;
  currency: string;
  symbol: string;
  decimals: number;
  tier: PlanTier;
  period: BillingPeriod;
  planName: string;
  price: number;
  chargeToday: number;
  credit: number;
  discount: { kind: string; label: string; code?: string; amount: number; continues: boolean } | null;
  codeError: string | null;
  codeReason: string | null;
  total: number;
  effectiveAt: string;
  periodEnd: string;
  renewalDate: string;
  renewalPrice: number;
  restartsPeriod: boolean;
  current: { tier: PlanTier; period: BillingPeriod; price: number; periodEnd: string | null };
  firstPurchase: boolean;
}

export interface AppliedCode {
  code: string;
  label: string;
  kind: string;
}

const CURRENCY_KEY = 'pricing_currency';
const DEVICE_KEY = 'tjb_device_id';

export function getPreferredCurrency(): string {
  try {
    const saved = localStorage.getItem(CURRENCY_KEY);
    if (saved) return saved;
  } catch { /* storage blocked */ }
  return detectCurrency() || 'USD';
}

export function setPreferredCurrency(code: string): void {
  try { localStorage.setItem(CURRENCY_KEY, code); } catch { /* ignore */ }
}

/** A stable per-browser id used for "one use per device" code checks. */
export function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = (crypto as any)?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem(DEVICE_KEY, id as string);
    }
    return id as string;
  } catch {
    return '';
  }
}

export function formatMoney(amount: number, symbol: string, decimals = 2): string {
  const n = Number(amount) || 0;
  return symbol + n.toFixed(decimals);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

async function readJson(res: Response): Promise<any> {
  try { return await res.json(); } catch { return {}; }
}

export async function fetchPlans(currency: string): Promise<PlansResponse> {
  const res = await fetch('/api/pricing/plans?currency=' + encodeURIComponent(currency), { credentials: 'include' });
  const data = await readJson(res);
  if (!res.ok) throw new Error(data.error || 'Could not load plans');
  return data as PlansResponse;
}

export async function postJson<T = any>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  const data = await readJson(res);
  if (!res.ok) {
    const err: any = new Error(data.error || 'Something went wrong. Please try again.');
    err.reason = data.reason;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export async function fetchQuote(input: { plan: PlanTier; period: BillingPeriod; currency: string; code?: string }): Promise<Quote> {
  return postJson<Quote>('/api/pricing/quote', { ...input, deviceId: getDeviceId() });
}

/** Reads ?code=XYZ from the URL (and remembers it for the rest of the session). */
export function getUrlCode(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('code');
    if (p) { sessionStorage.setItem('pricing_code', p.trim().toUpperCase()); return p.trim().toUpperCase(); }
    return sessionStorage.getItem('pricing_code') || '';
  } catch { return ''; }
}

export function rememberCode(code: string | null): void {
  try {
    if (code) sessionStorage.setItem('pricing_code', code);
    else sessionStorage.removeItem('pricing_code');
  } catch { /* ignore */ }
}

export function quoteSentence(q: Quote): string {
  const m = (n: number) => formatMoney(n, q.symbol, q.decimals);
  const per = q.period === 'yearly' ? 'a year' : 'a month';
  const from = formatDate(q.renewalDate);
  switch (q.kind) {
    case 'upgrade':
      return "You'll pay " + m(q.total) + ' today, then ' + m(q.renewalPrice) + ' ' + per + ' from ' + from + '.';
    case 'new':
      return "You'll pay " + m(q.total) + ' today, then ' + m(q.renewalPrice) + ' ' + per + ' from ' + from + '.';
    case 'downgrade':
      return 'Nothing to pay today. Your plan changes to ' + q.planName + ' on ' + formatDate(q.effectiveAt) + ', then ' + m(q.renewalPrice) + ' ' + per + '.';
    case 'cancel':
      return 'You keep your current plan until ' + formatDate(q.effectiveAt) + ', then move to Free.';
    default:
      return "You're already on this plan.";
  }
}

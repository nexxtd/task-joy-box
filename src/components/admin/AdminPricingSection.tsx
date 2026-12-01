import React, { useEffect, useState } from 'react';
import { Loader2, Plus, RefreshCw, Save, Trash2, X } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { PillSwitch } from '@/components/settings/SettingsUI';
import { CustomDatePicker, CustomSelect } from '@/components/shared/CustomPickers';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { cn } from '@/lib/utils';

type Tier = 'free' | 'premium' | 'pro';
type Period = 'monthly' | 'yearly';
interface PlanContent { name: string; description: string; features: string[]; badge?: string }
interface CompareRow { label: string; free: string; premium: string; pro: string }
interface CompareGroup { heading: string; rows: CompareRow[] }
interface Content { headline: string; subheadline: string; plans: Record<Tier, PlanContent>; faq: Array<{ q: string; a: string }>; compare: CompareGroup[] }
interface CurrencyRow {
  code: string; symbol: string; rate: number; enabled: boolean; overrides: Record<string, number>;
  converted: Record<string, number>; auto: Record<string, number>; source: string; updatedAt: string | null;
}
interface Coupon {
  id: number; code: string; discountType: string; discountValue: number; maxUses: number | null; usedCount: number;
  expiresAt: string | null; active: boolean; duration: string | null; durationMonths: number | null; allowedPlans: string | null; restrictedToPlan: string | null; oneTimePerUser: boolean;
}

const COMBOS: Array<[string, string]> = [['premium:monthly', 'Premium / mo'], ['premium:yearly', 'Premium / yr'], ['pro:monthly', 'Pro / mo'], ['pro:yearly', 'Pro / yr']];
const input = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary';
const card = 'rounded-xl border border-border/60 bg-card p-5';

async function api<T = any>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method, credentials: 'include',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data as T;
}

const SectionTitle: React.FC<{ title: string; hint?: string; action?: React.ReactNode }> = ({ title, hint, action }) => (
  <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
    <div>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
    {action}
  </div>
);

const SaveButton: React.FC<{ onClick: () => void; saving: boolean; label?: string }> = ({ onClick, saving, label = 'Save' }) => (
  <button type="button" onClick={onClick} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50">
    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} {label}
  </button>
);

const emptyCoupon = { code: '', discountType: 'percentage', discountValue: '20', plans: [] as string[], duration: 'once', durationMonths: '3', expiresAt: '', maxUses: '', active: true, oneTimePerUser: true };

// Last server answer, kept for the session so reopening the section paints at once.
let pricingCache: { d: any; c: Coupon[] } | null = null;
const toPriceDraft = (d: any) => ({
  premium: { monthly: String(d.prices.premium.monthly), yearly: String(d.prices.premium.yearly) },
  pro: { monthly: String(d.prices.pro.monthly), yearly: String(d.prices.pro.yearly) },
});

export const AdminPricingSection: React.FC = () => {
  const [loading, setLoading] = useState(!pricingCache);
  const [content, setContent] = useState<Content | null>(pricingCache?.d.content ?? null);
  const [defaults, setDefaults] = useState<Content | null>(pricingCache?.d.defaults ?? null);
  const [prices, setPrices] = useState<Record<'premium' | 'pro', Record<Period, string>> | null>(pricingCache ? toPriceDraft(pricingCache.d) : null);
  const [currencies, setCurrencies] = useState<CurrencyRow[]>(pricingCache?.d.currencies ?? []);
  const [coupons, setCoupons] = useState<Coupon[]>(pricingCache?.c ?? []);
  const [saving, setSaving] = useState<string | null>(null);
  const [overrideDraft, setOverrideDraft] = useState<Record<string, string>>({});
  const [couponForm, setCouponForm] = useState<typeof emptyCoupon | null>(null);
  const [editingCouponId, setEditingCouponId] = useState<number | null>(null);

  const load = async () => {
    if (!pricingCache) setLoading(true);
    try {
      const [d, c] = await Promise.all([api<any>('/api/pricing/admin'), api<Coupon[]>('/api/pricing/admin/coupons')]);
      pricingCache = { d, c };
      setContent(d.content);
      setDefaults(d.defaults || null);
      setPrices(toPriceDraft(d));
      setCurrencies(d.currencies);
      setCoupons(c);
    } catch (e: any) {
      toast({ title: 'Could not load pricing settings', description: e?.message, variant: 'destructive' });
    } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const run = async (key: string, fn: () => Promise<void>, ok = 'Saved') => {
    setSaving(key);
    try { await fn(); toast({ title: ok }); }
    catch (e: any) { toast({ title: 'Could not save', description: e?.message || 'Please try again.', variant: 'destructive' }); }
    finally { setSaving(null); }
  };

  const savePrices = () => run('prices', async () => {
    await api('/api/pricing/admin/prices', 'PUT', { prices });
    const d = await api<any>('/api/pricing/admin');
    setCurrencies(d.currencies);
  });

  const saveContent = () => run('content', async () => {
    const r = await api<any>('/api/pricing/admin/content', 'PUT', { content });
    setContent(r.content);
  });

  const refreshRates = () => run('rates', async () => {
    const r = await api<any>('/api/pricing/admin/rates/refresh', 'POST', {});
    const d = await api<any>('/api/pricing/admin');
    setCurrencies(d.currencies);
    toast({ title: 'Rates updated', description: r.updated + ' currencies from ' + r.source });
  }, 'Done');

  const toggleCurrency = async (row: CurrencyRow, enabled: boolean) => {
    const prev = currencies;
    setCurrencies(currencies.map((c) => (c.code === row.code ? { ...c, enabled } : c)));
    try { await api('/api/pricing/admin/currencies/' + row.code, 'PATCH', { enabled }); toast({ title: row.code + (enabled ? ' on' : ' off') }); }
    catch (e: any) { setCurrencies(prev); toast({ title: 'Could not update ' + row.code, description: e?.message, variant: 'destructive' }); }
  };

  const saveOverride = async (row: CurrencyRow, combo: string) => {
    const key = row.code + '|' + combo;
    const raw = overrideDraft[key];
    if (raw === undefined) return;
    const current = row.overrides[combo];
    if ((raw === '' && current == null) || Number(raw) === current) return;
    await run(key, async () => {
      await api('/api/pricing/admin/currencies/' + row.code, 'PATCH', { overrides: { [combo]: raw === '' ? null : Number(raw) } });
      const d = await api<any>('/api/pricing/admin');
      setCurrencies(d.currencies);
      setOverrideDraft((o) => { const n = { ...o }; delete n[key]; return n; });
    }, raw === '' ? 'Override removed' : 'Override saved');
  };

  const openCoupon = (c?: Coupon) => {
    if (!c) { setEditingCouponId(null); setCouponForm({ ...emptyCoupon }); return; }
    setEditingCouponId(c.id);
    setCouponForm({
      code: c.code, discountType: c.discountType === 'percentage' ? 'percentage' : 'fixed', discountValue: String(c.discountValue),
      plans: (c.allowedPlans || c.restrictedToPlan || '').split(/[\s,]+/).filter((p) => p === 'premium' || p === 'pro'),
      duration: c.duration || 'once', durationMonths: String(c.durationMonths || 3), expiresAt: c.expiresAt ? c.expiresAt.slice(0, 10) : '',
      maxUses: c.maxUses ? String(c.maxUses) : '', active: c.active, oneTimePerUser: c.oneTimePerUser,
    });
  };

  const saveCoupon = () => couponForm && run('coupon', async () => {
    const body = {
      code: couponForm.code, discountType: couponForm.discountType, discountValue: Number(couponForm.discountValue),
      allowedPlans: couponForm.plans, duration: couponForm.duration, durationMonths: Number(couponForm.durationMonths),
      expiresAt: couponForm.expiresAt ? new Date(couponForm.expiresAt + 'T23:59:59').toISOString() : null,
      maxUses: couponForm.maxUses ? Number(couponForm.maxUses) : null, active: couponForm.active, oneTimePerUser: couponForm.oneTimePerUser,
    };
    if (editingCouponId) {
      const row = await api<Coupon>('/api/pricing/admin/coupons/' + editingCouponId, 'PATCH', body);
      setCoupons((cs) => cs.map((c) => (c.id === row.id ? row : c)));
    } else {
      const row = await api<Coupon>('/api/pricing/admin/coupons', 'POST', body);
      setCoupons((cs) => [row, ...cs]);
    }
    setCouponForm(null);
    setEditingCouponId(null);
  }, editingCouponId ? 'Coupon updated' : 'Coupon created');

  const deleteCoupon = async (c: Coupon) => {
    if (!(await confirmDialog({ title: 'Delete ' + c.code + '?', description: c.usedCount > 0 ? 'This code has been used, so it will be switched off instead of deleted.' : 'This cannot be undone.', confirmLabel: 'Delete' }))) return;
    const prev = coupons;
    setCoupons(coupons.filter((x) => x.id !== c.id));
    try {
      const r = await api<any>('/api/pricing/admin/coupons/' + c.id, 'DELETE');
      if (r.deactivated) setCoupons(prev.map((x) => (x.id === c.id ? { ...x, active: false } : x)));
      toast({ title: r.deactivated ? 'Coupon switched off' : 'Coupon deleted' });
    } catch (e: any) {
      setCoupons(prev);
      toast({ title: 'Could not delete', description: e?.message, variant: 'destructive' });
    }
  };

  if (loading && !content) return <div className={card}><p className="text-sm text-muted-foreground">Loading current prices and plan text…</p></div>;
  if (!content || !prices) return <div className="py-10 text-center text-sm text-muted-foreground">Pricing settings are unavailable. <button className="text-primary underline" onClick={load}>Retry</button></div>;

  const setPlan = (t: Tier, patch: Partial<PlanContent>) => setContent({ ...content, plans: { ...content.plans, [t]: { ...content.plans[t], ...patch } } });
  const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'never');

  return (
    <div className="space-y-5">
      {/* Base prices */}
      <section className={card}>
        <SectionTitle title="Base prices (USD)" hint="Every other currency is converted from these and rounded to a clean .99 price." action={<SaveButton onClick={savePrices} saving={saving === 'prices'} />} />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {(['premium', 'pro'] as const).flatMap((t) => (['monthly', 'yearly'] as const).map((p) => (
            <label key={t + p} className="text-xs text-muted-foreground">
              {t === 'premium' ? 'Premium' : 'Pro'} {p}
              <div className="relative mt-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                <input inputMode="decimal" className={cn(input, 'pl-6')} value={prices[t][p]} onChange={(e) => setPrices({ ...prices, [t]: { ...prices[t], [p]: e.target.value.replace(/[^0-9.]/g, '') } })} />
              </div>
            </label>
          )))}
        </div>
      </section>

      {/* Currencies */}
      <section className={card}>
        <SectionTitle
          title="Currencies"
          hint="Rates refresh automatically once a month (free open.er-api.com feed, or EXCHANGE_RATE_API_KEY if set). Leave an override blank to use the converted price."
          action={<button onClick={refreshRates} disabled={saving === 'rates'} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50">{saving === 'rates' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh rates now</button>}
        />
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Currency</th>
                <th className="py-2 pr-3 font-medium">Rate</th>
                <th className="py-2 pr-3 font-medium">Updated</th>
                {COMBOS.map(([k, l]) => <th key={k} className="py-2 pr-3 font-medium">{l}</th>)}
                <th className="py-2 font-medium">On</th>
              </tr>
            </thead>
            <tbody>
              {currencies.map((row) => (
                <tr key={row.code} className={cn('border-b border-border/60 last:border-0', !row.enabled && 'opacity-60')}>
                  <td className="py-2 pr-3 font-medium">{row.code} <span className="text-muted-foreground">{row.symbol.trim()}</span></td>
                  <td className="py-2 pr-3 tabular-nums text-muted-foreground">{row.rate.toFixed(row.rate >= 100 ? 1 : 4)}</td>
                  <td className="py-2 pr-3 text-xs text-muted-foreground" title={row.source}>{row.source === 'fallback' ? 'Built-in' : fmtDate(row.updatedAt)}</td>
                  {COMBOS.map(([k]) => {
                    const key = row.code + '|' + k;
                    const val = overrideDraft[key] ?? (row.overrides[k] != null ? String(row.overrides[k]) : '');
                    return (
                      <td key={k} className="py-2 pr-3">
                        <input
                          inputMode="decimal"
                          aria-label={row.code + ' ' + k + ' override'}
                          className={cn('w-24 rounded-md border bg-background px-2 py-1 text-sm tabular-nums outline-none focus:border-primary', row.overrides[k] != null ? 'border-amber-500/60' : 'border-border')}
                          placeholder={String(row.auto[k])}
                          value={val}
                          disabled={row.code === 'USD'}
                          onChange={(e) => setOverrideDraft((o) => ({ ...o, [key]: e.target.value.replace(/[^0-9.]/g, '') }))}
                          onBlur={() => saveOverride(row, k)}
                          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                        />
                      </td>
                    );
                  })}
                  <td className="py-2"><PillSwitch checked={row.enabled} disabled={row.code === 'USD'} onChange={() => toggleCurrency(row, !row.enabled)} label={'Enable ' + row.code} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Page content */}
      <section className={card}>
        <SectionTitle title="Pricing page" hint="Headline, plan cards and FAQ." action={<SaveButton onClick={saveContent} saving={saving === 'content'} />} />
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-xs text-muted-foreground">Headline<input className={cn(input, 'mt-1')} value={content.headline} onChange={(e) => setContent({ ...content, headline: e.target.value })} /></label>
          <label className="text-xs text-muted-foreground">Sub-headline<input className={cn(input, 'mt-1')} value={content.subheadline} onChange={(e) => setContent({ ...content, subheadline: e.target.value })} /></label>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {(['free', 'premium', 'pro'] as Tier[]).map((t) => (
            <div key={t} className="space-y-2 rounded-xl border border-border p-3">
              <p className="text-xs font-semibold capitalize text-muted-foreground">{t}</p>
              <input className={input} placeholder="Name" value={content.plans[t].name} onChange={(e) => setPlan(t, { name: e.target.value })} />
              <input className={input} placeholder="One-line description" value={content.plans[t].description} onChange={(e) => setPlan(t, { description: e.target.value })} />
              <input className={input} placeholder="Badge (e.g. Most popular)" value={content.plans[t].badge || ''} onChange={(e) => setPlan(t, { badge: e.target.value })} />
              <textarea className={cn(input, 'min-h-[120px] resize-y')} placeholder="Features, one per line" value={content.plans[t].features.join('\n')} onChange={(e) => setPlan(t, { features: e.target.value.split('\n') })} />
            </div>
          ))}
        </div>
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold text-muted-foreground">FAQ</p>
            <button onClick={() => setContent({ ...content, faq: [...content.faq, { q: '', a: '' }] })} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"><Plus className="h-3.5 w-3.5" /> Add question</button>
          </div>
          <div className="space-y-2">
            {content.faq.map((f, i) => (
              <div key={i} className="flex gap-2 rounded-xl border border-border p-2">
                <div className="min-w-0 flex-1 space-y-2">
                  <input className={input} placeholder="Question" value={f.q} onChange={(e) => setContent({ ...content, faq: content.faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)) })} />
                  <textarea className={cn(input, 'min-h-[60px] resize-y')} placeholder="Answer" value={f.a} onChange={(e) => setContent({ ...content, faq: content.faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)) })} />
                </div>
                <button aria-label="Remove question" onClick={() => setContent({ ...content, faq: content.faq.filter((_, j) => j !== i) })} className="self-start rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Compare table */}
      <section className={card}>
        <SectionTitle title="Compare plans table" hint="Use yes for a tick, no (or blank) for a dash, anything else shows as a short note. Groups are the app pages from the plans doc." action={<div className="flex items-center gap-2">{defaults && <button type="button" onClick={() => setContent({ ...content, compare: defaults.compare })} className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">Reset to defaults</button>}<SaveButton onClick={saveContent} saving={saving === 'content'} /></div>} />
        <div className="space-y-4">
          {content.compare.map((g, gi) => {
            const setGroup = (patch: Partial<CompareGroup>) => setContent({ ...content, compare: content.compare.map((x, j) => (j === gi ? { ...x, ...patch } : x)) });
            return (
              <div key={gi} className="rounded-xl border border-border p-3">
                <div className="mb-2 flex gap-2">
                  <input className={cn(input, 'font-medium')} placeholder="Group heading" value={g.heading} onChange={(e) => setGroup({ heading: e.target.value })} />
                  <button aria-label="Remove group" onClick={() => setContent({ ...content, compare: content.compare.filter((_, j) => j !== gi) })} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
                </div>
                <div className="space-y-1.5">
                  {g.rows.map((r, ri) => {
                    const setRow = (patch: Partial<CompareRow>) => setGroup({ rows: g.rows.map((x, j) => (j === ri ? { ...x, ...patch } : x)) });
                    return (
                      <div key={ri} className="grid grid-cols-2 gap-1.5 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
                        <input className={cn(input, 'col-span-2 sm:col-span-1')} placeholder="Feature" value={r.label} onChange={(e) => setRow({ label: e.target.value })} />
                        {(['free', 'premium', 'pro'] as const).map((t) => (
                          <input key={t} className={input} placeholder={t} value={r[t]} onChange={(e) => setRow({ [t]: e.target.value } as Partial<CompareRow>)} />
                        ))}
                        <button aria-label="Remove row" onClick={() => setGroup({ rows: g.rows.filter((_, j) => j !== ri) })} className="justify-self-end rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive"><X className="h-4 w-4" /></button>
                      </div>
                    );
                  })}
                </div>
                <button onClick={() => setGroup({ rows: [...g.rows, { label: '', free: '', premium: '', pro: '' }] })} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"><Plus className="h-3.5 w-3.5" /> Add row</button>
              </div>
            );
          })}
          <button onClick={() => setContent({ ...content, compare: [...content.compare, { heading: 'New group', rows: [] }] })} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"><Plus className="h-4 w-4" /> Add group</button>
        </div>
      </section>

      {/* Coupons */}
      <section className={card}>
        <SectionTitle title="Coupons" hint="One code per purchase; the bigger discount wins. Referral and creator codes are managed in Referrals."
          action={!couponForm && <button onClick={() => openCoupon()} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"><Plus className="h-4 w-4" /> New coupon</button>} />
        {couponForm && (
          <div className="mb-4 space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4 animate-in fade-in duration-150 motion-reduce:animate-none">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs text-muted-foreground">Code<input className={cn(input, 'mt-1 uppercase')} value={couponForm.code} disabled={!!editingCouponId} onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })} /></label>
              <div className="text-xs text-muted-foreground">Type
                <CustomSelect className="mt-1 w-full" value={couponForm.discountType} onChange={(v) => setCouponForm({ ...couponForm, discountType: v })}
                  options={[{ value: 'percentage', label: 'Percent off' }, { value: 'fixed', label: 'Amount off (USD)' }]} />
              </div>
              <label className="text-xs text-muted-foreground">{couponForm.discountType === 'percentage' ? 'Percent' : 'Amount (USD)'}<input inputMode="numeric" className={cn(input, 'mt-1')} value={couponForm.discountValue} onChange={(e) => setCouponForm({ ...couponForm, discountValue: e.target.value.replace(/[^0-9]/g, '') })} /></label>
              <div className="text-xs text-muted-foreground">Duration
                <CustomSelect className="mt-1 w-full" value={couponForm.duration} onChange={(v) => setCouponForm({ ...couponForm, duration: v })}
                  options={[{ value: 'once', label: 'Once' }, { value: 'months', label: 'Several months' }, { value: 'forever', label: 'Forever' }]} />
              </div>
              {couponForm.duration === 'months' && (
                <label className="text-xs text-muted-foreground">Months<input inputMode="numeric" className={cn(input, 'mt-1')} value={couponForm.durationMonths} onChange={(e) => setCouponForm({ ...couponForm, durationMonths: e.target.value.replace(/[^0-9]/g, '') })} /></label>
              )}
              <div className="text-xs text-muted-foreground">Expires
                <CustomDatePicker className="mt-1" value={couponForm.expiresAt} clearable placeholder="Never" onChange={(v) => setCouponForm({ ...couponForm, expiresAt: v })} />
              </div>
              <label className="text-xs text-muted-foreground">Max uses<input inputMode="numeric" className={cn(input, 'mt-1')} placeholder="Unlimited" value={couponForm.maxUses} onChange={(e) => setCouponForm({ ...couponForm, maxUses: e.target.value.replace(/[^0-9]/g, '') })} /></label>
              <div className="text-xs text-muted-foreground">Plans
                <div className="mt-1 flex gap-1.5">
                  {(['premium', 'pro'] as const).map((p) => {
                    const on = couponForm.plans.includes(p);
                    return (
                      <button key={p} type="button" aria-pressed={on}
                        onClick={() => setCouponForm({ ...couponForm, plans: on ? couponForm.plans.filter((x) => x !== p) : [...couponForm.plans, p] })}
                        className={cn('rounded-lg border px-3 py-2 text-sm capitalize transition-colors', on ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-muted')}>
                        {p}
                      </button>
                    );
                  })}
                </div>
                <span className="mt-1 block text-[11px]">{couponForm.plans.length ? '' : 'All paid plans'}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-5 text-sm">
              <div className="flex items-center gap-2"><PillSwitch checked={couponForm.active} onChange={() => setCouponForm({ ...couponForm, active: !couponForm.active })} label="Active" /> Active</div>
              <div className="flex items-center gap-2"><PillSwitch checked={couponForm.oneTimePerUser} onChange={() => setCouponForm({ ...couponForm, oneTimePerUser: !couponForm.oneTimePerUser })} label="Once per person and device" /> Once per person and device</div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => { setCouponForm(null); setEditingCouponId(null); }} className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium hover:bg-muted">Cancel</button>
              <SaveButton onClick={saveCoupon} saving={saving === 'coupon'} label={editingCouponId ? 'Save coupon' : 'Create coupon'} />
            </div>
          </div>
        )}
        {coupons.length === 0 ? <p className="text-sm text-muted-foreground">No coupons yet.</p> : (
          <ul className="divide-y divide-border">
            {coupons.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    <span className="font-mono">{c.code}</span>
                    {!c.active && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">Off</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {c.discountType === 'percentage' ? c.discountValue + '% off' : '$' + c.discountValue + ' off'}
                    {' · '}{c.duration === 'forever' ? 'forever' : c.duration === 'months' ? c.durationMonths + ' months' : 'once'}
                    {' · '}{(c.allowedPlans || c.restrictedToPlan) ? (c.allowedPlans || c.restrictedToPlan) : 'all plans'}
                    {' · '}used {c.usedCount}{c.maxUses ? '/' + c.maxUses : ''}
                    {c.expiresAt ? ' · expires ' + fmtDate(c.expiresAt) : ''}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => openCoupon(c)} className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">Edit</button>
                  <button aria-label={'Delete ' + c.code} onClick={() => deleteCoupon(c)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default AdminPricingSection;

import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Building2, Check, CreditCard, Loader2, Lock, RefreshCw, Tag, Users, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Checkbox } from '@/components/ui/checkbox';
import { PeriodSwitch } from '@/components/pricing/PricingControls';
import { cn } from '@/lib/utils';
import { TermsLink } from '@/components/legal/TermsOfService';
import { type BillingPeriod, formatDate } from '@/lib/pricingClient';

/** Mirrors server/lib/pricing.ts (calculateCheckoutPricing); the server re-prices on payment. */
const YEARLY = 0.8;
const FAMILY_SEATS = 5;
const schoolRate = (n: number) => (n <= 20 ? 4.0 : n <= 50 ? 3.5 : n <= 100 ? 3.0 : n <= 250 ? 2.5 : 2.0);
const round = (n: number) => Math.round(n * 100) / 100;
const usd = (n: number) => '$' + n.toFixed(2);

interface Coupon { code: string; discountType: 'percentage' | 'fixed'; discountValue: number; discountLabel: string }

const Row: React.FC<{ label: React.ReactNode; value: React.ReactNode; muted?: boolean; accent?: boolean }> = ({ label, value, muted, accent }) => (
  <div className={cn('flex items-start justify-between gap-3 text-sm', muted && 'text-muted-foreground', accent && 'text-emerald-700 dark:text-emerald-400')}>
    <span className="min-w-0">{label}</span>
    <span className="shrink-0 tabular-nums">{value}</span>
  </div>
);

const OrgCheckout: React.FC = () => {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const type: 'family' | 'school' = params.get('type') === 'school' ? 'school' : 'family';
  const [period, setPeriod] = useState<BillingPeriod>(params.get('period') === 'yearly' ? 'yearly' : 'monthly');
  const [seats, setSeats] = useState(() => Math.max(10, Math.min(1000, parseInt(params.get('seats') || '25', 10) || 25)));
  const [familyMonthly, setFamilyMonthly] = useState(14.99);
  const [method, setMethod] = useState<'paypal' | 'card'>('paypal');
  const [terms, setTerms] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const [codeValue, setCodeValue] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [coupon, setCoupon] = useState<Coupon | null>(null);

  useEffect(() => {
    fetch('/api/payment/pricing').then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (d?.family?.price != null) setFamilyMonthly(Number(d.family.price));
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const next = new URLSearchParams(params);
    next.set('type', type); next.set('period', period); next.set('seats', String(type === 'family' ? FAMILY_SEATS : seats));
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, seats]);

  const calc = useMemo(() => {
    const n = type === 'family' ? FAMILY_SEATS : seats;
    const monthlyBase = type === 'family' ? familyMonthly : round(schoolRate(n) * n);
    const mult = period === 'yearly' ? YEARLY : 1;
    const monthlyEq = round(monthlyBase * mult);
    const subtotal = period === 'yearly' ? round(monthlyEq * 12) : monthlyEq;
    const fullPrice = period === 'yearly' ? round(monthlyBase * 12) : monthlyBase;
    const discount = !coupon ? 0 : coupon.discountType === 'percentage'
      ? round(subtotal * (coupon.discountValue / 100))
      : Math.min(subtotal, coupon.discountValue);
    return { n, monthlyBase, monthlyEq, subtotal, fullPrice, discount, total: Math.max(0, round(subtotal - discount)), perSeat: round((type === 'family' ? familyMonthly / FAMILY_SEATS : schoolRate(n)) * mult) };
  }, [type, seats, familyMonthly, period, coupon]);

  const renewal = new Date(Date.now() + (period === 'yearly' ? 365 : 30) * 86400000).toISOString();
  const planName = type === 'family' ? 'Family Plan' : 'School Plan';

  const applyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = codeValue.trim().toUpperCase();
    if (!code) { setCodeError('Enter a code'); return; }
    setCodeBusy(true); setCodeError(null);
    try {
      const res = await fetch('/api/payment/validate-coupon', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, plan: planName, tier: 'pro', planType: type }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setCodeError(d.error || 'This code is not valid'); return; }
      setCoupon(d); setCodeValue('');
    } catch { setCodeError('Could not check this code'); } finally { setCodeBusy(false); }
  };

  const pay = async () => {
    if (!terms) { setPayError('Please accept the terms to continue.'); return; }
    setPaying(true); setPayError(null);
    try {
      const res = await fetch('/api/payment/create-checkout-session', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier: 'pro', paymentMethod: method, billingPeriod: period, planType: type, seats: calc.n, couponCode: coupon?.code || undefined }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((d.error || "Your payment didn't go through.") + (d.details ? ' (' + d.details + ')' : ''));
      if (d.approvalUrl) { window.location.href = d.approvalUrl; return; }
      throw new Error('The payment provider did not return a payment link.');
    } catch (e: any) {
      setPayError(e?.message || "Your payment didn't go through. Please try again.");
      setPaying(false);
    }
  };

  const card = 'rounded-xl border border-border/60 bg-card p-6';
  const per = period === 'yearly' ? 'year' : 'month';

  const summary = (
    <aside className="rounded-xl border border-border/60 bg-card p-6 shadow-sm sm:p-7 lg:sticky lg:top-6">
      <h2 className="mb-4 text-base font-semibold text-foreground">Order summary</h2>
      <div className="space-y-2.5">
        <Row label={<span className="font-medium text-foreground">{planName}, {period}</span>} value={usd(calc.fullPrice)} />
        <Row muted label={calc.n + ' Pro seats at ' + usd(calc.perSeat) + ' a seat each month'} value="" />
        {period === 'yearly' && calc.fullPrice > calc.subtotal && <Row accent label="Yearly saving (20%)" value={'-' + usd(round(calc.fullPrice - calc.subtotal))} />}
        {coupon && calc.discount > 0 && <Row accent label={coupon.discountLabel} value={'-' + usd(calc.discount)} />}
        <div className="pt-1">
          {coupon ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm">
              <span className="flex min-w-0 items-center gap-2 text-emerald-800 dark:text-emerald-300"><Check className="h-4 w-4 shrink-0" /><span className="truncate font-medium">{coupon.code}</span></span>
              <button type="button" onClick={() => setCoupon(null)} className="rounded-md px-2 py-0.5 text-xs font-medium text-muted-foreground hover:text-foreground">Remove</button>
            </div>
          ) : !codeOpen ? (
            <button type="button" onClick={() => setCodeOpen(true)} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"><Tag className="h-3.5 w-3.5" /> Have a code?</button>
          ) : (
            <form onSubmit={applyCode} className="space-y-1.5">
              <div className="flex items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <input autoFocus value={codeValue} onChange={(e) => { setCodeValue(e.target.value.toUpperCase()); setCodeError(null); }} placeholder="Coupon code" aria-label="Code" maxLength={64}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 pr-8 text-sm uppercase tracking-wide outline-none placeholder:normal-case placeholder:tracking-normal focus:border-primary" />
                  {codeValue && <button type="button" aria-label="Clear code" onClick={() => setCodeValue('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>}
                </div>
                <button type="submit" disabled={codeBusy || !codeValue.trim()} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50">
                  {codeBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Apply
                </button>
              </div>
              {codeError && <p role="alert" className="text-xs text-destructive">{codeError}</p>}
            </form>
          )}
        </div>
        <div className="my-2 border-t border-border" />
        <Row label={<span className="font-semibold text-foreground">Total due today</span>} value={<span className="text-base font-bold text-foreground">{usd(calc.total)}</span>} />
        <p className="pt-1 text-xs leading-relaxed text-muted-foreground">Renews {formatDate(renewal)} at {usd(calc.subtotal)} a {per}. Charged in USD; the final amount is confirmed on PayPal.</p>
        <div className="mt-3 space-y-2 rounded-xl bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
          <p><span className="font-semibold text-foreground">Changing seats later?</span> Add or remove seats from the organization page; you only pay the difference.</p>
          <p><span className="font-semibold text-foreground">Referral credits</span> aren't applied at checkout.</p>
        </div>
      </div>
    </aside>
  );

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="w-full px-4 md:px-8 py-6">
        <Link to={'/pricing?period=' + period} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to pricing
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-foreground">Checkout</h1>
        <p className="mt-1 text-sm font-medium text-muted-foreground">Review your plan, pay securely and you're done.</p>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="order-1 lg:order-2">{summary}</div>

          <div className="order-2 space-y-4 lg:order-1">
            {payError && (
              <div role="alert" className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <div className="min-w-0 flex-1">
                  <p className="text-foreground">{payError}</p>
                  <button onClick={pay} disabled={paying} className="mt-2 inline-flex items-center gap-1.5 font-medium text-primary hover:underline disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" /> Try again</button>
                </div>
              </div>
            )}

            <section className={card}>
              <h2 className="text-base font-semibold text-foreground">Account</h2>
              <p className="mt-1 truncate text-sm font-medium text-foreground">{user?.email}</p>
              <p className="mt-1 text-xs text-muted-foreground">You become the organization owner.</p>
            </section>

            <section className={cn(card, 'space-y-4')}>
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', type === 'family' ? 'bg-primary/10' : 'bg-emerald-500/10')}>
                    {type === 'family' ? <Users className="h-5 w-5 text-primary" /> : <Building2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">Plan</h2>
                    <p className="text-sm font-medium text-foreground">{planName} · {calc.n} Pro seats</p>
                  </div>
                </div>
                <Link to={'/pricing?period=' + period} className="shrink-0 text-sm font-medium text-primary hover:underline">Change</Link>
              </div>
              <PeriodSwitch value={period} onChange={setPeriod} savePct={20} />
              {type === 'school' && (
                <div className="space-y-2 rounded-2xl border border-border bg-muted/30 p-4">
                  <div className="flex items-center justify-between">
                    <label htmlFor="org-seats" className="text-xs font-bold text-foreground">Seats</label>
                    <input id="org-seats" type="number" min={10} max={1000} value={seats}
                      onChange={(e) => setSeats(Math.max(10, Math.min(1000, parseInt(e.target.value, 10) || 10)))}
                      className="w-20 rounded-lg border border-border bg-background px-2 py-1 text-center text-sm font-bold outline-none focus:border-primary" />
                  </div>
                  <input type="range" min={10} max={250} step={5} value={Math.min(250, seats)} onChange={(e) => setSeats(parseInt(e.target.value, 10))} className="w-full cursor-pointer accent-emerald-500" aria-label="Seats" />
                </div>
              )}
            </section>

            <section className={cn(card, 'space-y-4')}>
              <h2 className="text-base font-semibold text-foreground">Payment details</h2>
              <div role="radiogroup" aria-label="Payment method" className="space-y-2">
                {(['paypal', 'card'] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)}
                    className={cn('flex w-full items-center justify-between rounded-2xl border-2 p-4 text-left transition-colors', method === m ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/30')}>
                    <span className="flex items-center gap-2 text-sm font-bold">
                      {m === 'paypal' ? <span className="rounded-md bg-[#003087] px-2 py-0.5 text-xs font-bold text-white">PayPal</span> : <><CreditCard className="h-4 w-4" /> Debit or credit card</>}
                    </span>
                    <span className={cn('flex h-5 w-5 items-center justify-center rounded-full border-2', method === m ? 'border-primary' : 'border-muted-foreground')}>
                      {method === m && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
                    </span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {method === 'card' ? 'Cards are processed securely on the next screen via PayPal guest checkout. No PayPal account needed and card details are never stored by us.' : "You'll confirm the payment on PayPal."}
              </p>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm text-foreground">
                <Checkbox checked={terms} onCheckedChange={(v) => { setTerms(v === true); if (v) setPayError(null); }} className="mt-0.5" />
                <span>I agree to the <TermsLink />. My plan renews at the price shown unless I cancel.</span>
              </label>
              <button type="button" onClick={pay} disabled={paying}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50">
                {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />} Pay {usd(calc.total)}
              </button>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OrgCheckout;

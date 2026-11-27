import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CreditCard, Loader2, Receipt, RefreshCw, Tag } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { toast } from '@/hooks/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { CodeBox, CurrencySelect, PeriodSwitch, type CodeCheckResult } from '@/components/pricing/PricingControls';
import { cn } from '@/lib/utils';
import {
  type AppliedCode, type BillingPeriod, type PlanTier, type PlansResponse, type Quote,
  fetchPlans, fetchQuote, formatDate, formatMoney, getDeviceId, getPreferredCurrency, postJson, quoteSentence, rememberCode,
} from '@/lib/pricingClient';

interface BillingReceipt {
  id: number; number: string; description: string; currency: string; amount: number; discount: number; credit: number;
  codeLabel: string | null; status: string; createdAt: string;
}

interface BillingSummary {
  email: string;
  tier: PlanTier;
  planName: string;
  period: BillingPeriod;
  price: number;
  priceCurrency: string;
  currency: string;
  symbol: string;
  active: boolean;
  renewalDate: string | null;
  renewalPrice: number;
  cancelAtPeriodEnd: boolean;
  pending: { tier: string; period: string; planName: string; effectiveAt: string | null } | null;
  renewalDue: { tier: string; period: string } | null;
  discount: { label: string | null; kind: string; monthsLeft: number | null; forever: boolean } | null;
  receipts: BillingReceipt[];
  paypalConfigured: boolean;
}

const fmt = (n: number, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n); } catch { return currency + ' ' + n.toFixed(2); }
};

/** Popup that previews a plan change (prorated charge or scheduled downgrade) before confirming. */
const PlanChangeDialog: React.FC<{
  open: boolean;
  onOpenChange: (v: boolean) => void;
  summary: BillingSummary;
  plans: PlansResponse | null;
  currency: string;
  initialCode: AppliedCode | null;
  onDone: () => void;
}> = ({ open, onOpenChange, summary, plans, currency, initialCode, onDone }) => {
  const navigate = useNavigate();
  const [tier, setTier] = useState<PlanTier>(summary.tier === 'pro' ? 'premium' : summary.tier === 'premium' ? 'pro' : 'premium');
  const [period, setPeriod] = useState<BillingPeriod>(summary.period);
  const [code, setCode] = useState<AppliedCode | null>(initialCode);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (open) { setCode(initialCode); setError(null); } }, [open, initialCode]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchQuote({ plan: tier, period, currency, code: code?.code })
      .then((q) => { if (!cancelled) setQuote(q); })
      .catch((e) => { if (!cancelled) setError(e?.message || 'Could not price this change'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, tier, period, currency, code?.code]);

  const m = (n: number) => formatMoney(n, quote?.symbol || '$', quote?.decimals ?? 2);

  const confirm = async () => {
    if (!quote) return;
    setSaving(true);
    setError(null);
    try {
      const r = await postJson<any>('/api/billing/change-plan', { plan: tier, period, currency, code: code?.code, deviceId: getDeviceId(), acceptTerms: true });
      if (r.approvalUrl) { window.location.href = r.approvalUrl; return; }
      if (r.completed) {
        rememberCode(null);
        toast({ title: 'Plan updated', description: 'Your new plan is active.' });
        onOpenChange(false);
        navigate('/checkout/success?receipt=' + r.receiptId);
        return;
      }
      toast({
        title: r.kind === 'cancel' ? 'Plan will cancel' : r.kind === 'same' ? 'Saved' : 'Plan change scheduled',
        description: r.effectiveAt ? 'Takes effect on ' + formatDate(r.effectiveAt) + '. Nothing to pay today.' : 'Your plan is unchanged.',
      });
      onOpenChange(false);
      onDone();
    } catch (e: any) {
      setError(e?.message || 'Could not change your plan. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const onApplyCode = (r: CodeCheckResult | null) => setCode(r ? { code: r.code, label: r.label, kind: r.kind } : null);
  const savePct = plans?.plans.find((p) => p.id === tier)?.savePct || 0;
  const charging = quote && (quote.kind === 'upgrade' || quote.kind === 'new');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Change plan</DialogTitle>
          <DialogDescription>Upgrades start now. Downgrades start at the end of your current period.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div role="radiogroup" aria-label="Plan" className="grid grid-cols-3 gap-2">
            {(plans?.plans || []).map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={tier === p.id}
                onClick={() => setTier(p.id)}
                className={cn('rounded-xl border px-2 py-2.5 text-center transition-colors duration-150',
                  tier === p.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted')}
              >
                <span className="block text-sm font-medium text-foreground">{p.name}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {p.id === 'free' ? formatMoney(0, plans!.symbol, plans!.decimals) : formatMoney(p.prices[period], plans!.symbol, plans!.decimals)}
                  {p.id === summary.tier ? ' · current' : ''}
                </span>
              </button>
            ))}
          </div>
          {tier !== 'free' && <PeriodSwitch value={period} onChange={setPeriod} savePct={savePct} />}
          {tier !== 'free' && (plans?.codesEnabled ?? true) && (
            <CodeBox plan={tier} period={period} currency={currency} applied={code} onApply={onApplyCode} externalError={quote?.codeError} />
          )}
          <div className={cn('rounded-xl border border-border bg-muted/30 p-3 text-sm transition-opacity duration-150', loading && 'opacity-60')}>
            {loading && !quote ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : quote && (
              <div className="space-y-1.5">
                {charging && (
                  <>
                    <div className="flex justify-between gap-3"><span className="text-muted-foreground">{quote.restartsPeriod ? quote.planName + ' (' + period + ')' : 'Prorated difference'}</span><span>{m(quote.restartsPeriod ? quote.price : quote.chargeToday)}</span></div>
                    {quote.restartsPeriod && quote.credit > 0 && <div className="flex justify-between gap-3 text-muted-foreground"><span>Unused time credited</span><span>-{m(Math.min(quote.credit, quote.price))}</span></div>}
                    {quote.discount && quote.discount.amount > 0 && <div className="flex justify-between gap-3 text-emerald-700 dark:text-emerald-400"><span>{quote.discount.label}</span><span>-{m(quote.discount.amount)}</span></div>}
                    <div className="flex justify-between gap-3 border-t border-border pt-1.5 font-semibold"><span>Total today</span><span>{m(quote.total)}</span></div>
                  </>
                )}
                <p className="text-xs text-foreground">{quoteSentence(quote)}</p>
              </div>
            )}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {charging && <p className="text-[11px] text-muted-foreground">By confirming you agree to the terms of service. Referral credits are spent in Settings &gt; Referrals.</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => onOpenChange(false)} className="rounded-xl border border-border px-4 py-2 text-sm font-medium hover:bg-muted">Back</button>
            <button
              type="button"
              disabled={saving || loading || !quote || !!quote?.codeError}
              onClick={confirm}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {!quote ? 'Confirm' : charging ? (quote.total > 0 ? 'Pay ' + m(quote.total) : 'Confirm') : quote.kind === 'same' ? 'Keep this plan' : quote.kind === 'cancel' ? 'Cancel at period end' : 'Schedule change'}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const BillingSection: React.FC = () => {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  const [currency, setCurrency] = useState(getPreferredCurrency());
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [plans, setPlans] = useState<PlansResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [changeOpen, setChangeOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [code, setCode] = useState<AppliedCode | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, p] = await Promise.all([
        fetch('/api/billing/summary?currency=' + encodeURIComponent(currency), { credentials: 'include' }).then(async (r) => {
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.error || 'Could not load billing');
          return d as BillingSummary;
        }),
        fetchPlans(currency),
      ]);
      setSummary(s);
      setPlans(p);
    } catch (e: any) {
      setError(e?.message || 'Could not load billing');
    } finally {
      setLoading(false);
    }
  }, [currency]);

  useEffect(() => { void load(); }, [load]);

  const afterChange = async () => { await load(); await refreshUser().catch(() => {}); };

  const cancelPlan = async () => {
    if (!summary) return;
    const ok = await confirmDialog({
      title: 'Cancel your plan?',
      description: 'You keep ' + summary.planName + ' until ' + formatDate(summary.renewalDate) + ', then move to Free. No refund for the current period.',
      confirmLabel: 'Cancel plan',
      cancelLabel: 'Keep plan',
    });
    if (!ok) return;
    const prev = summary;
    setSummary({ ...summary, cancelAtPeriodEnd: true, pending: null });
    setBusy(true);
    try {
      await postJson('/api/billing/cancel', {});
      toast({ title: 'Plan cancelled', description: 'You keep your plan until ' + formatDate(prev.renewalDate) + '.' });
      await afterChange();
    } catch (e: any) {
      setSummary(prev);
      toast({ title: 'Could not cancel', description: e?.message || 'Please try again.', variant: 'destructive' });
    } finally { setBusy(false); }
  };

  const resume = async () => {
    if (!summary) return;
    const prev = summary;
    setSummary({ ...summary, cancelAtPeriodEnd: false, pending: null });
    setBusy(true);
    try {
      await postJson('/api/billing/resume', {});
      toast({ title: 'Saved', description: 'Your plan will renew as normal.' });
      await afterChange();
    } catch (e: any) {
      setSummary(prev);
      toast({ title: 'Could not update', description: e?.message || 'Please try again.', variant: 'destructive' });
    } finally { setBusy(false); }
  };

  if (loading && !summary) {
    return <div className="space-y-3">{[0, 1].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl border border-border bg-card motion-reduce:animate-none" />)}</div>;
  }
  if (error && !summary) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-center">
        <p className="text-sm text-muted-foreground">{error}</p>
        <button onClick={load} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"><RefreshCw className="h-4 w-4" /> Try again</button>
      </div>
    );
  }
  if (!summary) return null;

  const paid = summary.active && summary.tier !== 'free';
  const per = summary.period === 'yearly' ? 'year' : 'month';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Billing</h2>
          <p className="text-sm text-muted-foreground">Your plan, payments and receipts.</p>
        </div>
        {plans && <CurrencySelect value={currency} currencies={plans.currencies} onChange={setCurrency} />}
      </div>

      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10"><CreditCard className="h-5 w-5 text-primary" /></div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Current plan</p>
              <p className="text-base font-semibold text-foreground">
                {summary.planName}
                {paid && <span className="ml-2 text-sm font-normal text-muted-foreground">{fmt(summary.price, summary.priceCurrency)} / {per}</span>}
              </p>
              {paid && !summary.cancelAtPeriodEnd && !summary.pending && summary.renewalDate && (
                <p className="mt-0.5 text-sm text-muted-foreground">Renews {formatDate(summary.renewalDate)} at {fmt(summary.renewalPrice, summary.currency)}</p>
              )}
              {paid && summary.cancelAtPeriodEnd && (
                <p className="mt-0.5 text-sm text-amber-700 dark:text-amber-400">Cancels on {formatDate(summary.renewalDate)}, then Free</p>
              )}
              {paid && summary.pending && (
                <p className="mt-0.5 text-sm text-amber-700 dark:text-amber-400">Changes to {summary.pending.planName} ({summary.pending.period}) on {formatDate(summary.pending.effectiveAt)}</p>
              )}
              {summary.discount && (
                <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-700 dark:text-emerald-400">
                  <Tag className="h-3 w-3" /> {summary.discount.label}{summary.discount.forever ? ' (ongoing)' : summary.discount.monthsLeft ? ' (' + summary.discount.monthsLeft + ' more months)' : ''}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(summary.cancelAtPeriodEnd || summary.pending) && paid && (
              <button disabled={busy} onClick={resume} className="rounded-xl border border-border px-3.5 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50">Keep current plan</button>
            )}
            <button
              onClick={() => (paid ? setChangeOpen(true) : navigate('/pricing'))}
              className="rounded-xl bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90"
            >
              {paid ? 'Change plan' : 'Upgrade'}
            </button>
            {paid && !summary.cancelAtPeriodEnd && (
              <button disabled={busy} onClick={cancelPlan} className="rounded-xl border border-border px-3.5 py-2 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50">Cancel plan</button>
            )}
          </div>
        </div>

        {summary.renewalDue && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
            <span>Your plan period ended. Renew to keep your {summary.renewalDue.tier} features.</span>
            <Link to={'/checkout?plan=' + summary.renewalDue.tier + '&period=' + summary.renewalDue.period + '&currency=' + currency} className="font-medium text-primary hover:underline">Renew</Link>
          </div>
        )}

        <div className="mt-4 border-t border-border pt-4">
          {codeOpen || code ? (
            <div className="max-w-md space-y-2">
              <CodeBox
                plan={paid ? (summary.tier === 'pro' ? 'pro' : 'premium') : 'premium'}
                alsoTry={['pro']}
                period={summary.period}
                currency={currency}
                applied={code}
                startOpen
                onApply={(r: CodeCheckResult | null) => setCode(r ? { code: r.code, label: r.label, kind: r.kind } : null)}
              />
              {code && (
                <p className="text-xs text-muted-foreground">
                  The code applies to your next purchase.{' '}
                  <button className="font-medium text-primary hover:underline" onClick={() => (paid ? setChangeOpen(true) : navigate('/pricing?code=' + encodeURIComponent(code.code)))}>
                    {paid ? 'Change plan with this code' : 'Choose a plan'}
                  </button>
                </p>
              )}
            </div>
          ) : (
            <button onClick={() => setCodeOpen(true)} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"><Tag className="h-3.5 w-3.5" /> Add a code</button>
          )}
          <p className="mt-2 text-xs text-muted-foreground">Referral credits are spent in <Link to="/settings?tab=referrals" className="text-primary hover:underline">Settings &gt; Referrals</Link>.</p>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground"><Receipt className="h-4 w-4" /> Payment history</h3>
        {summary.receipts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {summary.receipts.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{r.description}</p>
                  <p className="text-xs text-muted-foreground">{formatDate(r.createdAt)} · <span className="font-mono">{r.number}</span>{r.codeLabel ? ' · ' + r.codeLabel : ''}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="tabular-nums font-medium">{fmt(r.amount, r.currency)}</span>
                  <Link to={'/checkout/success?receipt=' + r.id} className="text-xs font-medium text-primary hover:underline">Receipt</Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {paid && (
        <PlanChangeDialog
          open={changeOpen}
          onOpenChange={setChangeOpen}
          summary={summary}
          plans={plans}
          currency={currency}
          initialCode={code}
          onDone={afterChange}
        />
      )}
    </div>
  );
};

export default BillingSection;

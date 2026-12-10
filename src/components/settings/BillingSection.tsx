import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, CreditCard, Receipt, Tag } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { toast } from '@/hooks/use-toast';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { CurrencySelect } from '@/components/pricing/PricingControls';
import { fetchSectionJson, SectionError, SectionHeader, SectionSkeleton } from '@/components/settings/SectionState';
import {
  type BillingPeriod, type PlanTier, type PlansResponse,
  fetchPlans, formatDate, getPreferredCurrency, postJson,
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
  /** Set when the plan in use comes from an organization, trial or grant rather than a personal subscription. */
  managed?: { source: 'organization' | 'trial' | 'granted' | string; tier: PlanTier; orgName: string | null } | null;
}

const fmt = (n: number, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n); } catch { return currency + ' ' + n.toFixed(2); }
};

/**
 * Last billing data per currency, kept for the session so reopening the
 * Billing tab renders instantly instead of showing a loading skeleton; a
 * quiet refresh then brings it up to date.
 */
const summaryCache = new Map<string, BillingSummary>();
const plansCache = new Map<string, PlansResponse>();

export const BillingSection: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [currency, setCurrency] = useState(getPreferredCurrency());
  const [summary, setSummary] = useState<BillingSummary | null>(() => summaryCache.get(getPreferredCurrency()) ?? null);
  const [plans, setPlans] = useState<PlansResponse | null>(() => plansCache.get(getPreferredCurrency()) ?? null);
  const [loading, setLoading] = useState(() => !summaryCache.has(getPreferredCurrency()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (opts?: { quiet?: boolean }) => {
    if (!opts?.quiet) setLoading(true);
    setError(null);
    try {
      // Plans only power the currency picker and the change-plan dialog, so a
      // failure there must not blank the whole billing page.
      const [s, p] = await Promise.all([
        fetchSectionJson<BillingSummary>('/api/billing/summary?currency=' + encodeURIComponent(currency)),
        fetchPlans(currency).catch(() => null),
      ]);
      if (typeof s?.tier !== 'string') throw new Error('Your billing details are not available right now. Please try again in a moment.');
      const next = { ...s, receipts: Array.isArray(s.receipts) ? s.receipts : [], planName: s.planName || s.tier };
      summaryCache.set(currency, next);
      setSummary(next);
      if (p) { plansCache.set(currency, p); setPlans(p); }
    } catch (e: any) {
      if (!opts?.quiet) setError(e?.message || 'Could not load billing');
    } finally {
      setLoading(false);
    }
  }, [currency]);

  // Quiet refresh when cached data is already on screen, so the tab never flashes a skeleton.
  useEffect(() => { void load({ quiet: summaryCache.has(currency) }); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  // Opening Billing also re-reads the signed-in user, so the plan shown here
  // and every plan limit come from the same effective-plan source as the server.
  useEffect(() => { void refreshUser().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-update: re-read billing when the tab regains focus (e.g. after paying
  // in a PayPal tab) so the current plan never shows a stale "Free".
  useEffect(() => {
    let last = Date.now();
    const onFocus = () => {
      if (document.visibilityState === 'hidden' || Date.now() - last < 15_000) return;
      last = Date.now();
      void load({ quiet: true });
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [load]);

  // If billing and the signed-in user disagree about the plan, refresh the
  // user so limits, badges and auto-delete retention follow the real plan.
  useEffect(() => {
    if (summary && user && summary.tier !== user.subscriptionTier) void refreshUser().catch(() => {});
  }, [summary?.tier, user?.subscriptionTier]); // eslint-disable-line react-hooks/exhaustive-deps

  const afterChange = async () => { await load({ quiet: true }); await refreshUser().catch(() => {}); };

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

  if (error && !summary) return <SectionError title="Billing" message={error} onRetry={() => load()} retrying={loading} />;
  if (!summary) {
    // First visit before billing has loaded: show the plan from the signed-in
    // user (already the effective plan) instead of a skeleton.
    const tier = (user?.subscriptionTier || 'free') as PlanTier;
    return (
      <div className="space-y-4" aria-busy={loading || undefined}>
        <SectionHeader title="Billing" description="See the plan you're on, change or cancel it, and find your receipts." />
        <section className="rounded-xl border border-border/60 bg-card p-5">
          <p className="text-xs text-muted-foreground">Current plan</p>
          <p className="text-base font-semibold text-foreground">{tier === 'pro' ? 'Pro' : tier === 'premium' ? 'Premium' : 'Free'}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">Loading renewal details and receipts…</p>
        </section>
      </div>
    );
  }

  const managed = summary.managed || null;
  // "paid" = a personal subscription this page can change or cancel.
  const paid = !managed && summary.active && summary.tier !== 'free';
  const per = summary.period === 'yearly' ? 'year' : 'month';
  const managedLine = managed
    ? managed.source === 'organization'
      ? 'Provided by your organization' + (managed.orgName ? ' (' + managed.orgName + ')' : '') + '. Your organization admin manages it.'
      : managed.source === 'trial'
        ? 'You are on a free trial of this plan.'
        : 'This plan was added to your account, so there is nothing to pay.'
    : null;

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Billing"
        description="See the plan you're on, change or cancel it, and find your receipts."
        action={plans ? <CurrencySelect value={currency} currencies={plans.currencies} onChange={setCurrency} /> : undefined}
      />

      <section className="rounded-xl border border-border/60 bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              {managed?.source === 'organization' ? <Building2 className="h-5 w-5 text-primary" /> : <CreditCard className="h-5 w-5 text-primary" />}
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Current plan</p>
              <p className="text-base font-semibold text-foreground">
                {summary.planName}
                {paid && <span className="ml-2 text-sm font-normal text-muted-foreground">{fmt(summary.price, summary.priceCurrency)} / {per}</span>}
              </p>
              {managedLine && <p className="mt-0.5 text-sm text-muted-foreground">{managedLine}</p>}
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
              <button disabled={busy} onClick={resume} className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50">Keep current plan</button>
            )}
            {(paid || summary.tier !== 'pro') && (
              <button
                onClick={() => navigate('/pricing?' + new URLSearchParams({ period: summary.period, currency }).toString())}
                className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
              >
                {paid ? 'Change plan' : summary.tier === 'free' ? 'Upgrade' : 'See plans'}
              </button>
            )}
            {paid && !summary.cancelAtPeriodEnd && (
              <button disabled={busy} onClick={cancelPlan} className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50">Cancel plan</button>
            )}
          </div>
        </div>

        {summary.renewalDue && !managed && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
            <span>Your plan period ended. Renew to keep your {summary.renewalDue.tier} features.</span>
            <Link to={'/checkout?plan=' + summary.renewalDue.tier + '&period=' + summary.renewalDue.period + '&currency=' + currency} className="font-medium text-primary hover:underline">Renew</Link>
          </div>
        )}

        <p className="mt-4 border-t border-border/60 pt-4 text-xs text-muted-foreground">
          Referral credits are spent in <Link to="/settings?tab=referrals" className="text-primary hover:underline">Settings &gt; Referrals</Link>.
        </p>
      </section>

      <section className="rounded-xl border border-border/60 bg-card p-5">
        <h3 className="flex items-center gap-2 text-base font-semibold text-foreground"><Receipt className="h-4 w-4 text-muted-foreground" /> Payment history</h3>
        <p className="mt-0.5 mb-3 text-sm text-muted-foreground">Every payment on your account, with a receipt you can open or print.</p>
        {summary.receipts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No payments yet.</p>
        ) : (
          <ul className="divide-y divide-border/60">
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

    </div>
  );
};

export default BillingSection;

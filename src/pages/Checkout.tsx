import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Loader2, Lock, RefreshCw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { toast } from '@/hooks/use-toast';
import { Checkbox } from '@/components/ui/checkbox';
import { CodeBox, CurrencySelect, PeriodSwitch, type CodeCheckResult } from '@/components/pricing/PricingControls';
import { cn } from '@/lib/utils';
import { TermsLink } from '@/components/legal/TermsOfService';
import {
  type AppliedCode, type BillingPeriod, type PlanTier, type PlansResponse, type Quote,
  fetchPlans, fetchQuote, formatDate, formatMoney, getDeviceId, getPreferredCurrency, postJson, quoteSentence, rememberCode,
} from '@/lib/pricingClient';

const FAIL_REASONS: Record<string, string> = {
  declined: "Your payment didn't go through. No money was taken.",
  fulfil: 'Your payment was received but we could not switch your plan yet. Our team has been alerted; contact support if it does not update shortly.',
  processing: 'This payment is already being processed. Check Settings > Billing in a moment.',
  session: 'We could not find that checkout session. Please try again.',
  missing: 'The payment provider did not return a payment. Please try again.',
};

const Row: React.FC<{ label: React.ReactNode; value: React.ReactNode; muted?: boolean; accent?: boolean }> = ({ label, value, muted, accent }) => (
  <div className={cn('flex items-start justify-between gap-3 text-sm', muted && 'text-muted-foreground', accent && 'text-emerald-700 dark:text-emerald-400')}>
    <span className="min-w-0">{label}</span>
    <span className="shrink-0 tabular-nums">{value}</span>
  </div>
);

const Checkout: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const plan = (['premium', 'pro'].includes(String(params.get('plan'))) ? params.get('plan') : 'premium') as PlanTier;
  const [period, setPeriod] = useState<BillingPeriod>(params.get('period') === 'yearly' ? 'yearly' : 'monthly');
  const [currency, setCurrency] = useState(params.get('currency') || getPreferredCurrency());
  const [plans, setPlans] = useState<PlansResponse | null>(null);
  const [code, setCode] = useState<AppliedCode | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(true);
  const [terms, setTerms] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(() => {
    if (params.get('status') === 'failed') return FAIL_REASONS[params.get('reason') || 'declined'] || FAIL_REASONS.declined;
    return null;
  });
  const cancelled = params.get('status') === 'cancelled';

  useEffect(() => {
    fetchPlans(currency).then((d) => { setPlans(d); if (d.currency !== currency) setCurrency(d.currency); }).catch(() => {});
  }, [currency]);

  const loadQuote = async () => {
    setLoadingQuote(true);
    setQuoteError(null);
    try {
      const q = await fetchQuote({ plan, period, currency, code: code?.code });
      setQuote(q);
    } catch (e: any) {
      setQuoteError(e?.message || 'Could not price this plan');
    } finally {
      setLoadingQuote(false);
    }
  };
  useEffect(() => { void loadQuote(); }, [plan, period, currency, code?.code]);

  // Keep the URL in sync so a refresh shows the same order.
  useEffect(() => {
    const next = new URLSearchParams(params);
    next.set('plan', plan); next.set('period', period); next.set('currency', currency);
    if (code) next.set('code', code.code); else next.delete('code');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, currency, code?.code]);

  const m = (n: number) => formatMoney(n, quote?.symbol || plans?.symbol || '$', quote?.decimals ?? plans?.decimals ?? 2);
  const savePct = plans?.plans.find((p) => p.id === plan)?.savePct || 0;
  const per = period === 'yearly' ? 'year' : 'month';
  const kind = quote?.kind;
  const isDowngrade = kind === 'downgrade';

  const pay = async () => {
    if (!quote) return;
    if (!terms) { setPayError('Please accept the terms to continue.'); return; }
    setPaying(true);
    setPayError(null);
    try {
      if (isDowngrade) {
        const r = await postJson<any>('/api/billing/change-plan', { plan, period, currency, deviceId: getDeviceId() });
        toast({ title: 'Plan change scheduled', description: 'Your plan changes on ' + formatDate(r.effectiveAt) + '. Nothing to pay today.' });
        navigate('/settings?tab=billing');
        return;
      }
      const r = await postJson<any>('/api/pricing/checkout', { plan, period, currency, code: code?.code, deviceId: getDeviceId(), acceptTerms: true });
      if (r.completed) {
        rememberCode(null);
        await refreshUser().catch(() => {});
        navigate('/checkout/success?receipt=' + r.receiptId);
        return;
      }
      if (r.approvalUrl) { window.location.href = r.approvalUrl; return; }
      throw new Error('The payment provider did not return a payment link.');
    } catch (e: any) {
      setPayError(e?.message || "Your payment didn't go through. Please try again.");
      setPaying(false);
    }
  };

  const onApplyCode = (r: CodeCheckResult | null) => setCode(r ? { code: r.code, label: r.label, kind: r.kind } : null);

  const summary = (
    <aside className="rounded-xl border border-border/60 bg-card p-6 shadow-sm sm:p-7 lg:sticky lg:top-6">
      <h2 className="mb-4 text-base font-semibold text-foreground">Order summary</h2>
      {loadingQuote && !quote ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-4 animate-pulse rounded bg-muted motion-reduce:animate-none" />)}</div>
      ) : quoteError && !quote ? (
        <div className="text-sm text-muted-foreground">
          {quoteError}
          <button onClick={loadQuote} className="mt-3 flex items-center gap-1.5 text-primary hover:underline"><RefreshCw className="h-3.5 w-3.5" /> Try again</button>
        </div>
      ) : quote && (
        <div className={cn('space-y-2.5 transition-opacity duration-150', loadingQuote && 'opacity-60')}>
          <Row label={<span className="font-medium text-foreground">{quote.planName} plan, {period}</span>} value={m(quote.price)} />
          {quote.kind === 'upgrade' && !quote.restartsPeriod && (
            <Row muted label={'Prorated for the rest of your period (to ' + formatDate(quote.periodEnd) + ')'} value={m(quote.chargeToday)} />
          )}
          {quote.kind === 'upgrade' && quote.restartsPeriod && quote.credit > 0 && (
            <Row muted label={'Unused time on your ' + quote.current.tier + ' plan'} value={'-' + m(Math.min(quote.credit, quote.price))} />
          )}
          {quote.discount && quote.discount.amount > 0 && (
            <Row accent label={quote.discount.label} value={'-' + m(quote.discount.amount)} />
          )}
          {!isDowngrade && kind !== 'same' && (plans?.codesEnabled ?? true) && (
            <div className="pt-1">
              <CodeBox plan={plan} period={period} currency={currency} applied={code} onApply={onApplyCode} externalError={quote?.codeError} />
            </div>
          )}
          <div className="my-2 border-t border-border" />
          <Row label={<span className="font-semibold text-foreground">Total due today</span>} value={<span className="text-base font-bold text-foreground">{m(quote.total)}</span>} />
          <p className="pt-1 text-xs leading-relaxed text-muted-foreground">
            {isDowngrade || kind === 'same' ? quoteSentence(quote) : 'Renews ' + formatDate(quote.renewalDate) + ' at ' + m(quote.renewalPrice) + ' a ' + per + '.'}
          </p>
          {(kind === 'upgrade' || kind === 'new') && <p className="text-xs font-medium text-foreground">{quoteSentence(quote)}</p>}
          <div className="mt-3 space-y-2 rounded-xl bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
            <p><span className="font-semibold text-foreground">Upgrading?</span> It starts right away and you only pay the difference for the days left in your current period.</p>
            <p><span className="font-semibold text-foreground">Downgrading?</span> It starts at the end of your current period. Nothing is charged or refunded today.</p>
            <p><span className="font-semibold text-foreground">Referral credits</span> aren't applied at checkout. Spend them in <Link to="/settings?tab=referrals" className="text-primary hover:underline">Settings &gt; Referrals</Link>.</p>
          </div>
        </div>
      )}
    </aside>
  );

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="w-full px-4 md:px-8 py-6">
        <Link to={'/pricing?period=' + period + '&currency=' + currency} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to pricing
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-foreground">Checkout</h1>
        <p className="mt-1 text-sm font-medium text-muted-foreground">Review your plan, pay securely and you're done.</p>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="order-1 lg:order-2">{summary}</div>

          <div className="order-2 space-y-4 lg:order-1">
            {payError && (
              <div role="alert" className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm animate-in fade-in duration-150 motion-reduce:animate-none">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <div className="min-w-0 flex-1">
                  <p className="text-foreground">{payError}</p>
                  <button onClick={pay} disabled={paying || !quote} className="mt-2 inline-flex items-center gap-1.5 font-medium text-primary hover:underline disabled:opacity-50">
                    <RefreshCw className="h-3.5 w-3.5" /> Try again
                  </button>
                </div>
              </div>
            )}
            {cancelled && !payError && (
              <div className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">Checkout was cancelled. No payment was taken.</div>
            )}

            <section className="rounded-xl border border-border/60 bg-card p-6">
              <h2 className="text-base font-semibold text-foreground">Account</h2>
              <p className="mt-1 truncate text-sm font-medium text-foreground">{quote?.email || user?.email}</p>
            </section>

            <section className="rounded-xl border border-border/60 bg-card p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-foreground">Plan</h2>
                  <p className="mt-1 text-sm font-medium text-foreground">{quote?.planName || plans?.plans.find((p) => p.id === plan)?.name || plan}</p>
                </div>
                <Link to={'/pricing?period=' + period + '&currency=' + currency} className="shrink-0 text-sm font-medium text-primary hover:underline">Change</Link>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <PeriodSwitch value={period} onChange={setPeriod} savePct={savePct} />
                {plans && <CurrencySelect value={currency} currencies={plans.currencies} onChange={setCurrency} />}
              </div>
            </section>

            <section className="rounded-xl border border-border/60 bg-card p-6 space-y-4">
              <h2 className="text-base font-semibold text-foreground">Payment</h2>
              {isDowngrade ? (
                <p className="text-sm text-foreground">{quote && quoteSentence(quote)}</p>
              ) : kind === 'same' ? (
                <p className="text-sm text-foreground">You're already on this plan. <Link className="text-primary hover:underline" to="/settings?tab=billing">Manage billing</Link></p>
              ) : (
                <div className="flex items-center gap-3 rounded-xl border border-border bg-background px-4 py-3">
                  <span className="rounded-md bg-[#003087] px-2 py-1 text-xs font-bold text-white">PayPal</span>
                  <p className="text-sm text-muted-foreground">
                    {quote && quote.total <= 0 ? 'Nothing to pay today.' : "You'll confirm the payment on PayPal (card or PayPal balance), charged in " + currency + '.'}
                  </p>
                </div>
              )}
              {kind !== 'same' && (
                <label className="flex cursor-pointer items-start gap-2.5 text-sm text-foreground">
                  <Checkbox checked={terms} onCheckedChange={(v) => { setTerms(v === true); if (v) setPayError(null); }} className="mt-0.5" />
                  <span>I agree to the <TermsLink />. My plan renews at the price shown unless I cancel in Settings &gt; Billing.</span>
                </label>
              )}
              {kind !== 'same' && (
                <button
                  type="button"
                  onClick={pay}
                  disabled={paying || !quote || loadingQuote || !!quote?.codeError}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                  {isDowngrade ? 'Schedule plan change' : quote && quote.total <= 0 ? 'Confirm' : 'Pay ' + (quote ? m(quote.total) : '')}
                </button>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Checkout;

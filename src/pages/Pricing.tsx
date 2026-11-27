import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, Crown, Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { toast } from '@/hooks/use-toast';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { CodeBox, CurrencySelect, PeriodSwitch, type CodeCheckResult } from '@/components/pricing/PricingControls';
import OrgPlans from '@/components/pricing/OrgPlans';
import { cn } from '@/lib/utils';
import {
  type AppliedCode, type BillingPeriod, type PlanTier, type PlansResponse,
  fetchPlans, formatMoney, getDeviceId, getPreferredCurrency, postJson,
} from '@/lib/pricingClient';

const RANK: Record<PlanTier, number> = { free: 0, premium: 1, pro: 2 };

type CodePrices = Partial<Record<PlanTier, { newPrice?: number; error?: string }>>;

const Pricing: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [period, setPeriod] = useState<BillingPeriod>(params.get('period') === 'yearly' ? 'yearly' : 'monthly');
  const [currency, setCurrency] = useState<string>(params.get('currency') || getPreferredCurrency());
  const [data, setData] = useState<PlansResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [category, setCategory] = useState<'personal' | 'organizations'>('personal');
  const [code, setCode] = useState<AppliedCode | null>(null);
  const [codePrices, setCodePrices] = useState<CodePrices>({});

  const currentTier = (String(user?.subscriptionTier || 'free').toLowerCase() as PlanTier);

  const load = async (cur: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const d = await fetchPlans(cur);
      setData(d);
      if (d.currency !== cur) setCurrency(d.currency);
    } catch (e: any) {
      setLoadError(e?.message || 'Could not load plans');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(currency); }, [currency]);

  useEffect(() => {
    const s = params.get('subscription');
    if (s === 'success') toast({ title: 'Payment complete', description: 'Your plan is active. Thanks for upgrading!' });
    if (s === 'cancelled') toast({ title: 'Checkout cancelled', description: 'No payment was taken.' });
    if (s) { params.delete('subscription'); setParams(params, { replace: true }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Price each paid plan with the applied code (codes can be limited to one plan).
  useEffect(() => {
    if (!code) { setCodePrices({}); return; }
    let cancelled = false;
    (async () => {
      const next: CodePrices = {};
      await Promise.all((['premium', 'pro'] as PlanTier[]).map(async (tier) => {
        try {
          const r = await postJson<any>('/api/pricing/validate-code', { code: code.code, plan: tier, period, currency, deviceId: getDeviceId() });
          next[tier] = r.ok ? { newPrice: r.newPrice } : { error: r.error };
        } catch (e: any) {
          next[tier] = { error: e?.message };
        }
      }));
      if (!cancelled) setCodePrices(next);
    })();
    return () => { cancelled = true; };
  }, [code, period, currency]);

  const savePct = useMemo(() => Math.max(0, ...(data?.plans || []).map((p) => p.savePct || 0)), [data]);
  const money = (n: number) => formatMoney(n, data?.symbol || '$', data?.decimals ?? 2);

  const goCheckout = (tier: PlanTier) => {
    const q = new URLSearchParams({ plan: tier, period, currency });
    if (code) q.set('code', code.code);
    navigate('/checkout?' + q.toString());
  };

  const onApplyCode = (r: CodeCheckResult | null) => setCode(r ? { code: r.code, label: r.label, kind: r.kind } : null);

  return (
    <div className="flex-1 overflow-y-auto bg-background/50">
      <header className="sticky top-0 z-10 flex h-16 items-center border-b border-border bg-card/30 px-4 backdrop-blur-md sm:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-primary/10">
            <Crown className="h-5 w-5 text-primary" />
          </div>
          <h1 className="truncate text-base font-bold text-foreground">Pricing</h1>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8 sm:py-10">
        <div className="mx-auto mb-8 max-w-2xl text-center">
          <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-4xl">{data?.headline || 'Plans that grow with you'}</h2>
          {data?.subheadline && <p className="mt-3 text-sm text-muted-foreground sm:text-base">{data.subheadline}</p>}
        </div>

        <div className="mb-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <PeriodSwitch value={period} onChange={setPeriod} savePct={savePct} />
          {data && <CurrencySelect value={currency} currencies={data.currencies} onChange={setCurrency} />}
        </div>

        <div className="mb-6 flex justify-center">
          <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-xs">
            {(['personal', 'organizations'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={cn('rounded-md px-3 py-1.5 font-medium transition-colors', category === c ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}
              >
                {c === 'personal' ? 'Personal' : 'Families and schools'}
              </button>
            ))}
          </div>
        </div>

        {category === 'organizations' ? (
          <OrgPlans billingPeriod={period} />
        ) : loading && !data ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="h-[440px] animate-pulse rounded-2xl border border-border bg-card motion-reduce:animate-none" />)}
          </div>
        ) : loadError && !data ? (
          <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-6 text-center">
            <p className="text-sm text-muted-foreground">{loadError}</p>
            <button onClick={() => load(currency)} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted">
              <RefreshCw className="h-4 w-4" /> Try again
            </button>
          </div>
        ) : data && (
          <>
            <div className={cn('grid grid-cols-1 gap-5 md:grid-cols-3 transition-opacity duration-150', loading && 'opacity-60')}>
              {data.plans.map((plan) => {
                const isCurrent = plan.id === currentTier;
                const price = plan.prices[period];
                const cp = codePrices[plan.id];
                const discounted = plan.id !== 'free' && cp?.newPrice != null && cp.newPrice < price ? cp.newPrice : null;
                const lower = RANK[plan.id] < RANK[currentTier];
                let cta = plan.id === 'free' ? 'Start free' : 'Upgrade';
                if (isCurrent) cta = 'Current plan';
                else if (lower) cta = plan.id === 'free' ? 'Switch to Free' : 'Switch plan';
                return (
                  <div
                    key={plan.id}
                    className={cn(
                      'relative flex flex-col rounded-2xl border bg-card p-6 transition-shadow duration-200 hover:shadow-lg motion-reduce:transition-none sm:p-7',
                      plan.popular ? 'border-primary shadow-md' : 'border-border',
                      isCurrent && 'ring-2 ring-primary/30',
                    )}
                  >
                    {plan.badge && (
                      <span className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground shadow-sm">
                        {plan.badge}
                      </span>
                    )}
                    <h3 className="text-lg font-semibold text-foreground">{plan.name}</h3>
                    <p className="mt-1 min-h-[2.5rem] text-sm text-muted-foreground">{plan.description}</p>
                    <div className="mt-4 flex flex-wrap items-baseline gap-x-2">
                      {discounted != null && <span className="text-lg text-muted-foreground line-through">{money(price)}</span>}
                      <span className="text-4xl font-bold tracking-tight text-foreground">{money(discounted ?? price)}</span>
                      {plan.id !== 'free' && <span className="text-sm text-muted-foreground">/{period === 'yearly' ? 'year' : 'month'}</span>}
                    </div>
                    <p className="mt-1 h-5 text-xs text-muted-foreground">
                      {plan.id !== 'free' && period === 'yearly' && <>About {money(price / 12)} a month, billed yearly</>}
                      {plan.id !== 'free' && period === 'monthly' && plan.savePct > 0 && <>Or {money(plan.prices.yearly)} a year</>}
                    </p>
                    {code && plan.id !== 'free' && (
                      <p className={cn('mt-1 text-xs', cp?.error ? 'text-muted-foreground' : 'text-emerald-700 dark:text-emerald-400')}>
                        {cp?.error ? cp.error : discounted != null ? code.label + ' applied' : ''}
                      </p>
                    )}
                    <ul className="mt-5 flex-1 space-y-2.5">
                      {plan.features.map((f, i) => (
                        <li key={i} className="flex items-start gap-2.5 text-sm text-foreground/90">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      disabled={isCurrent}
                      onClick={() => {
                        if (lower) { navigate('/settings?tab=billing'); return; }
                        if (plan.id === 'free') { navigate('/'); return; }
                        goCheckout(plan.id);
                      }}
                      className={cn(
                        'mt-6 w-full rounded-xl py-2.5 text-sm font-semibold transition-colors duration-150',
                        isCurrent ? 'cursor-default bg-muted text-muted-foreground'
                          : plan.popular ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                            : 'border border-border bg-background text-foreground hover:bg-muted',
                      )}
                    >
                      {cta}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="mt-6 flex flex-col items-center gap-4">
              {data.codesEnabled && (
                <div className="w-full max-w-sm">
                  <div className="flex justify-center">
                    <CodeBox plan="premium" alsoTry={['pro']} period={period} currency={currency} applied={code} onApply={onApplyCode} />
                  </div>
                </div>
              )}
              <Link
                to={'/pricing/compare?period=' + period + '&currency=' + currency}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted"
              >
                Compare plans <ArrowRight className="h-4 w-4" />
              </Link>
              {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Updating prices" />}
            </div>

            {data.faq.length > 0 && (
              <section className="mx-auto mt-14 max-w-2xl">
                <h3 className="mb-3 text-lg font-semibold text-foreground">Questions</h3>
                <Accordion type="single" collapsible className="rounded-2xl border border-border bg-card px-4">
                  {data.faq.map((f, i) => (
                    <AccordionItem key={i} value={'faq-' + i} className={i === data.faq.length - 1 ? 'border-b-0' : ''}>
                      <AccordionTrigger className="text-left text-sm">{f.q}</AccordionTrigger>
                      <AccordionContent className="whitespace-pre-line text-sm text-muted-foreground">{f.a}</AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default Pricing;

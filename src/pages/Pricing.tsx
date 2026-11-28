import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Building2, Check, Crown, Loader2, RefreshCw, Sparkles, User, Zap } from 'lucide-react';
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

  const ICONS: Record<PlanTier, React.ElementType> = { free: Zap, premium: Crown, pro: Sparkles };

  return (
    <div className="flex-1 overflow-y-auto bg-background/50">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-8 sm:py-14">
        {/* Hero */}
        <div className="mx-auto mb-10 max-w-3xl text-center">
          <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10">
            <Crown className="h-7 w-7 text-primary" />
          </div>
          <h1 className="text-4xl font-black tracking-tight text-foreground sm:text-5xl">{data?.headline || 'Plans that grow with you'}</h1>
          <p className="mx-auto mt-4 max-w-xl text-sm font-medium leading-relaxed text-muted-foreground sm:text-base">
            {data?.subheadline || 'Start free. Upgrade when you need more room, AI help and files.'}
          </p>
        </div>

        <div className="mb-6 flex justify-center">
          <div className="inline-flex rounded-2xl border-2 border-border bg-card p-1">
            {(['personal', 'organizations'] as const).map((c) => {
              const Icon = c === 'personal' ? User : Building2;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  aria-pressed={category === c}
                  className={cn(
                    'flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors duration-150',
                    category === c ? 'bg-primary text-primary-foreground shadow-md' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {c === 'personal' ? 'Personal' : 'Families and schools'}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mb-12 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          <PeriodSwitch value={period} onChange={setPeriod} savePct={savePct} />
          {category === 'personal' && data && <CurrencySelect value={currency} currencies={data.currencies} onChange={setCurrency} />}
        </div>

        {category === 'organizations' ? (
          <OrgPlans billingPeriod={period} />
        ) : loading && !data ? (
          <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="h-[560px] animate-pulse rounded-[2.5rem] border-2 border-border bg-card motion-reduce:animate-none" />)}
          </div>
        ) : loadError && !data ? (
          <div className="mx-auto max-w-md rounded-[2rem] border-2 border-border bg-card p-8 text-center">
            <p className="text-sm text-muted-foreground">{loadError}</p>
            <button onClick={() => load(currency)} className="mt-4 inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-bold hover:bg-muted">
              <RefreshCw className="h-4 w-4" /> Try again
            </button>
          </div>
        ) : data && (
          <>
            <div className={cn('grid grid-cols-1 items-stretch gap-8 md:grid-cols-3 transition-opacity duration-150', loading && 'opacity-60')}>
              {data.plans.map((plan, i) => {
                const Icon = ICONS[plan.id] || Zap;
                const isCurrent = plan.id === currentTier;
                const price = plan.prices[period];
                const cp = codePrices[plan.id];
                const discounted = plan.id !== 'free' && cp?.newPrice != null && cp.newPrice < price ? cp.newPrice : null;
                const lower = RANK[plan.id] < RANK[currentTier];
                const badge = plan.badge || (plan.popular ? 'Most popular' : '');
                let cta = plan.id === 'free' ? 'Start free' : 'Get ' + plan.name;
                if (isCurrent) cta = 'Current plan';
                else if (lower) cta = plan.id === 'free' ? 'Switch to Free' : 'Switch plan';
                return (
                  <div
                    key={plan.id}
                    className={cn(
                      'relative flex flex-col rounded-[2.5rem] border-2 bg-card p-8 transition-all duration-300 animate-fade-in hover:-translate-y-1 hover:shadow-2xl motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:p-10',
                      plan.popular ? 'z-10 border-emerald-500 shadow-2xl shadow-emerald-500/10 md:scale-[1.03]' : 'border-border hover:border-primary/30',
                      isCurrent && 'ring-4 ring-primary/20',
                    )}
                    style={{ animationDelay: i * 100 + 'ms' }}
                  >
                    {badge && (
                      <div className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-emerald-500 px-5 py-1.5 text-xs font-bold text-white shadow-xl">
                        {badge}
                      </div>
                    )}
                    {isCurrent && (
                      <span className="absolute right-6 top-6 rounded-full border border-primary/20 bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold text-primary">Your plan</span>
                    )}
                    <div className="mb-8">
                      <div className={cn('mb-6 flex h-14 w-14 items-center justify-center rounded-2xl', plan.popular ? 'bg-emerald-500/10' : 'bg-primary/10')}>
                        <Icon className={cn('h-7 w-7', plan.popular ? 'text-emerald-600 dark:text-emerald-400' : 'text-primary')} />
                      </div>
                      <h3 className="mb-2 text-3xl font-black text-foreground">{plan.name}</h3>
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        {discounted != null && <span className="text-xl font-bold text-muted-foreground line-through">{money(price)}</span>}
                        <span className="text-5xl font-black tracking-tight text-foreground">{money(discounted ?? price)}</span>
                        {plan.id !== 'free' && <span className="text-sm font-bold text-muted-foreground">/{period === 'yearly' ? 'year' : 'month'}</span>}
                      </div>
                      <p className="mt-2 min-h-[1.25rem] text-xs font-medium text-muted-foreground">
                        {plan.id === 'free' && 'Free forever'}
                        {plan.id !== 'free' && period === 'yearly' && <>About {money(price / 12)} a month, billed yearly</>}
                        {plan.id !== 'free' && period === 'monthly' && plan.savePct > 0 && <>Or {money(plan.prices.yearly)} a year (save {plan.savePct}%)</>}
                      </p>
                      {code && plan.id !== 'free' && (
                        <p className={cn('mt-1 text-xs font-semibold', cp?.error ? 'text-muted-foreground' : 'text-emerald-700 dark:text-emerald-400')}>
                          {cp?.error ? cp.error : discounted != null ? code.label + ' applied' : ''}
                        </p>
                      )}
                      <p className="mt-4 text-sm font-medium leading-relaxed text-muted-foreground">{plan.description}</p>
                    </div>
                    <ul className="mb-10 flex-1 space-y-4">
                      {plan.id !== 'free' && (
                        <li className="text-sm font-bold text-foreground">Everything in {plan.id === 'pro' ? (data.plans.find((p) => p.id === 'premium')?.name || 'Premium') : (data.plans.find((p) => p.id === 'free')?.name || 'Free')}, plus:</li>
                      )}
                      {plan.features.map((f, fi) => (
                        <li key={fi} className="flex items-start gap-4 text-sm font-bold text-muted-foreground">
                          <div className={cn('mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full', plan.popular ? 'bg-emerald-500/10' : 'bg-primary/10')}>
                            <Check className={cn('h-3 w-3', plan.popular ? 'text-emerald-600 dark:text-emerald-400' : 'text-primary')} />
                          </div>
                          <span className="leading-snug">{f}</span>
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
                        'w-full rounded-2xl py-4 text-sm font-black transition-all active:scale-95 motion-reduce:active:scale-100',
                        isCurrent ? 'cursor-default bg-muted text-muted-foreground'
                          : plan.popular ? 'bg-emerald-500 text-white shadow-xl shadow-emerald-500/20 hover:bg-emerald-600'
                            : plan.id === 'free' ? 'border-2 border-border bg-background text-foreground hover:bg-muted'
                              : 'bg-primary text-primary-foreground shadow-xl shadow-primary/10 hover:bg-primary/90',
                      )}
                    >
                      {cta}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="mt-12 flex flex-col items-center gap-5">
              {data.codesEnabled && (
                <div className="flex w-full max-w-sm justify-center">
                  <CodeBox plan="premium" alsoTry={['pro']} period={period} currency={currency} applied={code} onApply={onApplyCode} className="w-full" />
                </div>
              )}
              <Link
                to={'/pricing/compare?period=' + period + '&currency=' + currency}
                className="inline-flex items-center gap-2 rounded-2xl border-2 border-border bg-card px-6 py-3 text-sm font-black text-foreground transition-colors hover:border-primary/40 hover:bg-muted"
              >
                Compare plans <ArrowRight className="h-4 w-4" />
              </Link>
              {loading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Updating prices" />}
            </div>
          </>
        )}

        {category === 'personal' && data && data.faq.length > 0 && (
          <section className="mx-auto mt-16 max-w-3xl">
            <h2 className="mb-4 text-center text-2xl font-black text-foreground">Questions</h2>
            <Accordion type="single" collapsible className="rounded-[2rem] border-2 border-border bg-card px-6">
              {data.faq.map((f, i) => (
                <AccordionItem key={i} value={'faq-' + i} className={i === data.faq.length - 1 ? 'border-b-0' : ''}>
                  <AccordionTrigger className="text-left text-sm font-bold">{f.q}</AccordionTrigger>
                  <AccordionContent className="whitespace-pre-line text-sm text-muted-foreground">{f.a}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </section>
        )}
      </div>
    </div>
  );
};

export default Pricing;

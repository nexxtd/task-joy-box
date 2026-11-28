import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, Minus, RefreshCw } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { CurrencySelect, PeriodSwitch } from '@/components/pricing/PricingControls';
import { cn } from '@/lib/utils';
import {
  type BillingPeriod, type PlanTier, type PlansResponse,
  fetchPlans, formatMoney, getPreferredCurrency,
} from '@/lib/pricingClient';

const TIERS: PlanTier[] = ['free', 'premium', 'pro'];
const RANK: Record<PlanTier, number> = { free: 0, premium: 1, pro: 2 };

const Cell: React.FC<{ value: string }> = ({ value }) => {
  const v = (value || '').trim();
  const low = v.toLowerCase();
  if (!v || low === 'no' || low === '-' || low === 'false') return <Minus className="mx-auto h-4 w-4 text-muted-foreground/60" aria-label="Not included" />;
  if (low === 'yes' || low === 'true') return <Check className="mx-auto h-4 w-4 text-primary" aria-label="Included" />;
  return <span className="text-sm text-foreground">{v}</span>;
};

const ComparePlans: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [period, setPeriod] = useState<BillingPeriod>(params.get('period') === 'yearly' ? 'yearly' : 'monthly');
  const [currency, setCurrency] = useState(params.get('currency') || getPreferredCurrency());
  const [data, setData] = useState<PlansResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const currentTier = (String(user?.subscriptionTier || 'free').toLowerCase() as PlanTier);
  const [mobileTier, setMobileTier] = useState<PlanTier>(currentTier === 'pro' ? 'pro' : 'premium');

  const load = async () => {
    setError(null);
    try {
      const d = await fetchPlans(currency);
      setData(d);
      if (d.currency !== currency) setCurrency(d.currency);
    } catch (e: any) { setError(e?.message || 'Could not load plans'); }
  };
  useEffect(() => { void load(); }, [currency]);

  const plans = useMemo(() => Object.fromEntries((data?.plans || []).map((p) => [p.id, p])), [data]);
  const savePct = Math.max(0, ...(data?.plans || []).map((p) => p.savePct || 0));
  const money = (n: number) => formatMoney(n, data?.symbol || '$', data?.decimals ?? 2);

  const action = (tier: PlanTier) => {
    if (tier === currentTier) return { label: 'Current plan', disabled: true, onClick: () => {} };
    if (RANK[tier] < RANK[currentTier]) return { label: 'Choose', disabled: false, onClick: () => navigate('/settings?tab=billing') };
    if (tier === 'free') return { label: 'Start free', disabled: false, onClick: () => navigate('/') };
    return { label: 'Upgrade', disabled: false, onClick: () => navigate('/checkout?plan=' + tier + '&period=' + period + '&currency=' + currency) };
  };

  const PlanHead: React.FC<{ tier: PlanTier }> = ({ tier }) => {
    const p = plans[tier];
    const a = action(tier);
    if (!p) return null;
    return (
      <div className="flex flex-col items-center gap-1 px-2 py-3 text-center">
        <span className="flex items-center gap-1.5 text-sm font-black text-foreground">{p.name}{tier === currentTier && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">Your plan</span>}{p.popular && tier !== currentTier && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">Most popular</span>}</span>
        <span className="text-lg font-bold text-foreground">{tier === 'free' ? money(0) : money(p.prices[period])}
          {tier !== 'free' && <span className="text-xs font-normal text-muted-foreground">/{period === 'yearly' ? 'yr' : 'mo'}</span>}
        </span>
        <button
          type="button"
          disabled={a.disabled}
          onClick={a.onClick}
          className={cn('mt-1 w-full max-w-[150px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
            a.disabled ? 'cursor-default bg-muted text-muted-foreground' : tier === 'premium' ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border border-border bg-background hover:bg-muted')}
        >
          {a.label}
        </button>
      </div>
    );
  };

  const visibleTiers = TIERS;

  return (
    <div className="flex-1 overflow-y-auto bg-background/50">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:py-8">
        <Link to={'/pricing?period=' + period + '&currency=' + currency} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to pricing
        </Link>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div><h1 className="text-3xl font-black tracking-tight text-foreground sm:text-4xl">Compare plans</h1><p className="mt-1 text-sm font-medium text-muted-foreground">Everything each plan includes, page by page.</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <PeriodSwitch value={period} onChange={setPeriod} savePct={savePct} />
            {data && <CurrencySelect value={currency} currencies={data.currencies} onChange={setCurrency} />}
          </div>
        </div>

        {error && !data && (
          <div className="mt-8 rounded-2xl border border-border bg-card p-6 text-center">
            <p className="text-sm text-muted-foreground">{error}</p>
            <button onClick={load} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted"><RefreshCw className="h-4 w-4" /> Try again</button>
          </div>
        )}

        {data && (
          <>
            {/* Phones: one plan at a time */}
            <div className="mt-6 md:hidden">
              <div role="tablist" aria-label="Plan" className="sticky top-0 z-10 -mx-4 border-b border-border bg-background/95 px-4 pb-2 pt-2 backdrop-blur">
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
                  {TIERS.map((t) => (
                    <button key={t} role="tab" aria-selected={mobileTier === t} onClick={() => setMobileTier(t)}
                      className={cn('rounded-lg py-1.5 text-xs font-medium transition-colors', mobileTier === t ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground')}>
                      {plans[t]?.name}{t === currentTier ? ' (current)' : ''}
                    </button>
                  ))}
                </div>
                <PlanHead tier={mobileTier} />
              </div>
              {data.compare.map((g) => (
                <div key={g.heading} className="mt-4">
                  <h2 className="mb-1.5 text-sm font-black text-foreground">{g.heading}</h2>
                  <div className="divide-y divide-border rounded-xl border border-border bg-card">
                    {g.rows.map((r) => (
                      <div key={r.label} className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <span className="text-sm text-foreground/90">{r.label}</span>
                        <span className="shrink-0 text-right"><Cell value={(r as any)[mobileTier]} /></span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              <div className="mt-4 rounded-xl border border-border bg-card"><PlanHead tier={mobileTier} /></div>
            </div>

            {/* Tablet / laptop: full table with sticky plan names */}
            <div className="mt-6 hidden md:block">
              <div className="rounded-[2rem] border-2 border-border bg-card">
                <div className="sticky top-0 z-10 grid grid-cols-[minmax(180px,1.4fr)_repeat(3,minmax(0,1fr))] rounded-t-[2rem] border-b border-border bg-card/95 backdrop-blur">
                  <div />
                  {visibleTiers.map((t) => (
                    <div key={t} className={cn(t === currentTier && 'bg-primary/5')}><PlanHead tier={t} /></div>
                  ))}
                </div>
                {data.compare.map((g) => (
                  <div key={g.heading}>
                    <div className="border-b border-border bg-muted/40 px-5 py-2.5 text-sm font-black text-foreground">{g.heading}</div>
                    {g.rows.map((r) => (
                      <div key={r.label} className="grid grid-cols-[minmax(180px,1.4fr)_repeat(3,minmax(0,1fr))] border-b border-border/60 last:border-b-0">
                        <div className="px-4 py-2.5 text-sm text-foreground/90">{r.label}</div>
                        {visibleTiers.map((t) => (
                          <div key={t} className={cn('flex items-center justify-center px-2 py-2.5 text-center', t === currentTier && 'bg-primary/5')}>
                            <Cell value={(r as any)[t]} />
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
                <div className="grid grid-cols-[minmax(180px,1.4fr)_repeat(3,minmax(0,1fr))] border-t border-border">
                  <div />
                  {visibleTiers.map((t) => <div key={t} className={cn(t === currentTier && 'bg-primary/5')}><PlanHead tier={t} /></div>)}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default ComparePlans;

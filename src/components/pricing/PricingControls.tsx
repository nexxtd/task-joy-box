import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Tag, X } from 'lucide-react';
import { CustomSelect } from '@/components/shared/CustomPickers';
import { cn } from '@/lib/utils';
import {
  type AppliedCode, type BillingPeriod, type PlanTier,
  getDeviceId, getUrlCode, postJson, rememberCode, setPreferredCurrency,
} from '@/lib/pricingClient';

/** Monthly / yearly segmented switch. Yearly shows a Save badge. */
export const PeriodSwitch: React.FC<{
  value: BillingPeriod;
  onChange: (p: BillingPeriod) => void;
  savePct?: number;
  className?: string;
}> = ({ value, onChange, savePct = 0, className }) => (
  <div role="radiogroup" aria-label="Billing period" className={cn('inline-flex items-center rounded-xl border border-border bg-muted/60 p-1', className)}>
    {(['monthly', 'yearly'] as const).map((p) => (
      <button
        key={p}
        type="button"
        role="radio"
        aria-checked={value === p}
        onClick={() => onChange(p)}
        className={cn(
          'flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors duration-150 motion-reduce:transition-none',
          value === p ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        {p === 'monthly' ? 'Monthly' : 'Yearly'}
        {p === 'yearly' && savePct > 0 && (
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            Save {savePct}%
          </span>
        )}
      </button>
    ))}
  </div>
);

/** Currency picker (custom dropdown). Remembers the choice for Pricing, Compare, Checkout and Billing. */
export const CurrencySelect: React.FC<{
  value: string;
  currencies: Array<{ code: string; symbol: string }>;
  onChange: (code: string) => void;
  className?: string;
}> = ({ value, currencies, onChange, className }) => {
  if (!currencies || currencies.length <= 1) return null;
  return (
    <CustomSelect
      ariaLabel="Currency"
      size="sm"
      className={cn('w-[124px]', className)}
      value={value}
      options={currencies.map((c) => ({ value: c.code, label: c.code + ' ' + c.symbol.trim() }))}
      onChange={(code) => { setPreferredCurrency(code); onChange(code); }}
      maxPanelWidth={180}
    />
  );
};

export interface CodeCheckResult extends AppliedCode {
  discountAmount: number;
  newPrice: number;
}

/**
 * One code box for referral codes, creator codes and coupons. Used on Pricing,
 * Checkout, Billing and the plan-change popup. ?code=XYZ in the URL prefills it.
 */
export const CodeBox: React.FC<{
  plan: PlanTier;
  period: BillingPeriod;
  currency: string;
  applied: AppliedCode | null;
  onApply: (code: CodeCheckResult | null) => void;
  /** An error reported elsewhere (e.g. by a quote) for the applied code. */
  externalError?: string | null;
  startOpen?: boolean;
  /** Other plans to try when the code doesn't fit `plan` (e.g. on the Pricing page). */
  alsoTry?: PlanTier[];
  className?: string;
}> = ({ plan, period, currency, applied, onApply, externalError, startOpen = false, alsoTry = [], className }) => {
  const [open, setOpen] = useState(startOpen);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triedUrl = useRef(false);

  const check = async (raw: string) => {
    const code = raw.trim().toUpperCase();
    if (!code) { setError('Enter a code'); return; }
    setBusy(true);
    setError(null);
    try {
      let r: any = null;
      for (const p of [plan, ...alsoTry]) {
        const attempt = await postJson<any>('/api/pricing/validate-code', { code, plan: p === 'free' ? 'premium' : p, period, currency, deviceId: getDeviceId() });
        if (!r || attempt.ok) r = attempt;
        if (attempt.ok || attempt.reason !== 'wrong_plan') break;
      }
      if (!r?.ok) { setError(r?.error || 'This code is not valid'); return; }
      rememberCode(r.code);
      onApply({ code: r.code, label: r.label, kind: r.kind, discountAmount: r.discountAmount, newPrice: r.newPrice });
      setValue('');
    } catch (e: any) {
      setError(e?.message || 'Could not check this code');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (triedUrl.current || applied) return;
    triedUrl.current = true;
    const urlCode = getUrlCode();
    if (urlCode) { setOpen(true); setValue(urlCode); void check(urlCode); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (open && !applied) inputRef.current?.focus({ preventScroll: true }); }, [open, applied]);

  if (applied) {
    return (
      <div className={cn('space-y-1', className)}>
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm animate-in fade-in duration-150 motion-reduce:animate-none">
          <span className="flex min-w-0 items-center gap-2 text-emerald-800 dark:text-emerald-300">
            <Check className="h-4 w-4 shrink-0" />
            <span className="truncate font-medium">{applied.label}</span>
          </span>
          <button
            type="button"
            onClick={() => { rememberCode(null); setError(null); onApply(null); }}
            className="shrink-0 rounded-md px-2 py-0.5 text-xs font-medium text-muted-foreground hover:bg-background/60 hover:text-foreground"
          >
            Remove
          </button>
        </div>
        {externalError && <p role="alert" className="text-xs text-destructive">{externalError}</p>}
      </div>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={cn('inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline', className)}>
        <Tag className="h-3.5 w-3.5" /> Have a code?
      </button>
    );
  }

  return (
    <div className={cn('space-y-1.5 animate-in fade-in slide-in-from-top-1 duration-150 motion-reduce:animate-none', className)}>
      <form
        onSubmit={(e) => { e.preventDefault(); void check(value); }}
        className="flex items-center gap-2"
      >
        <div className="relative min-w-0 flex-1">
          <input
            ref={inputRef}
            value={value}
            onChange={(e) => { setValue(e.target.value.toUpperCase()); setError(null); }}
            placeholder="Referral, creator or coupon code"
            aria-label="Code"
            aria-invalid={!!error}
            maxLength={64}
            autoCapitalize="characters"
            spellCheck={false}
            className="w-full rounded-xl border border-border bg-background px-3 py-2 pr-8 text-sm uppercase tracking-wide outline-none transition-colors placeholder:normal-case placeholder:tracking-normal focus:border-primary"
          />
          {value && (
            <button type="button" aria-label="Clear code" onClick={() => { setValue(''); setError(null); }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button type="submit" disabled={busy || !value.trim()} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50">
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Apply
        </button>
      </form>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
};

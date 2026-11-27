import React from 'react';
import { notifyToast as appToast } from '@/components/shared/confirmDialog';
import { CheckIcon, Sparkles, Zap, Shield, Crown, DollarSign } from 'lucide-react';

// ──────────────────────────────────────────────────────────────────────────────
// Plan definitions — exactly matching the user's spec
// ──────────────────────────────────────────────────────────────────────────────
const FREE_FEATURES: { text: string; badge?: string }[] = [
  { text: 'Up to 5 projects & 10 members per project', badge: '5 max' },
  { text: 'Up to 25 active tasks & 25 active notes', badge: '25 max' },
  { text: 'Up to 20 subtasks & 20 checklists per task' },
  { text: 'Up to 10 tags & 5 task/note templates' },
  { text: 'Free Dashboard & Insights modules', badge: 'Max 8 widgets' },
  { text: 'Normal overdue alerts & normal support' },
];

const PREMIUM_FEATURES: { text: string; badge?: string }[] = [
  { text: 'Everything in Free' },
  { text: 'Up to 15 projects & 15 members per project', badge: '15 max' },
  { text: 'Up to 100 active tasks & 100 active notes', badge: '100 max' },
  { text: 'Files & images (15 each, up to 10MB)', badge: '10MB max' },
  { text: 'Premium Dashboard & Insights + CSV Export', badge: 'Max 14 widgets' },
  { text: 'AI Assistant (20/day), Smart Alerts & Email notifications' },
  { text: 'Priority support & custom colors/fonts' },
];

const PRO_FEATURES: { text: string; badge?: string }[] = [
  { text: 'Everything in Premium' },
  { text: 'Up to 20 projects & 20 members per project', badge: '20 max' },
  { text: 'Unlimited active tasks, notes & templates', badge: 'Unlimited' },
  { text: 'Files & images (25 each, up to 25MB)', badge: '25MB max' },
  { text: 'Pro Dashboard & Insights + CSV & PDF Export', badge: 'Unlimited widgets' },
  { text: 'AI Task & Note Builders + Task & Note Analysis' },
  { text: 'Weekly AI Summary Emails & Priority support' },
];

// ──────────────────────────────────────────────────────────────────────────────
// Feature row
// ──────────────────────────────────────────────────────────────────────────────
const Feature = ({ text, badge }: { text: string; badge?: string }) => (
  <li className="flex items-start gap-3 py-1">
    <CheckIcon className="h-4 w-4 text-emerald-500 mt-0.5 flex-shrink-0" />
    <span className="text-sm text-muted-foreground flex-1">{text}</span>
    {badge && (
      <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary whitespace-nowrap flex-shrink-0">
        {badge}
      </span>
    )}
  </li>
);

// ──────────────────────────────────────────────────────────────────────────────
// PayPal checkout helper
// ──────────────────────────────────────────────────────────────────────────────
async function startPayPalCheckout(tier: string, planType = 'personal', seats = 1) {
  try {
    const res = await fetch('/api/payment/create-checkout-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tier, planType, seats }),
      credentials: 'include',
    });
    
    if (res.status === 401) {
      // User is not authenticated, redirect to login
      window.location.href = '/login';
      return;
    }
    
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to start checkout');
    if (data.approvalUrl) window.location.href = data.approvalUrl;
    else throw new Error('No PayPal approval URL returned');
  } catch (err) {
    appToast(err instanceof Error ? err.message : 'Checkout failed. Please try again.');
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// Main pricing page
// ──────────────────────────────────────────────────────────────────────────────
const PricingPage = () => {
  const [pricing, setPricing] = React.useState<{ pro: number; premium: number }>({ pro: 9.99, premium: 4.99 });
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/payment/pricing');
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.pro?.price != null && data?.premium?.price != null) {
          setPricing({ pro: Number(data.pro.price), premium: Number(data.premium.price) });
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, []);
  return (
    <div className="h-full overflow-y-auto py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto">

        {/* Header */}
        <div className="text-center mb-14">
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight">
            Simple, transparent pricing
          </h1>
          <p className="mt-4 text-lg text-muted-foreground max-w-2xl mx-auto">
            Start free. Upgrade whenever you need more power.
          </p>
          <div className="inline-flex items-center gap-2 mt-5 px-4 py-2 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 text-sm font-medium">
            <DollarSign className="w-4 h-4" />
            Secure payments via PayPal
          </div>
        </div>

        {/* ── 3 Plan Cards ── */}
        <div className="stagger-in grid grid-cols-1 md:grid-cols-3 gap-6 items-start">

          {/* FREE */}
          <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 flex flex-col gap-6 shadow-sm hover:shadow-md transition-shadow">
            <div>
              <div className="w-11 h-11 rounded-xl bg-slate-500/10 flex items-center justify-center mb-4">
                <Shield className="w-5 h-5 text-slate-500" />
              </div>
              <h2 className="text-2xl font-bold">Free</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Good for basic users who just need simple organisation.
              </p>
              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold">$0</span>
                <span className="text-muted-foreground">/month</span>
              </div>
            </div>
            <ul className="space-y-1 flex-1">
              {FREE_FEATURES.map((f, i) => <Feature key={i} {...f} />)}
            </ul>
            <button
              disabled
              className="w-full py-2.5 border border-border rounded-xl text-sm font-semibold text-muted-foreground cursor-default"
            >
              Current Plan
            </button>
          </div>

          {/* PREMIUM */}
          <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 flex flex-col gap-6 shadow-sm hover:shadow-md transition-shadow">
            <div>
              <div className="w-11 h-11 rounded-xl bg-blue-500/10 flex items-center justify-center mb-4">
                <Zap className="w-5 h-5 text-blue-500" />
              </div>
              <h2 className="text-2xl font-bold">Premium</h2>
              <p className="text-sm text-muted-foreground mt-1">
                The standard for advanced productivity.
              </p>
              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold">${pricing.premium.toFixed(2)}</span>
                <span className="text-muted-foreground">/mo</span>
              </div>
            </div>
            <ul className="space-y-1 flex-1">
              {PREMIUM_FEATURES.map((f, i) => <Feature key={i} {...f} />)}
            </ul>
            <button
              onClick={() => startPayPalCheckout('premium', 'personal')}
              className="w-full py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-sm font-bold shadow-lg shadow-blue-500/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <DollarSign className="inline w-4 h-4 mr-1" />
              Get Premium
            </button>
          </div>

          {/* PRO — Most Popular */}
          <div className="rounded-2xl border-2 border-purple-400/60 bg-card p-6 sm:p-8 flex flex-col gap-6 shadow-xl shadow-purple-500/10 md:scale-[1.03] relative">
            <div className="absolute -top-4 left-1/2 -translate-x-1/2">
              <span className="bg-gradient-to-r from-purple-600 to-pink-600 text-white text-[11px] font-bold px-4 py-1.5 rounded-full shadow-lg uppercase tracking-wider">
                Most Popular
              </span>
            </div>
            <div>
              <div className="w-11 h-11 rounded-xl bg-purple-500/10 flex items-center justify-center mb-4">
                <Crown className="w-5 h-5 text-purple-500" />
              </div>
              <h2 className="text-2xl font-bold">Pro</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Peak performance with AI-powered intelligence.
              </p>
              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold">${pricing.pro.toFixed(2)}</span>
                <span className="text-muted-foreground">/mo</span>
              </div>
            </div>
            <ul className="space-y-1 flex-1">
              {PRO_FEATURES.map((f, i) => <Feature key={i} {...f} />)}
            </ul>
            <button
              onClick={() => startPayPalCheckout('pro', 'personal')}
              className="w-full py-2.5 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white rounded-xl text-sm font-bold shadow-lg shadow-purple-500/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <Sparkles className="inline w-4 h-4 mr-1" />
              Get Pro
            </button>
          </div>
        </div>

        <p className="text-center text-xs text-muted-foreground mt-8">
          Billed monthly. Cancel any time. All payments secured by PayPal.
        </p>

        {/* ── Feature comparison note ── */}
        <div className="mt-20 bg-muted/40 border border-border rounded-2xl p-8">
          <h2 className="text-2xl font-bold text-center mb-8">What each plan includes</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Shield className="w-4 h-4 text-slate-500" />
                <h3 className="font-semibold">Free</h3>
              </div>
              <p className="text-sm text-muted-foreground">
                Perfect for light personal use. Get the core task, note, and project tools — no credit card needed.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Zap className="w-4 h-4 text-blue-500" />
                <h3 className="font-semibold">Premium</h3>
              </div>
              <p className="text-sm text-muted-foreground">
                Removes all limits: unlimited tasks and projects, smart auto-scheduling, reminders, labels, attachments, task analysis and full cloud sync across all devices.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Crown className="w-4 h-4 text-purple-500" />
                <h3 className="font-semibold">Pro</h3>
              </div>
              <p className="text-sm text-muted-foreground">
                Everything in Premium plus AI-driven scheduling, AI task builder, analytics dashboards, custom fonts & themes and priority support.
              </p>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};

export default PricingPage;
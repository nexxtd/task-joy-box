import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';

export const DEFAULT_REFERRAL_TERMS = `Referral program terms

1. Friend discount. A friend who signs up with your code gets a discount on their first paid month. It applies to the first plan purchase only and cannot be combined with a coupon (the bigger discount is used).

2. Credits. You earn credits once per friend, when that friend makes their first payment. Credits have no cash value, cannot be transferred and cannot be cashed out. Credits are removed if the payment is refunded or the referral is later blocked.

3. Milestones. When 1, 3, 5, 10, 25 and 50 friends have paid with your code you automatically receive bonus credits or plan time, once per milestone. Milestones count paid friends on normal (non-creator) codes.

4. Rewards. Credits can be spent on plan time. Reward time is added on top of your current plan and pauses while an organization covers your plan. When it ends you move to Free and keep all your data.

5. Fair use. Self-referrals, multiple accounts, sharing a device with the code owner and other abuse are not allowed. Each person may be referred once and has one code. Codes that look official or are offensive are not allowed. We may pause or remove codes and block referrals at any time.

6. Creators. Approved creators earn a share of what each referred user actually pays, for a limited number of months from that user's first payment. Earnings are held for 30 days, reversed on refunds and paid monthly once the minimum payout is reached. Creators must clearly disclose that they earn from their link.

7. Changes. We may change or end the program. Changes to the friend discount only affect new sign-ups.`;

export default function ReferralTerms() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/referrals/terms', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : { text: '' }))
      .then(d => { if (alive) setText((d?.text || '').trim() || DEFAULT_REFERRAL_TERMS); })
      .catch(() => { if (alive) setText(DEFAULT_REFERRAL_TERMS); });
    return () => { alive = false; };
  }, []);

  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      <div className="w-full max-w-3xl px-4 md:px-8 py-6">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? window.history.back() : (window.location.href = '/'))}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-6"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <h1 className="text-2xl font-semibold tracking-tight">Referral terms</h1>
        <p className="text-sm text-muted-foreground mt-1 mb-6">The rules for inviting friends, earning credits and milestone rewards, and the creator program.</p>
        {text === null ? (
          <div className="space-y-2" aria-hidden="true">
            {[0, 1, 2, 3].map(i => <div key={i} className="h-4 rounded bg-muted animate-pulse" />)}
          </div>
        ) : (
          <div className="text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground/90">{text}</div>
        )}
      </div>
    </div>
  );
}

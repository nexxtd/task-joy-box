import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { formatDate } from '@/lib/pricingClient';

interface Receipt {
  id: number; number: string; description: string; tier: string; period: string; currency: string;
  subtotal: number; discount: number; credit: number; amount: number; codeLabel: string | null; createdAt: string;
}

const money = (n: number, currency: string) => {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(n); } catch { return currency + ' ' + n.toFixed(2); }
};

const CheckoutSuccess: React.FC = () => {
  const [params] = useSearchParams();
  const { refreshUser } = useAuth();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [loading, setLoading] = useState(true);
  const id = params.get('receipt');

  useEffect(() => {
    void refreshUser().catch(() => {});
    if (!id) { setLoading(false); return; }
    fetch('/api/pricing/receipts/' + encodeURIComponent(id), { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setReceipt(d))
      .catch(() => {})
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  return (
    <div className="flex-1 overflow-y-auto bg-background/50">
      <div className="mx-auto max-w-lg px-4 py-10 sm:py-16">
        <div className="rounded-[2rem] border-2 border-border bg-card p-6 text-center shadow-sm animate-in fade-in zoom-in-95 duration-200 motion-reduce:animate-none sm:p-8">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <h1 className="mt-4 text-2xl font-black text-foreground">You're all set</h1>
          {loading ? (
            <Loader2 className="mx-auto mt-6 h-5 w-5 animate-spin text-muted-foreground" />
          ) : receipt ? (
            <>
              <p className="mt-2 text-sm text-muted-foreground">{receipt.description} is active.</p>
              <div className="mt-6 space-y-2 rounded-xl border border-border bg-background p-4 text-left text-sm">
                <div className="flex justify-between gap-3"><span className="text-muted-foreground">Plan</span><span className="font-semibold capitalize">{receipt.tier} ({receipt.period})</span></div>
                <div className="flex justify-between gap-3"><span className="text-muted-foreground">Receipt</span><span className="font-mono text-xs">{receipt.number}</span></div>
                <div className="flex justify-between gap-3"><span className="text-muted-foreground">Date</span><span>{formatDate(receipt.createdAt)}</span></div>
                <div className="flex justify-between gap-3"><span className="text-muted-foreground">Subtotal</span><span>{money(receipt.subtotal, receipt.currency)}</span></div>
                {receipt.credit > 0 && <div className="flex justify-between gap-3"><span className="text-muted-foreground">Credit</span><span>-{money(receipt.credit, receipt.currency)}</span></div>}
                {receipt.discount > 0 && <div className="flex justify-between gap-3"><span className="text-muted-foreground">{receipt.codeLabel || 'Discount'}</span><span>-{money(receipt.discount, receipt.currency)}</span></div>}
                <div className="flex justify-between gap-3 border-t border-border pt-2 font-semibold"><span>Paid</span><span>{money(receipt.amount, receipt.currency)}</span></div>
              </div>
            </>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Your plan is active. You can find your receipt in Settings &gt; Billing.</p>
          )}
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Link to="/" className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">Go to Dashboard</Link>
            <Link to="/settings?tab=billing" className="rounded-xl border border-border px-5 py-2.5 text-sm font-medium hover:bg-muted">View billing</Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CheckoutSuccess;

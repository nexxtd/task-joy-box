import React, { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export const TERMS_LAST_UPDATED = 'December 10, 2026';

export const TERMS_OF_SERVICE = `1. Your account. You need an account to use My Planner. Keep your sign-in details private; you are responsible for what happens under your account. You must be old enough to agree to these terms where you live, or have a parent or guardian agree for you.

2. Plans and payment. Free is free. Paid plans (Premium, Pro, Family and School) are billed in advance, monthly or yearly, at the price shown at checkout. Payments are processed by PayPal; we never see or store your full card details. Prices include any discount or code shown in your order summary.

3. Renewal. Paid plans renew automatically at the end of each period at the renewal price shown at checkout, unless you cancel before the renewal date in Settings > Billing (or, for organizations, in the organization's billing settings).

4. Upgrades and downgrades. An upgrade starts right away; you pay the difference for the days left in your current period, or start a new period with unused time credited, as shown at checkout. A downgrade starts at the end of your current period. Nothing is charged or refunded for a downgrade today.

5. Cancelling and refunds. When you cancel you keep your plan until the end of the period you paid for, then move to Free. We do not refund partly used periods, except where the law requires it. If you think you were charged by mistake, contact support within 30 days.

6. Your content. Your tasks, notes, projects and files stay yours. We store and process them only to run the service for you and the people you choose to share them with. If you move to a lower plan, your data is kept; you may not be able to add more until you are under that plan's limits.

7. Acceptable use. Do not use My Planner to break the law, upload harmful code, abuse or harass others, try to access accounts or data that are not yours, or overload or disrupt the service. We may suspend accounts that do.

8. Organizations. If an organization (a family or school) provides your plan, its owner and admins can manage your membership and plan. Your private tasks and notes are not shared with them unless you share them.

9. AI features. AI suggestions can be wrong. Check anything important before relying on it.

10. Availability. We work to keep My Planner running and your data safe, but the service is provided as is, without guarantees that it will always be available or error free. To the extent the law allows, our liability is limited to the amount you paid us in the 12 months before the claim.

11. Changes. We may update these terms or our prices. We will tell you about important changes before they apply to you. Price changes apply from your next renewal.

12. Contact. Questions about these terms or a charge? Open a ticket in Support.`;

/** The terms text, styled for a page or a dialog. */
export const TermsOfServiceBody: React.FC = () => (
  <div className="space-y-3">
    <p className="text-xs text-muted-foreground">Last updated {TERMS_LAST_UPDATED}</p>
    <div className="text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground/90">{TERMS_OF_SERVICE}</div>
  </div>
);

/**
 * "terms of service" as an inline link that opens the full terms in a dialog.
 * Safe inside a <label>: clicking it opens the terms without ticking the box.
 */
export const TermsLink: React.FC<{ children?: React.ReactNode }> = ({ children = 'terms of service' }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }}
        className="font-medium text-primary underline-offset-2 hover:underline"
      >
        {children}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] w-[calc(100vw-2rem)] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Terms of service</DialogTitle>
            <DialogDescription>What you agree to when you use My Planner and buy a plan.</DialogDescription>
          </DialogHeader>
          <TermsOfServiceBody />
          <div className="flex justify-end pt-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90">Close</button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

/** Standalone /terms page. */
export default function TermsOfServicePage() {
  return (
    <div className="min-h-[100dvh] bg-background text-foreground">
      <div className="w-full max-w-3xl px-4 md:px-8 py-6">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? window.history.back() : (window.location.href = '/'))}
          className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          ← Back
        </button>
        <h1 className="text-2xl font-semibold tracking-tight">Terms of service</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">What you agree to when you use My Planner and buy a plan.</p>
        <TermsOfServiceBody />
      </div>
    </div>
  );
}

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, MousePointerClick, UserPlus, CreditCard, Wallet, Download, Pencil, FileText, Clock, XCircle } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { Checkbox } from '@/components/ui/checkbox';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { dateLocale } from '@/i18n/format';
import { referralApi, CopyField } from '@/components/settings/ReferralsSection';
import { SectionError, SectionHeader, SectionSkeleton } from '@/components/settings/SectionState';

interface CreatorDashboard {
  status: string | null;
  application: { id: number; name: string; platforms: string; content_link: string; status: string; admin_note: string | null; created_at: string } | null;
  minPayoutUsd: number;
  holdDays: number;
  cutPct: number;
  months: number;
  code?: string;
  codeStatus?: string;
  link?: string;
  clicks?: { total: number; month: number };
  signups?: { total: number; month: number };
  payingUsers?: number;
  earnings?: { month: number; pending: number; payable: number; paid: number; payoutEligible: boolean };
  payouts?: Array<{ id: number; amountUsd: number; note: string | null; createdAt: string }>;
}

interface KitFile { id: number; category: string; name: string; file_name: string; file_type: string; file_size: number; updated_at: string }

export const KIT_CATEGORY_LABELS: Record<string, string> = {
  'logos-light': 'Logos (light)',
  'logos-dark': 'Logos (dark)',
  banners: 'Banners',
  'story-images': 'Story images',
  brand: 'Brand colours & fonts',
  'sample-post': 'Sample post & script',
  disclosure: 'Disclosure guide',
};

const usd = (n: number | undefined) => `$${(Number(n) || 0).toFixed(2)}`;
const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString(dateLocale(), { year: 'numeric', month: 'short', day: 'numeric' }) : '');
const fmtSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function Stat({ icon: Icon, label, value, sub }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string | number; sub?: string }) {
  return (
    <div className="p-4 bg-card border border-border rounded-2xl min-w-0">
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Icon className="w-3.5 h-3.5" /> <span className="truncate">{label}</span></div>
      <p className="mt-1 text-xl font-bold tabular-nums truncate">{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground truncate">{sub}</p>}
    </div>
  );
}

export default function CreatorSection() {
  const [data, setData] = useState<CreatorDashboard | null>(null);
  const [err, setErr] = useState('');
  const [retrying, setRetrying] = useState(false);
  const load = useCallback(async () => {
    setRetrying(true);
    try {
      setErr('');
      const d = await referralApi<CreatorDashboard>('/creator');
      if (!d || typeof d !== 'object' || !('status' in d)) throw new Error('The creator program is not available right now. Please try again in a moment.');
      setData(d);
    } catch (e: any) { setErr(e.message); } finally { setRetrying(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (err && !data) return <SectionError title="Creator program" message={err} onRetry={load} retrying={retrying} />;
  if (!data) return <SectionSkeleton title="Creator program" />;

  const approved = ['approved', 'paused', 'banned'].includes(String(data.status));
  return (
    <div className="space-y-4 min-w-0">
      <SectionHeader
        title="Creator program"
        description={<>
          Earn {data.cutPct}% of what people you refer pay, for {data.months} months from their first payment.{' '}
          <a href="/referral-terms" target="_blank" rel="noreferrer" className="text-primary hover:underline">Referral terms</a>
        </>}
      />
      {approved ? <CreatorDashboardView data={data} reload={load} /> : <ApplicationView data={data} onSubmitted={setData} />}
    </div>
  );
}

function ApplicationView({ data, onSubmitted }: { data: CreatorDashboard; onSubmitted: (d: CreatorDashboard) => void }) {
  const app = data.application;
  const [reapply, setReapply] = useState(false);
  const [name, setName] = useState(app?.name || '');
  const [platforms, setPlatforms] = useState(app?.platforms || '');
  const [contentLink, setContentLink] = useState(app?.content_link || '');
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  if (app?.status === 'pending') {
    return (
      <div className="p-5 bg-card border border-border rounded-2xl flex gap-3">
        <Clock className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-semibold">Application under review</p>
          <p className="text-xs text-muted-foreground mt-0.5">Sent {fmtDate(app.created_at)}. We'll notify you when it's reviewed.</p>
        </div>
      </div>
    );
  }
  if (app?.status === 'denied' && !reapply) {
    return (
      <div className="p-5 bg-card border border-border rounded-2xl space-y-3">
        <div className="flex gap-3">
          <XCircle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">Your application wasn't approved</p>
            <p className="text-xs text-muted-foreground mt-0.5">{app.admin_note || 'You can update your details and apply again.'}</p>
          </div>
        </div>
        <button onClick={() => setReapply(true)} className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90">Apply again</button>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    if (!name.trim() || !platforms.trim() || !contentLink.trim()) { setFormErr('Fill in every field.'); return; }
    if (!agreed) { setFormErr('Tick "I agree to the referral terms" to apply.'); return; }
    setSaving(true);
    try {
      const fresh = await referralApi<CreatorDashboard>('/creator/apply', { method: 'POST', body: JSON.stringify({ name, platforms, contentLink, agreed }) });
      onSubmitted(fresh);
      toast({ description: 'Application sent.' });
    } catch (e2: any) {
      setFormErr(e2.message);
    } finally { setSaving(false); }
  };

  const inputCls = 'w-full px-3 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30';
  return (
    <form onSubmit={submit} className="p-5 bg-card border border-border rounded-2xl space-y-3">
      <div>
        <p className="text-sm font-semibold">Apply to become a creator</p>
        <p className="text-xs text-muted-foreground mt-0.5">Tell us where you post. We'll notify you once your application is reviewed.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          { value: `${data.cutPct}%`, label: 'of what referred users pay' },
          { value: `${data.months} mo`, label: 'of earnings per referral' },
          { value: usd(data.minPayoutUsd), label: 'minimum monthly payout' },
        ].map(t => (
          <div key={t.label} className="rounded-xl bg-muted/40 px-3 py-2.5">
            <p className="text-lg font-semibold tabular-nums text-foreground">{t.value}</p>
            <p className="text-[11px] text-muted-foreground">{t.label}</p>
          </div>
        ))}
      </div>
      <div>
        <label htmlFor="creator-name" className="block text-xs font-medium mb-1">Name</label>
        <input id="creator-name" value={name} onChange={e => setName(e.target.value)} maxLength={120} className={inputCls} />
      </div>
      <div>
        <label htmlFor="creator-platforms" className="block text-xs font-medium mb-1">Where you post</label>
        <input id="creator-platforms" value={platforms} onChange={e => setPlatforms(e.target.value)} placeholder="YouTube, TikTok, blog…" maxLength={500} className={inputCls} />
      </div>
      <div>
        <label htmlFor="creator-link" className="block text-xs font-medium mb-1">Link to your content</label>
        <input id="creator-link" type="url" value={contentLink} onChange={e => setContentLink(e.target.value)} placeholder="https://" maxLength={500} className={inputCls} />
      </div>
      <label className="flex items-start gap-2 text-sm cursor-pointer">
        <Checkbox checked={agreed} onCheckedChange={v => setAgreed(v === true)} className="mt-0.5" aria-label="I agree to the referral terms" />
        <span>I agree to the <a href="/referral-terms" target="_blank" rel="noreferrer" className="text-primary hover:underline" onClick={e => e.stopPropagation()}>referral terms</a></span>
      </label>
      {formErr && <p className="text-xs text-destructive" role="alert">{formErr}</p>}
      <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-60 inline-flex items-center gap-1.5">
        {saving && <Loader2 className="w-4 h-4 animate-spin" />} Send application
      </button>
    </form>
  );
}

function CreatorDashboardView({ data, reload }: { data: CreatorDashboard; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(data.code || '');
  const [codeErr, setCodeErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [kit, setKit] = useState<KitFile[] | null>(null);

  useEffect(() => {
    referralApi<{ files: KitFile[] }>('/creator/kit').then(d => setKit(d.files)).catch(() => setKit([]));
  }, []);

  const saveCode = async () => {
    const next = draft.trim().toUpperCase();
    if (next === data.code) { setEditing(false); return; }
    if (!/^[A-Z0-9]{4,16}$/.test(next)) { setCodeErr('Use 4-16 letters or numbers.'); return; }
    if (!(await confirmDialog({ title: 'Change your code?', description: `${data.code} and its link stop working right away.`, confirmLabel: 'Change code' }))) return;
    setSaving(true);
    try {
      await referralApi('/me/code', { method: 'PUT', body: JSON.stringify({ code: next }) });
      toast({ description: 'Saved. Your new code and link are live.' });
      setEditing(false);
      reload();
    } catch (e: any) { setCodeErr(e.message); } finally { setSaving(false); }
  };

  const e = data.earnings ?? { month: 0, pending: 0, payable: 0, paid: 0, payoutEligible: false };
  const grouped = (kit || []).reduce<Record<string, KitFile[]>>((acc, f) => { (acc[f.category] ||= []).push(f); return acc; }, {});
  return (
    <div className="space-y-4">
      {data.status !== 'approved' && (
        <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/5 text-xs text-destructive">
          Your creator account is {data.status}. Your code doesn't earn right now. Contact support if you think this is a mistake.
        </div>
      )}
      <div className="p-5 bg-card border border-border rounded-2xl space-y-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
          <CopyField label="Creator code" value={data.code || ''} />
          <CopyField label="Creator link" value={data.link || ''} />
        </div>
        {editing ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <input
                autoFocus
                aria-label="Custom creator code"
                value={draft}
                onChange={ev => { setDraft(ev.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)); setCodeErr(''); }}
                onKeyDown={ev => { if (ev.key === 'Enter') saveCode(); if (ev.key === 'Escape') setEditing(false); }}
                className="flex-1 min-w-[10rem] px-3 py-2 rounded-lg border border-border bg-background text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
              <button onClick={saveCode} disabled={saving} className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium disabled:opacity-60 inline-flex items-center gap-1.5">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save</button>
              <button onClick={() => setEditing(false)} className="px-3 py-2 rounded-lg border border-border text-xs hover:bg-muted">Cancel</button>
            </div>
            {codeErr && <p className="text-xs text-destructive" role="alert">{codeErr}</p>}
          </div>
        ) : (
          <button onClick={() => { setDraft(data.code || ''); setEditing(true); }} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"><Pencil className="w-3.5 h-3.5" /> Choose a custom code</button>
        )}
      </div>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Stat icon={MousePointerClick} label="Link clicks" value={data.clicks?.total ?? 0} sub={`${data.clicks?.month ?? 0} this month`} />
        <Stat icon={UserPlus} label="Sign-ups" value={data.signups?.total ?? 0} sub={`${data.signups?.month ?? 0} this month`} />
        <Stat icon={CreditCard} label="Paying users" value={data.payingUsers ?? 0} />
        <Stat icon={Wallet} label="Earned this month" value={usd(e.month)} />
      </div>

      <div className="p-5 bg-card border border-border rounded-2xl">
        <div className="grid gap-3 grid-cols-3 text-center">
          <div><p className="text-[11px] text-muted-foreground">Pending ({data.holdDays}-day hold)</p><p className="text-lg font-bold tabular-nums">{usd(e.pending)}</p></div>
          <div><p className="text-[11px] text-muted-foreground">Ready for payout</p><p className="text-lg font-bold tabular-nums">{usd(e.payable)}</p></div>
          <div><p className="text-[11px] text-muted-foreground">Paid</p><p className="text-lg font-bold tabular-nums">{usd(e.paid)}</p></div>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground text-center">
          Payouts are sent monthly once you have at least {usd(data.minPayoutUsd)} ready.{e.payoutEligible ? ' You qualify for the next payout.' : ''}
        </p>
      </div>

      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        <p className="px-5 pt-4 pb-2 text-sm font-semibold">Payout history</p>
        <div className="divide-y divide-border">
          {(data.payouts || []).length === 0 ? <p className="px-5 pb-5 text-sm text-muted-foreground">No payouts yet.</p> : data.payouts!.map(p => (
            <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">{fmtDate(p.createdAt)}{p.note ? ` · ${p.note}` : ''}</span>
              <span className="font-semibold tabular-nums">{usd(p.amountUsd)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
        <p className="text-sm font-semibold">Creator kit</p>
        {kit === null ? <div className="h-4 w-1/3 rounded bg-muted animate-pulse" /> : kit.length === 0 ? (
          <p className="text-sm text-muted-foreground">The kit is being prepared. Check back soon.</p>
        ) : Object.keys(KIT_CATEGORY_LABELS).filter(c => grouped[c]?.length).map(c => (
          <div key={c}>
            <p className="text-[11px] font-semibold text-muted-foreground mb-1.5">{KIT_CATEGORY_LABELS[c]}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {grouped[c].map(f => (
                <a key={f.id} href={`/api/referrals/creator/kit/${f.id}/download`} className="flex items-center gap-2 p-2.5 rounded-lg border border-border hover:bg-muted/60 transition-colors min-w-0">
                  <FileText className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-sm">{f.name}</span>
                  <span className="text-[11px] text-muted-foreground flex-shrink-0">{fmtSize(f.file_size)}</span>
                  <Download className="w-4 h-4 flex-shrink-0" />
                </a>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

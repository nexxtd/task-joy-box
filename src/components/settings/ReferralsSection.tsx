import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Check, Gift, Users, History as HistoryIcon, Trophy, Pencil, Loader2, ExternalLink, Coins, Share2, Mail, MessageCircle, Linkedin, Flag, CreditCard } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { dateLocale } from '@/i18n/format';
import { getDeviceId } from '@/lib/deviceId';
import { fetchSectionJson, SectionError, SectionHeader, SectionSkeleton } from '@/components/settings/SectionState';
import { PillSwitch } from '@/components/settings/SettingsUI';

export async function referralApi<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  return fetchSectionJson<T>(`/api/referrals${path}`, {
    ...init,
    headers: init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json', ...(init.headers || {}) } : init.headers,
  });
}

export interface ReferralOverview {
  code: string;
  codeStatus: string;
  codeKind: 'user' | 'creator';
  link: string;
  credits: number;
  showName: boolean;
  notifPrefs: Record<string, boolean>;
  rewardEndsAt: string | null;
  rewardTier: string | null;
  rewardBankDays: number;
  friendDiscountPct: number;
  creditsPerReferral: number;
  leaderboardEnabled: boolean;
  programEnabled: boolean;
  creatorStatus: string | null;
  friends: Array<{ id: number; name: string; status: string; blockReason: string | null; joinedAt: string; paidAt: string | null; credits: number; kind: string }>;
  history: Array<{ id: number; delta: number; kind: string; description: string; createdAt: string }>;
  rewards: Array<{ id: number; name: string; tier: string; days: number; cost: number }>;
  paidFriends: number;
  nextMilestone: number | null;
  milestones: Array<{ threshold: number; name: string; description: string; credits: number; tier: string | null; days: number; granted: boolean; grantedAt: string | null }>;
}

const fmtDate = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString(dateLocale(), { year: 'numeric', month: 'short', day: 'numeric' }) : '');

export function CopyField({ label, value, testId }: { label: string; value: string; testId?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium text-muted-foreground mb-1">{label}</p>
      <div className="flex items-center gap-2 min-w-0">
        <code className="flex-1 min-w-0 truncate px-3 py-2 rounded-lg bg-muted/50 border border-border text-sm font-mono text-foreground" title={value}>{value}</code>
        <button
          type="button"
          onClick={copy}
          data-testid={testId}
          aria-label={`Copy ${label.toLowerCase()}`}
          className="flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-xs font-medium hover:bg-muted transition-colors"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

/** Referral on/off switch: the shared Settings PillSwitch with a boolean onChange. */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <PillSwitch checked={checked} onChange={() => onChange(!checked)} label={label} disabled={disabled} />;
}

const STATUS_STYLE: Record<string, string> = {
  joined: 'bg-muted text-muted-foreground',
  verified: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  paid: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  blocked: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
  refunded: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
};
const STATUS_LABEL: Record<string, string> = { joined: 'Joined', verified: 'Verified', paid: 'Paid', blocked: 'Blocked', refunded: 'Blocked' };

export function StatusPill({ status }: { status: string }) {
  return <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS_STYLE[status] || STATUS_STYLE.joined}`}>{STATUS_LABEL[status] || status}</span>;
}

type SubTab = 'share' | 'milestones' | 'rewards' | 'friends' | 'history' | 'leaderboard';

const card = 'rounded-xl border border-border/60 bg-card';

function SectionTitle({ title, purpose, action }: { title: string; purpose: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h3 className="text-base font-semibold text-foreground">{title}</h3>
        <p className="text-sm text-muted-foreground mt-0.5">{purpose}</p>
      </div>
      {action}
    </div>
  );
}

function StatTile({ icon: Icon, label, value, sub }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className={`${card} p-4 min-w-0`}>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon className="w-3.5 h-3.5 flex-shrink-0" /><span className="truncate">{label}</span></div>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground truncate">{value}</p>
      <p className="text-xs text-muted-foreground truncate h-4">{sub || ''}</p>
    </div>
  );
}

/** Opens the share target in a new tab; the native share sheet is used where the browser has one. */
function ShareButtons({ link, code, discount }: { link: string; code: string; discount: number }) {
  const text = `I plan my days with Planora. Sign up with my code ${code} and get ${discount}% off your first paid month:`;
  const enc = encodeURIComponent;
  const targets = [
    { label: 'Email', icon: Mail, href: `mailto:?subject=${enc('Try Planora with my invite')}&body=${enc(`${text} ${link}`)}` },
    { label: 'X', icon: Share2, href: `https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(link)}` },
    { label: 'WhatsApp', icon: MessageCircle, href: `https://wa.me/?text=${enc(`${text} ${link}`)}` },
    { label: 'LinkedIn', icon: Linkedin, href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(link)}` },
  ];
  const canNativeShare = typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function';
  const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-xs font-medium hover:bg-muted transition-colors';
  return (
    <div className="flex flex-wrap gap-2">
      {canNativeShare && (
        <button type="button" className={btn} onClick={() => { (navigator as any).share({ title: 'Planora', text, url: link }).catch(() => {}); }}>
          <Share2 className="w-3.5 h-3.5" /> Share
        </button>
      )}
      {targets.map(t => (
        <a key={t.label} href={t.href} target="_blank" rel="noreferrer" className={btn}><t.icon className="w-3.5 h-3.5" /> {t.label}</a>
      ))}
    </div>
  );
}

export default function ReferralsSection() {
  const [data, setData] = useState<ReferralOverview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<SubTab>('share');
  const [editingCode, setEditingCode] = useState(false);
  const [codeDraft, setCodeDraft] = useState('');
  const [codeError, setCodeError] = useState('');
  const [savingCode, setSavingCode] = useState(false);
  const [redeemingId, setRedeemingId] = useState<number | null>(null);

  const [retrying, setRetrying] = useState(false);
  const load = useCallback(async () => {
    setRetrying(true);
    try {
      setLoadError('');
      const d = await referralApi<ReferralOverview>('/me');
      if (typeof d?.code !== 'string') throw new Error('Your referral details are not available right now. Please try again in a moment.');
      setData({ ...d, friends: d.friends || [], history: d.history || [], rewards: d.rewards || [], notifPrefs: d.notifPrefs || {}, milestones: d.milestones || [], paidFriends: d.paidFriends ?? 0 });
    } catch (e: any) {
      setLoadError(e.message);
    } finally {
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    load();
    // Make sure this device is linked to the account for the device lock.
    referralApi('/me/preferences', { method: 'PATCH', body: JSON.stringify({ deviceId: getDeviceId() }) }).catch(() => {});
  }, [load]);

  const saveCode = async () => {
    const next = codeDraft.trim().toUpperCase();
    if (!data || next === data.code) { setEditingCode(false); return; }
    if (!/^[A-Z0-9]{4,16}$/.test(next)) { setCodeError('Use 4-16 letters or numbers.'); return; }
    const ok = await confirmDialog({ title: 'Change your code?', description: `Your old code ${data.code} and its link stop working right away.`, confirmLabel: 'Change code' });
    if (!ok) return;
    setSavingCode(true);
    setCodeError('');
    const prev = data;
    setData({ ...data, code: next }); // optimistic
    try {
      const fresh = await referralApi<ReferralOverview>('/me/code', { method: 'PUT', body: JSON.stringify({ code: next }) });
      setData(fresh);
      setEditingCode(false);
      toast({ description: 'Saved. Your new code and link are live.' });
    } catch (e: any) {
      setData(prev);
      setCodeError(e.message);
    } finally {
      setSavingCode(false);
    }
  };

  const setShowName = async (v: boolean) => {
    if (!data) return;
    const prev = data.showName;
    setData({ ...data, showName: v });
    try {
      await referralApi('/me/preferences', { method: 'PATCH', body: JSON.stringify({ showName: v }) });
      toast({ description: 'Saved' });
    } catch (e: any) {
      setData(d => (d ? { ...d, showName: prev } : d));
      toast({ description: e.message, variant: 'destructive' });
    }
  };

  const redeem = async (r: ReferralOverview['rewards'][number]) => {
    if (!data) return;
    const ok = await confirmDialog({
      title: `Spend ${r.cost} credits?`,
      description: `You'll get ${r.name}. The time is added on top of your current plan.`,
      confirmLabel: 'Redeem',
    });
    if (!ok) return;
    setRedeemingId(r.id);
    const prev = data;
    setData({ ...data, credits: data.credits - r.cost });
    try {
      const res = await referralApi<{ overview: ReferralOverview; endsAt: string | null; bankedDays: number }>('/me/redeem', { method: 'POST', body: JSON.stringify({ rewardId: r.id }) });
      setData(res.overview);
      toast({
        description: res.endsAt
          ? `Redeemed ${r.name}. Your plan now runs until ${fmtDate(res.endsAt)}.`
          : res.bankedDays
            ? `Redeemed ${r.name}. ${res.bankedDays} days will start when your current plan ends.`
            : `Redeemed ${r.name}.`,
      });
    } catch (e: any) {
      setData(prev);
      toast({ description: e.message, variant: 'destructive' });
    } finally {
      setRedeemingId(null);
    }
  };

  const milestones = data?.milestones || [];
  const paid = data?.paidFriends ?? 0;
  const next = useMemo(() => milestones.find(m => !m.granted && m.threshold > paid) || null, [milestones, paid]);
  const prevThreshold = useMemo(() => [0, ...milestones.filter(m => m.threshold <= paid).map(m => m.threshold)].pop() || 0, [milestones, paid]);

  if (loadError && !data) return <SectionError title="Referrals" message={loadError} onRetry={load} retrying={retrying} />;
  if (!data) return <SectionSkeleton title="Referrals" rows={3} />;

  const tabs: Array<{ id: SubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'share', label: 'Share & earn', icon: Share2 },
    { id: 'milestones', label: 'Milestones', icon: Flag },
    { id: 'rewards', label: 'Credit shop', icon: Gift },
    { id: 'friends', label: `Friends (${data.friends.length})`, icon: Users },
    { id: 'history', label: 'Credit history', icon: HistoryIcon },
    ...(data.leaderboardEnabled ? [{ id: 'leaderboard' as SubTab, label: 'Leaderboard', icon: Trophy }] : []),
  ];

  const nextReward = [...data.rewards].sort((a, b) => a.cost - b.cost).find(r => r.cost > data.credits);
  const milestonePct = next ? Math.min(100, Math.round(((paid - prevThreshold) / Math.max(1, next.threshold - prevThreshold)) * 100)) : 100;

  return (
    <div className="space-y-5 min-w-0">
      <SectionHeader
        title="Referrals"
        description={<>
          Invite friends to Planora: they get {data.friendDiscountPct}% off their first paid month, you get {data.creditsPerReferral} credits per paying friend plus milestone rewards.{' '}
          <a href="/referral-terms" target="_blank" rel="noreferrer" className="text-primary hover:underline">Referral terms</a>
        </>}
      />

      {!data.programEnabled && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
          The referral program is paused right now. Your code and credits are safe.
        </div>
      )}

      {/* Overview: the key numbers at a glance, no scrolling needed. */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatTile icon={Coins} label="Credits to spend" value={data.credits} sub={nextReward ? `${nextReward.cost - data.credits} more for ${nextReward.name}` : 'Enough for any reward'} />
        <StatTile icon={Users} label="Friends joined" value={data.friends.length} sub="Signed up with your code" />
        <StatTile icon={CreditCard} label="Friends paid" value={paid} sub="Count toward milestones" />
        <StatTile icon={Flag} label="Next milestone" value={next ? `${next.threshold - paid} to go` : 'All reached'} sub={next ? `${next.name}: ${next.description}` : 'Thanks for spreading the word'} />
      </div>

      {/* Topic bar. Same weight and border in both states so nothing reflows. */}
      <div role="tablist" aria-label="Referral sections" className="flex flex-wrap gap-1.5">
        {tabs.map(t => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg border whitespace-nowrap transition-colors ${tab === t.id ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/50'}`}
          >
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {/* Fixed minimum height so switching topics never makes the page jump. */}
      <div className="min-h-[30rem]">
        {tab === 'share' && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <section className={`${card} p-5 min-w-0`}>
              <SectionTitle title="Your invite" purpose="Share your link, or have friends enter your code at checkout." />
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
                  <CopyField label="Your code" value={data.code} testId="button-copy-referral-code" />
                  <CopyField label="Your link" value={data.link} testId="button-copy-referral-link" />
                </div>
                {data.codeStatus !== 'active' && <p className="text-xs text-destructive">Your code is {data.codeStatus} and can't be used right now.</p>}
                <ShareButtons link={data.link} code={data.code} discount={data.friendDiscountPct} />
                <div className="min-h-[2.25rem]">
                  {editingCode ? (
                    <div className="space-y-2">
                      <label htmlFor="custom-referral-code" className="text-xs font-medium text-muted-foreground">Custom code (4-16 letters or numbers)</label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          id="custom-referral-code"
                          autoFocus
                          value={codeDraft}
                          onChange={e => { setCodeDraft(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)); setCodeError(''); }}
                          onKeyDown={e => { if (e.key === 'Enter') saveCode(); if (e.key === 'Escape') setEditingCode(false); }}
                          className="flex-1 min-w-[10rem] px-3 py-2 rounded-lg border border-border bg-background text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                        <button onClick={saveCode} disabled={savingCode} className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-60 inline-flex items-center gap-1.5">
                          {savingCode && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save
                        </button>
                        <button onClick={() => { setEditingCode(false); setCodeError(''); }} className="px-3 py-2 rounded-lg border border-border text-xs hover:bg-muted">Cancel</button>
                      </div>
                      {codeError && <p className="text-xs text-destructive" role="alert">{codeError}</p>}
                    </div>
                  ) : (
                    <button
                      onClick={() => { setCodeDraft(data.code); setEditingCode(true); }}
                      disabled={data.codeStatus === 'banned'}
                      className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline disabled:opacity-50"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Choose a custom code
                    </button>
                  )}
                </div>
              </div>
            </section>
            <section className={`${card} p-5 min-w-0`}>
              <SectionTitle title="How it works" purpose="What you and your friend get at each step." />
              <ol className="space-y-4">
                {[
                  { n: 1, t: 'Share your link or code', d: `Your friend gets ${data.friendDiscountPct}% off their first paid month.` },
                  { n: 2, t: 'Your friend pays for a plan', d: `You earn ${data.creditsPerReferral} credits once their first payment goes through.` },
                  { n: 3, t: 'Unlock milestones', d: `Bonus credits and free Premium or Pro at ${milestones.map(m => m.threshold).join(', ')} paid friends.` },
                  { n: 4, t: 'Spend credits', d: 'Trade credits for plan time in the credit shop. It stacks on your current plan.' },
                ].map(s => (
                  <li key={s.n} className="flex gap-3">
                    <span className="w-6 h-6 rounded-full bg-muted text-xs font-semibold flex items-center justify-center flex-shrink-0 tabular-nums">{s.n}</span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{s.t}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">{s.d}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mt-4 pt-4 border-t border-border/60 text-xs text-muted-foreground space-y-0.5">
                {data.rewardEndsAt && <p>Reward time until {fmtDate(data.rewardEndsAt)}</p>}
                {data.rewardBankDays > 0 && <p>{data.rewardBankDays} reward days waiting for your current plan to end</p>}
                <p>Credits can't be cashed out or transferred.</p>
              </div>
            </section>
          </div>
        )}

        {tab === 'milestones' && (
          <section className={`${card} p-5`}>
            <SectionTitle title="Milestone rewards" purpose="Given automatically when enough friends have paid. No credits needed." />
            <div className="mb-5">
              <div className="flex justify-between gap-2 text-xs text-muted-foreground mb-1.5">
                <span className="truncate">{next ? `${paid} of ${next.threshold} paid friends for ${next.name}` : 'Every milestone reached'}</span>
                <span className="tabular-nums flex-shrink-0">{milestonePct}%</span>
              </div>
              <div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuenow={milestonePct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to the next milestone">
                <div className="h-full rounded-full bg-primary" style={{ width: `${milestonePct}%` }} />
              </div>
            </div>
            <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {milestones.map(m => {
                const reached = m.granted || paid >= m.threshold;
                const isNext = next?.threshold === m.threshold;
                return (
                  <li key={m.threshold} className={`rounded-lg border p-4 flex gap-3 ${isNext ? 'border-primary/40 bg-primary/5' : 'border-border/60'}`}>
                    <span className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 text-sm font-semibold tabular-nums ${reached ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                      {reached ? <Check className="w-4 h-4" /> : m.threshold}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">{m.name}</p>
                      <p className="text-xs text-muted-foreground">{m.threshold} paid {m.threshold === 1 ? 'friend' : 'friends'} · {m.description}</p>
                      <p className="text-xs mt-1 text-muted-foreground">
                        {m.granted ? `Received ${fmtDate(m.grantedAt)}` : reached ? 'Being added to your account' : `${m.threshold - paid} more to go`}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {tab === 'rewards' && (
          <section className={`${card} p-5`}>
            <SectionTitle title="Credit shop" purpose="Spend credits on plan time. It is added on top of your current plan." action={<span className="text-sm font-medium tabular-nums text-foreground">{data.credits} credits</span>} />
            {data.rewards.length === 0 ? <p className="text-sm text-muted-foreground">No rewards are available right now.</p> : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {data.rewards.map(r => {
                  const affordable = data.credits >= r.cost;
                  const pct = Math.min(100, Math.round((data.credits / Math.max(1, r.cost)) * 100));
                  return (
                    <div key={r.id} className="rounded-lg border border-border/60 p-4 flex flex-col gap-3">
                      <div className="flex-1">
                        <p className="text-sm font-medium text-foreground">{r.name}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{r.days} days of {r.tier === 'pro' ? 'Pro' : 'Premium'}</p>
                      </div>
                      <div className="h-1.5 rounded-full bg-muted overflow-hidden" aria-hidden="true"><div className="h-full bg-primary" style={{ width: `${pct}%` }} /></div>
                      <button
                        onClick={() => redeem(r)}
                        disabled={!affordable || redeemingId !== null || !data.programEnabled}
                        className="w-full px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5"
                      >
                        {redeemingId === r.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {affordable ? `Redeem for ${r.cost} credits` : `${r.cost - data.credits} more credits needed`}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {tab === 'friends' && (
          <section className={card}>
            <div className="p-5 pb-0"><SectionTitle title="Friends" purpose="Everyone who signed up with your code and where they are." /></div>
            <div className="divide-y divide-border/60">
              {data.friends.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-muted-foreground">No friends yet. Share your link to get started.</p>
              ) : data.friends.map(f => (
                <div key={f.id} className="px-5 py-3 flex items-center gap-3 min-w-0">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{f.name}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      Joined {fmtDate(f.joinedAt)}{f.paidAt ? ` · Paid ${fmtDate(f.paidAt)}` : ' · Not paid yet'}
                      {(f.status === 'blocked' || f.status === 'refunded') && f.blockReason ? ` · ${f.blockReason}` : ''}
                    </p>
                  </div>
                  {f.credits > 0 && <span className="text-xs font-semibold text-green-600 dark:text-green-400 tabular-nums">+{f.credits}</span>}
                  <StatusPill status={f.status} />
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'history' && (
          <section className={card}>
            <div className="p-5 pb-0"><SectionTitle title="Credit history" purpose="Every credit you earned, spent or had adjusted." /></div>
            <div className="divide-y divide-border/60">
              {data.history.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-muted-foreground">No credit activity yet.</p>
              ) : data.history.map(h => (
                <div key={h.id} className="px-5 py-3 flex items-center gap-3 min-w-0">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate">{h.description}</p>
                    <p className="text-xs text-muted-foreground">{fmtDate(h.createdAt)} · {LEDGER_LABEL[h.kind] || 'Adjusted'}</p>
                  </div>
                  {h.delta !== 0 && <span className={`text-sm font-semibold tabular-nums ${h.delta > 0 ? 'text-green-600 dark:text-green-400' : 'text-destructive'}`}>{h.delta > 0 ? '+' : ''}{h.delta}</span>}
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'leaderboard' && <Leaderboard showName={data.showName} onShowName={setShowName} />}
      </div>
    </div>
  );
}

const LEDGER_LABEL: Record<string, string> = { spend: 'Spent', earn: 'Earned', bonus: 'Milestone', reverse: 'Removed', admin: 'Adjusted' };

function Leaderboard({ showName, onShowName }: { showName: boolean; onShowName: (v: boolean) => void }) {
  const [period, setPeriod] = useState<'month' | 'all'>('month');
  const [board, setBoard] = useState<{ enabled: boolean; rows: Array<{ rank: number; displayName: string; paidFriends: number; isYou: boolean }>; you: { rank: number | null; paidFriends: number } | null } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    setBoard(null);
    referralApi(`/leaderboard?period=${period}`).then(d => { if (alive) setBoard(d); }).catch(e => { if (alive) setErr(e.message); });
    return () => { alive = false; };
  }, [period]);
  const you = board?.you;
  const rows = useMemo(() => board?.rows || [], [board]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-muted/50 p-1">
          {(['month', 'all'] as const).map(p => (
            <button key={p} onClick={() => setPeriod(p)} aria-pressed={period === p} className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${period === p ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground'}`}>
              {p === 'month' ? 'This month' : 'All time'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Show my name
          <Toggle checked={showName} onChange={onShowName} label="Show my name on the leaderboard" />
        </label>
      </div>
      {err && <p className="text-xs text-destructive">{err}</p>}
      <div className="p-3 rounded-xl border border-primary/30 bg-primary/5 text-sm flex items-center justify-between">
        <span className="font-medium">Your rank</span>
        <span className="tabular-nums">{you?.rank ? `#${you.rank}` : 'Not ranked yet'} · {you?.paidFriends ?? 0} paid friends</span>
      </div>
      <div className="rounded-xl border border-border/60 bg-card divide-y divide-border overflow-hidden">
        {!board ? (
          <div className="p-4"><div className="h-4 w-1/2 rounded bg-muted animate-pulse" /></div>
        ) : rows.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">No paid referrals {period === 'month' ? 'this month' : 'yet'}.</p>
        ) : rows.map((r, i) => (
          <div key={i} className={`p-3 sm:px-4 flex items-center gap-3 ${r.isYou ? 'bg-primary/5' : ''}`}>
            <span className="w-8 text-sm font-bold tabular-nums text-muted-foreground">#{r.rank}</span>
            <span className="flex-1 min-w-0 truncate text-sm">{r.displayName}{r.isYou ? ' (you)' : ''}</span>
            <span className="text-sm font-semibold tabular-nums">{r.paidFriends}</span>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">Ranked by friends who paid. Resets every month. Blocked and refunded referrals don't count.</p>
    </div>
  );
}

const USER_NOTIFS: Array<{ key: string; label: string; desc: string }> = [
  { key: 'friendJoined', label: 'Friend joined', desc: 'Someone signed up with your code.' },
  { key: 'friendPaid', label: 'Friend paid', desc: 'A friend paid and you earned credits.' },
  { key: 'referralBlocked', label: 'Referral blocked', desc: 'A referral was blocked and why.' },
  { key: 'creditsSpent', label: 'Credits spent', desc: 'A receipt when you redeem a reward.' },
  { key: 'rewardEnding', label: 'Reward ending', desc: '7 days before and on the last day of reward time.' },
];
const CREATOR_NOTIFS: Array<{ key: string; label: string; desc: string }> = [
  { key: 'creatorDecision', label: 'Application decision', desc: 'Approved or denied.' },
  { key: 'creatorReferredPaid', label: 'Referred user paid', desc: 'Each payment that earns you money.' },
  { key: 'creatorEarningsReady', label: 'Earnings ready', desc: 'Earnings finished the hold period.' },
  { key: 'creatorPayoutSent', label: 'Payout sent', desc: 'When a payout is marked as paid.' },
];
const ADMIN_NOTIFS: Array<{ key: string; label: string; desc: string }> = [
  { key: 'adminNewApplication', label: 'New creator application', desc: 'Someone applied to the creator program.' },
  { key: 'adminDeviceBlock', label: 'Device-lock block', desc: 'A referral was blocked by the device lock.' },
];

/**
 * Referral notification switches (in-app + email per event). scope 'user' is
 * Settings > Referrals; scope 'admin' shows only the staff events and lives in
 * Admin > Referrals, so admin settings never appear on the user page.
 */
export function ReferralNotificationSettings({ scope = 'user' }: { scope?: 'user' | 'admin' }) {
  const [prefs, setPrefs] = useState<Record<string, boolean> | null>(null);
  const [isCreator, setIsCreator] = useState(false);
  useEffect(() => {
    referralApi<ReferralOverview>('/me').then(d => { setPrefs(d.notifPrefs || {}); setIsCreator(['approved', 'paused', 'banned'].includes(String(d.creatorStatus))); }).catch(() => setPrefs({}));
  }, []);
  const set = async (key: string, v: boolean) => {
    if (!prefs) return;
    const prev = prefs;
    setPrefs({ ...prefs, [key]: v });
    try {
      await referralApi('/me/preferences', { method: 'PATCH', body: JSON.stringify({ notifPrefs: { [key]: v } }) });
      toast({ description: 'Saved' });
    } catch (e: any) {
      setPrefs(prev);
      toast({ description: e.message, variant: 'destructive' });
    }
  };
  if (!prefs) return null;
  const groups = scope === 'admin'
    ? [{ title: 'Your admin alerts', items: ADMIN_NOTIFS }]
    : [
      { title: 'Referrals', items: USER_NOTIFS },
      ...(isCreator ? [{ title: 'Creator program', items: CREATOR_NOTIFS }] : []),
    ];
  return (
    <div className="p-4 bg-card border border-border rounded-xl space-y-4" data-testid="referral-notification-settings">
      {groups.map(g => (
        <div key={g.title}>
          <div className="flex items-center justify-between mb-2">
            <p className="text-sm font-semibold">{g.title}</p>
            <div className="hidden sm:flex gap-6 text-[10px] font-semibold text-muted-foreground pr-1"><span className="w-11 text-center">In-app</span><span className="w-11 text-center">Email</span></div>
          </div>
          <div className="space-y-3">
            {g.items.map(it => (
              <div key={it.key} className="flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-foreground">{it.label}</p>
                  <p className="text-xs text-muted-foreground">{it.desc}</p>
                </div>
                <div className="flex gap-6 flex-shrink-0">
                  <Toggle checked={prefs[it.key] !== false} onChange={v => set(it.key, v)} label={`${it.label} in-app`} />
                  <Toggle checked={prefs[it.key] !== false && prefs[`${it.key}Email`] !== false} disabled={prefs[it.key] === false} onChange={v => set(`${it.key}Email`, v)} label={`${it.label} email`} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      {scope === 'user' && <a href="/settings?tab=referrals" className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><ExternalLink className="w-3 h-3" /> Open referrals</a>}
    </div>
  );
}

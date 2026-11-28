import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Check, Gift, Users, History as HistoryIcon, Trophy, Pencil, Loader2, ExternalLink, Coins } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { dateLocale } from '@/i18n/format';
import { getDeviceId } from '@/lib/deviceId';
import { fetchSectionJson, SectionError, SectionHeader, SectionSkeleton } from '@/components/settings/SectionState';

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

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full transition-colors duration-200 motion-reduce:transition-none relative flex-shrink-0 disabled:opacity-60 ${checked ? 'bg-primary' : 'bg-muted'}`}
    >
      <span className={`w-5 h-5 bg-white rounded-full shadow transition-transform duration-200 motion-reduce:transition-none absolute top-0.5 left-0 ${checked ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
    </button>
  );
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

type SubTab = 'overview' | 'rewards' | 'history' | 'leaderboard';

export default function ReferralsSection() {
  const [data, setData] = useState<ReferralOverview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<SubTab>('overview');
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
      setData({ ...d, friends: d.friends || [], history: d.history || [], rewards: d.rewards || [], notifPrefs: d.notifPrefs || {} });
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

  if (loadError && !data) return <SectionError title="Referrals" message={loadError} onRetry={load} retrying={retrying} />;
  if (!data) return <SectionSkeleton title="Referrals" rows={3} />;

  const tabs: Array<{ id: SubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Friends', icon: Users },
    { id: 'rewards', label: 'Rewards', icon: Gift },
    { id: 'history', label: 'Credit history', icon: HistoryIcon },
    ...(data.leaderboardEnabled ? [{ id: 'leaderboard' as SubTab, label: 'Leaderboard', icon: Trophy }] : []),
  ];

  const paidFriends = data.friends.filter(f => f.status === 'paid').length;
  const nextReward = [...data.rewards].sort((a, b) => a.cost - b.cost).find(r => r.cost > data.credits);
  const progressPct = nextReward ? Math.min(100, Math.round((data.credits / nextReward.cost) * 100)) : 100;

  return (
    <div className="space-y-4 min-w-0">
      <SectionHeader
        title="Referrals"
        description={<>
          Friends get {data.friendDiscountPct}% off their first paid month. You get {data.creditsPerReferral} credits when they pay.{' '}
          <a href="/referral-terms" target="_blank" rel="noreferrer" className="text-primary hover:underline">Referral terms</a>
        </>}
      />

      {!data.programEnabled && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
          The referral program is paused right now. Your code and credits are safe.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {/* Code + link */}
        <section className="rounded-2xl border border-border bg-card p-5 space-y-4 min-w-0">
          <div>
            <p className="text-sm font-semibold text-foreground">Share your invite</p>
            <p className="text-xs text-muted-foreground mt-0.5">Send your link, or have friends enter your code at checkout.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
            <CopyField label="Your code" value={data.code} testId="button-copy-referral-code" />
            <CopyField label="Your link" value={data.link} testId="button-copy-referral-link" />
          </div>
        {data.codeStatus !== 'active' && (
          <p className="text-xs text-destructive">Your code is {data.codeStatus} and can't be used right now.</p>
        )}
        {editingCode ? (
          <div className="space-y-2">
            <label htmlFor="custom-referral-code" className="text-[11px] font-medium text-muted-foreground">Custom code (4-16 letters or numbers)</label>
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
        </section>

        {/* Balance */}
        <section className="rounded-2xl border border-border bg-card p-5 flex flex-col gap-4 min-w-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0"><Coins className="w-5 h-5" /></div>
            <div className="min-w-0">
              <p className="text-3xl font-bold leading-none tabular-nums text-foreground">{data.credits}</p>
              <p className="text-xs text-muted-foreground mt-1">credits to spend</p>
            </div>
          </div>
          {nextReward && (
            <div>
              <div className="flex justify-between gap-2 text-[11px] text-muted-foreground mb-1.5">
                <span className="truncate">Next: {nextReward.name}</span>
                <span className="tabular-nums flex-shrink-0">{data.credits}/{nextReward.cost}</span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to next reward">
                <div className="h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl bg-muted/40 py-2">
              <p className="text-lg font-semibold tabular-nums text-foreground">{data.friends.length}</p>
              <p className="text-[11px] text-muted-foreground">friends joined</p>
            </div>
            <div className="rounded-xl bg-muted/40 py-2">
              <p className="text-lg font-semibold tabular-nums text-foreground">{paidFriends}</p>
              <p className="text-[11px] text-muted-foreground">friends paid</p>
            </div>
          </div>
          <div className="mt-auto text-[11px] text-muted-foreground space-y-0.5">
            {data.rewardEndsAt && <p>Reward time until {fmtDate(data.rewardEndsAt)}</p>}
            {data.rewardBankDays > 0 && <p>{data.rewardBankDays} reward days waiting for your current plan to end</p>}
            <p>Credits can't be cashed out or transferred.</p>
          </div>
        </section>
      </div>

      {/* Sub tabs */}
      <div className="flex gap-1.5 overflow-x-auto overscroll-contain -mx-1 px-1 pb-1">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap transition-colors flex-shrink-0 ${tab === t.id ? 'bg-primary/10 text-primary' : 'text-muted-foreground bg-muted/50 hover:text-foreground'}`}
          >
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
          {data.friends.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No friends yet. Share your link to get started.</p>
          ) : data.friends.map(f => (
            <div key={f.id} className="p-3 sm:px-4 flex items-center gap-3 min-w-0">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{f.name}</p>
                <p className="text-[11px] text-muted-foreground truncate">
                  Joined {fmtDate(f.joinedAt)}{f.paidAt ? ` · Paid ${fmtDate(f.paidAt)}` : ''}
                  {(f.status === 'blocked' || f.status === 'refunded') && f.blockReason ? ` · ${f.blockReason}` : ''}
                </p>
              </div>
              {f.credits > 0 && <span className="text-xs font-semibold text-green-600 dark:text-green-400 tabular-nums">+{f.credits}</span>}
              <StatusPill status={f.status} />
            </div>
          ))}
        </div>
      )}

      {tab === 'rewards' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.rewards.length === 0 && <p className="text-sm text-muted-foreground">No rewards are available right now.</p>}
          {data.rewards.map(r => {
            const affordable = data.credits >= r.cost;
            return (
              <div key={r.id} className="p-5 rounded-2xl border border-border bg-card flex flex-col gap-3">
                <div className="flex-1">
                  <p className="text-sm font-semibold">{r.name}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{r.days} days of {r.tier === 'pro' ? 'Pro' : 'Premium'}</p>
                </div>
                <button
                  onClick={() => redeem(r)}
                  disabled={!affordable || redeemingId !== null || !data.programEnabled}
                  title={affordable ? undefined : `You need ${r.cost - data.credits} more credits`}
                  className="w-full px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5"
                >
                  {redeemingId === r.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {r.cost} credits
                </button>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'history' && (
        <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
          {data.history.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No credit activity yet.</p>
          ) : data.history.map(h => (
            <div key={h.id} className="p-3 sm:px-4 flex items-center gap-3 min-w-0">
              <div className="flex-1 min-w-0">
                <p className="text-sm truncate">{h.description}</p>
                <p className="text-[11px] text-muted-foreground">{fmtDate(h.createdAt)} · {h.kind === 'spend' ? 'Spent' : h.kind === 'earn' ? 'Earned' : h.kind === 'reverse' ? 'Removed' : 'Adjusted'}</p>
              </div>
              <span className={`text-sm font-semibold tabular-nums ${h.delta >= 0 ? 'text-green-600 dark:text-green-400' : 'text-destructive'}`}>{h.delta >= 0 ? '+' : ''}{h.delta}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'leaderboard' && <Leaderboard showName={data.showName} onShowName={setShowName} />}
    </div>
  );
}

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
      <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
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

/** Settings > Notifications > Referrals. Each event has an in-app and an email switch. */
export function ReferralNotificationSettings({ isAdmin = false }: { isAdmin?: boolean }) {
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
  const groups = [
    { title: 'Referrals', items: USER_NOTIFS },
    ...(isCreator ? [{ title: 'Creator program', items: CREATOR_NOTIFS }] : []),
    ...(isAdmin ? [{ title: 'Referral admin', items: ADMIN_NOTIFS }] : []),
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
      <a href="/settings?tab=referrals" className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><ExternalLink className="w-3 h-3" /> Open referrals</a>
    </div>
  );
}

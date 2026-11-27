import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Check, X, Ban, Pause, Play, Trash2, Plus, Upload, Eye, EyeOff, RefreshCw, Save } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { CustomSelect } from '@/components/shared/CustomPickers';
import { dateLocale } from '@/i18n/format';
import { referralApi, StatusPill, Toggle } from '@/components/settings/ReferralsSection';
import { KIT_CATEGORY_LABELS } from '@/components/settings/CreatorSection';
import { DEFAULT_REFERRAL_TERMS } from '@/pages/ReferralTerms';

type Sub = 'users' | 'creators' | 'blocked' | 'rewards' | 'codes' | 'settings' | 'audit';
const SUBS: Array<{ id: Sub; label: string }> = [
  { id: 'users', label: 'Users' },
  { id: 'creators', label: 'Creators' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'rewards', label: 'Rewards' },
  { id: 'codes', label: 'Codes' },
  { id: 'settings', label: 'Leaderboard, kit & terms' },
  { id: 'audit', label: 'Audit log' },
];

const fmt = (d: string | null | undefined) => (d ? new Date(d).toLocaleString(dateLocale(), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const usd = (n: unknown) => `$${(Number(n) || 0).toFixed(2)}`;
const card = 'bg-card border border-border rounded-xl';
const th = 'text-left text-[11px] font-semibold text-muted-foreground px-3 py-2 whitespace-nowrap';
const td = 'px-3 py-2 text-sm align-middle';
const btn = 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border text-xs font-medium hover:bg-muted transition-colors disabled:opacity-50';

export default function AdminReferralsSection() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [sub, setSub] = useState<Sub>('users');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setErr(''); setData(await referralApi('/admin/overview')); } catch (e: any) { setErr(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  /** Runs an admin action, shows a toast, reloads. */
  const act = async (key: string, fn: () => Promise<unknown>, ok = 'Saved') => {
    setBusy(key);
    try { await fn(); toast({ description: ok }); await load(); } catch (e: any) { toast({ description: e.message, variant: 'destructive' }); } finally { setBusy(null); }
  };
  const post = (path: string, body: unknown = {}, method = 'POST') => referralApi(`/admin${path}`, { method, body: JSON.stringify(body) });

  if (err && !data) return <div className={`${card} p-4 text-sm`}><p className="text-destructive">{err}</p><button onClick={load} className="mt-2 text-xs text-primary hover:underline">Try again</button></div>;
  if (!data) return <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="h-16 rounded-xl bg-muted animate-pulse" />)}</div>;

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Referrals & creators</h2>
          <p className="text-xs text-muted-foreground">{data.totals?.referrals ?? 0} referrals · {data.totals?.paid ?? 0} paid · {data.totals?.credits_given ?? 0} credits given</p>
        </div>
        <button onClick={() => act('maint', () => post('/maintenance'), 'Maintenance done')} disabled={busy === 'maint'} className={btn}>
          {busy === 'maint' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Run maintenance
        </button>
      </div>
      <div className="flex gap-1.5 overflow-x-auto overscroll-contain pb-1">
        {SUBS.map(s => (
          <button key={s.id} onClick={() => setSub(s.id)} aria-pressed={sub === s.id}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${sub === s.id ? 'bg-primary/10 text-primary' : 'bg-muted/50 text-muted-foreground hover:text-foreground'}`}>
            {s.label}{s.id === 'creators' && data.creators?.some((c: any) => c.status === 'pending') ? ' •' : ''}{s.id === 'blocked' && data.blocked?.length ? ` (${data.blocked.length})` : ''}
          </button>
        ))}
      </div>

      {sub === 'users' && <UsersTab data={data} act={act} post={post} busy={busy} />}
      {sub === 'creators' && <CreatorsTab data={data} act={act} post={post} busy={busy} />}
      {sub === 'blocked' && (
        <Table empty="No blocked referrals." rows={data.blocked} head={['Date', 'Referrer', 'Friend', 'Code', 'Reason', 'Device', '']}
          render={(r: any) => [fmt(r.created_at), r.referrer_email, r.friend_email, r.code, r.block_reason, <span className="font-mono text-[11px] break-all">{r.device_id || '-'}</span>,
            <button className={btn} disabled={busy === `ap${r.id}`} onClick={async () => { if (await confirmDialog({ title: 'Approve this referral anyway?', description: 'The device lock is skipped for this referral.', confirmLabel: 'Approve anyway' })) act(`ap${r.id}`, () => post(`/referrals/${r.id}/approve`), 'Approved'); }}><Check className="w-3.5 h-3.5" /> Approve anyway</button>]} />
      )}
      {sub === 'rewards' && <RewardsTab data={data} act={act} post={post} busy={busy} />}
      {sub === 'codes' && <CodesTab data={data} act={act} post={post} busy={busy} />}
      {sub === 'settings' && <SettingsTab data={data} act={act} post={post} busy={busy} reload={load} />}
      {sub === 'audit' && (
        <Table empty="Nothing logged yet." rows={data.audit} head={['When', 'Who', 'Action', 'User', 'Amount', 'Details']}
          render={(r: any) => [fmt(r.created_at), r.actor_email || 'system', r.action, r.target_email || '-', r.amount ?? '', <span className="text-[11px] text-muted-foreground break-all line-clamp-2">{r.details || ''}</span>]} />
      )}
    </div>
  );
}

function Table({ head, rows, render, empty }: { head: string[]; rows: any[]; render: (r: any) => React.ReactNode[]; empty: string }) {
  if (!rows?.length) return <div className={`${card} p-4 text-sm text-muted-foreground`}>{empty}</div>;
  return (
    <div className={`${card} overflow-x-auto`}>
      <table className="w-full min-w-[640px]">
        <thead className="border-b border-border"><tr>{head.map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => <tr key={r.id ?? i}>{render(r).map((c, j) => <td key={j} className={td}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

type TabProps = { data: any; act: (k: string, fn: () => Promise<unknown>, ok?: string) => Promise<void>; post: (p: string, b?: unknown, m?: string) => Promise<any>; busy: string | null };

function UsersTab({ data, act, post, busy }: TabProps) {
  const [adjust, setAdjust] = useState<{ userId: number; email: string } | null>(null);
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold">Top referrers</h3>
      <Table empty="No referrals yet." rows={data.topReferrers} head={['User', 'Paid', 'Total', 'Credits given', 'Balance', 'Leaderboard', '']}
        render={(r: any) => [
          <span className="block max-w-[14rem] truncate" title={r.email}>{r.name} <span className="text-muted-foreground text-xs">{r.email}</span></span>,
          r.paid, r.total, r.credits_given, r.balance,
          <button className={btn} disabled={busy === `lb${r.id}`} onClick={() => act(`lb${r.id}`, () => post(`/users/${r.id}/leaderboard`, { hidden: !r.hidden }), r.hidden ? 'Shown on leaderboard' : 'Hidden from leaderboard')}>
            {r.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />} {r.hidden ? 'Hidden' : 'Visible'}
          </button>,
          <button className={btn} onClick={() => { setAdjust({ userId: r.id, email: r.email }); setDelta(''); setReason(''); }}>Adjust credits</button>,
        ]} />
      {adjust && (
        <div className={`${card} p-4 space-y-2`}>
          <p className="text-sm font-semibold">Adjust credits for {adjust.email}</p>
          <div className="flex flex-wrap gap-2">
            <input aria-label="Credits (+/-)" value={delta} onChange={e => setDelta(e.target.value.replace(/[^0-9-]/g, ''))} placeholder="+10 or -10" className="w-28 px-3 py-2 rounded-lg border border-border bg-background text-sm" />
            <input aria-label="Reason" value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason" className="flex-1 min-w-[10rem] px-3 py-2 rounded-lg border border-border bg-background text-sm" />
            <button className={btn} onClick={() => act('adj', () => post(`/users/${adjust.userId}/credits`, { delta: Number(delta), reason }), 'Credits updated').then(() => setAdjust(null))}>Save</button>
            <button className={btn} onClick={() => setAdjust(null)}>Cancel</button>
          </div>
        </div>
      )}
      <h3 className="text-sm font-semibold">All referrals</h3>
      <Table empty="No referrals yet." rows={data.referrals} head={['Date', 'Referrer', 'Friend', 'Code', 'Status', 'Credits', '']}
        render={(r: any) => [fmt(r.created_at), r.referrer_email, r.friend_email, `${r.code}${r.code_kind === 'creator' ? ' (creator)' : ''}`,
          <span className="inline-flex items-center gap-1.5"><StatusPill status={r.status} />{r.block_reason ? <span className="text-[11px] text-muted-foreground">{r.block_reason}</span> : null}</span>,
          r.credits_awarded,
          r.status !== 'blocked' ? <button className={btn} disabled={busy === `bl${r.id}`} onClick={async () => {
            if (await confirmDialog({ title: 'Block this referral?', description: 'Credits and unpaid creator earnings from it are removed.', confirmLabel: 'Block' })) act(`bl${r.id}`, () => post(`/referrals/${r.id}/block`, { reason: 'Blocked by admin' }), 'Referral blocked');
          }}><Ban className="w-3.5 h-3.5" /> Block</button> : null,
        ]} />
    </div>
  );
}

function CreatorsTab({ data, act, post, busy }: TabProps) {
  const decide = async (c: any, approve: boolean) => {
    let note = '';
    if (!approve) {
      const ok = await confirmDialog({ title: `Deny ${c.name}?`, description: 'They will see a message and can apply again.', confirmLabel: 'Deny' });
      if (!ok) return;
      note = 'Your application does not meet the program requirements right now.';
    }
    act(`dec${c.id}`, () => post(`/creators/${c.id}/decide`, { approve, note }), approve ? 'Creator approved' : 'Application denied');
  };
  return (
    <Table empty="No creator applications yet." rows={data.creators} head={['Applicant', 'Posts on', 'Status', 'Sign-ups', 'Paying', 'Held', 'Owed', 'Paid', '']}
      render={(c: any) => {
        const st = c.creator_status && c.status === 'approved' ? c.creator_status : c.status;
        return [
          <span className="block max-w-[14rem]"><span className="block truncate">{c.name}</span><a href={c.content_link} target="_blank" rel="noreferrer" className="text-[11px] text-primary hover:underline truncate block">{c.email}</a></span>,
          <span className="block max-w-[10rem] truncate" title={c.platforms}>{c.platforms}</span>,
          <span className="capitalize text-xs font-medium">{st}</span>,
          c.signups, c.paying, usd(c.held), <strong>{usd(c.owed)}</strong>, usd(c.paid),
          <div className="flex flex-wrap gap-1.5">
            {c.status === 'pending' && <>
              <button className={btn} disabled={busy === `dec${c.id}`} onClick={() => decide(c, true)}><Check className="w-3.5 h-3.5" /> Approve</button>
              <button className={btn} disabled={busy === `dec${c.id}`} onClick={() => decide(c, false)}><X className="w-3.5 h-3.5" /> Deny</button>
            </>}
            {c.status === 'approved' && <>
              <button className={btn} disabled={busy === `mp${c.user_id}` || !(Number(c.owed) > 0)} onClick={async () => {
                if (await confirmDialog({ title: `Mark ${usd(c.owed)} as paid?`, description: 'Only do this after the money has been sent.', confirmLabel: 'Mark as paid' })) act(`mp${c.user_id}`, () => post(`/creators/${c.user_id}/mark-paid`, {}), 'Marked as paid');
              }}>Mark as paid</button>
              {c.creator_status === 'approved'
                ? <button className={btn} onClick={() => act(`cs${c.user_id}`, () => post(`/creators/${c.user_id}/status`, { status: 'paused' }), 'Creator paused')}><Pause className="w-3.5 h-3.5" /> Pause</button>
                : <button className={btn} onClick={() => act(`cs${c.user_id}`, () => post(`/creators/${c.user_id}/status`, { status: 'approved' }), 'Creator resumed')}><Play className="w-3.5 h-3.5" /> Resume</button>}
              {c.creator_status !== 'banned' && <button className={btn} onClick={async () => { if (await confirmDialog({ title: `Ban ${c.name}?`, description: 'Their code stops earning immediately.', confirmLabel: 'Ban' })) act(`cs${c.user_id}`, () => post(`/creators/${c.user_id}/status`, { status: 'banned' }), 'Creator banned'); }}><Ban className="w-3.5 h-3.5" /> Ban</button>}
            </>}
          </div>,
        ];
      }} />
  );
}

function RewardsTab({ data, act, post, busy }: TabProps) {
  const [draft, setDraft] = useState<any | null>(null);
  const tierOpts = [{ value: 'premium', label: 'Premium' }, { value: 'pro', label: 'Pro' }];
  const inputCls = 'px-3 py-2 rounded-lg border border-border bg-background text-sm';
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><button className={btn} onClick={() => setDraft({ name: '', tier: 'premium', days: 7, cost: 20, active: true, sortOrder: (data.rewards?.length || 0) })}><Plus className="w-3.5 h-3.5" /> Add reward</button></div>
      {draft && (
        <div className={`${card} p-4 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto] items-end`}>
          <label className="text-xs">Name<input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} className={`${inputCls} w-full mt-1`} /></label>
          <label className="text-xs">Plan<div className="mt-1"><CustomSelect value={draft.tier} options={tierOpts} onChange={v => setDraft({ ...draft, tier: v })} size="sm" ariaLabel="Plan" /></div></label>
          <label className="text-xs">Days<input type="number" min={1} value={draft.days} onChange={e => setDraft({ ...draft, days: e.target.value })} className={`${inputCls} w-20 mt-1 block`} /></label>
          <label className="text-xs">Cost<input type="number" min={1} value={draft.cost} onChange={e => setDraft({ ...draft, cost: e.target.value })} className={`${inputCls} w-24 mt-1 block`} /></label>
          <div className="flex gap-2">
            <button className={btn} disabled={busy === 'rw'} onClick={() => act('rw', () => post('/rewards', draft), 'Reward saved').then(() => setDraft(null))}><Save className="w-3.5 h-3.5" /> Save</button>
            <button className={btn} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      )}
      <Table empty="No rewards." rows={data.rewards} head={['Reward', 'Plan', 'Days', 'Cost', 'Enabled', '']}
        render={(r: any) => [r.name, r.tier === 'pro' ? 'Pro' : 'Premium', r.days, `${r.cost} credits`,
          <Toggle checked={!!r.active} label={`Enable ${r.name}`} onChange={v => act(`rwa${r.id}`, () => post('/rewards', { ...r, sortOrder: r.sort_order, active: v }), v ? 'Reward enabled' : 'Reward disabled')} />,
          <div className="flex gap-1.5">
            <button className={btn} onClick={() => setDraft({ id: r.id, name: r.name, tier: r.tier, days: r.days, cost: r.cost, active: r.active, sortOrder: r.sort_order })}>Edit</button>
            <button className={btn} onClick={async () => { if (await confirmDialog({ title: `Delete ${r.name}?`, confirmLabel: 'Delete' })) act(`rwd${r.id}`, () => post(`/rewards/${r.id}`, {}, 'DELETE'), 'Reward deleted'); }}><Trash2 className="w-3.5 h-3.5" /></button>
          </div>]} />
    </div>
  );
}

function CodesTab({ data, act, post, busy }: TabProps) {
  const [filter, setFilter] = useState('');
  const [reserve, setReserve] = useState('');
  const [editing, setEditing] = useState<{ id: number; code: string } | null>(null);
  const rows = useMemo(() => (data.codes || []).filter((c: any) => !filter || `${c.code} ${c.email || ''}`.toLowerCase().includes(filter.toLowerCase())), [data.codes, filter]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input aria-label="Search codes" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search code or email" className="flex-1 min-w-[10rem] px-3 py-2 rounded-lg border border-border bg-background text-sm" />
        <input aria-label="Code to reserve" value={reserve} onChange={e => setReserve(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16))} placeholder="Reserve code" className="w-40 px-3 py-2 rounded-lg border border-border bg-background text-sm font-mono" />
        <button className={btn} disabled={!reserve || busy === 'res'} onClick={() => act('res', () => post('/codes/reserve', { code: reserve }), 'Code reserved').then(() => setReserve(''))}>Reserve</button>
      </div>
      <Table empty="No codes." rows={rows} head={['Code', 'Owner', 'Kind', 'Status', '']}
        render={(c: any) => [
          editing?.id === c.id
            ? <span className="flex gap-1"><input aria-label="New code" value={editing.code} onChange={e => setEditing({ id: c.id, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) })} className="w-32 px-2 py-1 rounded border border-border bg-background text-sm font-mono" />
                <button className={btn} onClick={() => act(`ce${c.id}`, () => post(`/codes/${c.id}`, { code: editing.code }, 'PATCH'), 'Code updated').then(() => setEditing(null))}><Check className="w-3.5 h-3.5" /></button>
                <button className={btn} onClick={() => setEditing(null)}><X className="w-3.5 h-3.5" /></button></span>
            : <span className="font-mono">{c.code}</span>,
          c.reserved ? <span className="text-xs text-muted-foreground">Reserved</span> : (c.email || '-'),
          c.kind, <span className="capitalize text-xs font-medium">{c.status}</span>,
          <div className="flex flex-wrap gap-1.5">
            <button className={btn} onClick={() => setEditing({ id: c.id, code: c.code })}>Edit</button>
            {!c.reserved && (c.status === 'active'
              ? <button className={btn} onClick={() => act(`cp${c.id}`, () => post(`/codes/${c.id}`, { status: 'paused' }, 'PATCH'), 'Code paused')}><Pause className="w-3.5 h-3.5" /> Pause</button>
              : <button className={btn} onClick={() => act(`cp${c.id}`, () => post(`/codes/${c.id}`, { status: 'active' }, 'PATCH'), 'Code active')}><Play className="w-3.5 h-3.5" /> Activate</button>)}
            {!c.reserved && c.status !== 'banned' && <button className={btn} onClick={async () => { if (await confirmDialog({ title: `Ban ${c.code}?`, description: 'The code stops working immediately.', confirmLabel: 'Ban' })) act(`cb${c.id}`, () => post(`/codes/${c.id}`, { status: 'banned' }, 'PATCH'), 'Code banned'); }}><Ban className="w-3.5 h-3.5" /> Ban</button>}
            <button className={btn} onClick={async () => { if (await confirmDialog({ title: `Remove ${c.code}?`, description: c.reserved ? 'The code becomes available again.' : 'The owner gets a new random code.', confirmLabel: 'Remove' })) act(`cr${c.id}`, () => post(`/codes/${c.id}`, {}, 'DELETE'), 'Code removed'); }}><Trash2 className="w-3.5 h-3.5" /></button>
          </div>,
        ]} />
    </div>
  );
}

const NUMBER_SETTINGS: Array<{ key: string; cfg: string; label: string; suffix: string }> = [
  { key: 'referral.friendDiscountPct', cfg: 'friendDiscountPct', label: 'Friend discount', suffix: '% (new sign-ups only)' },
  { key: 'referral.creditsPerReferral', cfg: 'creditsPerReferral', label: 'Credits per paid friend', suffix: 'credits' },
  { key: 'referral.creatorCutPct', cfg: 'creatorCutPct', label: 'Creator cut', suffix: '% (new approvals)' },
  { key: 'referral.creatorEarningMonths', cfg: 'creatorEarningMonths', label: 'Creator earning length', suffix: 'months (new approvals)' },
  { key: 'referral.minPayoutUsd', cfg: 'minPayoutUsd', label: 'Minimum payout', suffix: 'USD' },
  { key: 'referral.holdDays', cfg: 'holdDays', label: 'Earnings hold', suffix: 'days' },
];

function SettingsTab({ data, act, post, busy, reload }: TabProps & { reload: () => Promise<void> }) {
  const cfg = data.config || {};
  const [nums, setNums] = useState<Record<string, string>>(() => Object.fromEntries(NUMBER_SETTINGS.map(s => [s.key, String(cfg[s.cfg] ?? '')])));
  const [terms, setTerms] = useState<string>(data.terms || DEFAULT_REFERRAL_TERMS);
  const [kitCat, setKitCat] = useState('logos-light');
  const [kitName, setKitName] = useState('');
  const [replaceId, setReplaceId] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const saveSetting = (key: string, value: unknown, ok = 'Saved') => act(`set${key}`, () => post('/settings', { key, value }, 'PUT'), ok);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('category', kitCat);
      fd.append('name', kitName || file.name);
      if (replaceId) fd.append('id', String(replaceId));
      await referralApi('/admin/kit', { method: 'POST', body: fd });
      toast({ description: replaceId ? 'File replaced' : 'File added' });
      setKitName(''); setReplaceId(null);
      await reload();
    } catch (e: any) {
      toast({ description: e.message, variant: 'destructive' });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const catOpts = Object.entries(KIT_CATEGORY_LABELS).map(([value, label]) => ({ value, label }));
  return (
    <div className="space-y-4">
      <div className={`${card} p-4 space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <div><p className="text-sm font-semibold">Referral program</p><p className="text-xs text-muted-foreground">Turn off to stop new referral discounts and rewards.</p></div>
          <Toggle checked={cfg.programEnabled !== false} label="Referral program enabled" onChange={v => saveSetting('referral.enabled', v)} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <div><p className="text-sm font-semibold">Leaderboard</p><p className="text-xs text-muted-foreground">Show the referral leaderboard tab to users.</p></div>
          <Toggle checked={cfg.leaderboardEnabled !== false} label="Leaderboard enabled" onChange={v => saveSetting('referral.leaderboardEnabled', v)} />
        </div>
      </div>

      <div className={`${card} p-4 space-y-3`}>
        <p className="text-sm font-semibold">Amounts</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {NUMBER_SETTINGS.map(s => (
            <label key={s.key} className="text-xs">
              <span className="block mb-1 font-medium">{s.label}</span>
              <span className="flex items-center gap-2">
                <input type="number" min={0} step="any" value={nums[s.key]} onChange={e => setNums({ ...nums, [s.key]: e.target.value })} className="w-24 px-3 py-2 rounded-lg border border-border bg-background text-sm" />
                <span className="text-muted-foreground">{s.suffix}</span>
                <button className={btn} disabled={busy === `set${s.key}` || nums[s.key] === String(cfg[s.cfg] ?? '')} onClick={() => saveSetting(s.key, nums[s.key])}>Save</button>
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className={`${card} p-4 space-y-3`}>
        <p className="text-sm font-semibold">Creator kit</p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="text-xs"><span className="block mb-1 font-medium">Section</span><CustomSelect value={kitCat} options={catOpts} onChange={setKitCat} size="sm" ariaLabel="Kit section" /></div>
          <label className="text-xs flex-1 min-w-[10rem]"><span className="block mb-1 font-medium">Display name</span><input value={kitName} onChange={e => setKitName(e.target.value)} placeholder="Defaults to file name" className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm" /></label>
          <input ref={fileRef} type="file" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); }} />
          <button className={btn} disabled={uploading} onClick={() => { setReplaceId(null); fileRef.current?.click(); }}>{uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} Upload file</button>
        </div>
        <Table empty="No kit files yet." rows={data.kit} head={['Section', 'Name', 'File', 'Updated', '']}
          render={(f: any) => [KIT_CATEGORY_LABELS[f.category] || f.category, f.name, <span className="text-xs text-muted-foreground">{f.file_name}</span>, fmt(f.updated_at),
            <div className="flex gap-1.5">
              <a className={btn} href={`/api/referrals/creator/kit/${f.id}/download`}>Download</a>
              <button className={btn} onClick={() => { setReplaceId(f.id); setKitCat(f.category); setKitName(f.name); fileRef.current?.click(); }}>Replace</button>
              <button className={btn} onClick={async () => { if (await confirmDialog({ title: `Delete ${f.name}?`, confirmLabel: 'Delete' })) act(`kd${f.id}`, () => post(`/kit/${f.id}`, {}, 'DELETE'), 'File deleted'); }}><Trash2 className="w-3.5 h-3.5" /></button>
            </div>]} />
      </div>

      <div className={`${card} p-4 space-y-2`}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold">Referral terms</p>
          <a href="/referral-terms" target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">View page</a>
        </div>
        <textarea aria-label="Referral terms text" value={terms} onChange={e => setTerms(e.target.value)} rows={12} className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm leading-relaxed resize-y" />
        <button className={btn} disabled={busy === 'setreferral.termsText'} onClick={() => saveSetting('referral.termsText', terms, 'Terms saved')}><Save className="w-3.5 h-3.5" /> Save terms</button>
      </div>
    </div>
  );
}

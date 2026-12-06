// Email broadcast: pick an audience with filters, write one message with
// per-recipient variables, send yourself a test, then send to everyone.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { Copy, Loader2, Send } from 'lucide-react';
import { PillSwitch } from '@/components/settings/SettingsUI';
import { toast } from '@/hooks/use-toast';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AdminBadge, AdminCard, AdminPageHeader, adminCls } from './AdminUI';

const VARIABLES = ['{{name}}', '{{first_name}}', '{{email}}', '{{tier}}', '{{status}}'];
const DRAFT_KEY = 'admin-broadcast-draft';

// Starting points; every field stays editable after picking one.
const TEMPLATES: { id: string; label: string; subject: string; message: string; ctaLabel?: string; ctaPath?: string; tier?: string; activeWithin?: string }[] = [
  { id: 'update', label: 'Product update', subject: 'New in My Planner: {{tier}} gets an upgrade', message: 'Hi {{first_name}},\n\nWe just shipped something new:\n\n**What changed**\n- \n\nLet us know what you think by replying to this email.', ctaLabel: "See what's new", ctaPath: '/whats-new' },
  { id: 'winback', label: 'Win back inactive users', subject: 'We saved your spot, {{first_name}}', message: 'Hi {{first_name}},\n\nIt has been a while. Your tasks, notes and your pet are right where you left them.\n\nPick one small task today and your streak starts again.', ctaLabel: 'Open My Planner', ctaPath: '/', activeWithin: 'inactive_30d' },
  { id: 'upgrade', label: 'Upgrade offer', subject: 'Unlock more with Pro', message: 'Hi {{first_name}},\n\nYou have been getting a lot done on the Free plan. Pro adds the AI assistant, unlimited projects and more.\n\n**This week only:** use code below at checkout.', ctaLabel: 'See plans', ctaPath: '/pricing', tier: 'free' },
  { id: 'maintenance', label: 'Planned maintenance', subject: 'Planned maintenance this week', message: 'Hi {{first_name}},\n\nWe will be doing planned maintenance on **DATE** from **TIME** for about 30 minutes. The app may be unavailable during that window.\n\nNo action is needed and your data is safe.' },
];

type Draft = { subject: string; message: string; greeting: boolean; ctaLabel: string; ctaUrl: string };
const readDraft = (): Partial<Draft> => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}'); } catch { return {}; } };

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div><label className={adminCls.label}>{label}</label>{children}</div>
);

const AdminEmailSection: React.FC = () => {
  const [tier, setTier] = useState('all');
  const [status, setStatus] = useState('all');
  const [verified, setVerified] = useState('all');
  const [activeWithin, setActiveWithin] = useState('all');
  const [search, setSearch] = useState('');
  const [joinedWithin, setJoinedWithin] = useState('all');
  const [respectOptOut, setRespectOptOut] = useState(true);
  const [exclude, setExclude] = useState('');
  const [draft] = useState(readDraft);
  const [greeting, setGreeting] = useState(draft.greeting ?? false);
  const [ctaLabel, setCtaLabel] = useState(draft.ctaLabel ?? '');
  const [ctaUrl, setCtaUrl] = useState(draft.ctaUrl ?? '');
  const [audience, setAudience] = useState<{ total: number; breakdown: Record<string, number>; sample: any[]; capped?: boolean } | null>(null);
  const [audienceLoading, setAudienceLoading] = useState(false);
  const [subject, setSubject] = useState(draft.subject ?? '');
  const [message, setMessage] = useState(draft.message ?? 'Hi {{first_name}},\n\n');
  const [testEmail, setTestEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<any | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const filters = { tier, status, verified, activeWithin, search, joinedWithin, respectOptOut, exclude };
  const style = { greeting, ctaLabel, ctaUrl: ctaUrl.trim() };
  const ctaInvalid = !!ctaUrl.trim() && !/^https?:\/\/\S+$/i.test(ctaUrl.trim());

  // Keep the draft across reloads until it is sent.
  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ subject, message, greeting, ctaLabel, ctaUrl })); } catch { /* full */ } }, 400);
    return () => clearTimeout(t);
  }, [subject, message, greeting, ctaLabel, ctaUrl]);

  const applyTemplate = async (id: string) => {
    const t = TEMPLATES.find(x => x.id === id);
    if (!t) return;
    if ((subject.trim() || message.trim().length > 25) && !(await confirmDialog('Replace the current subject and message with this template?'))) return;
    setSubject(t.subject); setMessage(t.message);
    if (t.ctaPath) { setCtaLabel(t.ctaLabel || ''); setCtaUrl(window.location.origin + t.ctaPath); } else { setCtaLabel(''); setCtaUrl(''); }
    if (t.tier) setTier(t.tier);
    if (t.activeWithin) setActiveWithin(t.activeWithin);
  };

  const reuse = (h: any) => {
    setSubject(h.subject || ''); setMessage(h.message || '');
    try {
      const f = JSON.parse(h.audienceFilter || '{}');
      if (f.tier) setTier(f.tier); if (f.status) setStatus(f.status); if (f.verified) setVerified(f.verified);
      if (f.activeWithin) setActiveWithin(f.activeWithin); setSearch(f.search || ''); setJoinedWithin(f.joinedWithin || 'all');
      setRespectOptOut(f.respectOptOut !== false); setExclude(Array.isArray(f.exclude) ? f.exclude.join(', ') : '');
      if (f.style) { setGreeting(!!f.style.greeting); setCtaLabel(f.style.ctaLabel || ''); setCtaUrl(f.style.ctaUrl || ''); }
    } catch { /* old rows have no filter */ }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast({ title: 'Loaded into the editor', description: 'Check the audience before sending again.' });
  };

  const fetchAudience = useCallback(async () => {
    setAudienceLoading(true);
    try {
      const q = new URLSearchParams({ tier, status, verified, activeWithin, search, joinedWithin, respectOptOut: String(respectOptOut), exclude });
      const res = await fetch(`/api/admin/email-audience?${q.toString()}`, { credentials: 'include' });
      if (res.ok) setAudience(await res.json());
    } catch { /* keep last */ } finally { setAudienceLoading(false); }
  }, [tier, status, verified, activeWithin, search, joinedWithin, respectOptOut, exclude]);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/broadcasts', { credentials: 'include' });
      if (res.ok) setHistory(await res.json());
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { void fetchHistory(); }, [fetchHistory]);
  // Debounced so typing in search doesn't fire a request per keystroke.
  useEffect(() => { const t = setTimeout(fetchAudience, 300); return () => clearTimeout(t); }, [fetchAudience]);

  const insertVariable = (v: string) => {
    const el = textareaRef.current;
    if (!el) { setMessage(prev => prev + v); return; }
    const start = el.selectionStart ?? message.length;
    const end = el.selectionEnd ?? message.length;
    setMessage(message.slice(0, start) + v + message.slice(end));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + v.length, start + v.length); });
  };

  const preview = (tpl: string) => {
    const s = audience?.sample?.[0] || { name: 'Alex', email: 'alex@example.com', tier: tier === 'all' ? 'pro' : tier, status: 'active' };
    return tpl.replace(/\{\{\s*(name|first_name|firstname|email|tier|plan|status)\s*\}\}/gi, (m, key) => {
      const k = String(key).toLowerCase();
      if (k === 'name') return s.name || 'Alex';
      if (k === 'first_name' || k === 'firstname') return String(s.name || 'Alex').split(/\s+/)[0];
      if (k === 'email') return s.email || 'alex@example.com';
      if (k === 'tier' || k === 'plan') return s.tier || 'pro';
      if (k === 'status') return s.status || 'active';
      return m;
    });
  };

  const sendTest = async () => {
    if (!testEmail.includes('@')) { toast({ title: 'Enter a valid test email first', variant: 'destructive' }); return; }
    if (!subject.trim() || !message.trim()) { toast({ title: 'Subject and message are required', variant: 'destructive' }); return; }
    setTesting(true);
    try {
      const res = await fetch('/api/admin/broadcast-test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ ...filters, ...style, subject, message, testEmail: testEmail.trim() }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) toast({ title: 'Test sent', description: `Preview sent to ${testEmail.trim()}` });
      else toast({ title: 'Test not sent', description: d.error || 'Failed to send test', variant: 'destructive' });
    } catch {
      toast({ title: 'Server error', variant: 'destructive' });
    } finally { setTesting(false); }
  };

  const sendBroadcast = async () => {
    if (!subject.trim() || !message.trim()) { toast({ title: 'Subject and message are required', variant: 'destructive' }); return; }
    if (ctaInvalid) { toast({ title: 'The button link must start with https://', variant: 'destructive' }); return; }
    const total = audience?.total || 0;
    if (total === 0) { toast({ title: 'No users match this audience', variant: 'destructive' }); return; }
    if (!(await confirmDialog(`Send this email to ${total} user${total === 1 ? '' : 's'}? This cannot be undone.`))) return;
    setSending(true);
    setResult(null);
    try {
      const res = await fetch('/api/admin/broadcast-email', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ ...filters, ...style, subject, message }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) { setResult(d); try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } toast({ title: 'Broadcast sent', description: `Sent to ${d.sent}/${d.total}` }); void fetchHistory(); }
      else toast({ title: 'Broadcast not sent', description: d.error || 'Failed to send broadcast', variant: 'destructive' });
    } catch {
      toast({ title: 'Server error', variant: 'destructive' });
    } finally { setSending(false); }
  };

  const total = audience?.total ?? 0;

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Email broadcast" description="Send one email to every user who matches a set of filters, for example all Pro users active this month." />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <AdminCard
          title="1. Choose who gets it"
          description="Filters combine. The recipient count updates as you change them."
          actions={(
            <div className="text-right">
              <p className="text-2xl font-semibold tabular-nums">{audienceLoading && !audience ? '…' : total}</p>
              <p className="text-xs text-muted-foreground">recipients{audience?.capped ? ' (capped at 2000)' : ''}</p>
            </div>
          )}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Plan">
                <Select value={tier} onValueChange={setTier}>
                  <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All plans</SelectItem>
                    <SelectItem value="free">Free</SelectItem>
                    <SelectItem value="pro">Pro</SelectItem>
                    <SelectItem value="premium">Premium</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Subscription status">
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any status</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="inactive">Inactive</SelectItem>
                    <SelectItem value="trialing">Trialing</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Email verified">
                <Select value={verified} onValueChange={setVerified}>
                  <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Anyone</SelectItem>
                    <SelectItem value="verified">Verified only</SelectItem>
                    <SelectItem value="unverified">Unverified only</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Activity">
                <Select value={activeWithin} onValueChange={setActiveWithin}>
                  <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any activity</SelectItem>
                    <SelectItem value="7d">Active in last 7 days</SelectItem>
                    <SelectItem value="30d">Active in last 30 days</SelectItem>
                    <SelectItem value="inactive_30d">Inactive 30+ days</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Signed up">
                <Select value={joinedWithin} onValueChange={setJoinedWithin}>
                  <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any time</SelectItem>
                    <SelectItem value="7d">In the last 7 days</SelectItem>
                    <SelectItem value="30d">In the last 30 days</SelectItem>
                    <SelectItem value="90d">In the last 90 days</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Name or email contains (optional)">
                <input type="text" placeholder="e.g. gmail.com or Alex" value={search} onChange={e => setSearch(e.target.value)} className={adminCls.input} />
              </Field>
            </div>
            <Field label="Leave out these emails (optional)">
              <textarea rows={2} placeholder="Comma or line separated, e.g. team@acme.com" value={exclude} onChange={e => setExclude(e.target.value)} className={`${adminCls.input} resize-y`} />
            </Field>
            <label className="flex items-start justify-between gap-3 rounded-lg border border-border/60 p-3">
              <span>
                <span className="block text-sm font-medium">Skip users who turned off emails</span>
                <span className="block text-xs text-muted-foreground">Respects Settings &gt; Notifications &gt; Email notifications. Only turn off for legal or security notices.</span>
              </span>
              <PillSwitch checked={respectOptOut} onChange={() => setRespectOptOut(v => !v)} label="Skip users who turned off emails" />
            </label>
            <div className="flex min-h-[24px] flex-wrap items-center gap-2">
              <AdminBadge>Free {audience?.breakdown.free || 0}</AdminBadge>
              <AdminBadge tone="warning">Premium {audience?.breakdown.premium || 0}</AdminBadge>
              <AdminBadge tone="primary">Pro {audience?.breakdown.pro || 0}</AdminBadge>
              {audienceLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
            </div>
            {audience && audience.sample.length > 0 && (
              <div className="space-y-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">Sample recipients</p>
                {audience.sample.slice(0, 5).map((s: any) => (
                  <p key={s.id} className="truncate">{s.name || '—'} · {s.email} · {s.tier}</p>
                ))}
              </div>
            )}
          </div>
        </AdminCard>

        <AdminCard title="2. Write and send" description="Line breaks are kept, **text** becomes bold and links become clickable. Variables are filled in per recipient.">
          <div className="space-y-4">
            <div>
              <label className={adminCls.label}>Start from a template</label>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATES.map(t => (
                  <button key={t.id} type="button" onClick={() => applyTemplate(t.id)} className="rounded-full border border-border/70 px-3 py-1 text-xs font-medium transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-primary">{t.label}</button>
                ))}
              </div>
            </div>
            <Field label="Subject">
              <input type="text" maxLength={200} placeholder="e.g. A new Pro feature is live" value={subject} onChange={e => setSubject(e.target.value)} className={adminCls.input} />
            </Field>
            <div>
              <label className={adminCls.label}>Insert a variable</label>
              <div className="flex flex-wrap gap-1.5">
                {VARIABLES.map(v => (
                  <button key={v} type="button" onClick={() => insertVariable(v)} className="rounded-md bg-muted px-2 py-1 font-mono text-xs transition-colors hover:bg-primary/10 hover:text-primary">{v}</button>
                ))}
              </div>
            </div>
            <div>
              <label className={adminCls.label}>Message</label>
              <textarea ref={textareaRef} rows={7} maxLength={20000} value={message} onChange={e => setMessage(e.target.value)}
                placeholder={'Hi {{name}},\n\nWe just shipped something for {{tier}} users...'} className={`${adminCls.input} resize-y`} />
              <p className={adminCls.hint}>{message.length}/20000</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1.4fr]">
              <Field label="Button text (optional)">
                <input type="text" maxLength={60} placeholder="e.g. Open My Planner" value={ctaLabel} onChange={e => setCtaLabel(e.target.value)} className={adminCls.input} />
              </Field>
              <Field label="Button link">
                <input type="url" placeholder="https://…" value={ctaUrl} onChange={e => setCtaUrl(e.target.value)} className={`${adminCls.input} ${ctaInvalid ? 'border-destructive' : ''}`} />
              </Field>
            </div>
            {ctaInvalid && <p className="-mt-2 text-xs text-destructive">The link must start with https:// or http://.</p>}
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>Add "Hi name," above the message <span className="text-xs text-muted-foreground">(leave off if your message already greets them)</span></span>
              <PillSwitch checked={greeting} onChange={() => setGreeting(v => !v)} label="Add greeting" />
            </label>
            <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
              <p className="mb-1 text-xs font-medium text-muted-foreground">Preview for the first recipient</p>
              <p className="text-sm font-medium">{preview(subject) || <span className="font-normal text-muted-foreground">Subject…</span>}</p>
              {greeting && <p className="mt-1 text-sm text-muted-foreground">Hi {preview('{{name}}')},</p>}
              <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{preview(message).replace(/\*\*(.+?)\*\*/g, '$1') || 'Message…'}</p>
              {ctaUrl.trim() && !ctaInvalid && (
                <span className="btn-gradient mt-3 inline-flex rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white">{ctaLabel.trim() || 'Open the app'}</span>
              )}
            </div>
            <div className="flex gap-2">
              <input type="email" placeholder="Send a test to (your email)" value={testEmail} onChange={e => setTestEmail(e.target.value)} className={`${adminCls.input} flex-1`} />
              <button type="button" onClick={sendTest} disabled={testing} className={adminCls.btnSecondary}>
                {testing && <Loader2 className="h-4 w-4 animate-spin" />} Send test
              </button>
            </div>
            <button type="button" onClick={sendBroadcast} disabled={sending || !audience || total === 0} className={`${adminCls.btnPrimary} w-full py-2.5`}>
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {sending ? 'Sending…' : `Send to ${total} user${total === 1 ? '' : 's'}`}
            </button>
            {result && (
              <div className="rounded-lg border border-border/60 p-3 text-sm">
                <p className="font-medium">Sent {result.sent}/{result.total}</p>
                {result.failed > 0 && <p className="mt-1 text-xs text-muted-foreground">Failed: {result.failed}{result.failures?.length ? ` (${result.failures.slice(0, 3).join(', ')})` : ''}</p>}
              </div>
            )}
          </div>
        </AdminCard>
      </div>

      <AdminCard title="Sent broadcasts" description="Past sends and how many were delivered. Reuse loads one back into the editor." padded={false}>
        {history.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">Nothing sent yet.</p>
        ) : (
          <ul>
            {history.map((h: any) => (
              <li key={h.id} className="flex items-center gap-3 border-b border-border/60 px-5 py-3 text-sm last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{h.subject}</p>
                  <p className="text-xs text-muted-foreground">{h.createdAt ? format(new Date(h.createdAt), 'MMM d, HH:mm') : ''}</p>
                </div>
                <span className="text-xs tabular-nums text-muted-foreground">{h.sentCount}/{h.recipientCount} sent{h.failedCount ? ` · ${h.failedCount} failed` : ''}</span>
                <button type="button" onClick={() => reuse(h)} className={adminCls.btnGhost} title="Load this email and its audience into the editor"><Copy className="h-3.5 w-3.5" /> Reuse</button>
              </li>
            ))}
          </ul>
        )}
      </AdminCard>
    </div>
  );
};

export default AdminEmailSection;

import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, MousePointerClick, UserPlus, CreditCard, Wallet, Download, Pencil, FileText, Clock, XCircle, Plus, Trash2, MessageSquare } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { Checkbox } from '@/components/ui/checkbox';
import { CustomSelect } from '@/components/shared/CustomPickers';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { dateLocale } from '@/i18n/format';
import { referralApi, CopyField } from '@/components/settings/ReferralsSection';
import { SectionError, SectionHeader, SectionSkeleton } from '@/components/settings/SectionState';

interface CreatorDashboard {
  status: string | null;
  application: { id: number; name: string; platforms: string; content_link: string; status: string; admin_note: string | null; created_at: string; answers?: CreatorAnswers | null; ticket_id?: number | null } | null;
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

export interface CreatorAnswers {
  region: string; languages: string;
  channels: Array<{ platform: string; url: string; followers: number }>;
  niche: string; contentFormats: string; postingFrequency: string; avgViews: number; examples: string[];
  planoraUsage: string; contentPlan: string; whyPlanora: string; partnerships: string; extra: string; agreedDisclosure: boolean;
  audienceAge?: string; expectedReferrals?: string;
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
    <div className="p-4 rounded-xl border border-border/60 bg-card min-w-0">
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

const PLATFORMS = ['YouTube', 'TikTok', 'Instagram', 'X / Twitter', 'LinkedIn', 'Twitch', 'Blog / website', 'Newsletter', 'Podcast', 'Other'];
const FREQUENCIES = ['Daily', 'A few times a week', 'Weekly', 'A few times a month', 'Monthly or less'];
const USAGE = ['Not yet', 'Less than a month', '1-3 months', '3-12 months', 'Over a year'];
const AUDIENCE_AGES = ['Under 18', '18-24', '25-34', '35-44', '45+', 'Mixed'];
const EXPECTED_REFERRALS = ['1-5 a month', '5-20 a month', '20-50 a month', '50+ a month', 'Not sure yet'];
const isUrl = (s: string) => /^https?:\/\/\S+\.\S+/i.test(s.trim());
/** The four application steps. Each has a purpose line shown above its questions. */
const STEPS = [
  { title: 'About you', purpose: 'Who you are, where your audience is and every channel you post on.' },
  { title: 'Your content', purpose: 'What you make and how often, so we know what a Planora post from you would look like.' },
  { title: 'Your plan', purpose: 'How you would present Planora and what you expect. This matters most in our review.' },
  { title: 'Review & send', purpose: 'Check your answers, agree to the terms and send the application.' },
] as const;
type Channel = { platform: string; url: string; followers: string };

const inputCls = 'w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30';
const sectionCls = 'rounded-xl border border-border/60 bg-card p-5';

function Field({ id, label, hint, children }: { id?: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block text-sm font-medium text-foreground mb-1">{label}</label>
      {children}
      {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
    </div>
  );
}

function FormSection({ title, purpose, children }: { title: string; purpose: string; children: React.ReactNode }) {
  return (
    <section className={sectionCls}>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      <p className="text-sm text-muted-foreground mt-0.5 mb-4">{purpose}</p>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

/** Read-only summary of submitted answers (used while pending and after a decision). */
export function CreatorAnswersSummary({ answers }: { answers: CreatorAnswers | null | undefined }) {
  if (!answers) return null;
  const total = (answers.channels || []).reduce((s, c) => s + (Number(c.followers) || 0), 0);
  const rows: Array<[string, React.ReactNode]> = [
    ['Audience region', answers.region],
    ['Languages', answers.languages],
    ['Audience age', answers.audienceAge || '-'],
    ['Expected sign-ups', answers.expectedReferrals || '-'],
    ['Niche', answers.niche],
    ['Formats', answers.contentFormats || '-'],
    ['Posting frequency', answers.postingFrequency],
    ['Average views per post', answers.avgViews ? answers.avgViews.toLocaleString() : '-'],
    ['Uses Planora', answers.planoraUsage],
  ];
  return (
    <div className="space-y-4 text-sm">
      <div>
        <p className="text-xs font-medium text-muted-foreground mb-1.5">Channels · {total.toLocaleString()} followers in total</p>
        <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
          {(answers.channels || []).map((c, i) => (
            <li key={i} className="flex items-center gap-3 px-3 py-2 min-w-0">
              <span className="w-28 flex-shrink-0 font-medium">{c.platform}</span>
              <a href={c.url} target="_blank" rel="noreferrer" className="flex-1 min-w-0 truncate text-primary hover:underline">{c.url}</a>
              <span className="tabular-nums text-muted-foreground flex-shrink-0">{(Number(c.followers) || 0).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      </div>
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="truncate">{v}</dd></div>
        ))}
      </dl>
      {(answers.examples || []).length > 0 && (
        <div>
          <p className="text-xs text-muted-foreground mb-1">Past content</p>
          <ul className="space-y-0.5">{answers.examples.map((e, i) => <li key={i} className="truncate"><a href={e} target="_blank" rel="noreferrer" className="text-primary hover:underline">{e}</a></li>)}</ul>
        </div>
      )}
      {[['Content plan for Planora', answers.contentPlan], ['Why Planora', answers.whyPlanora], ['Past brand partnerships', answers.partnerships], ['Anything else', answers.extra]]
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k}><p className="text-xs text-muted-foreground mb-0.5">{k}</p><p className="whitespace-pre-wrap break-words">{v}</p></div>
        ))}
    </div>
  );
}

function ApplicationView({ data, onSubmitted }: { data: CreatorDashboard; onSubmitted: (d: CreatorDashboard) => void }) {
  const app = data.application;
  const prev = app?.answers || null;
  const [reapply, setReapply] = useState(false);
  const [name, setName] = useState(app?.name || '');
  const [region, setRegion] = useState(prev?.region || '');
  const [languages, setLanguages] = useState(prev?.languages || '');
  const [audienceAge, setAudienceAge] = useState(prev?.audienceAge || '');
  const [expectedReferrals, setExpectedReferrals] = useState(prev?.expectedReferrals || '');
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [channels, setChannels] = useState<Channel[]>(() => prev?.channels?.length
    ? prev.channels.map(c => ({ platform: c.platform, url: c.url, followers: String(c.followers || '') }))
    : [{ platform: 'YouTube', url: '', followers: '' }]);
  const [niche, setNiche] = useState(prev?.niche || '');
  const [contentFormats, setContentFormats] = useState(prev?.contentFormats || '');
  const [postingFrequency, setPostingFrequency] = useState(prev?.postingFrequency || '');
  const [avgViews, setAvgViews] = useState(prev?.avgViews ? String(prev.avgViews) : '');
  const [examples, setExamples] = useState<string[]>(() => (prev?.examples?.length ? [...prev.examples, '', ''].slice(0, 3) : ['', '', '']));
  const [planoraUsage, setPlanoraUsage] = useState(prev?.planoraUsage || '');
  const [contentPlan, setContentPlan] = useState(prev?.contentPlan || '');
  const [whyPlanora, setWhyPlanora] = useState(prev?.whyPlanora || '');
  const [partnerships, setPartnerships] = useState(prev?.partnerships || '');
  const [extra, setExtra] = useState(prev?.extra || '');
  const [agreedDisclosure, setAgreedDisclosure] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErr, setFormErr] = useState('');

  const ticketLink = app?.ticket_id ? (
    <a href="/settings?tab=tickets" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"><MessageSquare className="w-4 h-4" /> The team sent you a message. Open the conversation</a>
  ) : null;

  if (app?.status === 'pending') {
    return (
      <div className="space-y-4">
        <div className={`${sectionCls} flex gap-3`}>
          <Clock className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">Application under review</p>
            <p className="text-sm text-muted-foreground">Sent {fmtDate(app.created_at)}. We'll notify you when it's reviewed, and may message you through a support ticket with questions.</p>
            {ticketLink}
          </div>
        </div>
        {app.answers && (
          <section className={sectionCls}>
            <h3 className="text-base font-semibold">What you sent</h3>
            <p className="text-sm text-muted-foreground mt-0.5 mb-4">The answers the team is reviewing.</p>
            <CreatorAnswersSummary answers={app.answers} />
          </section>
        )}
      </div>
    );
  }
  if (app?.status === 'denied' && !reapply) {
    return (
      <div className={`${sectionCls} space-y-3`}>
        <div className="flex gap-3">
          <XCircle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">Your application wasn't approved</p>
            <p className="text-sm text-muted-foreground">{app.admin_note || 'You can update your details and apply again.'}</p>
            {ticketLink}
          </div>
        </div>
        <button onClick={() => setReapply(true)} className="px-3 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90">Apply again</button>
      </div>
    );
  }

  const setChannel = (i: number, patch: Partial<Channel>) => setChannels(cs => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const totalFollowers = channels.reduce((s, c) => s + (Number(c.followers.replace(/[^0-9]/g, '')) || 0), 0);

  const cleanExamples = examples.map(x => x.trim()).filter(Boolean);
  /** Same checks as the server, per step, so mistakes show before moving on. */
  const stepError = (i: number): string => {
    if (i === 0) {
      if (!name.trim()) return 'Enter your name or creator name.';
      if (!region.trim()) return 'Tell us which country or region your audience is mostly in.';
      if (!languages.trim()) return 'Tell us which languages you create in.';
      const filled = channels.filter(c => c.url.trim());
      if (!filled.length) return 'Add at least one channel you post on.';
      const bad = filled.find(c => !isUrl(c.url));
      if (bad) return `Enter a full link starting with https:// for your ${bad.platform} channel.`;
    }
    if (i === 1) {
      if (!niche.trim()) return 'Describe your niche or main topic.';
      if (!postingFrequency) return 'Tell us how often you post.';
      if (!cleanExamples.length) return 'Share at least one link to a past post or video.';
      if (cleanExamples.some(x => !isUrl(x))) return 'Example links must start with https://';
    }
    if (i === 2) {
      if (!planoraUsage) return 'Tell us how long you have used Planora.';
      if (contentPlan.trim().length < 80) return 'Describe your content plan in a bit more detail (at least 80 characters).';
      if (whyPlanora.trim().length < 40) return 'Tell us a bit more about why you want to promote Planora (at least 40 characters).';
      if (!expectedReferrals) return 'Pick roughly how many sign-ups a month you expect to bring.';
    }
    if (i === 3) {
      if (!agreedDisclosure) return 'Tick the disclosure box to apply.';
      if (!agreed) return 'Tick "I agree to the referral terms" to apply.';
    }
    return '';
  };
  const goTo = (i: number) => {
    if (i > step) {
      for (let s = step; s < i; s++) { const m = stepError(s); if (m) { setStep(s); setFormErr(m); return; } }
    }
    setFormErr('');
    setStep(i);
    setReached(r => Math.max(r, i));
  };

  const draftAnswers: CreatorAnswers = {
    region, languages, audienceAge, expectedReferrals, niche, contentFormats, postingFrequency,
    channels: channels.filter(c => c.url.trim()).map(c => ({ platform: c.platform, url: c.url.trim(), followers: Number(c.followers.replace(/[^0-9]/g, '')) || 0 })),
    avgViews: Number(avgViews.replace(/[^0-9]/g, '')) || 0, examples: cleanExamples,
    planoraUsage, contentPlan, whyPlanora, partnerships, extra, agreedDisclosure,
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < STEPS.length - 1) { goTo(step + 1); return; }
    for (let s = 0; s < STEPS.length; s++) { const m = stepError(s); if (m) { setStep(s); setFormErr(m); return; } }
    setFormErr('');
    setSaving(true);
    try {
      const fresh = await referralApi<CreatorDashboard>('/creator/apply', {
        method: 'POST',
        body: JSON.stringify({
          name, region, languages, audienceAge, expectedReferrals, channels: draftAnswers.channels, niche, contentFormats, postingFrequency, avgViews,
          examples: cleanExamples, planoraUsage, contentPlan, whyPlanora, partnerships, extra, agreedDisclosure, agreed,
        }),
      });
      onSubmitted(fresh);
      toast({ description: 'Application sent. We will reply in your Tickets page or by notification.' });
    } catch (e2: any) {
      setFormErr(e2.message);
    } finally { setSaving(false); }
  };

  const select = (id: string, value: string, set: (v: string) => void, opts: string[], placeholder: string) => (
    <CustomSelect id={id} value={value} options={opts.map(o => ({ value: o, label: o }))} onChange={set} placeholder={placeholder} className="w-full" />
  );
  const cur = STEPS[step];

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { value: `${data.cutPct}%`, label: 'of what referred users pay' },
          { value: `${data.months} months`, label: 'of earnings per referred user' },
          { value: usd(data.minPayoutUsd), label: 'minimum monthly payout' },
        ].map(t => (
          <div key={t.label} className="rounded-xl border border-border/60 bg-card px-4 py-3">
            <p className="text-xl font-semibold tabular-nums text-foreground">{t.value}</p>
            <p className="text-xs text-muted-foreground">{t.label}</p>
          </div>
        ))}
      </div>

      {/* Step bar: every step visible at once; same size in every state so nothing shifts. */}
      <ol className="grid gap-2 grid-cols-2 lg:grid-cols-4" aria-label="Application steps">
        {STEPS.map((s, i) => {
          const done = i < step || (i <= reached && i !== step && !stepError(i));
          const canOpen = i <= reached;
          return (
            <li key={s.title}>
              <button type="button" onClick={() => canOpen && goTo(i)} disabled={!canOpen} aria-current={i === step ? 'step' : undefined}
                className={`w-full flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed ${i === step ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border/60 text-muted-foreground hover:bg-muted/50 disabled:hover:bg-transparent'}`}>
                <span className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-semibold tabular-nums ${i === step ? 'bg-primary text-primary-foreground' : done ? 'bg-primary/15 text-primary' : 'bg-muted'}`}>{i + 1}</span>
                <span className="truncate font-medium">{s.title}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <FormSection title={cur.title} purpose={cur.purpose}>
        <div className="min-h-[22rem] space-y-4">
          {step === 0 && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="creator-name" label="Name or creator name"><input id="creator-name" value={name} onChange={e => setName(e.target.value)} maxLength={120} className={inputCls} /></Field>
                <Field id="creator-region" label="Main audience region" hint="Country or region most of your followers are in."><input id="creator-region" value={region} onChange={e => setRegion(e.target.value)} placeholder="e.g. United States, Europe" maxLength={80} className={inputCls} /></Field>
                <Field id="creator-langs" label="Languages you create in"><input id="creator-langs" value={languages} onChange={e => setLanguages(e.target.value)} placeholder="e.g. English, Spanish" maxLength={120} className={inputCls} /></Field>
                <Field id="creator-age" label="Main audience age" hint="Optional. Helps us match campaigns to your audience.">{select('creator-age', audienceAge, setAudienceAge, AUDIENCE_AGES, 'Choose one')}</Field>
              </div>
              <Field label="Your channels" hint="Where you post and how many followers each has. Add up to 8.">
                <div className="space-y-2">
                  {channels.map((c, i) => (
                    <div key={i} className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_8rem_auto] items-center">
                      <CustomSelect value={c.platform} options={PLATFORMS.map(p => ({ value: p, label: p }))} onChange={v => setChannel(i, { platform: v })} ariaLabel="Platform" />
                      <input aria-label="Channel link" type="url" value={c.url} onChange={e => setChannel(i, { url: e.target.value })} placeholder="https://" maxLength={300} className={inputCls} />
                      <input aria-label="Followers" inputMode="numeric" value={c.followers} onChange={e => setChannel(i, { followers: e.target.value.replace(/[^0-9,]/g, '') })} placeholder="Followers" className={inputCls} />
                      <button type="button" aria-label="Remove channel" disabled={channels.length === 1} onClick={() => setChannels(cs => cs.filter((_, j) => j !== i))} className="p-2 rounded-lg border border-border hover:bg-muted disabled:opacity-40"><Trash2 className="w-4 h-4" /></button>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <button type="button" disabled={channels.length >= 8} onClick={() => setChannels(cs => [...cs, { platform: 'TikTok', url: '', followers: '' }])} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline disabled:opacity-50"><Plus className="w-4 h-4" /> Add channel</button>
                  <span className="text-xs text-muted-foreground tabular-nums">{totalFollowers.toLocaleString()} followers in total</span>
                </div>
              </Field>
            </>
          )}

          {step === 1 && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="creator-niche" label="Niche or main topic"><input id="creator-niche" value={niche} onChange={e => setNiche(e.target.value)} placeholder="e.g. Productivity, study tips, small business" maxLength={120} className={inputCls} /></Field>
                <Field id="creator-formats" label="Content formats" hint="Optional"><input id="creator-formats" value={contentFormats} onChange={e => setContentFormats(e.target.value)} placeholder="e.g. Long videos, shorts, carousels" maxLength={200} className={inputCls} /></Field>
                <Field id="creator-frequency" label="How often you post">{select('creator-frequency', postingFrequency, setPostingFrequency, FREQUENCIES, 'Choose one')}</Field>
                <Field id="creator-views" label="Average views per post" hint="Optional, a rough number is fine"><input id="creator-views" inputMode="numeric" value={avgViews} onChange={e => setAvgViews(e.target.value.replace(/[^0-9,]/g, ''))} className={inputCls} /></Field>
              </div>
              <Field label="Examples of past content" hint="At least one link to a post or video you're proud of.">
                <div className="space-y-2">
                  {examples.map((x, i) => (
                    <input key={i} aria-label={`Example link ${i + 1}`} type="url" value={x} onChange={e => setExamples(ex => ex.map((v, j) => (j === i ? e.target.value : v)))} placeholder="https://" maxLength={300} className={inputCls} />
                  ))}
                </div>
              </Field>
            </>
          )}

          {step === 2 && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="creator-usage" label="How long have you used Planora?">{select('creator-usage', planoraUsage, setPlanoraUsage, USAGE, 'Choose one')}</Field>
                <Field id="creator-expected" label="Sign-ups you expect to bring">{select('creator-expected', expectedReferrals, setExpectedReferrals, EXPECTED_REFERRALS, 'Choose one')}</Field>
              </div>
              <Field id="creator-plan" label="How would you promote Planora?" hint={`What you'd make, where, and when. ${contentPlan.trim().length}/80 characters minimum.`}>
                <textarea id="creator-plan" rows={4} value={contentPlan} onChange={e => setContentPlan(e.target.value)} maxLength={2000} className={`${inputCls} resize-y`} />
              </Field>
              <Field id="creator-why" label="Why do you want to promote Planora?" hint={`${whyPlanora.trim().length}/40 characters minimum.`}>
                <textarea id="creator-why" rows={3} value={whyPlanora} onChange={e => setWhyPlanora(e.target.value)} maxLength={1500} className={`${inputCls} resize-y`} />
              </Field>
              <Field id="creator-partners" label="Past brand deals" hint="Optional. Brands you've worked with and how it went.">
                <textarea id="creator-partners" rows={2} value={partnerships} onChange={e => setPartnerships(e.target.value)} maxLength={1000} className={`${inputCls} resize-y`} />
              </Field>
              <Field id="creator-extra" label="Anything else we should know?" hint="Optional">
                <textarea id="creator-extra" rows={2} value={extra} onChange={e => setExtra(e.target.value)} maxLength={1000} className={`${inputCls} resize-y`} />
              </Field>
            </>
          )}

          {step === 3 && (
            <>
              <div className="rounded-lg border border-border/60 p-4">
                <p className="text-sm font-semibold mb-3">{name || 'Your application'}</p>
                <CreatorAnswersSummary answers={draftAnswers} />
              </div>
              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <Checkbox checked={agreedDisclosure} onCheckedChange={v => setAgreedDisclosure(v === true)} className="mt-0.5" aria-label="I will disclose that I earn from my link" />
                <span>I will clearly disclose in every post that I earn money from my Planora link.</span>
              </label>
              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <Checkbox checked={agreed} onCheckedChange={v => setAgreed(v === true)} className="mt-0.5" aria-label="I agree to the referral terms" />
                <span>I agree to the <a href="/referral-terms" target="_blank" rel="noreferrer" className="text-primary hover:underline" onClick={e => e.stopPropagation()}>referral terms</a></span>
              </label>
            </>
          )}
        </div>

        <p className="text-xs text-destructive min-h-4" role="alert">{formErr}</p>
        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => goTo(step - 1)} disabled={step === 0} className="px-3 py-2 rounded-lg border border-border text-sm font-medium hover:bg-muted disabled:opacity-40">Back</button>
          <span className="text-xs text-muted-foreground tabular-nums">Step {step + 1} of {STEPS.length}</span>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-60 inline-flex items-center gap-1.5">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />} {step === STEPS.length - 1 ? 'Send application' : 'Next'}
          </button>
        </div>
      </FormSection>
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
      <div className="p-5 rounded-xl border border-border/60 bg-card space-y-3">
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

      <div className="p-5 rounded-xl border border-border/60 bg-card">
        <div className="grid gap-3 grid-cols-3 text-center">
          <div><p className="text-[11px] text-muted-foreground">Pending ({data.holdDays}-day hold)</p><p className="text-lg font-bold tabular-nums">{usd(e.pending)}</p></div>
          <div><p className="text-[11px] text-muted-foreground">Ready for payout</p><p className="text-lg font-bold tabular-nums">{usd(e.payable)}</p></div>
          <div><p className="text-[11px] text-muted-foreground">Paid</p><p className="text-lg font-bold tabular-nums">{usd(e.paid)}</p></div>
        </div>
        <p className="mt-3 text-[11px] text-muted-foreground text-center">
          Payouts are sent monthly once you have at least {usd(data.minPayoutUsd)} ready.{e.payoutEligible ? ' You qualify for the next payout.' : ''}
        </p>
      </div>

      <div className="rounded-xl border border-border/60 bg-card overflow-hidden">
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

      <div className="rounded-xl border border-border/60 bg-card p-5 space-y-3">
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

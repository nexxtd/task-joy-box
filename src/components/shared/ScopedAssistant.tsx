import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, Loader2, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useAuth } from '@/context/AuthContext';
import { useFeatureEnabled } from '@/hooks/usePublicSettings';
import { dailyAiCount, recordAiMessage } from '@/lib/aiUsage';
import { normalizePlanTier, PLAN_LIMITS } from '@/lib/planLimits';
import { assistantContext, reviewChanges, type AssistantScope } from '@/lib/scopedAssistant';

const suggestions = {
  task: ['Break into subtasks', 'Improve the description'],
  note: ['Summarize this note', 'Add an action checklist'],
  project: ['Summarize progress', 'Create tasks for next steps'],
};

type Reply = {
  request: string;
  message: string;
  snapshot: string;
  changes: unknown[];
  preview: ReturnType<typeof reviewChanges>;
  applied?: boolean;
};

function Composer({ scope }: { scope: AssistantScope }) {
  const { user } = useAuth();
  const tier = normalizePlanTier(user?.subscriptionTier);
  const [input, setInput] = useState('');
  const [reply, setReply] = useState<Reply>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController>();
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => pending.current?.abort(), []);

  if (!PLAN_LIMITS.aiAssistant.allowed[tier]) {
    return <p className="text-xs text-muted-foreground">Ask AI is available on Premium and Pro.</p>;
  }
  if (scope.kind === 'note' && scope.item._bodyDeferred) {
    return <p className="text-xs text-muted-foreground">Waiting for the full note to load.</p>;
  }

  const send = async () => {
    const request = input.trim();
    if (!request || busy || pending.current) return;
    if (dailyAiCount(user?.id) >= PLAN_LIMITS.aiDailyMessages[tier]) {
      setError('You’ve reached your daily AI message limit.');
      return;
    }
    const ctrl = new AbortController();
    pending.current = ctrl;
    setBusy(true);
    setError('');
    try {
      const context = assistantContext(scope);
      const previous = reply && {
        request: reply.request, message: reply.message, changes: reply.changes, applied: !!reply.applied,
      };
      const res = await fetch('/api/ai/assist', {
        method: 'POST', credentials: 'include', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: request, context, previous }),
      });
      const data = await res.json().catch(() => null);
      if (ctrl.signal.aborted) return;
      if (!res.ok || typeof data?.message !== 'string') throw new Error(data?.error || 'AI is unavailable. Try again.');
      recordAiMessage(user?.id);
      const preview = reviewChanges(scope, data.changes, tier);
      setReply({ request, message: data.message, snapshot: JSON.stringify(context), changes: data.changes, preview });
      setInput('');
    } catch (err) {
      if (!ctrl.signal.aborted) setError(err instanceof Error ? err.message : 'Could not reach AI. Try again.');
    } finally {
      pending.current = undefined;
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!reply || busy || reply.applied) return;
    setError('');
    setBusy(true);
    try {
      // Re-resolve against live props in case an edit, sync, or permission change intervened.
      const changes = reviewChanges(scope, reply.changes, tier);
      if (!changes.length || JSON.stringify(assistantContext(scope)) !== reply.snapshot) {
        throw new Error('This ' + scope.kind + ' changed. Ask again to get an updated preview.');
      }
      for (const change of changes) await change.apply();
      setReply({ ...reply, applied: true, preview: [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not apply these changes.');
    } finally {
      setBusy(false);
    }
  };

  const readOnly = scope.canEdit === false;
  return (
    <div className="space-y-3 text-xs min-w-0">
      {reply ? (
        <div aria-live="polite" className="space-y-2 [overflow-wrap:anywhere]">
          <p className="font-semibold text-muted-foreground">{reply.request}</p>
          <p className="whitespace-pre-wrap leading-relaxed">{reply.message}</p>
          {reply.preview.length > 0 && !readOnly && (
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-3">
              <h4 className="font-semibold text-primary">Review changes</h4>
              <div className="max-h-[32dvh] space-y-3 overflow-y-auto">
                {reply.preview.map((change, i) => (
                  <div key={i} className="space-y-1">
                    <p className="font-semibold">{change.title}</p>
                    {change.details.map((detail, j) => <p key={j} className="whitespace-pre-wrap leading-relaxed">{detail}</p>)}
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <button type="button" disabled={busy} onClick={apply} className="rounded-lg bg-primary px-3 py-2 font-semibold text-primary-foreground disabled:opacity-50">Apply changes</button>
                <button type="button" disabled={busy} onClick={() => { setReply(undefined); setError(''); }} className="font-medium text-muted-foreground hover:text-foreground">Discard</button>
              </div>
            </div>
          )}
          {reply.applied && <p className="flex items-center gap-1 text-primary"><Check className="size-3.5" />Changes applied</p>}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {suggestions[scope.kind].slice(0, readOnly ? 1 : 2).map(prompt => (
            <button key={prompt} type="button" disabled={busy} className="rounded-full border border-border bg-card px-2.5 py-1.5 text-muted-foreground hover:text-primary hover:border-primary/40"
              onClick={() => { setInput(prompt); field.current?.focus(); }}>{prompt}</button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex items-end gap-2 rounded-xl border border-border bg-card p-2 focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/10">
        <textarea ref={field} aria-label={'Ask AI about this ' + scope.kind} placeholder={reply ? 'Ask a follow-up…' : 'Ask about this ' + scope.kind + '…'}
          rows={2} maxLength={2000} value={input} disabled={busy} onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          className="min-w-0 flex-1 resize-none bg-transparent px-1 py-0.5 text-sm placeholder:text-muted-foreground focus:outline-none" />
        <button type="button" aria-label="Send to AI" disabled={busy || !input.trim()} onClick={send}
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground disabled:opacity-50">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
        </button>
      </div>
      <p className="text-[11px] text-muted-foreground">{readOnly ? 'View only. You can ask questions here.' : 'Review suggestions before applying changes.'}</p>
    </div>
  );
}

export function ScopedAssistant({ scope }: { scope: AssistantScope }) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const enabled = useFeatureEnabled();
  if (!enabled('ai')) return null;
  if (scope.kind === 'project') {
    return (
      <Dialog key={user?.id + ':' + scope.project.id}>
        <DialogTrigger asChild>
          <button type="button" disabled={scope.project.id < 1} aria-label="Ask AI about this project" title="Ask AI about this project"
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10">
            <Sparkles className="size-3.5" /><span className="hidden sm:inline">Ask AI</span>
          </button>
        </DialogTrigger>
        <DialogContent className="rounded-2xl bg-card">
          <div className="min-w-0 pr-6 space-y-1">
            <DialogTitle className="flex items-center gap-2"><Sparkles className="size-5 text-primary" />Ask AI</DialogTitle>
            <DialogDescription className="truncate">{scope.project.name}</DialogDescription>
          </div>
          <Composer scope={scope} />
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <section className="rounded-xl border border-primary/20 bg-primary/[0.035]">
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
        className="flex w-full items-center gap-2 px-3.5 py-3 text-xs font-bold text-primary">
        <Sparkles className="size-4" />Ask AI
        <ChevronDown className={'ml-auto size-4 transition-transform ' + (open ? 'rotate-180' : '')} />
      </button>
      {open && <div className="px-3 pb-3">
        <Composer key={[user?.id, scope.kind, scope.item.id, scope.item.projectId].join(':')} scope={scope} />
      </div>}
    </section>
  );
}

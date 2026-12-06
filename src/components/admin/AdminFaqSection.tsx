// Help centre FAQ: the full question list users see on Support > FAQs.
// Starts from the built-in list; saving stores an edited copy on the server
// and "Reset" goes back to the built-in one. The short pricing-page FAQ is a
// separate list, edited on the Pricing page.
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Plus, RotateCcw, Search, Star, Trash2 } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { CustomSelect } from '@/components/shared/CustomPickers';
import { PillSwitch } from '@/components/settings/SettingsUI';
import { FAQS, SUPPORT_CATEGORIES, type FaqItem, type SupportCategoryId } from '@/data/supportContent';
import { applyFaqs, loadFaqs } from '@/lib/supportFaqs';
import { cn } from '@/lib/utils';
import { AdminBadge, AdminCard, AdminEmpty, AdminPageHeader, adminApi, adminCls } from './AdminUI';

const CATEGORY_OPTIONS = SUPPORT_CATEGORIES.map(c => ({ value: c.id, label: c.label }));
const catLabel = (id: string) => SUPPORT_CATEGORIES.find(c => c.id === id)?.label || id;

const AdminFaqSection: React.FC<{ title: string; description: string }> = ({ title, description }) => {
  const [items, setItems] = useState<FaqItem[]>(() => FAQS.map(f => ({ ...f })));
  const [customised, setCustomised] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<'all' | SupportCategoryId>('all');

  useEffect(() => {
    let cancelled = false;
    adminApi<{ faqs: FaqItem[] | null }>('/api/support/faqs')
      .then(d => {
        if (cancelled) return;
        setCustomised(Array.isArray(d.faqs));
        void loadFaqs().then(() => { if (!cancelled && !dirty) setItems(FAQS.map(f => ({ ...f }))); });
      })
      .catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (id: string, patch: Partial<FaqItem>) => { setItems(list => list.map(f => (f.id === id ? { ...f, ...patch } : f))); setDirty(true); };
  const move = (id: string, dir: -1 | 1) => {
    setItems(list => {
      const i = list.findIndex(f => f.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const next = list.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    setDirty(true);
  };
  const remove = async (f: FaqItem) => {
    if (!(await confirmDialog(`Remove "${f.question || 'this question'}"? It disappears from the help centre after you save.`))) return;
    setItems(list => list.filter(x => x.id !== f.id));
    setDirty(true);
  };
  const add = () => {
    const id = 'faq-' + Date.now().toString(36);
    const category = (cat === 'all' ? 'getting-started' : cat) as SupportCategoryId;
    setItems(list => [{ id, category, question: '', answer: '' }, ...list]);
    setOpenId(id);
    setQuery('');
    setDirty(true);
  };

  const save = async () => {
    const incomplete = items.filter(f => !f.question.trim() || !f.answer.trim());
    if (incomplete.length) {
      setOpenId(incomplete[0].id);
      toast({ title: 'Some questions are incomplete', description: 'Every question needs both a question and an answer.', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const d = await adminApi<{ faqs: FaqItem[] }>('/api/support/admin/faqs', 'PUT', { faqs: items });
      applyFaqs(d.faqs);
      setItems(d.faqs.map(f => ({ ...f })));
      setCustomised(true);
      setDirty(false);
      toast({ title: 'Help centre FAQ saved', description: `${d.faqs.length} questions are live on Support > FAQs.` });
    } catch (e: any) {
      toast({ title: 'Could not save the FAQ', description: e.message, variant: 'destructive' });
    } finally { setSaving(false); }
  };

  const reset = async () => {
    if (!(await confirmDialog('Go back to the built-in FAQ list? Your edited questions are removed.'))) return;
    setSaving(true);
    try {
      await adminApi('/api/support/admin/faqs', 'PUT', { reset: true });
      applyFaqs(null);
      setItems(FAQS.map(f => ({ ...f })));
      setCustomised(false);
      setDirty(false);
      toast({ title: 'Built-in FAQ restored' });
    } catch (e: any) {
      toast({ title: 'Could not reset the FAQ', description: e.message, variant: 'destructive' });
    } finally { setSaving(false); }
  };

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const f of items) m[f.category] = (m[f.category] || 0) + 1;
    return m;
  }, [items]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(f => (cat === 'all' || f.category === cat) && (!q || f.question.toLowerCase().includes(q) || f.answer.toLowerCase().includes(q)));
  }, [items, cat, query]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={title}
        description={description}
        actions={(
          <>
            {customised && <button type="button" onClick={reset} disabled={saving} className={adminCls.btnSecondary}><RotateCcw className="h-4 w-4" /> Reset to built-in</button>}
            <button type="button" onClick={add} className={adminCls.btnSecondary}><Plus className="h-4 w-4" /> Add question</button>
            <button type="button" onClick={save} disabled={saving || !dirty} className={adminCls.btnPrimary}>{saving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}</button>
          </>
        )}
      />

      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <AdminBadge tone={customised ? 'primary' : 'neutral'}>{customised ? 'Edited list' : 'Built-in list'}</AdminBadge>
        <span>{items.length} questions across {Object.keys(counts).length} topics. The short pricing-page FAQ is edited on Pricing page.</span>
        {dirty && <AdminBadge tone="warning">Unsaved changes</AdminBadge>}
      </div>

      <AdminCard padded={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-border/60 p-4">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search questions and answers" className={`${adminCls.input} pl-9`} />
          </div>
          <CustomSelect
            ariaLabel="Topic"
            className="h-9 w-56"
            value={cat}
            onChange={v => setCat(v as any)}
            options={[{ value: 'all', label: `All topics (${items.length})` }, ...CATEGORY_OPTIONS.map(o => ({ ...o, label: `${o.label} (${counts[o.value] || 0})` }))]}
          />
        </div>

        {visible.length === 0 ? <AdminEmpty>No questions match.</AdminEmpty> : (
          <ul>
            {visible.map(f => {
              const open = openId === f.id;
              return (
                <li key={f.id} className="border-b border-border/60 last:border-0">
                  <div className="flex items-center gap-3 px-4 py-3">
                    <button type="button" onClick={() => setOpenId(open ? null : f.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                      <ChevronDown className={cn('h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
                      <span className={cn('truncate text-sm font-medium', !f.question && 'italic text-muted-foreground')}>{f.question || 'New question'}</span>
                      {f.popular && <Star className="h-3.5 w-3.5 flex-shrink-0 fill-amber-400 text-amber-400" aria-label="Popular" />}
                    </button>
                    <AdminBadge className="hidden sm:inline-flex">{catLabel(f.category)}</AdminBadge>
                    <div className="flex flex-shrink-0 items-center">
                      <button type="button" aria-label="Move up" onClick={() => move(f.id, -1)} className={adminCls.btnGhost}><ArrowUp className="h-3.5 w-3.5" /></button>
                      <button type="button" aria-label="Move down" onClick={() => move(f.id, 1)} className={adminCls.btnGhost}><ArrowDown className="h-3.5 w-3.5" /></button>
                      <button type="button" aria-label="Remove question" onClick={() => remove(f)} className={cn(adminCls.btnGhost, 'hover:text-destructive')}><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                  {open && (
                    <div className="space-y-3 bg-muted/20 px-4 pb-4 pt-1 sm:pl-11">
                      <div>
                        <label className={adminCls.label}>Question</label>
                        <input className={adminCls.input} value={f.question} maxLength={240} onChange={e => update(f.id, { question: e.target.value })} placeholder="e.g. How do I reset my streak?" autoFocus={!f.question} />
                      </div>
                      <div>
                        <label className={adminCls.label}>Answer</label>
                        <textarea className={cn(adminCls.input, 'min-h-[120px] resize-y')} value={f.answer} maxLength={4000} onChange={e => update(f.id, { answer: e.target.value })} placeholder="Plain text. Blank lines start a new paragraph; lines starting with 1. become a numbered list." />
                      </div>
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="w-56">
                          <label className={adminCls.label}>Topic</label>
                          <CustomSelect ariaLabel="Topic" className="h-9 w-full" value={f.category} onChange={v => update(f.id, { category: v as SupportCategoryId })} options={CATEGORY_OPTIONS} />
                        </div>
                        <label className="mt-6 flex items-center gap-2 text-sm">
                          <PillSwitch checked={!!f.popular} onChange={() => update(f.id, { popular: !f.popular || undefined })} label="Show in popular questions" />
                          Show in popular questions
                        </label>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </AdminCard>
    </div>
  );
};

export default AdminFaqSection;

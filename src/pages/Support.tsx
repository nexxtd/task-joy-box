import { useLanguage } from '@/context/LanguageContext';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  FileText, Send, ChevronRight, ChevronDown, Loader2, CheckCircle,
  ArrowLeft, ArrowRight, Clock, Lightbulb, Search, MessageCircleQuestion, Mail,
  LifeBuoy, LayoutGrid, HelpCircle, BookOpen, MessageSquare, Sparkles, Bug, Flag, Check,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from '@/hooks/use-toast';
import {
  FAQS, ALL_GUIDES, SUPPORT_CATEGORIES, categoryById, findGuide, resolveCategoryId, searchSupport,
  type FaqItem, type Guide, type SupportCategoryId,
} from '@/data/supportContent';
import SupportContent, { CategoryIcon, RichText, SupportSearchField, SupportSection, SupportMedia, categoryGradient } from '@/components/SupportContent';
import UpdateLogSection from '@/components/UpdateLogSection';
import TicketConversation, { TicketData, TicketMessage } from '@/components/TicketConversation';
import { useAuth } from '@/context/AuthContext';
import { trackUsage, trackPageVisit } from '@/lib/usage';
import '@/styles/pagePanels.css';

type View = 'main' | 'faqs' | 'resources' | 'submit' | 'tickets' | 'updates';

const TYPE_TOASTS: Record<string, string> = {
  suggestion: 'Thank you for your suggestion! We really appreciate your feedback.',
  bug: 'Thank you for reporting this bug. Our team will look into it.',
  report: 'Thank you for your report. We will review it shortly.',
  support: 'Thank you for reaching out. A member of our team will get back to you soon.',
};

const TICKET_TYPES: Array<{ id: string; label: string; desc: string; icon: React.ComponentType<{ className?: string }>; gradient: string }> = [
  { id: 'support', label: 'Support', desc: 'Help using the app', icon: LifeBuoy, gradient: 'from-sky-500 to-indigo-500' },
  { id: 'bug', label: 'Bug', desc: 'Something is broken', icon: Bug, gradient: 'from-rose-500 to-orange-500' },
  { id: 'suggestion', label: 'Suggestion', desc: 'An idea to improve things', icon: Lightbulb, gradient: 'from-amber-400 to-orange-500' },
  { id: 'report', label: 'Report', desc: 'Report content or a user', icon: Flag, gradient: 'from-violet-500 to-fuchsia-500' },
];

/* Layout notes (performance + stability):
   - One plain scroll container per view, no sticky blurred headers, no fixed backgrounds,
     no entrance/loop animations. Those were what made scrolling drop to a few fps.
   - scrollbar-gutter: stable stops the page shifting sideways when content gets shorter
     than the viewport (e.g. after picking a topic with few results).
   - FAQs and Guides keep the search and topic list in a fixed top area; only the results
     scroll, so clicking a topic never moves the page. */
const SCROLL = 'flex-1 min-h-0 overflow-y-auto overscroll-contain [scrollbar-gutter:stable]';
const PAD = 'w-full px-4 md:px-8';

const TABS: Array<{ id: View; label: string; purpose: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'main', icon: LayoutGrid, label: 'Overview', purpose: 'Search for answers, pick a topic or contact the team.' },
  { id: 'faqs', icon: HelpCircle, label: 'FAQs', purpose: 'Short answers to common questions, grouped by topic.' },
  { id: 'resources', icon: BookOpen, label: 'Guides', purpose: 'Step-by-step walkthroughs of each part of the app.' },
  { id: 'tickets', icon: MessageSquare, label: 'Tickets', purpose: 'Requests you have sent us and our replies.' },
  { id: 'submit', icon: Send, label: 'Contact us', purpose: 'Send a suggestion, bug report or support request.' },
  { id: 'updates', icon: Sparkles, label: 'Updates', purpose: 'What changed in the app recently, and why.' },
];

/** Page title, one line of purpose and the section tabs. Fixed height so switching never shifts content. */
const PageHeader: React.FC<{ view: View; onChange: (v: View) => void }> = ({ view, onChange }) => {
  const purpose = TABS.find(t => t.id === view)?.purpose || TABS[0].purpose;
  return (
    <div className={PAD + ' pt-5 pb-1 flex-shrink-0'}>
      {/* Gradient hero. Static decoration only (no blur filters on scroll, no loops). */}
      <div className="relative overflow-hidden rounded-2xl bg-grad-hero text-white px-5 py-5 md:px-7 shadow-lift">
        <div className="absolute inset-0 hero-dots opacity-70 [mask-image:linear-gradient(90deg,transparent,#000_70%)]" aria-hidden />
        <span className="hero-orb w-60 h-60 -top-24 -right-12 bg-white/25" aria-hidden />
        <span className="hero-orb w-52 h-52 -bottom-28 left-1/4 bg-[hsl(var(--brand-3)/0.55)]" aria-hidden />
        <div className="relative flex items-center gap-4 min-w-0">
          <span className="w-12 h-12 rounded-2xl bg-white/20 ring-1 ring-white/35 shadow-inner flex items-center justify-center flex-shrink-0">
            <LifeBuoy className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl md:text-[28px] font-bold tracking-tight leading-tight">How can we help?</h1>
            <p className="mt-0.5 text-sm text-white/85 truncate">{purpose}</p>
          </div>
        </div>
        <nav className="relative mt-5 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-black/15 p-1 ring-1 ring-white/20 [scrollbar-width:none]" role="tablist" aria-label="Support sections">
          {TABS.map(t => {
            const on = t.id === view;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={on}
                onClick={() => onChange(t.id)}
                className={'h-9 px-3 flex-shrink-0 inline-flex items-center gap-1.5 rounded-lg text-sm font-medium transition-colors ' +
                  (on ? 'bg-white text-[hsl(var(--primary))] shadow-md' : 'text-white/85 hover:text-white hover:bg-white/10')}
              >
                <t.icon className="w-4 h-4" />
                {t.label}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};

/** Topic filter. Wraps onto extra lines so every topic is visible at once; topics with no
 *  matches are dimmed instead of removed so the row never reflows while you type. */
const CategoryChips: React.FC<{ value: SupportCategoryId | 'all'; onChange: (v: SupportCategoryId | 'all') => void; count: (id: SupportCategoryId | 'all') => number }> = ({ value, onChange, count }) => (
  <div className="flex flex-wrap gap-2" role="tablist" aria-label="Topics">
    {(['all', ...SUPPORT_CATEGORIES.map(c => c.id)] as Array<SupportCategoryId | 'all'>).map(id => {
      const n = count(id);
      const on = value === id;
      return (
        <button
          key={id}
          role="tab"
          aria-selected={on}
          disabled={n === 0 && !on}
          onClick={() => onChange(id)}
          className={'h-8 inline-flex items-center gap-1.5 px-3 rounded-full text-xs font-medium border transition-colors disabled:opacity-40 disabled:cursor-default ' +
            (on ? 'bg-primary text-primary-foreground border-transparent' : 'bg-card/80 text-foreground border-border hover:border-primary/30 hover:bg-primary/[0.05]')}
        >
          {id !== 'all' && !on && <span className={'w-2 h-2 rounded-full bg-gradient-to-br ' + categoryGradient(id)} aria-hidden />}
          {id === 'all' ? 'All topics' : categoryById(id)?.label}
          <span className={'tabular-nums rounded-full px-1.5 text-[10px] leading-4 ' + (on ? 'bg-white/20' : 'bg-muted text-muted-foreground')}>{n}</span>
        </button>
      );
    })}
  </div>
);

const StillStuck: React.FC<{ onSubmit: () => void }> = ({ onSubmit }) => (
  <div className="relative mt-8 overflow-hidden rounded-2xl bg-grad-hero text-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 shadow-lift">
    <span className="hero-orb w-48 h-48 -right-12 -top-16 bg-white/25" aria-hidden />
    <span className="relative w-11 h-11 rounded-xl bg-white/20 ring-1 ring-white/30 flex items-center justify-center flex-shrink-0">
      <MessageCircleQuestion className="w-5 h-5" />
    </span>
    <div className="relative flex-1 min-w-0">
      <p className="text-lg font-semibold">Still stuck?</p>
      <p className="text-sm text-white/85 mt-0.5">Send us a request and a real person will get back to you. Screenshots help.</p>
    </div>
    <button onClick={onSubmit} className="relative h-10 px-5 rounded-lg bg-white text-[hsl(var(--primary))] text-sm font-semibold shadow-md hover:bg-white/90 transition-colors inline-flex items-center justify-center gap-2">
      <Send className="w-4 h-4" /> Submit a request
    </button>
  </div>
);

const EmptyResults: React.FC<{ text: string; children?: React.ReactNode }> = ({ text, children }) => (
  <div className="mt-2 text-center py-12 rounded-2xl border border-dashed border-primary/25 bg-primary/[0.03]">
    <span className="w-11 h-11 rounded-xl bg-grad-accent text-white flex items-center justify-center mx-auto mb-3 shadow-md"><Search className="w-5 h-5" /></span>
    <p className="text-sm font-medium text-foreground">{text}</p>
    {children}
  </div>
);

// ─────────────────────────────────────────────────────────────────────────────
// FAQs
// ─────────────────────────────────────────────────────────────────────────────

const FaqRow = React.memo<{ f: FaqItem; isOpen: boolean; onToggle: (id: string) => void; onOpenGuide: (id: string) => void }>(({ f, isOpen, onToggle, onOpenGuide }) => {
  const guide = f.guideId ? findGuide(f.guideId) : undefined;
  return (
    <div id={'faq-' + f.id} className={isOpen ? 'bg-primary/[0.04]' : ''}>
      <button
        onClick={() => onToggle(f.id)}
        aria-expanded={isOpen}
        className="w-full text-left flex items-start justify-between gap-3 px-4 py-3.5 hover:bg-primary/[0.04] transition-colors"
      >
        <span className={'text-sm font-medium leading-snug ' + (isOpen ? 'text-primary' : 'text-foreground')}>{f.question}</span>
        <span className={'w-6 h-6 -mt-0.5 rounded-full flex items-center justify-center flex-shrink-0 transition-colors ' + (isOpen ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
          <ChevronDown className={'w-3.5 h-3.5 transition-transform duration-150 ' + (isOpen ? 'rotate-180' : '')} />
        </span>
      </button>
      {isOpen && (
        <div className="px-4 pb-4 -mt-1">
          <RichText text={f.answer} />
          {guide && (
            <button onClick={() => onOpenGuide(guide.id)} className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline">
              <FileText className="w-3.5 h-3.5" /> Read the guide: {guide.title}
            </button>
          )}
        </div>
      )}
    </div>
  );
});
FaqRow.displayName = 'FaqRow';

const FAQsView: React.FC<{
  initialFaqId?: string;
  initialCatId?: SupportCategoryId;
  onOpenGuide: (guideId: string) => void;
  onSubmit: () => void;
}> = ({ initialFaqId, initialCatId, onOpenGuide, onSubmit }) => {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<SupportCategoryId | 'all'>(initialCatId || 'all');
  const [open, setOpen] = useState<Set<string>>(() => new Set(initialFaqId ? [initialFaqId] : []));
  const scrollRef = useRef<HTMLDivElement>(null);

  // Jump to a linked question inside the results list only (never scrolls the page around it).
  useEffect(() => {
    if (!initialFaqId) return;
    const box = scrollRef.current;
    const el = document.getElementById('faq-' + initialFaqId);
    if (!box || !el) return;
    box.scrollTop = Math.max(0, el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 24);
  }, [initialFaqId]);

  const pickCat = (v: SupportCategoryId | 'all') => {
    setCat(v);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const matches = useMemo(() => {
    if (!query.trim()) return null;
    return searchSupport(query, 200).filter(r => r.kind === 'faq').map(r => r.item as FaqItem);
  }, [query]);
  const pool = matches || FAQS;
  const counts = useMemo(() => {
    const m: Record<string, number> = { all: pool.length };
    for (const f of pool) m[f.category] = (m[f.category] || 0) + 1;
    return m;
  }, [pool]);
  const visible = useMemo(() => pool.filter(f => cat === 'all' || f.category === cat), [pool, cat]);
  const groups = useMemo(() => SUPPORT_CATEGORIES
    .map(c => ({ cat: c, items: visible.filter(f => f.category === c.id) }))
    .filter(g => g.items.length > 0), [visible]);

  const toggle = useCallback((id: string) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else { next.add(id); trackUsage('support', 'open-faq'); }
    return next;
  }), []);
  const allOpen = visible.length > 0 && visible.every(f => open.has(f.id));

  return (
    <>
      <div className={PAD + ' pt-4 pb-3 flex-shrink-0 space-y-3 border-b border-border/60'}>
        <div className="max-w-3xl"><SupportSearchField value={query} onChange={setQuery} placeholder="Search FAQs" /></div>
        <CategoryChips value={cat} onChange={pickCat} count={id => counts[id] || 0} />
        <div className="h-5 flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground tabular-nums truncate">{visible.length} {visible.length === 1 ? 'question' : 'questions'}{query.trim() ? ' matching “' + query.trim() + '”' : ''}</p>
          <button
            onClick={() => setOpen(allOpen ? new Set() : new Set(visible.map(f => f.id)))}
            disabled={visible.length === 0}
            className="text-xs font-medium text-primary hover:underline disabled:invisible flex-shrink-0"
          >
            {allOpen ? 'Collapse all' : 'Expand all'}
          </button>
        </div>
      </div>
      <div ref={scrollRef} className={SCROLL}>
        <div className={PAD + ' py-6'}>
          {groups.length === 0 ? (
            <EmptyResults text="No questions match that search">
              <p className="text-xs text-muted-foreground mt-1">Try fewer words, or pick another topic.</p>
            </EmptyResults>
          ) : (
            <div className="grid gap-6 grid-cols-1 2xl:grid-cols-2 items-start">
              {groups.map(g => (
                <section key={g.cat.id} className="rounded-2xl border border-border/60 bg-card overflow-hidden">
                  <div className={'h-1 bg-gradient-to-r ' + categoryGradient(g.cat.id)} aria-hidden />
                  <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border/60">
                    <CategoryIcon id={g.cat.id} />
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-foreground leading-tight">{g.cat.label}</h2>
                      <p className="text-xs text-muted-foreground truncate">{g.cat.description}</p>
                    </div>
                  </div>
                  <div className="divide-y divide-border/60">
                    {g.items.map(f => <FaqRow key={f.id} f={f} isOpen={open.has(f.id)} onToggle={toggle} onOpenGuide={onOpenGuide} />)}
                  </div>
                </section>
              ))}
            </div>
          )}
          <StillStuck onSubmit={onSubmit} />
        </div>
      </div>
    </>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Guides
// ─────────────────────────────────────────────────────────────────────────────

type GuideWithCat = Guide & { catId: SupportCategoryId };

const GuideCard = React.memo<{ guide: GuideWithCat; onOpen: (id: string) => void; compact?: boolean }>(({ guide, onOpen, compact }) => {
  const cat = categoryById(guide.catId);
  return (
    <button onClick={() => onOpen(guide.id)} className="hover-glow group text-left flex flex-col rounded-2xl border border-border/60 bg-card overflow-hidden">
      <div className="relative">
        <SupportMedia illustration={guide.illustration} image={guide.image} alt={guide.title} className="border-b border-border/60" />
        <span className={'absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r ' + categoryGradient(guide.catId)} aria-hidden />
      </div>
      <div className={'flex flex-col flex-1 ' + (compact ? 'p-3' : 'p-4')}>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span className={'font-semibold bg-gradient-to-r bg-clip-text text-transparent ' + categoryGradient(guide.catId)}>{cat?.label}</span>
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1 tabular-nums"><Clock className="w-3 h-3" />{guide.minutes} min</span>
        </div>
        <h3 className="mt-1.5 text-sm font-semibold text-foreground leading-snug group-hover:text-primary transition-colors">{guide.title}</h3>
        {!compact && <p className="mt-1 text-xs text-muted-foreground leading-relaxed line-clamp-2">{guide.summary}</p>}
      </div>
    </button>
  );
});
GuideCard.displayName = 'GuideCard';

const GuideArticle: React.FC<{
  guide: GuideWithCat;
  onBack: () => void;
  onOpenGuide: (id: string) => void;
  onOpenFaq: (id: string) => void;
  onOpenCategory: (id: SupportCategoryId) => void;
  onSubmit: () => void;
}> = ({ guide, onBack, onOpenGuide, onOpenFaq, onOpenCategory, onSubmit }) => {
  const cat = categoryById(guide.catId);
  const siblings = ALL_GUIDES.filter(g => g.catId === guide.catId);
  const idx = siblings.findIndex(g => g.id === guide.id);
  const prev = idx > 0 ? siblings[idx - 1] : null;
  const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;
  const related = (guide.related || []).map(id => findGuide(id)).filter(Boolean) as GuideWithCat[];
  const faqs = FAQS.filter(f => f.guideId === guide.id);

  return (
    <div className={PAD + ' py-6'}>
      <nav className="flex items-center gap-1.5 text-xs text-muted-foreground mb-5 flex-wrap" aria-label="Breadcrumb">
        <button onClick={onBack} className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary">
          <ArrowLeft className="w-3.5 h-3.5" /> All guides
        </button>
        <ChevronRight className="w-3 h-3" />
        <button onClick={() => onOpenCategory(guide.catId)} className="hover:text-foreground hover:underline">{cat?.label}</button>
      </nav>

      <div className="grid gap-8 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] items-start">
        {/* Reading column: kept to a comfortable line length. */}
        <article className="min-w-0 max-w-3xl">
          <div className="flex items-center gap-2 mb-2">
            <CategoryIcon id={guide.catId} size="sm" />
            <span className="text-xs text-muted-foreground inline-flex items-center gap-1 tabular-nums"><Clock className="w-3 h-3" /> {guide.minutes} min read</span>
          </div>
          <h2 className="text-2xl font-semibold text-foreground tracking-tight leading-tight">{guide.title}</h2>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{guide.summary}</p>

          <figure className="mt-6 rounded-2xl border border-border/60 bg-card overflow-hidden shadow-lift">
            <SupportMedia illustration={guide.illustration} image={guide.image} alt={'Screenshot: ' + guide.title} eager />
          </figure>

          <p className="mt-6 text-sm text-foreground/90 leading-relaxed">{guide.intro}</p>

          {guide.steps && guide.steps.length > 0 && (
            <section className="mt-7">
              <h3 className="text-base font-semibold text-foreground mb-3">Step by step</h3>
              <ol className="relative">
                {guide.steps.map((st, i) => (
                  <li key={i} className="relative flex gap-4 pb-5 last:pb-0">
                    {i < guide.steps!.length - 1 && <span className="absolute left-[13px] top-7 bottom-0 w-0.5 bg-gradient-to-b from-primary/40 to-border" aria-hidden />}
                    <span className="relative w-7 h-7 rounded-full bg-grad-accent text-white text-xs font-semibold flex items-center justify-center flex-shrink-0 tabular-nums shadow-md ring-4 ring-background">{i + 1}</span>
                    <div className="min-w-0 pt-0.5">
                      <p className="text-sm font-semibold text-foreground">{st.title}</p>
                      <RichText text={st.body} className="mt-1" />
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {guide.sections?.map(sec => (
            <section key={sec.heading} className="mt-7">
              <h3 className="text-base font-semibold text-foreground mb-2">{sec.heading}</h3>
              <RichText text={sec.body} />
            </section>
          ))}

          {guide.tips && guide.tips.length > 0 && (
            <aside className="mt-7 rounded-2xl border border-amber-400/30 bg-gradient-to-br from-amber-400/15 via-orange-400/[0.06] to-transparent p-4 flex gap-3">
              <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center flex-shrink-0 shadow-sm"><Lightbulb className="w-4 h-4" /></span>
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-foreground">{guide.tips.length > 1 ? 'Tips' : 'Tip'}</p>
                {guide.tips.map((t, i) => <p key={i} className="text-sm text-muted-foreground leading-relaxed">{t}</p>)}
              </div>
            </aside>
          )}

          {(prev || next) && (
            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {prev ? (
                <button onClick={() => onOpenGuide(prev.id)} className="hover-glow text-left rounded-2xl border border-border/60 bg-card p-4">
                  <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1"><ArrowLeft className="w-3 h-3" /> Previous</span>
                  <span className="block mt-1 text-sm font-semibold text-foreground">{prev.title}</span>
                </button>
              ) : <span className="hidden sm:block" />}
              {next && (
                <button onClick={() => onOpenGuide(next.id)} className="hover-glow text-right rounded-2xl border border-border/60 bg-card p-4">
                  <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1 justify-end w-full">Next <ArrowRight className="w-3 h-3" /></span>
                  <span className="block mt-1 text-sm font-semibold text-foreground">{next.title}</span>
                </button>
              )}
            </div>
          )}
          <StillStuck onSubmit={onSubmit} />
        </article>

        {/* Side column: related reading, so the full page width is used on big screens. */}
        <div className="space-y-6 min-w-0">
          {faqs.length > 0 && (
            <SupportSection title="Related questions" description="Quick answers linked to this guide.">
              <div className="-mx-2">
                {faqs.map(f => (
                  <button key={f.id} onClick={() => onOpenFaq(f.id)} className="w-full text-left flex items-center justify-between gap-3 px-2 py-2 rounded-md hover:bg-muted/50 transition-colors">
                    <span className="text-sm text-foreground">{f.question}</span>
                    <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  </button>
                ))}
              </div>
            </SupportSection>
          )}
          {related.length > 0 && (
            <SupportSection title="Keep reading" description="Guides that pick up where this one ends.">
              <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-1">
                {related.slice(0, 3).map(g => <GuideCard key={g.id} guide={g} compact onOpen={onOpenGuide} />)}
              </div>
            </SupportSection>
          )}
        </div>
      </div>
    </div>
  );
};

const ResourcesView: React.FC<{
  initialCatId?: SupportCategoryId;
  initialGuideId?: string;
  onOpenFaq: (faqId: string) => void;
  onOpenFaqs: (catId?: SupportCategoryId) => void;
  onSubmit: () => void;
}> = ({ initialCatId, initialGuideId, onOpenFaq, onOpenFaqs, onSubmit }) => {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<SupportCategoryId | 'all'>(initialCatId || 'all');
  const [guideId, setGuideId] = useState<string | null>(initialGuideId && findGuide(initialGuideId) ? initialGuideId : null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = 0; }, [guideId]);

  const openGuide = useCallback((id: string) => { trackUsage('support', 'open-guide'); setGuideId(id); }, []);
  const pickCat = (v: SupportCategoryId | 'all') => {
    setCat(v);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };
  const current = guideId ? findGuide(guideId) : undefined;

  const matches = useMemo(() => {
    if (!query.trim()) return null;
    return searchSupport(query, 200).filter(r => r.kind === 'guide').map(r => r.item as GuideWithCat);
  }, [query]);
  const pool = matches || ALL_GUIDES;
  const counts = useMemo(() => {
    const m: Record<string, number> = { all: pool.length };
    for (const g of pool) m[g.catId] = (m[g.catId] || 0) + 1;
    return m;
  }, [pool]);
  const visible = useMemo(() => pool.filter(g => cat === 'all' || g.catId === cat), [pool, cat]);
  const catInfo = cat !== 'all' ? categoryById(cat) : undefined;
  const catFaqs = cat !== 'all' && !query.trim() ? FAQS.filter(f => f.category === cat) : [];

  if (current) {
    return (
      <div ref={scrollRef} className={SCROLL}>
        <GuideArticle
          guide={current}
          onBack={() => setGuideId(null)}
          onOpenGuide={openGuide}
          onOpenFaq={onOpenFaq}
          onOpenCategory={id => { setCat(id); setQuery(''); setGuideId(null); }}
          onSubmit={onSubmit}
        />
      </div>
    );
  }

  return (
    <>
      <div className={PAD + ' pt-4 pb-3 flex-shrink-0 space-y-3 border-b border-border/60'}>
        <div className="max-w-3xl"><SupportSearchField value={query} onChange={setQuery} placeholder="Search guides" /></div>
        <CategoryChips value={cat} onChange={pickCat} count={id => counts[id] || 0} />
        <p className="h-5 flex items-center text-xs text-muted-foreground tabular-nums truncate">
          {visible.length} {visible.length === 1 ? 'guide' : 'guides'}{query.trim() ? ' matching “' + query.trim() + '”' : ''}
          {catInfo && !query.trim() && <span className="ml-1">· {catInfo.description}</span>}
        </p>
      </div>
      <div ref={scrollRef} className={SCROLL}>
        <div className={PAD + ' py-6'}>
          {visible.length === 0 ? (
            <EmptyResults text="No guides match that search">
              <button onClick={() => onOpenFaqs()} className="text-xs text-primary font-medium hover:underline mt-1">Try the FAQs instead</button>
            </EmptyResults>
          ) : (
            <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))]">
              {visible.map(g => <GuideCard key={g.id} guide={g} onOpen={openGuide} />)}
            </div>
          )}

          {catInfo && catFaqs.length > 0 && (
            <SupportSection
              className="mt-6"
              title={'Common questions about ' + catInfo.label.toLowerCase()}
              description="Short answers if you don't need the full walkthrough."
              action={(
                <button onClick={() => onOpenFaqs(catInfo.id)} className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1">
                  All {catFaqs.length} FAQs <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            >
              <div className="grid gap-x-6 grid-cols-1 lg:grid-cols-2 -mx-2">
                {catFaqs.slice(0, 6).map(f => (
                  <button key={f.id} onClick={() => onOpenFaq(f.id)} className="w-full text-left flex items-center justify-between gap-3 px-2 py-2 rounded-md hover:bg-muted/50 transition-colors">
                    <span className="text-sm text-foreground">{f.question}</span>
                    <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  </button>
                ))}
              </div>
            </SupportSection>
          )}
          <StillStuck onSubmit={onSubmit} />
        </div>
      </div>
    </>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Tickets
// ─────────────────────────────────────────────────────────────────────────────

// Last fetched list, so coming back to the tab shows tickets straight away while it refreshes.
let ticketCache: TicketData[] | null = null;

const TYPE_BADGE: Record<string, string> = {
  suggestion: 'Suggestion', bug: 'Bug', report: 'Report', support: 'Support',
};

const MyTicketsView: React.FC<{ onSubmit: () => void }> = ({ onSubmit }) => {
  const { user } = useAuth();
  const [tickets, setTickets] = useState<TicketData[]>(() => ticketCache || []);
  const [loaded, setLoaded] = useState(ticketCache !== null);
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const [selected, setSelected] = useState<TicketData | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [sending, setSending] = useState(false);

  const fetchTickets = useCallback(async () => {
    try {
      const res = await fetch('/api/support/tickets/my', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : [];
        ticketCache = list;
        setTickets(list);
      }
    } catch {} finally { setLoaded(true); }
  }, []);
  useEffect(() => { fetchTickets(); }, [fetchTickets]);

  const fetchMessages = async (ticketId: number) => {
    try {
      const res = await fetch(`/api/support/tickets/${ticketId}/messages`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
        if (data.ticket) setSelected(data.ticket);
      }
    } catch {}
  };

  useEffect(() => {
    if (selected) fetchMessages(selected.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  const handleSend = async (text: string, file?: File | null) => {
    if (!selected) return;
    setSending(true);
    try {
      const form = new FormData();
      if (text) form.append('message', text);
      if (file) form.append('file', file);
      const res = await fetch(`/api/support/tickets/${selected.id}/messages`, { method: 'POST', credentials: 'include', body: form as any });
      if (res.ok) {
        const data = await res.json();
        if (data.message) setMessages(prev => [...prev, { ...data.message, senderName: user?.name || 'You' }]);
        else fetchMessages(selected.id);
      }
    } catch {} finally { setSending(false); }
  };

  const closeSelected = () => { setSelected(null); setMessages([]); fetchTickets(); };
  const openCount = tickets.filter(t => t.status !== 'closed').length;
  const list = tickets.filter(t => (tab === 'open' ? t.status !== 'closed' : t.status === 'closed'));

  return (
    <div className={SCROLL}>
      <div className={PAD + ' py-6'}>
        <SupportSection
          title="Your tickets"
          description="Every request you have sent. Open one to read replies or add more detail."
          action={(
            <button onClick={onSubmit} className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 inline-flex items-center gap-1.5">
              <Send className="w-3.5 h-3.5" /> New request
            </button>
          )}
        >
          <div className="flex gap-1 mb-3" role="tablist" aria-label="Ticket status">
            {(['open', 'closed'] as const).map(id => {
              const on = tab === id;
              const n = id === 'open' ? openCount : tickets.length - openCount;
              return (
                <button
                  key={id}
                  role="tab"
                  aria-selected={on}
                  onClick={() => setTab(id)}
                  className={'h-8 px-3 rounded-md text-xs font-medium border transition-colors ' + (on ? 'bg-primary text-primary-foreground border-primary' : 'bg-background text-foreground border-border hover:bg-muted')}
                >
                  {id === 'open' ? 'Open' : 'Resolved'} <span className="tabular-nums opacity-80">{loaded ? n : '–'}</span>
                </button>
              );
            })}
          </div>
          {!loaded ? (
            <div className="rounded-lg border border-border/60 divide-y divide-border/60">
              {[0, 1, 2].map(i => <div key={i} className="h-[60px] px-4 flex items-center"><div className="h-3 w-1/3 rounded bg-muted" /></div>)}
            </div>
          ) : list.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-12 rounded-xl border border-dashed border-primary/25 bg-primary/[0.03]">
              {tab === 'open' ? 'No open tickets. Submit a request if you need help.' : 'No resolved tickets yet.'}
            </p>
          ) : (
            <div className="rounded-xl border border-border/60 divide-y divide-border/60 overflow-hidden bg-card">
              {list.map(t => (
                <button
                  key={t.id}
                  onClick={() => { trackUsage('support', 'open-ticket'); setSelected(t); }}
                  className="w-full h-[64px] text-left px-4 flex items-center gap-3 hover:bg-primary/[0.04] transition-colors"
                >
                  <span className={'w-9 h-9 rounded-xl bg-gradient-to-br text-white flex items-center justify-center flex-shrink-0 shadow-sm ' + (TICKET_TYPES.find(x => x.id === t.type)?.gradient || 'from-slate-400 to-slate-500')}>
                    {React.createElement(TICKET_TYPES.find(x => x.id === t.type)?.icon || MessageSquare, { className: 'w-4 h-4' })}
                  </span>
                  <span className="text-xs font-mono text-muted-foreground w-10 flex-shrink-0">#{t.id}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-foreground truncate">{t.subject}</span>
                    <span className="block text-xs text-muted-foreground truncate">
                      {TYPE_BADGE[t.type] || t.type}{t.createdAt ? ' · ' + new Date(t.createdAt).toLocaleDateString() : ''}
                    </span>
                  </span>
                  {t.staffReplied && t.status !== 'closed' && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-primary/10 text-primary flex-shrink-0">Reply</span>
                  )}
                  <ChevronRight className="w-4 h-4 text-muted-foreground/60 flex-shrink-0" />
                </button>
              ))}
            </div>
          )}
        </SupportSection>
      </div>
      {selected && (
        <TicketConversation
          ticket={selected}
          messages={messages}
          viewAs="user"
          currentUserName={user?.name || 'You'}
          onClose={closeSelected}
          onSendMessage={handleSend}
          sending={sending}
        />
      )}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Contact form
// ─────────────────────────────────────────────────────────────────────────────

const SubmitView: React.FC<{ onDone: () => void; onOpenTickets: () => void }> = ({ onDone, onOpenTickets }) => {
  const [type, setType] = useState('support');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [openTypes, setOpenTypes] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const hasOpenType = openTypes.includes(type);

  // Runs in the background: the form is usable straight away instead of waiting on a spinner.
  const fetchCheck = async () => {
    try {
      const res = await fetch('/api/support/check', { credentials: 'include' });
      const d = await res.json();
      if (Array.isArray(d.openTickets)) setOpenTypes(d.openTickets.map((t: any) => t.type));
      else setOpenTypes(d.openTypes || (d.hasOpenTicket ? ['unknown'] : []));
    } catch {}
  };

  useEffect(() => { fetchCheck(); }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/support/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ type, subject: subject.trim(), message: message.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        trackUsage('support', 'submit-ticket');
        ticketCache = null;
        setSubmitted(true);
        toast({ title: 'Submitted', description: TYPE_TOASTS[type] });
        fetchCheck();
      } else {
        toast({ title: 'Error', description: data.error || 'Failed to submit', variant: 'destructive' });
      }
    } catch {
      toast({ title: 'Error', description: 'Failed to submit', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const field = 'w-full bg-background border border-input rounded-lg px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/60';

  return (
    <div className={SCROLL}>
      <div className={PAD + ' py-6'}>
        <div className="grid gap-6 grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start">
          <SupportSection title="Submit a request" description="Tell us what happened or what you need. A real person reads every request.">
            {submitted ? (
              <div className="text-center py-10">
                <span className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 text-white flex items-center justify-center mx-auto mb-4 shadow-lift">
                  <CheckCircle className="w-7 h-7" />
                </span>
                <h2 className="text-base font-semibold text-foreground">Request submitted</h2>
                <p className="text-sm text-muted-foreground mt-1">{TYPE_TOASTS[type]}</p>
                <div className="mt-5 flex justify-center gap-2">
                  <button onClick={onOpenTickets} className="h-9 px-4 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:opacity-90">View tickets</button>
                  <button onClick={onDone} className="h-9 px-4 border border-border rounded-md text-sm font-medium hover:bg-muted">Back to overview</button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4 max-w-2xl">
                <div>
                  <p className="block text-sm font-medium text-foreground mb-2" id="ticket-type-label">What is this about?</p>
                  <div className="grid gap-2.5 grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-labelledby="ticket-type-label">
                    {TICKET_TYPES.map(tt => {
                      const on = type === tt.id;
                      return (
                        <button
                          key={tt.id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => setType(tt.id)}
                          className={'relative text-left rounded-xl border p-3 transition-[border-color,background-color,box-shadow] ' +
                            (on ? 'border-primary/50 bg-primary/[0.06] shadow-soft ring-1 ring-primary/30' : 'border-border/70 bg-card hover:border-primary/30 hover:bg-primary/[0.03]')}
                        >
                          <span className={'w-8 h-8 rounded-lg bg-gradient-to-br text-white flex items-center justify-center shadow-sm ' + tt.gradient}>
                            <tt.icon className="w-4 h-4" />
                          </span>
                          <span className="block mt-2 text-sm font-semibold text-foreground">{tt.label}</span>
                          <span className="block text-[11px] text-muted-foreground leading-snug">{tt.desc}</span>
                          {on && <span className="absolute top-2.5 right-2.5 w-5 h-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center"><Check className="w-3 h-3" /></span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Subject</label>
                  <input type="text" value={subject} onChange={e => setSubject(e.target.value)} placeholder="Briefly summarise your request" required className={field + ' h-10'} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Message</label>
                  <textarea value={message} onChange={e => setMessage(e.target.value)} placeholder="Describe your request in detail…" required rows={7} className={field + ' py-2.5 resize-none'} />
                </div>
                {/* Reserved line so the warning appearing doesn't push the button down. */}
                <p className={'min-h-[2.5rem] text-xs rounded-md px-3 py-2 ' + (hasOpenType ? 'text-destructive bg-destructive/10' : openTypes.length > 0 ? 'text-muted-foreground bg-muted/50' : 'invisible')}>
                  {hasOpenType
                    ? 'You already have an open ' + type + ' ticket. You can still create tickets of other types while this one is open.'
                    : openTypes.length > 0 ? 'You have open ' + openTypes.join(', ') + ' ticket(s). You can still submit a ' + type + ' ticket.' : '.'}
                </p>
                <button
                  type="submit"
                  disabled={submitting || hasOpenType}
                  className="h-11 px-6 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
                >
                  {submitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Submitting…</> : <><Send className="w-4 h-4" /> Submit</>}
                </button>
              </form>
            )}
          </SupportSection>
          <SupportSection title="Before you send" description="These details help us fix things on the first reply.">
            <ul className="space-y-3 text-sm text-muted-foreground">
              {[
                'What you were trying to do, and what happened instead.',
                'The page you were on and roughly when it happened.',
                'For bugs: whether it happens every time.',
                'You can attach screenshots in the ticket chat after sending.',
              ].map(tip => (
                <li key={tip} className="flex gap-2.5">
                  <span className="mt-0.5 w-5 h-5 rounded-full bg-grad-accent text-white flex items-center justify-center flex-shrink-0"><Check className="w-3 h-3" /></span>
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          </SupportSection>
        </div>
      </div>
    </div>
  );
};

const UpdatesView: React.FC = () => (
  <div className={SCROLL}>
    <div className={PAD + ' py-6'}>
      <UpdateLogSection />
    </div>
  </div>
);

// ─────────────────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────────────────

const Support: React.FC = () => {
  // Subscribe to language changes so dates/numbers and auto-translated JSX update straight away with no refresh.
  useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [supportEmail, setSupportEmail] = useState<string | null>(null);
  const urlView = searchParams.get('view');
  const urlFaq = searchParams.get('faq');
  const urlCat = searchParams.get('cat');
  const urlGuide = searchParams.get('guide');

  type NavState = { view: View; faqId?: string; catId?: SupportCategoryId; guideId?: string };
  const readUrl = (): NavState => {
    const v: View = urlView === 'faqs' || urlView === 'resources' || urlView === 'submit' || urlView === 'updates' || urlView === 'tickets' ? urlView : 'main';
    const cat = resolveCategoryId(urlCat);
    const guide = urlGuide && findGuide(urlGuide) ? urlGuide : undefined;
    return {
      view: v,
      faqId: v === 'faqs' && urlFaq && FAQS.some(f => f.id === urlFaq) ? urlFaq : undefined,
      catId: cat || (v === 'resources' && guide ? findGuide(guide)?.catId : undefined),
      guideId: v === 'resources' ? guide : undefined,
    };
  };

  const [nav, setNav] = useState<NavState & { key: number }>(() => ({ ...readUrl(), key: 0 }));
  const view = nav.view;
  const go = (next: NavState) =>
    setNav(prev => ({ ...next, key: prev.key + 1 }));

  // Links into Support (search, quick links) can change the URL while this page is open.
  useEffect(() => {
    if (!urlView) return;
    go(readUrl());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlView, urlFaq, urlCat, urlGuide]);

  const setView = (v: View) => go({ view: v });
  const openFaqs = (faqId?: string, catId?: string) => go({ view: 'faqs', faqId, catId: resolveCategoryId(catId) });
  const openResources = (catId?: string, guideId?: string) => go({ view: 'resources', catId: resolveCategoryId(catId) || findGuide(guideId)?.catId, guideId });
  const openSubmit = () => { setView('submit'); };
  const openTickets = () => { setView('tickets'); };
  const openAi = () => { navigate('/ai-chat'); };

  useEffect(() => { trackPageVisit('support'); }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/status');
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.support_email) setSupportEmail(data.support_email);
      } catch {
        // Ignore — email just won't render.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  let body: React.ReactNode;
  if (view === 'faqs') {
    body = (
      <FAQsView
        key={nav.key}
        initialFaqId={nav.faqId}
        initialCatId={nav.faqId ? undefined : nav.catId}
        onOpenGuide={id => openResources(undefined, id)}
        onSubmit={openSubmit}
      />
    );
  } else if (view === 'resources') {
    body = (
      <ResourcesView
        key={nav.key}
        initialCatId={nav.catId}
        initialGuideId={nav.guideId}
        onOpenFaq={id => openFaqs(id)}
        onOpenFaqs={catId => openFaqs(undefined, catId)}
        onSubmit={openSubmit}
      />
    );
  } else if (view === 'submit') {
    body = <SubmitView onDone={() => setView('main')} onOpenTickets={openTickets} />;
  } else if (view === 'tickets') {
    body = <MyTicketsView onSubmit={openSubmit} />;
  } else if (view === 'updates') {
    body = <UpdatesView />;
  } else {
    body = (
      <div className={SCROLL}>
        <div className={PAD + ' py-6'}>
          <SupportContent
            onOpenAi={openAi}
            onOpenFaqs={openFaqs}
            onOpenResources={openResources}
            onOpenSubmit={openSubmit}
            onOpenTickets={openTickets}
          />
          {supportEmail && (
            <p className="mt-6 text-sm text-muted-foreground flex flex-wrap items-center gap-2 break-words">
              <Mail className="w-4 h-4" />
              <span>Prefer email? Reach us directly at</span>
              <a href={`mailto:${supportEmail}`} className="text-primary font-medium hover:underline">{supportEmail}</a>
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="support-page h-full min-h-0 min-w-0 flex-1 flex flex-col overflow-hidden bg-background">
      <PageHeader view={view} onChange={setView} />
      {body}
    </div>
  );
};

export default Support;

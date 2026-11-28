import { useLanguage } from '@/context/LanguageContext';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  LifeBuoy, BookOpen, FileText, Send, X, ChevronRight, ChevronDown, Loader2, CheckCircle, History,
  ArrowLeft, ArrowRight, Clock, Lightbulb, Search, MessageCircleQuestion,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from '@/hooks/use-toast';
import {
  FAQS, ALL_GUIDES, SUPPORT_CATEGORIES, categoryById, findGuide, resolveCategoryId, searchSupport,
  type FaqItem, type Guide, type SupportCategoryId,
} from '@/data/supportContent';
import SupportContent, { CategoryIcon, RichText, SupportSearchField } from '@/components/SupportContent';
import SupportIllustration from '@/assets/support/SupportIllustrations';
import UpdateLogSection from '@/components/UpdateLogSection';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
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

const ViewHeader: React.FC<{ icon: React.ComponentType<{ className?: string }>; title: string; onClose: () => void; children?: React.ReactNode }> = ({ icon: Icon, title, onClose, children }) => (
  <header className="px-4 sm:px-8 h-16 border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10 flex items-center justify-between gap-3">
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-primary/10 flex items-center justify-center">
        <Icon className="w-4 h-4 text-primary" />
      </div>
      <h1 className="text-lg font-bold text-foreground truncate">{title}</h1>
    </div>
    <div className="flex items-center gap-2 flex-shrink-0">
      {children}
      <button onClick={onClose} aria-label="Close" className="p-2 hover:bg-muted rounded-xl transition-colors">
        <X className="w-5 h-5 text-muted-foreground" />
      </button>
    </div>
  </header>
);

/** Horizontal, scrollable topic filter. */
const CategoryChips: React.FC<{ value: SupportCategoryId | 'all'; onChange: (v: SupportCategoryId | 'all') => void; count: (id: SupportCategoryId | 'all') => number }> = ({ value, onChange, count }) => (
  <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 [scrollbar-width:thin]" role="tablist" aria-label="Topics">
    {(['all', ...SUPPORT_CATEGORIES.map(c => c.id)] as Array<SupportCategoryId | 'all'>).map(id => {
      const n = count(id);
      if (id !== 'all' && n === 0) return null;
      const on = value === id;
      return (
        <button
          key={id}
          role="tab"
          aria-selected={on}
          onClick={() => onChange(id)}
          className={'flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ' +
            (on ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-foreground border-border hover:bg-muted')}
        >
          {id === 'all' ? 'All topics' : categoryById(id)?.label}
          <span className={'tabular-nums ' + (on ? 'opacity-80' : 'text-muted-foreground')}>{n}</span>
        </button>
      );
    })}
  </div>
);

const StillStuck: React.FC<{ onSubmit: () => void }> = ({ onSubmit }) => (
  <div className="mt-10 rounded-2xl border border-border bg-card p-5 flex flex-col sm:flex-row sm:items-center gap-4">
    <div className="w-12 h-12 rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center flex-shrink-0">
      <MessageCircleQuestion className="w-6 h-6" />
    </div>
    <div className="flex-1 min-w-0">
      <p className="text-sm font-bold text-foreground">Still stuck?</p>
      <p className="text-xs text-muted-foreground mt-0.5">Send us a request and a real person will get back to you. Screenshots help.</p>
    </div>
    <button onClick={onSubmit} className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity flex items-center justify-center gap-2">
      <Send className="w-4 h-4" /> Submit a request
    </button>
  </div>
);

const FAQsView: React.FC<{
  onClose: () => void;
  initialFaqId?: string;
  initialCatId?: SupportCategoryId;
  onOpenGuide: (guideId: string) => void;
  onSubmit: () => void;
}> = ({ onClose, initialFaqId, initialCatId, onOpenGuide, onSubmit }) => {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<SupportCategoryId | 'all'>(initialCatId || 'all');
  const [open, setOpen] = useState<Set<string>>(() => new Set(initialFaqId ? [initialFaqId] : []));
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initialFaqId) return;
    const t = window.setTimeout(() => {
      document.getElementById('faq-' + initialFaqId)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [initialFaqId]);

  const matches = useMemo(() => {
    if (!query.trim()) return null;
    return searchSupport(query, 200).filter(r => r.kind === 'faq').map(r => r.item as FaqItem);
  }, [query]);
  const pool = matches || FAQS;
  const visible = pool.filter(f => cat === 'all' || f.category === cat);
  const count = (id: SupportCategoryId | 'all') => (id === 'all' ? pool.length : pool.filter(f => f.category === id).length);
  const groups = SUPPORT_CATEGORIES
    .map(c => ({ cat: c, items: visible.filter(f => f.category === c.id) }))
    .filter(g => g.items.length > 0);

  const toggle = (id: string) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const allOpen = visible.length > 0 && visible.every(f => open.has(f.id));

  return (
    <div className="support-page h-full flex-1 flex flex-col overflow-hidden">
      <ViewHeader icon={BookOpen} title="Frequently asked questions" onClose={onClose} />
      <div ref={scrollRef} className="support-section-content flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6">
          <SupportSearchField value={query} onChange={setQuery} placeholder="Search FAQs" />
          <div className="mt-3"><CategoryChips value={cat} onChange={setCat} count={count} /></div>
          <div className="mt-4 flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground tabular-nums">{visible.length} {visible.length === 1 ? 'question' : 'questions'}{query.trim() ? ' matching “' + query.trim() + '”' : ''}</p>
            {visible.length > 0 && (
              <button onClick={() => setOpen(allOpen ? new Set() : new Set(visible.map(f => f.id)))} className="text-xs font-medium text-primary hover:underline">
                {allOpen ? 'Collapse all' : 'Expand all'}
              </button>
            )}
          </div>

          {groups.length === 0 ? (
            <div className="mt-8 text-center py-10 rounded-2xl border border-dashed border-border">
              <Search className="w-6 h-6 text-muted-foreground mx-auto mb-2" />
              <p className="text-sm font-medium text-foreground">No questions match that search</p>
              <p className="text-xs text-muted-foreground mt-1">Try fewer words, or pick another topic.</p>
            </div>
          ) : groups.map(g => (
            <section key={g.cat.id} className="mt-6">
              <div className="flex items-center gap-2.5 mb-2">
                <CategoryIcon id={g.cat.id} size="sm" />
                <h2 className="text-sm font-bold text-foreground">{g.cat.label}</h2>
              </div>
              <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
                {g.items.map(f => {
                  const isOpen = open.has(f.id);
                  const guide = f.guideId ? findGuide(f.guideId) : undefined;
                  return (
                    <div key={f.id} id={'faq-' + f.id} className={isOpen ? 'bg-muted/25' : ''}>
                      <button
                        onClick={() => { if (!isOpen) trackUsage('support', 'open-faq'); toggle(f.id); }}
                        aria-expanded={isOpen}
                        className="w-full text-left flex items-start justify-between gap-3 px-4 py-3.5 hover:bg-muted/40 transition-colors"
                      >
                        <span className="text-sm font-medium text-foreground leading-snug">{f.question}</span>
                        <ChevronDown className={'w-4 h-4 mt-0.5 text-muted-foreground flex-shrink-0 transition-transform duration-200 ' + (isOpen ? 'rotate-180' : '')} />
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-4 -mt-1 animate-fade-in">
                          <RichText text={f.answer} />
                          {guide && (
                            <button onClick={() => onOpenGuide(guide.id)} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
                              <FileText className="w-3.5 h-3.5" /> Read the guide: {guide.title}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          <StillStuck onSubmit={onSubmit} />
        </div>
      </div>
    </div>
  );
};

const GuideCard: React.FC<{ guide: Guide & { catId: SupportCategoryId }; onOpen: () => void; compact?: boolean }> = ({ guide, onOpen, compact }) => {
  const cat = categoryById(guide.catId);
  return (
    <button onClick={onOpen} className="group text-left flex flex-col rounded-xl border border-border bg-card overflow-hidden transition-colors hover:border-primary/30">
      <div className="border-b border-border/60 bg-muted/20">
        <SupportIllustration name={guide.illustration} />
      </div>
      <div className={'flex flex-col flex-1 ' + (compact ? 'p-3' : 'p-4')}>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span className="font-medium">{cat?.label}</span>
          <span aria-hidden>·</span>
          <span className="inline-flex items-center gap-1 tabular-nums"><Clock className="w-3 h-3" />{guide.minutes} min</span>
        </div>
        <h3 className="mt-1.5 text-sm font-bold text-foreground leading-snug group-hover:text-primary transition-colors">{guide.title}</h3>
        {!compact && <p className="mt-1 text-xs text-muted-foreground leading-relaxed line-clamp-2">{guide.summary}</p>}
      </div>
    </button>
  );
};

const GuideArticle: React.FC<{
  guide: Guide & { catId: SupportCategoryId };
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
  const related = (guide.related || []).map(id => findGuide(id)).filter(Boolean) as Array<Guide & { catId: SupportCategoryId }>;
  const faqs = FAQS.filter(f => f.guideId === guide.id);

  return (
    <article className="max-w-3xl mx-auto px-4 sm:px-6 py-6">
      <nav className="flex items-center gap-1.5 text-xs text-muted-foreground mb-5 flex-wrap" aria-label="Breadcrumb">
        <button onClick={onBack} className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary">
          <ArrowLeft className="w-3.5 h-3.5" /> All guides
        </button>
        <ChevronRight className="w-3 h-3" />
        <button onClick={() => onOpenCategory(guide.catId)} className="hover:text-foreground hover:underline">{cat?.label}</button>
      </nav>

      <div className="flex items-center gap-2 mb-2">
        <CategoryIcon id={guide.catId} size="sm" />
        <span className="text-xs text-muted-foreground inline-flex items-center gap-1 tabular-nums"><Clock className="w-3 h-3" /> {guide.minutes} min read</span>
      </div>
      <h2 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight leading-tight">{guide.title}</h2>
      <p className="mt-2 text-[15px] text-muted-foreground leading-relaxed">{guide.summary}</p>

      <figure className="mt-6 rounded-2xl border border-border bg-card p-3 sm:p-4">
        <SupportIllustration name={guide.illustration} />
      </figure>

      <p className="mt-6 text-[15px] text-foreground/90 leading-relaxed">{guide.intro}</p>

      {guide.steps && guide.steps.length > 0 && (
        <section className="mt-7">
          <h3 className="text-base font-bold text-foreground mb-3">Step by step</h3>
          <ol className="relative space-y-0">
            {guide.steps.map((st, i) => (
              <li key={i} className="relative flex gap-4 pb-5 last:pb-0">
                {i < guide.steps!.length - 1 && <span className="absolute left-[15px] top-8 bottom-0 w-px bg-border" aria-hidden />}
                <span className="relative z-[1] w-8 h-8 rounded-full bg-primary text-primary-foreground text-sm font-bold flex items-center justify-center flex-shrink-0 tabular-nums">{i + 1}</span>
                <div className="min-w-0 pt-1">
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
          <h3 className="text-base font-bold text-foreground mb-2">{sec.heading}</h3>
          <RichText text={sec.body} />
        </section>
      ))}

      {guide.tips && guide.tips.length > 0 && (
        <aside className="mt-7 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 flex gap-3">
          <Lightbulb className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-foreground">{guide.tips.length > 1 ? 'Tips' : 'Tip'}</p>
            {guide.tips.map((t, i) => <p key={i} className="text-sm text-muted-foreground leading-relaxed">{t}</p>)}
          </div>
        </aside>
      )}

      {faqs.length > 0 && (
        <section className="mt-8">
          <h3 className="text-sm font-bold text-foreground mb-2">Related questions</h3>
          <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
            {faqs.map(f => (
              <button key={f.id} onClick={() => onOpenFaq(f.id)} className="w-full text-left flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40 transition-colors">
                <span className="text-sm text-foreground">{f.question}</span>
                <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              </button>
            ))}
          </div>
        </section>
      )}

      {(prev || next) && (
        <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {prev ? (
            <button onClick={() => onOpenGuide(prev.id)} className="text-left rounded-xl border border-border bg-card p-4 hover:border-primary/30 transition-colors">
              <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1"><ArrowLeft className="w-3 h-3" /> Previous</span>
              <span className="block mt-1 text-sm font-semibold text-foreground">{prev.title}</span>
            </button>
          ) : <span className="hidden sm:block" />}
          {next && (
            <button onClick={() => onOpenGuide(next.id)} className="text-right rounded-xl border border-border bg-card p-4 hover:border-primary/30 transition-colors">
              <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1 justify-end w-full">Next <ArrowRight className="w-3 h-3" /></span>
              <span className="block mt-1 text-sm font-semibold text-foreground">{next.title}</span>
            </button>
          )}
        </div>
      )}

      {related.length > 0 && (
        <section className="mt-10">
          <h3 className="text-sm font-bold text-foreground mb-3">Keep reading</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {related.slice(0, 3).map(g => <GuideCard key={g.id} guide={g} compact onOpen={() => onOpenGuide(g.id)} />)}
          </div>
        </section>
      )}

      <StillStuck onSubmit={onSubmit} />
    </article>
  );
};

const ResourcesView: React.FC<{
  onClose: () => void;
  initialCatId?: SupportCategoryId;
  initialGuideId?: string;
  onOpenFaq: (faqId: string) => void;
  onOpenFaqs: (catId?: SupportCategoryId) => void;
  onSubmit: () => void;
}> = ({ onClose, initialCatId, initialGuideId, onOpenFaq, onOpenFaqs, onSubmit }) => {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<SupportCategoryId | 'all'>(initialCatId || 'all');
  const [guideId, setGuideId] = useState<string | null>(initialGuideId && findGuide(initialGuideId) ? initialGuideId : null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [guideId]);

  const openGuide = (id: string) => { trackUsage('support', 'open-guide'); setGuideId(id); };
  const current = guideId ? findGuide(guideId) : undefined;

  const matches = useMemo(() => {
    if (!query.trim()) return null;
    return searchSupport(query, 200).filter(r => r.kind === 'guide').map(r => r.item as Guide & { catId: SupportCategoryId });
  }, [query]);
  const pool = matches || ALL_GUIDES;
  const visible = pool.filter(g => cat === 'all' || g.catId === cat);
  const count = (id: SupportCategoryId | 'all') => (id === 'all' ? pool.length : pool.filter(g => g.catId === id).length);
  const catInfo = cat !== 'all' ? categoryById(cat) : undefined;
  const catFaqs = cat !== 'all' && !query.trim() ? FAQS.filter(f => f.category === cat) : [];

  return (
    <div className="support-page h-full flex-1 flex flex-col overflow-hidden">
      <ViewHeader icon={FileText} title={current ? 'Guide' : 'Guides & resources'} onClose={onClose} />
      <div ref={scrollRef} className="support-section-content flex-1 overflow-y-auto">
        {current ? (
          <GuideArticle
            guide={current}
            onBack={() => setGuideId(null)}
            onOpenGuide={openGuide}
            onOpenFaq={onOpenFaq}
            onOpenCategory={id => { setCat(id); setQuery(''); setGuideId(null); }}
            onSubmit={onSubmit}
          />
        ) : (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
            <div className="max-w-2xl">
              <SupportSearchField value={query} onChange={setQuery} placeholder="Search guides" />
            </div>
            <div className="mt-3"><CategoryChips value={cat} onChange={setCat} count={count} /></div>

            {catInfo && !query.trim() && (
              <div className="mt-5 rounded-2xl border border-border bg-card p-4 sm:p-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_220px] items-center">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <CategoryIcon id={catInfo.id} />
                    <h2 className="text-lg font-bold text-foreground">{catInfo.label}</h2>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">{catInfo.description}</p>
                  <button onClick={() => onOpenFaqs(catInfo.id)} className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
                    See all {catFaqs.length} FAQs on this topic <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="hidden sm:block"><SupportIllustration name={catInfo.illustration} /></div>
              </div>
            )}

            <p className="mt-5 text-xs text-muted-foreground tabular-nums">{visible.length} {visible.length === 1 ? 'guide' : 'guides'}{query.trim() ? ' matching “' + query.trim() + '”' : ''}</p>
            {visible.length === 0 ? (
              <div className="mt-4 text-center py-10 rounded-2xl border border-dashed border-border">
                <Search className="w-6 h-6 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm font-medium text-foreground">No guides match that search</p>
                <button onClick={() => onOpenFaqs()} className="text-xs text-primary font-medium hover:underline mt-1">Try the FAQs instead</button>
              </div>
            ) : (
              <div className="mt-3 grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,250px),1fr))]">
                {visible.map(g => <GuideCard key={g.id} guide={g} onOpen={() => openGuide(g.id)} />)}
              </div>
            )}

            {catFaqs.length > 0 && (
              <section className="mt-10 max-w-3xl">
                <h3 className="text-sm font-bold text-foreground mb-2">Common questions</h3>
                <div className="rounded-xl border border-border bg-card divide-y divide-border overflow-hidden">
                  {catFaqs.slice(0, 6).map(f => (
                    <button key={f.id} onClick={() => onOpenFaq(f.id)} className="w-full text-left flex items-center justify-between gap-3 px-4 py-3 hover:bg-muted/40 transition-colors">
                      <span className="text-sm text-foreground">{f.question}</span>
                      <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                    </button>
                  ))}
                </div>
              </section>
            )}
            <div className="max-w-3xl"><StillStuck onSubmit={onSubmit} /></div>
          </div>
        )}
      </div>
    </div>
  );
};

const UpdatesView: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  return (
    <div className="support-page h-full flex-1 flex flex-col overflow-hidden">
      <header className="px-8 h-16 border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-primary/10 flex items-center justify-center">
            <History className="w-4 h-4 text-primary" />
          </div>
          <h1 className="text-lg font-bold text-foreground truncate">Update Log</h1>
        </div>
        <button onClick={onClose} aria-label="Close" className="p-2 flex-shrink-0 hover:bg-muted rounded-xl transition-colors">
          <X className="w-5 h-5 text-muted-foreground" />
        </button>
      </header>
      <div className="support-section-content flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="w-full">
          <UpdateLogSection />
        </div>
      </div>
    </div>
  );
};

const MyTicketsView: React.FC<{ onClose: () => void }> = ({ onClose }) => {  const { user } = useAuth();
  const [tickets, setTickets] = useState<TicketData[]>([]);
  const [selected, setSelected] = useState<TicketData | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const fetchTickets = async () => {
    try {
      const res = await fetch('/api/support/tickets/my', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setTickets(Array.isArray(data) ? data : []);
      }
    } catch {} finally { setLoading(false); }
  };
  useEffect(() => { fetchTickets(); }, []);

  const fetchMessages = async (ticketId: number) => {
    try {
      const res = await fetch(`/api/support/tickets/${ticketId}/messages`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
        setSelected(data.ticket || tickets.find(t => t.id === ticketId) || null);
      }
    } catch {}
  };

  useEffect(() => {
    if (selected) fetchMessages(selected.id);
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

  return (
    <div className="support-page h-full flex-1 flex flex-col overflow-hidden">
      <header className="px-8 h-16 border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-primary/10 flex items-center justify-center">
            <LifeBuoy className="w-4 h-4 text-primary" />
          </div>
          <h1 className="text-lg font-bold text-foreground truncate">My Tickets</h1>
        </div>
        <button onClick={onClose} aria-label="Close" className="p-2 flex-shrink-0 hover:bg-muted rounded-xl transition-colors">
          <X className="w-5 h-5 text-muted-foreground" />
        </button>
      </header>
      <div className="support-section-content flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="w-full space-y-3 stagger-in">
          {loading ? (
            <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
          ) : tickets.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-12">No tickets yet. Submit a request to get started.</p>
          ) : tickets.map(t => (
            <button key={t.id} onClick={() => { trackUsage('support', 'open-ticket'); setSelected(t); }} className="w-full text-left p-4 bg-card border border-border rounded-xl hover:border-primary/30 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-muted-foreground">#{t.id}</span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase ${t.status === 'open' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' : 'bg-muted text-muted-foreground'}`}>{t.status}</span>
              </div>
              <p className="text-sm font-semibold mt-1 truncate">{t.subject}</p>
              <p className="text-xs text-muted-foreground capitalize">{t.type}</p>
            </button>
          ))}
        </div>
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

const SubmitView: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [type, setType] = useState('support');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [openTypes, setOpenTypes] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(true);

  const hasOpenType = openTypes.includes(type);

  const fetchCheck = async () => {
    try {
      const res = await fetch('/api/support/check', { credentials: 'include' });
      const d = await res.json();
      setOpenTypes(d.openTypes || (d.hasOpenTicket ? ['unknown'] : []));
      if (Array.isArray(d.openTickets)) setOpenTypes(d.openTickets.map((t: any) => t.type));
    } catch {} finally { setLoading(false); }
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

  return (
    <div className="support-page h-full flex-1 flex flex-col overflow-hidden">
      <header className="px-8 h-16 border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-primary/10 flex items-center justify-center">
            <Send className="w-4 h-4 text-primary" />
          </div>
          <h1 className="text-lg font-bold text-foreground truncate">Submit a request</h1>
        </div>
        <button onClick={onClose} aria-label="Close" className="p-2 flex-shrink-0 hover:bg-muted rounded-xl transition-colors">
          <X className="w-5 h-5 text-muted-foreground" />
        </button>
      </header>
      <div className="support-section-content flex-1 overflow-y-auto p-8">
        <div className="max-w-lg mx-auto">
          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : submitted ? (
            <div className="text-center py-12">
              <div className="w-16 h-16 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
                <CheckCircle className="w-8 h-8 text-green-600 dark:text-green-400" />
              </div>
              <h2 className="text-lg font-bold text-foreground mb-2">Request submitted</h2>
              <p className="text-sm text-muted-foreground">{TYPE_TOASTS[type]}</p>
              <button
                onClick={onClose}
                className="mt-6 px-6 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-bold hover:opacity-90 transition-all"
              >
                Back to Support
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">Type</label>
                <Select value={type} onValueChange={setType}>
                  <SelectTrigger className="w-full bg-background border border-input rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all h-9">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="suggestion">Suggestion</SelectItem>
                    <SelectItem value="bug">Bug</SelectItem>
                    <SelectItem value="report">Report</SelectItem>
                    <SelectItem value="support">Support</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">Subject</label>
                <input
                  type="text"
                  value={subject}
                  onChange={e => setSubject(e.target.value)}
                  placeholder="Briefly summarise your request"
                  required
                  className="w-full bg-background border border-input rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-foreground mb-2">Message</label>
                <textarea
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                  placeholder="Describe your request in detail…"
                  required
                  rows={6}
                  className="w-full bg-background border border-input rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all resize-none"
                />
              </div>
              {hasOpenType && (
                <p className="text-sm text-destructive bg-destructive/10 rounded-xl px-4 py-3">
                  You already have an open {type} ticket. You can still create tickets of other types while this one is open.
                </p>
              )}
              {openTypes.length > 0 && !hasOpenType && (
                <p className="text-xs text-muted-foreground bg-muted/50 rounded-xl px-4 py-2">
                  You have open {openTypes.join(', ')} ticket(s). You can still submit a {type} ticket.
                </p>
              )}
              <button
                type="submit"
                disabled={submitting || hasOpenType}
                className="w-full py-3 bg-primary text-primary-foreground rounded-xl text-sm font-bold hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {submitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Submitting…</> : 'Submit'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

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
    const v: View = urlView === 'faqs' || urlView === 'resources' || urlView === 'submit' || urlView === 'updates' ? urlView : 'main';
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
  const openTickets = () => { navigate('/settings?tab=tickets'); };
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

  if (view === 'faqs') {
    return (
      <FAQsView
        key={nav.key}
        onClose={() => setView('main')}
        initialFaqId={nav.faqId}
        initialCatId={nav.faqId ? undefined : nav.catId}
        onOpenGuide={id => openResources(undefined, id)}
        onSubmit={openSubmit}
      />
    );
  }
  if (view === 'resources') {
    return (
      <ResourcesView
        key={nav.key}
        onClose={() => setView('main')}
        initialCatId={nav.catId}
        initialGuideId={nav.guideId}
        onOpenFaq={id => openFaqs(id)}
        onOpenFaqs={catId => openFaqs(undefined, catId)}
        onSubmit={openSubmit}
      />
    );
  }
  if (view === 'submit') return <SubmitView onClose={() => setView('main')} />;
  if (view === 'tickets') return <MyTicketsView onClose={() => setView('main')} />;
  if (view === 'updates') return <UpdatesView onClose={() => setView('main')} />;

  return (
    <div className="support-page min-h-0 min-w-0 flex-1 overflow-y-auto bg-background/50">
      <header className="px-4 sm:px-8 h-16 border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-30 flex items-center">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-primary/10 flex items-center justify-center">
            <LifeBuoy className="w-5 h-5 text-primary" />
          </div>
          <h1 className="text-base font-bold text-foreground">Support</h1>
        </div>
      </header>
      <div className="p-4 sm:p-6 w-full max-w-6xl mx-auto">
        {supportEmail && (
          <div className="mb-4 text-sm text-muted-foreground flex flex-wrap items-center gap-2 break-words">
            <span>Prefer email? Reach us directly at</span>
            <a href={`mailto:${supportEmail}`} className="text-primary font-medium hover:underline">
              {supportEmail}
            </a>
          </div>
        )}
        <SupportContent
          onOpenAi={openAi}
          onOpenFaqs={openFaqs}
          onOpenResources={openResources}
          onOpenSubmit={openSubmit}
          onOpenTickets={openTickets}
        />
        <div className="mt-8">
          <UpdateLogSection />
        </div>
      </div>
    </div>
  );
};

export default Support;

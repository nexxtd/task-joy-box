import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot, BookOpen, FileText, Send, Sparkles, ChevronRight, ArrowRight, Search, X,
  Rocket, CheckSquare, StickyNote, FolderKanban, CalendarDays, Timer, PawPrint, Gift,
  CreditCard, Plug, ShieldCheck, Building2, HelpCircle,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  WHATS_NEW, QUICK_LINKS, SUPPORT_CATEGORIES, FAQS, ALL_GUIDES, searchSupport,
  resolveCategoryId, categoryById, type SupportIcon, type SupportSearchResult,
} from '@/data/supportContent';
import SupportIllustration from '@/assets/support/SupportIllustrations';

import DiscordCommunitySection from '@/components/shared/DiscordCommunitySection';

// ─────────────────────────────────────────────────────────────────────────────
// Shared pieces used by the Support page views too
// ─────────────────────────────────────────────────────────────────────────────

export const SUPPORT_ICONS: Record<SupportIcon, React.ComponentType<{ className?: string }>> = {
  rocket: Rocket, check: CheckSquare, note: StickyNote, folder: FolderKanban, calendar: CalendarDays,
  timer: Timer, paw: PawPrint, gift: Gift, card: CreditCard, plug: Plug, shield: ShieldCheck, building: Building2,
};

export const CategoryIcon: React.FC<{ id: string; className?: string; size?: 'sm' | 'md' }> = ({ id, className = '', size = 'md' }) => {
  const cat = categoryById(id);
  const Icon = cat ? SUPPORT_ICONS[cat.icon] : HelpCircle;
  const box = size === 'sm' ? 'w-7 h-7 rounded-lg' : 'w-10 h-10 rounded-xl';
  const ic = size === 'sm' ? 'w-3.5 h-3.5' : 'w-5 h-5';
  return (
    <span className={box + ' flex items-center justify-center flex-shrink-0 ' + (cat?.tone || 'bg-muted text-muted-foreground') + ' ' + className}>
      <Icon className={ic} />
    </span>
  );
};

/** Renders support copy: blank lines split paragraphs, "• " lines become bullets, "1." lines a numbered list. */
export const RichText: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => (
  <div className={'space-y-3 text-sm leading-relaxed text-muted-foreground ' + className}>
    {text.split(/\n{2,}/).map((block, i) => {
      const lines = block.split('\n').filter(Boolean);
      const bullets = lines.filter(l => l.startsWith('• '));
      const numbered = lines.filter(l => /^\d+\.\s/.test(l));
      if (bullets.length >= 1 && bullets.length >= lines.length - 1) {
        const lead = lines[0].startsWith('• ') ? null : lines[0];
        return (
          <div key={i}>
            {lead && <p className="mb-1.5">{lead}</p>}
            <ul className="space-y-1.5">
              {bullets.map((l, j) => (
                <li key={j} className="flex gap-2.5">
                  <span className="mt-[0.55rem] w-1.5 h-1.5 rounded-full bg-primary/50 flex-shrink-0" />
                  <span>{l.slice(2)}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      }
      if (numbered.length >= 2 && numbered.length >= lines.length - 1) {
        const lead = /^\d+\.\s/.test(lines[0]) ? null : lines[0];
        return (
          <div key={i}>
            {lead && <p className="mb-1.5">{lead}</p>}
            <ol className="space-y-1.5">
              {numbered.map((l, j) => (
                <li key={j} className="flex gap-2.5">
                  <span className="mt-px w-5 h-5 rounded-full bg-muted text-foreground text-[11px] font-bold flex items-center justify-center flex-shrink-0">{j + 1}</span>
                  <span>{l.replace(/^\d+\.\s/, '')}</span>
                </li>
              ))}
            </ol>
          </div>
        );
      }
      return <p key={i} className="whitespace-pre-line">{block}</p>;
    })}
  </div>
);

/** Text field with a search icon and a clear button. */
export const SupportSearchField: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  large?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  inputRef?: React.Ref<HTMLInputElement>;
}> = ({ value, onChange, placeholder = 'Search help articles and FAQs', autoFocus, large, onKeyDown, inputRef }) => (
  <div className="relative w-full">
    <Search className={'absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none ' + (large ? 'w-5 h-5' : 'w-4 h-4')} />
    <input
      ref={inputRef}
      type="search"
      value={value}
      autoFocus={autoFocus}
      onChange={e => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      aria-label={placeholder}
      className={'w-full bg-background border border-input rounded-xl text-foreground placeholder:text-muted-foreground/80 focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/60 transition-shadow [&::-webkit-search-cancel-button]:hidden ' +
        (large ? 'pl-11 pr-11 py-3.5 text-[15px] shadow-sm' : 'pl-10 pr-9 py-2.5 text-sm')}
    />
    {value && (
      <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted">
        <X className="w-4 h-4" />
      </button>
    )}
  </div>
);

/** One search hit row. */
export const SearchResultRow: React.FC<{ r: SupportSearchResult; onClick: () => void; active?: boolean }> = ({ r, onClick, active }) => {
  const cat = categoryById(r.kind === 'faq' ? r.item.category : r.item.catId);
  const title = r.kind === 'faq' ? r.item.question : r.item.title;
  const sub = r.kind === 'faq' ? r.item.answer.replace(/\s+/g, ' ') : r.item.summary;
  return (
    <button
      type="button"
      onClick={onClick}
      className={'w-full text-left flex items-start gap-3 px-3 py-2.5 rounded-lg transition-colors ' + (active ? 'bg-muted' : 'hover:bg-muted/70')}
    >
      <span className={'mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ' + (r.kind === 'faq' ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400' : 'bg-green-500/10 text-green-600 dark:text-green-400')}>
        {r.kind === 'faq' ? <HelpCircle className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground leading-snug">{title}</span>
        <span className="block text-xs text-muted-foreground truncate mt-0.5">{(r.kind === 'faq' ? 'FAQ' : 'Guide') + (cat ? ' · ' + cat.label : '')} · {sub}</span>
      </span>
    </button>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Support home content (also embedded in Settings)
// ─────────────────────────────────────────────────────────────────────────────

interface SupportContentProps {
  onOpenAi?: () => void;
  onOpenFaqs?: (faqId?: string, catId?: string) => void;
  onOpenResources?: (catId?: string, guideId?: string) => void;
  onOpenSubmit?: () => void;
  onOpenTickets?: () => void;
  showWhatsNew?: boolean;
}

interface CardDef {
  id: 'ai' | 'faqs' | 'resources' | 'submit';
  icon: React.ComponentType<{ className?: string; strokeWidth?: number | string }>;
  iconBg: string;
  iconColor: string;
  title: string;
  description: string;
  buttonLabel: string;
}

const CARDS: CardDef[] = [
  { id: 'ai', icon: Bot, iconBg: 'bg-blue-500/10', iconColor: 'text-blue-600 dark:text-blue-400', title: 'Ask the AI assistant', description: 'Instant answers about your tasks, plans and how features work.', buttonLabel: 'Open AI Chat' },
  { id: 'faqs', icon: BookOpen, iconBg: 'bg-purple-500/10', iconColor: 'text-purple-600 dark:text-purple-400', title: 'FAQs', description: FAQS.length + ' answers across ' + SUPPORT_CATEGORIES.length + ' topics.', buttonLabel: 'Browse FAQs' },
  { id: 'resources', icon: FileText, iconBg: 'bg-green-500/10', iconColor: 'text-green-600 dark:text-green-400', title: 'Guides', description: ALL_GUIDES.length + ' illustrated step-by-step articles.', buttonLabel: 'Read guides' },
  { id: 'submit', icon: Send, iconBg: 'bg-orange-500/10', iconColor: 'text-orange-600 dark:text-orange-400', title: 'Contact us', description: 'Send a suggestion, bug report or support request.', buttonLabel: 'Submit a request' },
];

const POPULAR = FAQS.filter(f => f.popular).slice(0, 5);

const SupportContent: React.FC<SupportContentProps> = ({ onOpenAi, onOpenFaqs, onOpenResources, onOpenSubmit, onOpenTickets, showWhatsNew = true }) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const results = useMemo(() => searchSupport(query, 8), [query]);
  useEffect(() => { setActive(0); }, [query]);

  const openAi = () => { if (onOpenAi) { onOpenAi(); } else { navigate('/ai-chat'); } };
  const openFaqs = (faqId?: string, catId?: string) => {
    if (onOpenFaqs) { onOpenFaqs(faqId, catId); return; }
    const p = new URLSearchParams({ view: 'faqs' });
    if (faqId) p.set('faq', faqId);
    if (catId) p.set('cat', catId);
    navigate('/support?' + p.toString());
  };
  const openResources = (catId?: string, guideId?: string) => {
    if (onOpenResources) { onOpenResources(catId, guideId); return; }
    const p = new URLSearchParams({ view: 'resources' });
    const cat = resolveCategoryId(catId);
    if (cat) p.set('cat', cat);
    if (guideId) p.set('guide', guideId);
    navigate('/support?' + p.toString());
  };
  const openSubmit = () => { if (onOpenSubmit) { onOpenSubmit(); } else { navigate('/support?view=submit'); } };

  const openResult = (r: SupportSearchResult) => {
    if (r.kind === 'faq') openFaqs(r.item.id);
    else openResources(r.item.catId, r.item.id);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => (a + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => (a - 1 + results.length) % results.length); }
    else if (e.key === 'Enter') { e.preventDefault(); openResult(results[active]); }
    else if (e.key === 'Escape') setQuery('');
  };

  const guideCount = (id: string) => ALL_GUIDES.filter(g => g.catId === id).length;
  const faqCount = (id: string) => FAQS.filter(f => f.category === id).length;

  return (
    <>
      {/* Hero with search */}
      <section className="relative rounded-2xl border border-border bg-card p-5 sm:p-7 mb-6">
        <div className="flex flex-wrap gap-6 items-center">
          <div className="min-w-0 flex-[1_1_420px]">
            <p className="text-xs font-semibold text-primary mb-1.5">Help centre</p>
            <h2 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight">How can we help?</h2>
            <p className="text-sm text-muted-foreground mt-1.5 mb-4 max-w-xl">Search {FAQS.length} answers and {ALL_GUIDES.length} guides, or pick a topic below.</p>
            <div ref={boxRef} className="relative max-w-2xl">
              <SupportSearchField value={query} onChange={setQuery} large onKeyDown={onKeyDown} placeholder="Try “streak freeze”, “refund” or “Trello”" />
              {query.trim() && (
                <div className="absolute left-0 right-0 top-full mt-2 z-20 rounded-xl border border-border bg-popover shadow-xl p-1.5 max-h-[22rem] overflow-y-auto">
                  {results.length === 0 ? (
                    <div className="px-3 py-4 text-sm text-muted-foreground">
                      No matches for “{query.trim()}”.{' '}
                      <button onClick={openSubmit} className="font-medium text-primary hover:underline">Ask our team</button>
                    </div>
                  ) : results.map((r, i) => (
                    <SearchResultRow key={r.kind + r.item.id} r={r} active={i === active} onClick={() => openResult(r)} />
                  ))}
                </div>
              )}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Popular:</span>
              {POPULAR.map(f => (
                <button key={f.id} onClick={() => openFaqs(f.id)} className="text-xs px-2.5 py-1 rounded-full border border-border bg-background hover:bg-muted text-foreground transition-colors">
                  {f.question}
                </button>
              ))}
            </div>
          </div>
          <div className="support-hero-art hidden md:block flex-[0_1_260px] min-w-[200px]">
            <SupportIllustration name="support" />
          </div>
        </div>
      </section>

      {/* Ways to get help */}
      <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,190px),1fr))]">
        {CARDS.map(card => (
          <button
            key={card.id}
            onClick={() => {
              if (card.id === 'ai') { openAi(); return; }
              if (card.id === 'faqs') { openFaqs(); return; }
              if (card.id === 'resources') { openResources(); return; }
              openSubmit();
            }}
            className="group text-left flex flex-col rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/30 hover:bg-muted/40"
          >
            <span className={'w-10 h-10 rounded-xl ' + card.iconBg + ' ' + card.iconColor + ' flex items-center justify-center mb-3'}>
              <card.icon className="w-5 h-5" strokeWidth={2} />
            </span>
            <span className="text-sm font-bold text-foreground">{card.title}</span>
            <span className="text-xs text-muted-foreground mt-1 mb-3 flex-1 leading-relaxed">{card.description}</span>
            <span className="text-xs font-semibold text-primary inline-flex items-center gap-1">
              {card.buttonLabel}
              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>
        ))}
      </div>
      {onOpenTickets && (
        <div className="mt-4 flex justify-center">
          <button onClick={onOpenTickets} className="text-sm font-semibold text-primary hover:underline flex items-center gap-1.5">
            View my tickets <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Browse by topic */}
      <section className="mt-8">
        <div className="flex items-end justify-between gap-3 mb-3">
          <div>
            <h2 className="text-base font-bold text-foreground">Browse by topic</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Guides and answers grouped by feature.</p>
          </div>
          <button onClick={() => openResources()} className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 flex-shrink-0">
            All guides <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))]">
          {SUPPORT_CATEGORIES.map(cat => (
            <button
              key={cat.id}
              onClick={() => openResources(cat.id)}
              className="group text-left flex items-center gap-3 rounded-xl border border-border bg-card p-3 pr-4 transition-colors hover:border-primary/30 hover:bg-muted/40"
            >
              <div className="support-topic-art w-24 sm:w-28 flex-shrink-0 rounded-lg overflow-hidden">
                <SupportIllustration name={cat.illustration} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <CategoryIcon id={cat.id} size="sm" />
                  <span className="text-sm font-bold text-foreground truncate">{cat.label}</span>
                </div>
                <p className="text-xs text-muted-foreground mt-1.5 leading-snug line-clamp-2">{cat.description}</p>
                <p className="text-[11px] text-muted-foreground/80 mt-1.5 tabular-nums">{guideCount(cat.id)} guides · {faqCount(cat.id)} FAQs</p>
              </div>
              <ChevronRight className="w-4 h-4 text-muted-foreground/50 flex-shrink-0 transition-transform group-hover:translate-x-0.5" />
            </button>
          ))}
        </div>
      </section>

      <div className="mt-8">
        <DiscordCommunitySection />
      </div>

      <div className="mt-8 grid gap-8 grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))]">
        <section>
          <div className="flex items-center gap-2 mb-3">
            <BookOpen className="w-4 h-4 text-primary" />
            <h2 className="text-base font-bold text-foreground">Quick help</h2>
          </div>
          <div className="grid grid-cols-1 gap-2">
            {QUICK_LINKS.map(link => (
              <button
                key={link.kind + (link.faqId || link.guideId || '')}
                onClick={() => {
                  if (link.kind === 'faq') openFaqs(link.faqId);
                  else openResources(link.catId, link.guideId);
                }}
                className="group flex items-center gap-3 rounded-xl border border-border/70 bg-card/60 p-3 text-left transition-colors hover:border-primary/30 hover:bg-muted/50"
              >
                <span className={'w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ' + (
                  link.kind === 'faq'
                    ? 'bg-purple-500/10 text-purple-600 dark:text-purple-400'
                    : 'bg-green-500/10 text-green-600 dark:text-green-400'
                )}>
                  {link.kind === 'faq' ? <HelpCircle className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                </span>
                <span className="flex-1 min-w-0 text-sm font-medium text-foreground leading-snug">{link.label}</span>
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/50 flex-shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>
            ))}
          </div>
        </section>

        {showWhatsNew && (
          <section>
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <h2 className="text-base font-bold text-foreground">What's new</h2>
            </div>
            <div className="space-y-2">
              {WHATS_NEW.map(item => (
                <div key={item.title} className="flex items-start gap-3 rounded-xl border border-border/70 bg-card/60 p-3.5">
                  <span className="mt-0.5 flex-shrink-0 rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                    {item.date}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">{item.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
};

export default SupportContent;

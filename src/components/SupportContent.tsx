import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot, BookOpen, FileText, Send, ChevronRight, ArrowRight, Search, X,
  Rocket, CheckSquare, StickyNote, FolderKanban, CalendarDays, Timer, PawPrint, Gift,
  CreditCard, Plug, ShieldCheck, Building2, HelpCircle,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  WHATS_NEW, QUICK_LINKS, SUPPORT_CATEGORIES, FAQS, ALL_GUIDES, searchSupport,
  resolveCategoryId, categoryById, guideImage, type SupportIcon, type SupportSearchResult,
} from '@/data/supportContent';
import { useFaqsVersion } from '@/lib/supportFaqs';
import type { IllustrationKey } from '@/assets/support/SupportIllustrations';
import SupportIllustration from '@/assets/support/SupportIllustrations';

import DiscordCommunitySection from '@/components/shared/DiscordCommunitySection';

// ─────────────────────────────────────────────────────────────────────────────
// Shared pieces used by the Support page views too
// ─────────────────────────────────────────────────────────────────────────────

export const SUPPORT_ICONS: Record<SupportIcon, React.ComponentType<{ className?: string }>> = {
  rocket: Rocket, check: CheckSquare, note: StickyNote, folder: FolderKanban, calendar: CalendarDays,
  timer: Timer, paw: PawPrint, gift: Gift, card: CreditCard, plug: Plug, shield: ShieldCheck, building: Building2,
};

/** Planner index-tab colour per topic. The only place topic colour appears: a small mark, never a fill. */
const ICON_TONES: Record<SupportIcon, string> = {
  rocket: 'bg-indigo-500', check: 'bg-emerald-500', note: 'bg-amber-500', folder: 'bg-sky-500',
  calendar: 'bg-rose-500', timer: 'bg-violet-500', paw: 'bg-orange-500', gift: 'bg-pink-500',
  card: 'bg-lime-600', plug: 'bg-cyan-500', shield: 'bg-slate-500', building: 'bg-blue-600',
};
export const categoryTone = (id: string): string => {
  const cat = categoryById(id);
  return cat ? ICON_TONES[cat.icon] : 'bg-slate-400';
};

export const CategoryIcon: React.FC<{ id: string; className?: string; size?: 'sm' | 'md' | 'lg' }> = ({ id, className = '', size = 'md' }) => {
  const cat = categoryById(id);
  const Icon = cat ? SUPPORT_ICONS[cat.icon] : HelpCircle;
  const box = size === 'sm' ? 'w-7 h-7 rounded-lg' : size === 'lg' ? 'w-11 h-11 rounded-xl' : 'w-9 h-9 rounded-xl';
  const ic = size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';
  return (
    <span className={box + ' relative overflow-hidden flex items-center justify-center flex-shrink-0 text-white shadow-sm ' + categoryTone(id) + ' ' + className}>
      <span className="absolute inset-0 bg-gradient-to-br from-white/25 to-transparent" aria-hidden />
      <Icon className={ic + ' relative'} />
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
                  <span className="mt-[0.55rem] w-1.5 h-1.5 rounded-full bg-muted-foreground/50 flex-shrink-0" />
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
      className={'w-full bg-background border border-input rounded-lg text-foreground placeholder:text-muted-foreground/80 focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/60 [&::-webkit-search-cancel-button]:hidden ' +
        (large ? 'pl-11 pr-11 h-11 text-sm' : 'pl-10 pr-9 h-10 text-sm')}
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
      <span className="mt-0.5 w-7 h-7 rounded-lg bg-muted text-muted-foreground flex items-center justify-center flex-shrink-0">
        {r.kind === 'faq' ? <HelpCircle className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground leading-snug">{title}</span>
        <span className="block text-xs text-muted-foreground truncate mt-0.5">{(r.kind === 'faq' ? 'FAQ' : 'Guide') + (cat ? ' · ' + cat.label : '')} · {sub}</span>
      </span>
    </button>
  );
};

/** Standard support section: bordered card, title and a one-line purpose. */
export const SupportSection: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}> = ({ title, description, action, className = '', children }) => (
  <section className={'card-accent rounded-2xl border border-border/60 bg-card p-5 md:p-6 ' + className}>
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {description && <p className="text-sm text-muted-foreground mt-1">{description}</p>}
      </div>
      {action && <div className="flex-shrink-0">{action}</div>}
    </div>
    {children}
  </section>
);

/**
 * Picture for a guide or topic. Shows the real app screenshot from public/support/
 * when one is registered in SUPPORT_SCREENSHOTS (or set as guide.image), otherwise
 * the lightweight drawn illustration. Fixed aspect ratio so nothing jumps while it loads.
 */
export const SupportMedia: React.FC<{ illustration: IllustrationKey; image?: string; alt: string; className?: string; eager?: boolean }> = ({ illustration, image, alt, className = '', eager }) => {
  const src = guideImage({ illustration, image });
  const [failed, setFailed] = useState(false);
  return (
    <div className={'relative aspect-[16/10] w-full overflow-hidden bg-muted/40 ' + className}>
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover object-left-top"
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          <SupportIllustration name={illustration} className="w-full" />
        </div>
      )}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Support home content (also embedded in Settings > Tickets)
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
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  buttonLabel: string;
  /** Tailwind gradient stops for the icon, glow and button. */
  gradient: string;
}

const CARDS: CardDef[] = [
  { id: 'ai', icon: Bot, title: 'Ask the AI assistant', description: 'Instant answers about your tasks, plans and how every feature works. Available any time.', buttonLabel: 'Open AI Chat', gradient: 'from-violet-500 to-fuchsia-500' },
  { id: 'faqs', icon: BookOpen, title: 'Browse the FAQs', description: 'Short answers across ' + SUPPORT_CATEGORIES.length + ' topics, from streaks to billing.', buttonLabel: 'Browse FAQs', gradient: 'from-sky-500 to-indigo-500' },
  { id: 'resources', icon: FileText, title: 'Read the guides', description: ALL_GUIDES.length + ' step-by-step walkthroughs with screenshots for each part of the app.', buttonLabel: 'Read guides', gradient: 'from-emerald-500 to-teal-500' },
  { id: 'submit', icon: Send, title: 'Contact our team', description: 'Send a suggestion, bug report or support request. A real person reads every one.', buttonLabel: 'Submit a request', gradient: 'from-orange-500 to-rose-500' },
];

const GUIDE_COUNT: Record<string, number> = {};
for (const g of ALL_GUIDES) GUIDE_COUNT[g.catId] = (GUIDE_COUNT[g.catId] || 0) + 1;

const SupportContent: React.FC<SupportContentProps> = ({ onOpenAi, onOpenFaqs, onOpenResources, onOpenSubmit, onOpenTickets, showWhatsNew = true }) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // The FAQ list can be edited by admins, so counts are derived on render.
  const faqVersion = useFaqsVersion();
  const { POPULAR, FAQ_COUNT } = useMemo(() => {
    const count: Record<string, number> = {};
    for (const f of FAQS) count[f.category] = (count[f.category] || 0) + 1;
    return { POPULAR: FAQS.filter(f => f.popular).slice(0, 5), FAQ_COUNT: count };
  }, [faqVersion]);
  const results = useMemo(() => searchSupport(query, 8), [query, faqVersion]);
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

  const cards = CARDS;
  const runCard = (id: CardDef['id']) => {
    if (id === 'ai') openAi();
    else if (id === 'faqs') openFaqs();
    else if (id === 'resources') openResources();
    else openSubmit();
  };

  return (
    <div className="space-y-8">
      {/* Ways to get help: four big quadrants, one per route. */}
      <section aria-label="Ways to get help">
        <div className="flex items-end justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground">Ways to get help</h2>
            <p className="text-sm text-muted-foreground mt-0.5">Pick the route that fits: self-serve answers, the AI assistant, or our team.</p>
          </div>
          {onOpenTickets && (
            <button onClick={onOpenTickets} className="flex-shrink-0 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              View tickets <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="grid gap-4 grid-cols-1 md:grid-cols-2">
          {cards.map(card => (
            <button
              key={card.id}
              onClick={() => runCard(card.id)}
              className="hover-glow group relative overflow-hidden text-left flex flex-col rounded-2xl border border-border/60 bg-card p-6 min-h-[13rem]"
            >
              <span className={'pointer-events-none absolute -right-10 -top-10 w-44 h-44 rounded-full bg-gradient-to-br opacity-20 blur-2xl transition-opacity group-hover:opacity-35 ' + card.gradient} aria-hidden />
              <span className={'relative w-12 h-12 rounded-2xl bg-gradient-to-br text-white shadow-lg shadow-black/10 flex items-center justify-center mb-4 transition-transform group-hover:scale-105 ' + card.gradient}>
                <card.icon className="w-6 h-6" />
              </span>
              <span className="relative text-lg font-semibold text-foreground">{card.title}</span>
              <span className="relative text-sm text-muted-foreground mt-1.5 mb-5 flex-1 leading-relaxed">{card.description}</span>
              <span className={'relative self-start inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r px-4 py-2 text-sm font-semibold text-white shadow-md shadow-black/10 ' + card.gradient}>
                {card.buttonLabel}
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Search: straight to an answer. */}
      <SupportSection className="relative z-10" title="Find an answer" description={'Search ' + FAQS.length + ' answers and ' + ALL_GUIDES.length + ' guides. Results appear as you type.'}>
        <div className="relative max-w-3xl">
          <SupportSearchField value={query} onChange={setQuery} large onKeyDown={onKeyDown} placeholder="Try “streak freeze”, “refund” or “Trello”" />
          {query.trim() && (
            <div className="absolute left-0 right-0 top-full mt-2 z-20 rounded-xl border border-border bg-popover shadow-md p-1.5 max-h-[22rem] overflow-y-auto overscroll-contain">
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
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Popular</span>
          {POPULAR.map(f => (
            <button key={f.id} onClick={() => openFaqs(f.id)} className="text-xs h-7 px-2.5 rounded-full border border-primary/20 bg-primary/5 text-foreground hover:bg-primary/10 hover:border-primary/40 transition-colors">
              {f.question}
            </button>
          ))}
        </div>
      </SupportSection>

      {/* Browse by topic */}
      <SupportSection
        title="Browse by topic"
        description="Guides and answers grouped by feature, so you can read around a subject"
        action={(
          <button onClick={() => openResources()} className="text-xs font-medium text-primary hover:underline inline-flex items-center gap-1">
            All guides <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      >
        <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))]">
          {SUPPORT_CATEGORIES.map(cat => (
            <button
              key={cat.id}
              onClick={() => openResources(cat.id)}
              className="hover-glow group text-left flex items-start gap-3 rounded-xl border border-border/60 bg-background/60 p-4"
            >
              <CategoryIcon id={cat.id} />
              <div className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground truncate">{cat.label}</span>
                <p className="text-xs text-muted-foreground mt-0.5 leading-snug line-clamp-2">{cat.description}</p>
                <p className="text-[11px] text-muted-foreground mt-2 tabular-nums">{GUIDE_COUNT[cat.id] || 0} guides · {FAQ_COUNT[cat.id] || 0} FAQs</p>
              </div>
              <ChevronRight className="w-4 h-4 mt-0.5 text-muted-foreground/60 flex-shrink-0" />
            </button>
          ))}
        </div>
      </SupportSection>

      <div className="grid gap-6 grid-cols-[repeat(auto-fit,minmax(min(100%,380px),1fr))]">
        <SupportSection title="Quick help" description="The questions people ask most, one click away">
          <div className="rounded-lg border border-border/60 divide-y divide-border/60 overflow-hidden">
            {QUICK_LINKS.map(link => (
              <button
                key={link.kind + (link.faqId || link.guideId || '')}
                onClick={() => {
                  if (link.kind === 'faq') openFaqs(link.faqId);
                  else openResources(link.catId, link.guideId);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-muted/50"
              >
                {link.kind === 'faq' ? <HelpCircle className="w-4 h-4 text-muted-foreground flex-shrink-0" /> : <FileText className="w-4 h-4 text-muted-foreground flex-shrink-0" />}
                <span className="flex-1 min-w-0 text-sm text-foreground leading-snug">{link.label}</span>
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/60 flex-shrink-0" />
              </button>
            ))}
          </div>
        </SupportSection>

        {showWhatsNew && (
          <SupportSection title="What's new" description="Recent changes, so you know what moved and why">
            <div className="rounded-lg border border-border/60 divide-y divide-border/60 overflow-hidden">
              {WHATS_NEW.map(item => (
                <div key={item.title} className="flex items-start gap-3 px-3.5 py-3">
                  <span className="mt-0.5 w-14 flex-shrink-0 text-[11px] font-medium text-muted-foreground tabular-nums">{item.date}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-foreground">{item.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </SupportSection>
        )}
      </div>

      <DiscordCommunitySection />
    </div>
  );
};

export default SupportContent;

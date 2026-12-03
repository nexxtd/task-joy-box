import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot, BookOpen, FileText, Send, ChevronRight, ArrowRight, Search, X, MessageSquare,
  Rocket, CheckSquare, StickyNote, FolderKanban, CalendarDays, Timer, PawPrint, Gift,
  CreditCard, Plug, ShieldCheck, Building2, HelpCircle, Flame, Sparkles,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  WHATS_NEW, QUICK_LINKS, SUPPORT_CATEGORIES, FAQS, ALL_GUIDES, searchSupport,
  resolveCategoryId, categoryById, guideImage, type SupportIcon, type SupportSearchResult,
} from '@/data/supportContent';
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

/** One gradient per topic icon, so each topic has its own colour across the Support page. */
const ICON_GRADIENTS: Record<SupportIcon, string> = {
  rocket: 'from-indigo-500 to-violet-500', check: 'from-emerald-500 to-teal-500', note: 'from-amber-400 to-orange-500',
  folder: 'from-sky-500 to-blue-600', calendar: 'from-rose-500 to-pink-500', timer: 'from-violet-500 to-fuchsia-500',
  paw: 'from-orange-400 to-rose-500', gift: 'from-pink-500 to-fuchsia-500', card: 'from-emerald-500 to-lime-500',
  plug: 'from-cyan-500 to-sky-500', shield: 'from-slate-500 to-slate-700', building: 'from-blue-500 to-indigo-600',
};
export const categoryGradient = (id: string): string => {
  const cat = categoryById(id);
  return cat ? ICON_GRADIENTS[cat.icon] : 'from-indigo-500 to-violet-500';
};

export const CategoryIcon: React.FC<{ id: string; className?: string; size?: 'sm' | 'md' | 'lg' }> = ({ id, className = '', size = 'md' }) => {
  const cat = categoryById(id);
  const Icon = cat ? SUPPORT_ICONS[cat.icon] : HelpCircle;
  const box = size === 'sm' ? 'w-7 h-7 rounded-lg' : size === 'lg' ? 'w-11 h-11 rounded-xl' : 'w-9 h-9 rounded-xl';
  const ic = size === 'sm' ? 'w-3.5 h-3.5' : size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';
  return (
    <span className={box + ' flex items-center justify-center flex-shrink-0 bg-gradient-to-br text-white shadow-sm shadow-black/10 ring-1 ring-white/20 ' + categoryGradient(id) + ' ' + className}>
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
      className={'w-full text-left flex items-start gap-3 px-3 py-2.5 rounded-lg transition-colors ' + (active ? 'bg-primary/[0.08]' : 'hover:bg-muted/70')}
    >
      <span className={'mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ' + (r.kind === 'faq' ? 'bg-primary/10 text-primary' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400')}>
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
  <section className={'rounded-2xl border border-border/60 bg-card p-5 md:p-6 ' + className}>
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="min-w-0 flex gap-3">
        <span className="mt-0.5 w-1 self-stretch rounded-full bg-grad-hero flex-shrink-0" aria-hidden />
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground">{title}</h2>
          {description && <p className="text-sm text-muted-foreground mt-0.5">{description}</p>}
        </div>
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
  id: 'ai' | 'faqs' | 'resources' | 'submit' | 'tickets';
  gradient?: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  buttonLabel: string;
}

const CARDS: CardDef[] = [
  { id: 'ai', gradient: 'from-violet-500 to-fuchsia-500', icon: Bot, title: 'Ask the AI assistant', description: 'Instant answers about your tasks, plans and how features work.', buttonLabel: 'Open AI Chat' },
  { id: 'faqs', gradient: 'from-sky-500 to-indigo-500', icon: BookOpen, title: 'FAQs', description: FAQS.length + ' short answers across ' + SUPPORT_CATEGORIES.length + ' topics.', buttonLabel: 'Browse FAQs' },
  { id: 'resources', gradient: 'from-emerald-500 to-teal-500', icon: FileText, title: 'Guides', description: ALL_GUIDES.length + ' step-by-step walkthroughs with screenshots.', buttonLabel: 'Read guides' },
  { id: 'submit', gradient: 'from-orange-400 to-rose-500', icon: Send, title: 'Contact us', description: 'Send a suggestion, bug report or support request to a real person.', buttonLabel: 'Submit a request' },
];
const TICKETS_CARD: CardDef = { id: 'tickets', gradient: 'from-amber-400 to-orange-500', icon: MessageSquare, title: 'Tickets', description: 'Follow up on requests you have sent and read our replies.', buttonLabel: 'Open tickets' };

const POPULAR = FAQS.filter(f => f.popular).slice(0, 5);
const GUIDE_COUNT: Record<string, number> = {};
const FAQ_COUNT: Record<string, number> = {};
for (const g of ALL_GUIDES) GUIDE_COUNT[g.catId] = (GUIDE_COUNT[g.catId] || 0) + 1;
for (const f of FAQS) FAQ_COUNT[f.category] = (FAQ_COUNT[f.category] || 0) + 1;

const SupportContent: React.FC<SupportContentProps> = ({ onOpenAi, onOpenFaqs, onOpenResources, onOpenSubmit, onOpenTickets, showWhatsNew = true }) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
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

  const cards = onOpenTickets ? [...CARDS, TICKETS_CARD] : CARDS;
  const runCard = (id: CardDef['id']) => {
    if (id === 'ai') openAi();
    else if (id === 'faqs') openFaqs();
    else if (id === 'resources') openResources();
    else if (id === 'tickets') onOpenTickets?.();
    else openSubmit();
  };

  return (
    <div className="space-y-6">
      {/* Search: the fastest route to an answer, so it comes first. */}
      <SupportSection className="ring-gradient relative z-10" title="Find an answer" description={'Search ' + FAQS.length + ' answers and ' + ALL_GUIDES.length + ' guides. Results appear as you type.'}>
        <div className="relative max-w-3xl">
          <SupportSearchField value={query} onChange={setQuery} large onKeyDown={onKeyDown} placeholder="Try “streak freeze”, “refund” or “Trello”" />
          {query.trim() && (
            <div className="absolute left-0 right-0 top-full mt-2 z-20 rounded-xl border border-border bg-popover shadow-lift p-1.5 max-h-[22rem] overflow-y-auto overscroll-contain">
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
          <span className="text-xs text-muted-foreground inline-flex items-center gap-1"><Flame className="w-3.5 h-3.5 text-orange-500" /> Popular:</span>
          {POPULAR.map(f => (
            <button key={f.id} onClick={() => openFaqs(f.id)} className="text-xs px-3 py-1 rounded-full border border-primary/15 bg-primary/[0.06] text-primary hover:bg-primary/[0.12] hover:border-primary/30 transition-colors">
              {f.question}
            </button>
          ))}
        </div>
      </SupportSection>

      {/* Ways to get help */}
      <SupportSection title="Ways to get help" description="Pick the route that fits: self-serve answers, the AI assistant, or our team.">
        <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))]">
          {cards.map(card => (
            <button
              key={card.id}
              onClick={() => runCard(card.id)}
              className="hover-glow group relative overflow-hidden text-left flex flex-col rounded-xl border border-border/60 bg-gradient-to-br from-card to-muted/50 p-4"
            >
              <span className={'pointer-events-none absolute -right-6 -top-6 w-24 h-24 rounded-full bg-gradient-to-br opacity-[0.12] blur-md ' + card.gradient} aria-hidden />
              <span className={'relative w-10 h-10 rounded-xl bg-gradient-to-br text-white shadow-md shadow-black/10 flex items-center justify-center mb-3 ' + card.gradient}>
                <card.icon className="w-[18px] h-[18px]" />
              </span>
              <span className="text-sm font-semibold text-foreground">{card.title}</span>
              <span className="text-xs text-muted-foreground mt-1 mb-3 flex-1 leading-relaxed">{card.description}</span>
              <span className="text-xs font-semibold text-primary inline-flex items-center gap-1">
                {card.buttonLabel}
                <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </button>
          ))}
        </div>
      </SupportSection>

      {/* Browse by topic */}
      <SupportSection
        title="Browse by topic"
        description="Guides and answers grouped by feature, so you can read around a subject."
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
              className="hover-glow group text-left flex items-start gap-3 rounded-xl border border-border/60 bg-card/80 p-3.5"
            >
              <CategoryIcon id={cat.id} size="lg" />
              <div className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground truncate">{cat.label}</span>
                <p className="text-xs text-muted-foreground mt-0.5 leading-snug line-clamp-2">{cat.description}</p>
                <p className="mt-2 flex gap-1.5 text-[11px] tabular-nums">
                  <span className="px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground">{GUIDE_COUNT[cat.id] || 0} guides</span>
                  <span className="px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground">{FAQ_COUNT[cat.id] || 0} FAQs</span>
                </p>
              </div>
              <ChevronRight className="w-4 h-4 mt-0.5 text-muted-foreground/60 flex-shrink-0" />
            </button>
          ))}
        </div>
      </SupportSection>

      <div className="grid gap-6 grid-cols-[repeat(auto-fit,minmax(min(100%,380px),1fr))]">
        <SupportSection title="Quick help" description="The questions people ask most, one click away.">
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
                {link.kind === 'faq'
                  ? <span className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0"><HelpCircle className="w-3.5 h-3.5" /></span>
                  : <span className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center flex-shrink-0"><FileText className="w-3.5 h-3.5" /></span>}
                <span className="flex-1 min-w-0 text-sm text-foreground leading-snug">{link.label}</span>
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/60 flex-shrink-0" />
              </button>
            ))}
          </div>
        </SupportSection>

        {showWhatsNew && (
          <SupportSection title="What's new" description="Recent changes, so you know what moved and why.">
            <div className="rounded-lg border border-border/60 divide-y divide-border/60 overflow-hidden">
              {WHATS_NEW.map(item => (
                <div key={item.title} className="flex items-start gap-3 px-3.5 py-3">
                  <span className="mt-0.5 flex-shrink-0 inline-flex items-center gap-1 rounded-full bg-grad-accent px-2 py-0.5 text-[10px] font-semibold text-white tabular-nums"><Sparkles className="w-2.5 h-2.5" />{item.date}</span>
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

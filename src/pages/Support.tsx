import { useLanguage } from '@/context/LanguageContext';
import React, { useState, useEffect } from 'react';
import {
  LifeBuoy, BookOpen, FileText, Send, X, ChevronRight,
  ChevronDown, ChevronUp, Loader2, CheckCircle, History
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from '@/hooks/use-toast';
import { FAQS, RESOURCES } from '@/data/supportContent';
import SupportContent from '@/components/SupportContent';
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

const FAQsView: React.FC<{ onClose: () => void; initialFaqId?: string }> = ({ onClose, initialFaqId }) => {
  const [selected, setSelected] = useState(() =>
    initialFaqId && FAQS.some(f => f.id === initialFaqId) ? initialFaqId : FAQS[0].id
  );
  const current = FAQS.find(f => f.id === selected)!;
  return (
    <div className="support-page h-full flex-1 flex flex-col overflow-hidden">
      <header className="px-8 h-16 border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-primary/10 flex items-center justify-center">
            <BookOpen className="w-4 h-4 text-primary" />
          </div>
          <h1 className="text-lg font-bold text-foreground truncate">FAQs</h1>
        </div>
        <button onClick={onClose} aria-label="Close" className="p-2 flex-shrink-0 hover:bg-muted rounded-xl transition-colors">
          <X className="w-5 h-5 text-muted-foreground" />
        </button>
      </header>
      <div className="support-section-layout flex flex-1 overflow-hidden">
        <div className="support-section-navigation w-72 border-r border-border overflow-y-auto overscroll-contain flex-shrink-0">
          {FAQS.map(faq => (
            <button
              key={faq.id}
              onClick={() => setSelected(faq.id)}
              className={`w-full text-left px-5 py-3.5 text-sm border-b border-border/50 transition-colors flex items-center justify-between gap-2 ${
                selected === faq.id
                  ? 'bg-primary/10 text-primary font-medium'
                  : 'text-foreground hover:bg-muted'
              }`}
            >
              <span className="leading-snug">{faq.question}</span>
              {selected === faq.id && <ChevronRight className="w-3.5 h-3.5 flex-shrink-0" />}
            </button>
          ))}
        </div>
        <div className="support-section-content flex-1 overflow-y-auto p-8">
          <h2 className="text-xl font-bold text-foreground mb-4">{current.question}</h2>
          <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">{current.answer}</p>
        </div>
      </div>
    </div>
  );
};

const ResourcesView: React.FC<{ onClose: () => void; initialCatId?: string; initialGuideId?: string }> = ({ onClose, initialCatId, initialGuideId }) => {
  const [expandedCats, setExpandedCats] = useState<Set<string>>(() => new Set([initialCatId || 'getting-started']));
  const [selectedGuide, setSelectedGuide] = useState<{ catId: string; guideId: string } | null>(() => {
    const cat = RESOURCES.find(c => c.id === initialCatId);
    if (cat) {
      const guideOk = initialGuideId && cat.guides.some(g => g.id === initialGuideId);
      return { catId: cat.id, guideId: guideOk ? initialGuideId as string : cat.guides[0]?.id || '' };
    }
    return { catId: 'getting-started', guideId: 'gs-welcome' };
  });

  const toggleCat = (id: string) => {
    setExpandedCats(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const currentGuide = selectedGuide
    ? RESOURCES.find(c => c.id === selectedGuide.catId)?.guides.find(g => g.id === selectedGuide.guideId)
    : null;

  return (
    <div className="support-page h-full flex-1 flex flex-col overflow-hidden">
      <header className="px-8 h-16 border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-primary/10 flex items-center justify-center">
            <FileText className="w-4 h-4 text-primary" />
          </div>
          <h1 className="text-lg font-bold text-foreground truncate">Resources</h1>
        </div>
        <button onClick={onClose} aria-label="Close" className="p-2 flex-shrink-0 hover:bg-muted rounded-xl transition-colors">
          <X className="w-5 h-5 text-muted-foreground" />
        </button>
      </header>
      <div className="support-section-layout flex flex-1 overflow-hidden">
        <div className="support-section-navigation w-72 border-r border-border overflow-y-auto overscroll-contain flex-shrink-0">
          {RESOURCES.map(cat => (
            <div key={cat.id}>
              <button
                onClick={() => toggleCat(cat.id)}
                className="w-full text-left px-5 py-3 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                {cat.label}
                {expandedCats.has(cat.id) ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {expandedCats.has(cat.id) && cat.guides.map(guide => (
                <button
                  key={guide.id}
                  onClick={() => setSelectedGuide({ catId: cat.id, guideId: guide.id })}
                  className={`w-full text-left px-6 py-2.5 text-sm border-b border-border/30 transition-colors flex items-center gap-2 ${
                    selectedGuide?.guideId === guide.id
                      ? 'bg-primary/10 text-primary font-medium'
                      : 'text-foreground hover:bg-muted'
                  }`}
                >
                  <ChevronRight className="w-3 h-3 flex-shrink-0 opacity-50" />
                  {guide.title}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="support-section-content flex-1 overflow-y-auto p-8">
          {currentGuide ? (
            <>
              <h2 className="text-xl font-bold text-foreground mb-4">{currentGuide.title}</h2>
              <div className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                {currentGuide.content}
              </div>
            </>
          ) : (
            <p className="text-muted-foreground text-sm">Select a guide from the left to read it here.</p>
          )}
        </div>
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

  const [view, setView] = useState<View>(() =>
    urlView === 'faqs' || urlView === 'resources' || urlView === 'submit' || urlView === 'updates' ? urlView : 'main'
  );
  const [initialFaqId, setInitialFaqId] = useState<string | undefined>(() =>
    urlView === 'faqs' && urlFaq && FAQS.some(f => f.id === urlFaq) ? urlFaq : undefined
  );
  const [initialCatId, setInitialCatId] = useState<string | undefined>(() =>
    urlView === 'resources' && urlCat && RESOURCES.some(c => c.id === urlCat) ? urlCat : undefined
  );
  const [initialGuideId, setInitialGuideId] = useState<string | undefined>(() => {
    if (urlView !== 'resources' || !urlGuide) return undefined;
    const cat = RESOURCES.find(c => c.id === urlCat);
    return cat && cat.guides.some(g => g.id === urlGuide) ? urlGuide : undefined;
  });

  const openFaqs = (faqId?: string) => { setInitialFaqId(faqId); setView('faqs'); };
  const openResources = (catId?: string, guideId?: string) => { setInitialCatId(catId); setInitialGuideId(guideId); setView('resources'); };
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

  if (view === 'faqs') return <FAQsView onClose={() => setView('main')} initialFaqId={initialFaqId} />;
  if (view === 'resources') return <ResourcesView onClose={() => setView('main')} initialCatId={initialCatId} initialGuideId={initialGuideId} />;
  if (view === 'submit') return <SubmitView onClose={() => setView('main')} />;
  if (view === 'tickets') return <MyTicketsView onClose={() => setView('main')} />;
  if (view === 'updates') return <UpdatesView onClose={() => setView('main')} />;

  return (
    <div className="support-page min-h-0 min-w-0 flex-1 overflow-y-auto bg-background/50">
      <header className="px-8 h-16 border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-10 flex items-center">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 flex-shrink-0 rounded-xl bg-primary/10 flex items-center justify-center">
            <LifeBuoy className="w-5 h-5 text-primary" />
          </div>
          <h1 className="text-base font-bold text-foreground">Support</h1>
        </div>
      </header>
      <div className="p-4 sm:p-6 w-full">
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
        <UpdateLogSection />
      </div>
    </div>
  );
};

export default Support;

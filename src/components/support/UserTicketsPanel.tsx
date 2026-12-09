import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { MessageSquare, XCircle, Send, RefreshCw } from 'lucide-react';
import TicketConversation, { type TicketData, type TicketMessage } from '@/components/TicketConversation';
import { SectionHeader } from '@/components/settings/SectionState';
import { SettingsCard } from '@/components/settings/SettingsUI';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/context/AuthContext';
import { dateLocale } from '@/i18n/format';

/** Tickets from the last fetch, kept for the session so the list renders instantly. */
let ticketCache: TicketData[] | null = null;
/** Clear the cache after a new ticket is submitted so the next open refetches. */
export function invalidateTicketCache() { ticketCache = null; }

const TICKET_CATEGORIES = ['all', 'support', 'bug', 'suggestion', 'report'];
const ticketTypeColor = (type: string) =>
  type === 'suggestion' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' :
  type === 'bug' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' :
  type === 'report' ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300' :
  'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300';

/** One ticket row. Memoized so typing in search or the conversation poll doesn't re-render every row. */
const TicketRow = React.memo(function TicketRow({ ticket, resolved, onOpen }: { ticket: TicketData; resolved: boolean; onOpen: (t: TicketData) => void }) {
  return (
    <button
      onClick={() => onOpen(ticket)}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 64px' } as React.CSSProperties}
      className={`card-accent w-full flex items-center justify-between p-4 bg-card border border-border/60 rounded-xl hover:border-primary/30 hover:shadow-sm transition-all text-left ${resolved ? 'opacity-75' : ''}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-xs font-mono text-muted-foreground flex-shrink-0">#{ticket.id}</span>
        <span className={`text-xs font-medium capitalize px-2 py-0.5 rounded-full flex-shrink-0 ${ticketTypeColor(ticket.type)}`}>{ticket.type}</span>
        <span className="text-sm font-medium truncate">{ticket.subject}</span>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0 ml-3">
        {ticket.staffReplied && !resolved && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary">New reply</span>}
        <span className="text-xs text-muted-foreground">{ticket.createdAt ? new Date(ticket.createdAt).toLocaleDateString(dateLocale()) : ''}</span>
        {resolved
          ? <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground">Resolved</span>
          : <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300">Open</span>}
      </div>
    </button>
  );
});

/**
 * "Your tickets": status chips, search, type filter, the list and the
 * conversation panel. Used by Settings > Tickets and Support > Tickets so both
 * look and behave the same. Settings adds the "Need more help?" card.
 */
export const UserTicketsPanel: React.FC<{
  /** Show the "Need more help?" card that links to the Help center (Settings only). */
  onOpenHelp?: () => void;
  /** Show a "New request" button in the header (Support only). */
  onNewRequest?: () => void;
  /** Called whenever the list is (re)loaded, e.g. for a badge. */
  onLoaded?: (tickets: TicketData[]) => void;
}> = ({ onOpenHelp, onNewRequest, onLoaded }) => {
  const { user } = useAuth();
  const [tickets, setTickets] = useState<TicketData[]>(() => ticketCache || []);
  const [loaded, setLoaded] = useState(() => ticketCache !== null);
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [active, setActive] = useState<TicketData | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [sending, setSending] = useState(false);

  const fetchTickets = useCallback(async () => {
    try {
      const res = await fetch('/api/support/tickets/my', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        const list: TicketData[] = Array.isArray(data) ? data : [];
        ticketCache = list;
        setTickets(list);
        onLoaded?.(list);
      }
    } catch { /* offline: keep the cached list */ } finally {
      setLoaded(true);
    }
  }, [onLoaded]);
  useEffect(() => { void fetchTickets(); }, [fetchTickets]);

  const loadMessages = useCallback(async (id: number) => {
    try {
      const res = await fetch(`/api/support/tickets/${id}/messages`, { credentials: 'include' });
      if (!res.ok) return;
      const data = await res.json();
      setMessages(data.messages || []);
      if (data.ticket) {
        setActive(prev => (prev ? { ...prev, ...data.ticket } : null));
        setTickets(prev => prev.map(t => (t.id === data.ticket.id ? { ...t, ...data.ticket } : t)));
      }
    } catch { /* retry on next poll */ }
  }, []);

  // Poll the open conversation so staff replies show up without a refresh.
  useEffect(() => {
    if (!active) return;
    void loadMessages(active.id);
    const interval = setInterval(() => { void loadMessages(active.id); }, 3000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, loadMessages]);

  const send = async (text: string, file?: File | null) => {
    if (!active || (!text.trim() && !file)) return;
    setSending(true);
    try {
      const form = new FormData();
      if (text.trim()) form.append('message', text.trim());
      if (file) form.append('file', file);
      const res = await fetch(`/api/support/tickets/${active.id}/messages`, { method: 'POST', credentials: 'include', body: form });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.message) setMessages(prev => [...prev, { ...data.message, senderName: user?.name || 'You' }]);
        await loadMessages(active.id);
      }
    } catch { /* the composer keeps the text */ } finally {
      setSending(false);
    }
  };

  const deferredSearch = useDeferredValue(search);
  const counts = useMemo(() => ({
    open: tickets.filter(t => t.status !== 'closed').length,
    closed: tickets.filter(t => t.status === 'closed').length,
  }), [tickets]);
  const visible = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return tickets.filter(t => (tab === 'open' ? t.status !== 'closed' : t.status === 'closed')
      && (category === 'all' || t.type === category)
      && (!q || String(t.subject || '').toLowerCase().includes(q) || String(t.id).includes(q)));
  }, [tickets, tab, category, deferredSearch]);

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Tickets"
        description="Your conversations with support. Open one to read replies or answer."
        action={onNewRequest && (
          <button onClick={onNewRequest} className="bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-55 transition-colors inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium">
            <Send className="w-4 h-4" /> New request
          </button>
        )}
      />

      {/* Fixed-size chips: selection only changes colour, so nothing shifts. */}
      <div className="flex flex-wrap items-center gap-2">
        {(['open', 'resolved'] as const).map(id => (
          <button
            key={id}
            onClick={() => setTab(id)}
            aria-pressed={tab === id}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${tab === id ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-muted text-muted-foreground hover:text-foreground'}`}
          >
            {id === 'open' ? 'Open' : 'Resolved'}
            <span className="ml-1.5 tabular-nums">{loaded ? (id === 'open' ? counts.open : counts.closed) : '–'}</span>
          </button>
        ))}
        <button onClick={() => { void fetchTickets(); }} className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline">
          <RefreshCw className="w-3 h-3" /> Refresh
        </button>
      </div>

      <div className="flex gap-2">
        <div className="flex-1 flex items-center gap-2 bg-muted/40 border border-border rounded-lg px-3 py-2 focus-within:ring-2 focus-within:ring-primary/25">
          <MessageSquare className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search tickets"
            aria-label="Search tickets"
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          {search && (
            <button onClick={() => setSearch('')} aria-label="Clear search" title="Clear search" className="text-muted-foreground hover:text-foreground">
              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="bg-muted/40 border border-border rounded-lg px-3 py-2 text-xs text-foreground outline-none cursor-pointer capitalize h-9 w-40">
            <SelectValue placeholder="Filter" />
          </SelectTrigger>
          <SelectContent>
            {TICKET_CATEGORIES.map(c => (
              <SelectItem key={c} value={c} className="capitalize">{c === 'all' ? 'All categories' : c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {!loaded && tickets.length === 0 ? (
        <p className="rounded-xl border border-border/60 bg-card p-5 text-sm text-muted-foreground">Loading your tickets…</p>
      ) : tickets.length === 0 ? (
        <p className="rounded-xl border border-border/60 bg-card p-5 text-sm text-muted-foreground">You don't have any tickets yet.</p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">No {tab} tickets match your filters.</p>
      ) : (
        <div className="space-y-2">
          {visible.map(t => <TicketRow key={t.id} ticket={t} resolved={tab === 'resolved'} onOpen={setActive} />)}
        </div>
      )}

      {onOpenHelp && (
        <SettingsCard
          title="Need more help?"
          description="Browse guides and FAQs or open a new ticket in the Help center."
          action={
            <button onClick={onOpenHelp} className="bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-55 transition-colors px-3.5 py-2 rounded-lg text-sm font-medium">
              Open Help center
            </button>
          }
        />
      )}

      {active && (
        <TicketConversation
          ticket={active}
          messages={messages}
          viewAs="user"
          currentUserName={user?.name || 'You'}
          onClose={() => { setActive(null); setMessages([]); void fetchTickets(); }}
          onSendMessage={send}
          sending={sending}
        />
      )}
    </div>
  );
};

export default UserTicketsPanel;

// Tickets: every support request users have sent. Open one to reply, use a
// ready-made reply, read the staff guide, or look at the user's account.
import React, { lazy, Suspense, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { ArrowRight, BookOpen, ChevronDown, ChevronRight, Crown, Loader2, MessageSquare, RefreshCw, Search, Send, User } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAdminData } from './useAdminData';
import { fetchUserDetails } from './adminUserDetails';
import { AUTO_MSG_CATS, AUTO_MSG_TEMPLATES, GUIDE_CATS } from './adminSupportContent';
import { AdminBadge, AdminCard, AdminEmpty, AdminPageHeader, adminCls, type BadgeTone } from './AdminUI';

const TicketConversation = lazy(() => import('@/components/TicketConversation'));
const UserDetailView = lazy(() => import('@/components/UserDetailView'));

const TYPE_TONE: Record<string, BadgeTone> = { suggestion: 'info', bug: 'danger', report: 'warning', support: 'success' };
const STATUS_TONE: Record<string, BadgeTone> = { open: 'success', in_progress: 'info', resolved: 'primary', closed: 'neutral' };
const statusLabel = (s: string) => (s === 'in_progress' ? 'In progress' : s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const isPriorityTier = (t: any) => { const tier = String(t.userSubscriptionTier || 'free').toLowerCase(); return tier === 'premium' || tier === 'pro'; };

// Survives switching admin sections / reopening the page so the list paints instantly.
let ticketCache: any[] | null = null;

const PAGE = 100;
const setTicketParam = (id: number | null) => {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('ticket', String(id)); else url.searchParams.delete('ticket');
  window.history.replaceState(window.history.state, '', url);
};

/** One ticket in the list. Memoised so typing in the search box or polling the open conversation doesn't re-render every row. */
const TicketRow = memo(function TicketRow({ ticket, selected, onOpen }: { ticket: any; selected: boolean; onOpen: (t: any) => void }) {
  const priority = isPriorityTier(ticket);
  const tier = String(ticket.userSubscriptionTier || 'free').toLowerCase();
  return (
    <li className="border-b border-border/60 last:border-0">
      <button
        type="button"
        onClick={() => onOpen(ticket)}
        className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 ${selected ? 'bg-muted/40' : ''}`}
      >
        <span className={`h-2 w-2 flex-shrink-0 rounded-full ${ticket.unreadCount > 0 ? 'bg-destructive' : 'bg-transparent'}`} aria-label={ticket.unreadCount > 0 ? 'Unread' : undefined} />
        <span className="w-12 flex-shrink-0 text-xs tabular-nums text-muted-foreground">#{ticket.id}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{ticket.subject}</p>
          <p className="truncate text-xs text-muted-foreground">{ticket.userName} · {ticket.userEmail}</p>
        </div>
        <div className="hidden flex-shrink-0 items-center gap-1.5 md:flex">
          <AdminBadge tone={TYPE_TONE[ticket.type] || 'neutral'}>{statusLabel(ticket.type)}</AdminBadge>
          {priority && <AdminBadge tone="warning"><Crown className="h-3 w-3" /> Priority · {tier === 'pro' ? 'Pro' : 'Premium'}</AdminBadge>}
          {!ticket.staffReplied && ticket.status !== 'closed' && <AdminBadge tone="danger">Awaiting reply</AdminBadge>}
        </div>
        <AdminBadge tone={STATUS_TONE[ticket.status] || 'neutral'} className="flex-shrink-0">{statusLabel(ticket.status)}</AdminBadge>
        <span className="hidden w-24 flex-shrink-0 text-right text-xs text-muted-foreground sm:block">{ticket.createdAt ? format(new Date(ticket.createdAt), 'MMM d, HH:mm') : ''}</span>
      </button>
    </li>
  );
});

/**
 * openTicket: set by the admin shell from the URL (/admin?section=tickets&ticket=<id>).
 * `at` changes on every new link, so following the same link twice reopens it.
 */
const AdminTicketsSection: React.FC<{
  onUnreadChange?: (hasUnread: boolean) => void;
  visible?: boolean;
  openTicket?: { id: number; at: number } | null;
}> = ({ onUnreadChange, visible = true, openTicket = null }) => {
  const { users, settings, refresh: refreshAdminData } = useAdminData();
  const [tickets, setTickets] = useState<any[]>(ticketCache ?? []);
  const [loaded, setLoaded] = useState(ticketCache !== null);
  const [active, setActive] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [sending, setSending] = useState(false);
  const [userDetails, setUserDetails] = useState<any | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [tierFilter, setTierFilter] = useState('all');
  const [sort, setSort] = useState('newest');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [limit, setLimit] = useState(PAGE);
  const [jumpId, setJumpId] = useState('');
  const [panelTab, setPanelTab] = useState<'guide' | 'auto-messages' | 'user-profile'>('guide');
  const [guideOpen, setGuideOpen] = useState<Set<string>>(new Set(['handling-tickets']));
  const [selectedGuide, setSelectedGuide] = useState<{ catId: string; guideId: string } | null>({ catId: 'handling-tickets', guideId: 'ht-overview' });
  const [autoOpen, setAutoOpen] = useState<Set<string>>(new Set(['acknowledgement']));
  const [selectedAuto, setSelectedAuto] = useState<{ catId: string; msgId: string } | null>({ catId: 'acknowledgement', msgId: 'ack-welcome' });

  const fetchTickets = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/tickets', { credentials: 'include' });
      if (res.ok) { const data = await res.json(); ticketCache = Array.isArray(data) ? data : []; setTickets(ticketCache); }
    } catch { /* keep what we have */ } finally { setLoaded(true); }
  }, []);

  useEffect(() => { void fetchTickets(); }, [fetchTickets]);

  // Open a ticket by id: from a deep link (/admin?section=tickets&ticket=<id>)
  // or the "Open ticket #" box. Uses the list row if we have it, otherwise
  // loads the ticket straight from the server (works before the list arrives).
  const openById = useCallback(async (id: number) => {
    const row = ticketCache?.find(t => t.id === id);
    if (row) { setActive(row); return; }
    try {
      const res = await fetch(`/api/admin/tickets/${id}/messages`, { credentials: 'include' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!data?.ticket) throw new Error();
      setActive(data.ticket); setMessages(data.messages || []);
    } catch {
      toast({ title: `Ticket #${id} not found`, description: 'Check the number and try again.', variant: 'destructive' });
      setTicketParam(null);
    }
  }, []);
  const handledLink = useRef<number | null>(null);
  useEffect(() => {
    if (!openTicket || handledLink.current === openTicket.at) return;
    handledLink.current = openTicket.at;
    void openById(openTicket.id);
  }, [openTicket, openById]);

  // Keep the URL in step with the open ticket so it can be shared or refreshed.
  useEffect(() => { if (visible) setTicketParam(active?.id ?? null); }, [active?.id, visible]);
  useEffect(() => { onUnreadChange?.(tickets.some(t => t.unreadCount > 0)); }, [tickets, onUnreadChange]);

  // Poll the open conversation every 3s so new user replies appear without a refresh.
  // Paused while the Tickets section is hidden (another admin section is open).
  useEffect(() => {
    if (!active?.id || !visible) return;
    const id = active.id;
    const load = async () => {
      try {
        const res = await fetch(`/api/admin/tickets/${id}/messages`, { credentials: 'include' });
        if (!res.ok) return;
        const data = await res.json();
        setMessages(data.messages || []);
        setActive((prev: any) => (prev ? { ...prev, ...data.ticket } : null));
        setTickets(prev => { const next = prev.map(t => (t.id === data.ticket?.id ? { ...t, ...data.ticket, unreadCount: 0 } : t)); ticketCache = next; return next; });
      } catch { /* retry next tick */ }
    };
    void load();
    const interval = setInterval(load, 3000);
    return () => clearInterval(interval);
  }, [active?.id, visible]);

  const loadUser = useCallback(async (userId: number) => {
    setUserDetails(null);
    setUserDetails(await fetchUserDetails(userId, users));
  }, [users]);

  const sendMessage = async (text: string, file?: File | null) => {
    if (!active) return;
    setSending(true);
    try {
      const url = `/api/admin/tickets/${active.id}/messages`;
      if (file) {
        const form = new FormData();
        form.append('message', text || '');
        form.append('file', file);
        await fetch(url, { method: 'POST', credentials: 'include', body: form });
      } else {
        await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ message: text }) });
      }
      const res = await fetch(url, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
        setActive((prev: any) => (prev ? { ...prev, ...data.ticket } : null));
      }
    } catch {
      toast({ title: 'Message not sent', description: 'Check your connection and try again.', variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  const closeTicket = async () => {
    if (!active) return;
    await fetch(`/api/admin/tickets/${active.id}/close`, { method: 'PATCH', credentials: 'include' });
    setActive((prev: any) => (prev ? { ...prev, status: 'closed' } : null));
    void fetchTickets();
  };

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase().replace(/^#/, '');
    return tickets
    .filter(t => !q || String(t.id) === q || `${t.subject || ''} ${t.userName || ''} ${t.userEmail || ''}`.toLowerCase().includes(q))
    .filter(t => statusFilter === 'all' || t.status === statusFilter)
    .filter(t => typeFilter === 'all' || t.type === typeFilter)
    .filter(t => (tierFilter === 'priority' ? isPriorityTier(t) : tierFilter === 'free' ? !isPriorityTier(t) : true))
    .sort((a, b) => {
      if (sort === 'oldest') return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (sort === 'unread') return (b.unreadCount || 0) - (a.unreadCount || 0);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [tickets, deferredSearch, statusFilter, typeFilter, tierFilter, sort]);

  const openCount = tickets.filter(t => t.status !== 'closed' && t.status !== 'resolved').length;
  const toggle = (set: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) => set(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const leftPanel = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-shrink-0 items-center gap-1 border-b border-border p-2">
        {([
          { id: 'guide', label: 'Guide', icon: BookOpen },
          { id: 'auto-messages', label: 'Replies', icon: MessageSquare },
          { id: 'user-profile', label: 'User', icon: User },
        ] as const).map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setPanelTab(t.id); if (t.id === 'user-profile' && active?.userId) void loadUser(active.userId); }}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${panelTab === t.id ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <t.icon className="h-3.5 w-3.5" />{t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {panelTab === 'guide' && (
          <div className="flex h-full min-h-0">
            <div className="w-[38%] min-w-[150px] flex-shrink-0 space-y-1 overflow-y-auto border-r border-border p-2">
              {GUIDE_CATS.map(cat => (
                <div key={cat.id}>
                  <button type="button" onClick={() => toggle(setGuideOpen, cat.id)} className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-muted">
                    <span className="text-xs font-semibold">{cat.label}</span>
                    {guideOpen.has(cat.id) ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  </button>
                  {guideOpen.has(cat.id) && cat.guides.map(g => (
                    <button key={g.id} type="button" onClick={() => setSelectedGuide({ catId: cat.id, guideId: g.id })}
                      className={`w-full rounded-md px-2 py-1.5 pl-4 text-left text-xs transition-colors ${selectedGuide?.guideId === g.id && selectedGuide?.catId === cat.id ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
                      {g.title}
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="min-w-0 flex-1 space-y-2 overflow-y-auto p-3">
              {(() => {
                const guide = GUIDE_CATS.find(c => c.id === selectedGuide?.catId)?.guides.find(g => g.id === selectedGuide?.guideId);
                if (!guide) return <p className="text-xs text-muted-foreground">Pick a guide on the left.</p>;
                return (
                  <>
                    <h4 className="text-sm font-semibold">{guide.title}</h4>
                    {guide.sections.map((s, i) => (
                      <div key={i} className="rounded-lg bg-muted/40 p-3">
                        <div className="mb-1 flex items-center justify-between">
                          <p className="text-xs font-semibold">{s.heading}</p>
                          <button type="button" className="text-xs text-muted-foreground hover:text-primary"
                            onClick={() => navigator.clipboard.writeText(s.heading + '\n\n' + s.body).then(() => toast({ title: 'Copied to clipboard' }))}>
                            Copy
                          </button>
                        </div>
                        <p className="whitespace-pre-wrap text-xs">{s.body.replace(/14 days/g, `${settings.refund_days || '14'} days`)}</p>
                      </div>
                    ))}
                  </>
                );
              })()}
            </div>
          </div>
        )}

        {panelTab === 'auto-messages' && (
          <div className="flex h-full min-h-0">
            <div className="w-[38%] min-w-[150px] flex-shrink-0 space-y-1 overflow-y-auto border-r border-border p-2">
              {AUTO_MSG_CATS.map(cat => (
                <div key={cat.id}>
                  <button type="button" onClick={() => toggle(setAutoOpen, cat.id)} className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-muted">
                    <span className="text-xs font-semibold">{cat.label}</span>
                    {autoOpen.has(cat.id) ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  </button>
                  {autoOpen.has(cat.id) && cat.messages.map(m => (
                    <button key={m.id} type="button" onClick={() => setSelectedAuto({ catId: cat.id, msgId: m.id })}
                      className={`w-full rounded-md px-2 py-1.5 pl-4 text-left text-xs transition-colors ${selectedAuto?.msgId === m.id && selectedAuto?.catId === cat.id ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
                      {m.title}
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="min-w-0 flex-1 overflow-y-auto p-3">
              {(() => {
                const msg = AUTO_MSG_CATS.find(c => c.id === selectedAuto?.catId)?.messages.find(m => m.id === selectedAuto?.msgId);
                if (!msg) return <p className="text-xs text-muted-foreground">Pick a reply on the left.</p>;
                const preview = AUTO_MSG_TEMPLATES[msg.id]?.({ userName: active?.userName || 'there', ticketType: active?.type || 'support' }) || '';
                return (
                  <div className="space-y-3">
                    <div><p className="mb-0.5 text-xs font-semibold text-muted-foreground">When to send</p><p className="text-xs">{msg.when}</p></div>
                    <div><p className="mb-0.5 text-xs font-semibold text-muted-foreground">Purpose</p><p className="text-xs">{msg.purpose}</p></div>
                    <div><p className="mb-0.5 text-xs font-semibold text-muted-foreground">Message for this ticket</p><p className="whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-xs">{preview}</p></div>
                    <button type="button" onClick={() => sendMessage(preview)} disabled={sending || active?.status === 'closed'} className={`${adminCls.btnPrimary} w-full text-xs`}>
                      {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                      Send to {active?.userName || 'user'}
                    </button>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {panelTab === 'user-profile' && (
          <div className="h-full overflow-y-auto">
            {!active?.userId ? (
              <p className="p-4 text-xs text-muted-foreground">No user is attached to this ticket.</p>
            ) : !userDetails ? (
              <div className="flex h-full items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
            ) : (
              <Suspense fallback={<div className="p-4"><Loader2 className="mx-auto h-5 w-5 animate-spin text-primary" /></div>}>
                <UserDetailView details={userDetails} onUpdated={() => { if (active?.userId) void loadUser(active.userId); void refreshAdminData(); }} />
              </Suspense>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Tickets"
        description={`Support requests from users. ${openCount} still need an answer; Premium and Pro tickets are marked as priority.`}
        actions={(
          <>
            {/* Open a ticket by its number, e.g. one linked from a creator conversation. */}
            <form
              className="flex items-center gap-1.5"
              onSubmit={e => { e.preventDefault(); const n = Number(jumpId.replace(/^#/, '')); if (Number.isInteger(n) && n > 0) { void openById(n); setJumpId(''); } }}
            >
              <input
                value={jumpId}
                onChange={e => setJumpId(e.target.value)}
                inputMode="numeric"
                placeholder="Ticket #"
                aria-label="Open ticket by number"
                className={`${adminCls.input} h-9 w-28`}
              />
              <button type="submit" className={adminCls.btnSecondary} disabled={!jumpId.trim()}>Open <ArrowRight className="h-4 w-4" /></button>
            </form>
            <button type="button" onClick={() => void fetchTickets()} className={adminCls.btnSecondary}><RefreshCw className="h-4 w-4" /> Refresh</button>
          </>
        )}
      />

      <AdminCard padded={false}>
        <div className="flex flex-wrap items-center gap-2 border-b border-border/60 p-4">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={e => { setSearch(e.target.value); setLimit(PAGE); }}
              placeholder="Search subject, user, email or #id"
              aria-label="Search tickets"
              className={`${adminCls.input} h-9 pl-9`}
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-[140px] text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any status</SelectItem>
              <SelectItem value="open">Open</SelectItem>
              <SelectItem value="in_progress">In progress</SelectItem>
              <SelectItem value="resolved">Resolved</SelectItem>
              <SelectItem value="closed">Closed</SelectItem>
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="h-9 w-[140px] text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any type</SelectItem>
              <SelectItem value="bug">Bug</SelectItem>
              <SelectItem value="support">Support</SelectItem>
              <SelectItem value="suggestion">Suggestion</SelectItem>
              <SelectItem value="report">Report</SelectItem>
            </SelectContent>
          </Select>
          <Select value={tierFilter} onValueChange={setTierFilter}>
            <SelectTrigger className="h-9 w-[190px] text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any plan</SelectItem>
              <SelectItem value="priority">Priority (Premium and Pro)</SelectItem>
              <SelectItem value="free">Standard (Free)</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-9 w-[150px] text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">Newest first</SelectItem>
              <SelectItem value="oldest">Oldest first</SelectItem>
              <SelectItem value="unread">Unread first</SelectItem>
            </SelectContent>
          </Select>
          <span className="ml-auto text-sm text-muted-foreground">{filtered.length} of {tickets.length}</span>
        </div>

        {!loaded ? (
          <AdminEmpty>Loading tickets…</AdminEmpty>
        ) : tickets.length === 0 ? (
          <AdminEmpty icon={MessageSquare}>No tickets yet.</AdminEmpty>
        ) : filtered.length === 0 ? (
          <AdminEmpty>No tickets match these filters.</AdminEmpty>
        ) : (
          <>
            <ul>
              {filtered.slice(0, limit).map(ticket => (
                <TicketRow key={ticket.id} ticket={ticket} selected={active?.id === ticket.id} onOpen={setActive} />
              ))}
            </ul>
            {filtered.length > limit && (
              <div className="flex items-center justify-between border-t border-border/60 px-4 py-3 text-sm text-muted-foreground">
                <span>Showing {limit} of {filtered.length}</span>
                <button type="button" onClick={() => setLimit(l => l + PAGE)} className={adminCls.btnSecondary}>Show more</button>
              </div>
            )}
          </>
        )}
      </AdminCard>

      {active && (
        <Suspense fallback={null}>
          <TicketConversation
            ticket={active}
            messages={messages}
            viewAs="admin"
            currentUserName={active?.userName || 'Support'}
            onClose={() => setActive(null)}
            onCloseTicket={closeTicket}
            onSendMessage={sendMessage}
            sending={sending}
            onUserNameClick={() => { setPanelTab('user-profile'); if (active?.userId) void loadUser(active.userId); }}
            leftPanel={leftPanel}
          />
        </Suspense>
      )}
    </div>
  );
};

export default AdminTicketsSection;

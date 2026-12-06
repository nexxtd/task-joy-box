// Admin console shell: a grouped section menu on the left and one section on
// the right. Sections are code-split (React.lazy) so opening /admin only loads
// the overview; the other chunks are prefetched while the browser is idle, so
// switching sections is instant. A section is mounted the first time it is
// opened and then kept alive (hidden) so switching back keeps unsaved input.
//
// Deep links: /admin?section=<id>[&ticket=<ticketId>] (the older ?tab=<id> form
// still works). Example: /admin?section=tickets&ticket=42 opens ticket #42.
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Bell, CreditCard, Eye, EyeOff, Gift, HelpCircle, LayoutDashboard, LifeBuoy, Lock, Mail, MessageSquare, Megaphone, Receipt,
  Search, ShieldCheck, SlidersHorizontal, Tag, Trophy, Users,
} from 'lucide-react';
import { useAdminPreview } from '@/hooks/useAdminPreview';
import { AdminDataProvider, useAdminData } from '@/components/admin/useAdminData';
import { AdminPageHeader } from '@/components/admin/AdminUI';
import { ALL_SETTINGS_GROUPS } from '@/components/admin/adminSettingsConfig';
import { cn } from '@/lib/utils';

// Each section is its own chunk; the loaders are kept so they can be prefetched.
const loaders = {
  overview: () => import('@/components/admin/AdminOverviewSection'),
  users: () => import('@/components/admin/AdminUsersSection'),
  tickets: () => import('@/components/admin/AdminTicketsSection'),
  emails: () => import('@/components/admin/AdminEmailSection'),
  updates: () => import('@/components/admin/AdminUpdatesSection'),
  coupons: () => import('@/components/admin/AdminCouponsSection'),
  settings: () => import('@/components/admin/AdminSettingsSection'),
  pricing: () => import('@/components/admin/AdminPricingSection'),
  referrals: () => import('@/components/admin/AdminReferralsSection'),
  faq: () => import('@/components/admin/AdminFaqSection'),
};
const AdminOverviewSection = lazy(loaders.overview);
const AdminUsersSection = lazy(loaders.users);
const AdminTicketsSection = lazy(loaders.tickets);
const AdminEmailSection = lazy(loaders.emails);
const AdminUpdatesSection = lazy(loaders.updates);
const AdminCouponsSection = lazy(loaders.coupons);
const AdminSettingsSection = lazy(loaders.settings);
const AdminPricingSection = lazy(loaders.pricing);
const AdminReferralsSection = lazy(loaders.referrals);
const AdminFaqSection = lazy(loaders.faq);
const AdminReferralAlerts = lazy(() => import('@/components/settings/ReferralsSection').then(m => ({ default: () => (
  <section className="space-y-2">
    <div>
      <h2 className="text-base font-semibold text-foreground">Admin alerts</h2>
      <p className="text-sm text-muted-foreground">When you hear about new creator applications and blocked referrals.</p>
    </div>
    <m.ReferralNotificationSettings scope="admin" />
  </section>
) })));

type SectionId =
  | 'overview' | 'users'
  | 'coupons' | 'pricing' | 'plan-settings'
  | 'referrals' | 'reward-settings'
  | 'tickets' | 'support-settings'
  | 'updates' | 'faq' | 'emails' | 'notification-settings'
  | 'feature-settings' | 'access-settings' | 'security-settings';

interface NavItem { id: SectionId; label: string; icon: React.ElementType; description: string }
interface NavGroup { label: string; items: NavItem[] }

/** The admin menu. Labels are plain words; each description is the section's purpose line. */
const NAV: NavGroup[] = [
  { label: 'Overview', items: [
    { id: 'overview', label: 'Dashboard', icon: LayoutDashboard, description: 'Revenue, growth and support load at a glance, plus what needs attention.' },
  ] },
  { label: 'People', items: [
    { id: 'users', label: 'Users', icon: Users, description: 'Find any account, change its plan or open the full profile.' },
  ] },
  { label: 'Revenue', items: [
    { id: 'pricing', label: 'Pricing page', icon: Receipt, description: 'The only place to set plan prices. Also currencies, plan card text, the pricing FAQ and the comparison table.' },
    { id: 'coupons', label: 'Coupons', icon: Tag, description: 'Discount codes users can redeem at checkout, and whether codes are accepted at all.' },
    { id: 'plan-settings', label: 'Plans and limits', icon: CreditCard, description: 'How much each plan can use: every quota the server enforces, in one place.' },
  ] },
  { label: 'Growth', items: [
    { id: 'referrals', label: 'Referrals and creators', icon: Gift, description: 'Track invites and rewards, review creator applications and manage creator payouts.' },
    { id: 'reward-settings', label: 'Rewards and XP', icon: Trophy, description: 'What users earn for inviting friends, and how XP, levels and streaks are awarded.' },
  ] },
  { label: 'Support', items: [
    { id: 'tickets', label: 'Tickets', icon: MessageSquare, description: 'Read and answer support requests from users.' },
    { id: 'support-settings', label: 'Support desk', icon: LifeBuoy, description: 'How the support desk behaves: ticket limits, response targets and refunds.' },
  ] },
  { label: 'Content', items: [
    { id: 'faq', label: 'Help centre FAQ', icon: HelpCircle, description: 'Every question and answer on Support > FAQs. Add, edit, reorder or remove questions.' },
    { id: 'updates', label: 'Update log', icon: Megaphone, description: "Release notes users see in Support and on What's new." },
    { id: 'emails', label: 'Email broadcast', icon: Mail, description: 'Send an email to a chosen group of users.' },
    { id: 'notification-settings', label: 'Notifications', icon: Bell, description: 'Which automatic emails, digests and reminders users get.' },
  ] },
  { label: 'System', items: [
    { id: 'feature-settings', label: 'Features', icon: SlidersHorizontal, description: 'Turn whole features on or off, choose which plan unlocks them, and set the default look for new accounts.' },
    { id: 'access-settings', label: 'Access and maintenance', icon: ShieldCheck, description: 'Who can sign up and use the app, maintenance mode and the app-wide announcement banner.' },
    { id: 'security-settings', label: 'Security and integrations', icon: Lock, description: 'Sign-in rules, rate limits and third-party connections.' },
  ] },
];

const ITEMS = NAV.flatMap(g => g.items.map(i => ({ ...i, group: g.label })));
const ITEM_BY_ID = new Map(ITEMS.map(i => [i.id, i]));
const ALL_IDS = new Set<string>(ITEMS.map(i => i.id));

/** Which server-settings groups each settings page shows. */
const SETTINGS_PAGES: Partial<Record<SectionId, string[]>> = {
  'notification-settings': ['notifications'],
  'support-settings': ['support'],
  'plan-settings': ['plan-limits', 'usage-limits', 'pricing'],
  coupons: ['discounts'],
  'reward-settings': ['referrals', 'xp-streaks'],
  'feature-settings': ['feature-toggles', 'features', 'appearance-defaults'],
  'access-settings': ['platform-access', 'maintenance'],
  'security-settings': ['security', 'rate-limits', 'integrations'],
};
// Any settings group not placed above still gets a home, so nothing becomes unreachable.
{
  const placed = new Set(Object.values(SETTINGS_PAGES).flat());
  ALL_SETTINGS_GROUPS.forEach(g => { if (!placed.has(g.id)) SETTINGS_PAGES['security-settings']!.push(g.id); });
}

// Older ?tab= / ?section= values keep working.
const LEGACY: Record<string, SectionId> = { settings: 'feature-settings', 'comms-settings': 'notification-settings', support: 'tickets' };

const parseSection = (search: string): SectionId | null => {
  const p = new URLSearchParams(search);
  const raw = p.get('section') || p.get('tab') || '';
  if (ALL_IDS.has(raw)) return raw as SectionId;
  if (LEGACY[raw]) return LEGACY[raw];
  // A ticket link without a section still means "open the tickets section".
  if (p.get('ticket')) return 'tickets';
  return null;
};
const parseTicket = (search: string): number | null => {
  const n = Number(new URLSearchParams(search).get('ticket'));
  return Number.isInteger(n) && n > 0 ? n : null;
};

const AccessDenied: React.FC<{ error: string }> = ({ error }) => (
  <div className="flex h-full items-center justify-center p-8">
    <div className="max-w-md text-center">
      <ShieldCheck className="mx-auto mb-4 h-10 w-10 text-destructive" />
      <h2 className="mb-2 text-2xl font-semibold tracking-tight">Access denied</h2>
      <p className="mb-6 text-muted-foreground">You don't have permission to open the admin console. Contact an administrator if you think this is a mistake.</p>
      {error !== 'Access denied' && <p className="-mt-4 mb-6 text-xs text-muted-foreground">{error}</p>}
      <button onClick={() => { window.location.href = '/'; }} className="rounded-lg bg-primary px-4 py-2 text-primary-foreground hover:opacity-90">Return to home</button>
    </div>
  </div>
);

/** Shown for the split second a section's code is still downloading: its real header, no spinner. */
const SectionFallback: React.FC<{ id: SectionId }> = ({ id }) => {
  const item = ITEM_BY_ID.get(id);
  return item ? <AdminPageHeader title={item.label} description={item.description} /> : null;
};

const NavButton = React.memo(function NavButton({ item, active, compact, unread, onGo }: {
  item: NavItem; active: boolean; compact?: boolean; unread?: boolean; onGo: (id: SectionId) => void;
}) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={() => onGo(item.id)}
      onMouseEnter={() => { /* warm the chunk before the click lands */ prefetch(item.id); }}
      aria-current={active ? 'page' : undefined}
      title={item.description}
      className={cn(
        // Active state only changes colours, never size or weight, so the menu never shifts.
        'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors',
        compact ? 'flex-shrink-0 whitespace-nowrap' : 'w-full text-left',
        active ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      <Icon className="h-4 w-4 flex-shrink-0" />
      <span className="truncate">{item.label}</span>
      {/* Fixed slot so the unread dot never changes the row width. */}
      {item.id === 'tickets' && (
        <span className={cn('ml-auto h-2 w-2 flex-shrink-0 rounded-full', unread ? 'bg-destructive' : 'bg-transparent')} aria-label={unread ? 'Unread messages' : undefined} />
      )}
    </button>
  );
});

const SECTION_LOADER: Partial<Record<SectionId, () => Promise<unknown>>> = {
  overview: loaders.overview, users: loaders.users, tickets: loaders.tickets, emails: loaders.emails, updates: loaders.updates,
  coupons: loaders.coupons, pricing: loaders.pricing, referrals: loaders.referrals, faq: loaders.faq,
};
const prefetched = new Set<SectionId>();
function prefetch(id: SectionId) {
  if (prefetched.has(id)) return;
  prefetched.add(id);
  const load = SECTION_LOADER[id] ?? (SETTINGS_PAGES[id] ? loaders.settings : undefined);
  void load?.().catch(() => prefetched.delete(id));
}

const AdminShell: React.FC = () => {
  const { error } = useAdminData();
  const location = useLocation();
  const initial = parseSection(location.search) ?? 'overview';
  const [active, setActive] = useState<SectionId>(initial);
  const [visited, setVisited] = useState<SectionId[]>(() => [initial]);
  const [ticketLink, setTicketLink] = useState<{ id: number; at: number } | null>(() => {
    const id = parseTicket(location.search);
    return id ? { id, at: Date.now() } : null;
  });
  const [hasUnread, setHasUnread] = useState(false);
  const [filter, setFilter] = useState('');
  const { viewAsUser, setViewAsUser } = useAdminPreview();
  const mainRef = React.useRef<HTMLDivElement>(null);

  const go = useCallback((next: SectionId) => {
    setActive(next);
    setVisited(prev => (prev.includes(next) ? prev : [...prev, next]));
    mainRef.current?.scrollTo({ top: 0 });
    const url = new URL(window.location.href);
    url.searchParams.set('section', next);
    url.searchParams.delete('tab');
    if (next !== 'tickets') url.searchParams.delete('ticket');
    window.history.replaceState(window.history.state, '', url);
  }, []);

  // In-app links (e.g. "Open ticket" from another admin section or a toast)
  // change the router location while this page stays mounted: follow them.
  const firstLocation = React.useRef(true);
  useEffect(() => {
    if (firstLocation.current) { firstLocation.current = false; return; } // initial URL already applied in state
    const section = parseSection(location.search);
    const ticket = parseTicket(location.search);
    if (section) go(section);
    if (ticket) setTicketLink({ id: ticket, at: Date.now() });
  }, [location.search, location.key, go]);

  // Prefetch every section's code once the browser is idle, so the first
  // click on any menu item renders without waiting for the network.
  useEffect(() => {
    const run = () => ITEMS.forEach(i => prefetch(i.id));
    const w = window as any;
    if (typeof w.requestIdleCallback === 'function') {
      const handle = w.requestIdleCallback(run, { timeout: 3000 });
      return () => w.cancelIdleCallback?.(handle);
    }
    const t = window.setTimeout(run, 1500);
    return () => window.clearTimeout(t);
  }, []);

  const navigate = useCallback((id: string) => { if (ALL_IDS.has(id)) go(id as SectionId); }, [go]);

  const shownNav = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return NAV;
    return NAV.map(g => ({ ...g, items: g.items.filter(i => `${g.label} ${i.label} ${i.description}`.toLowerCase().includes(q)) })).filter(g => g.items.length);
  }, [filter]);

  if (error) return <AccessDenied error={error} />;

  const renderSection = (id: SectionId) => {
    const item = ITEM_BY_ID.get(id)!;
    switch (id) {
      case 'overview': return <AdminOverviewSection onNavigate={navigate} />;
      case 'users': return <AdminUsersSection />;
      case 'tickets': return <AdminTicketsSection onUnreadChange={setHasUnread} visible={active === 'tickets'} openTicket={ticketLink} />;
      case 'emails': return <AdminEmailSection />;
      case 'updates': return <AdminUpdatesSection />;
      case 'coupons': return (
        <div className="space-y-6">
          <AdminCouponsSection />
          <AdminSettingsSection groupIds={SETTINGS_PAGES.coupons!} />
        </div>
      );
      case 'faq': return <AdminFaqSection title={item.label} description={item.description} />;
      case 'pricing': return (
        <div className="space-y-6">
          <AdminPageHeader title={item.label} description={item.description} />
          <AdminPricingSection />
        </div>
      );
      case 'referrals': return (
        <div className="space-y-6">
          <AdminPageHeader title={item.label} description={item.description} />
          <AdminReferralsSection />
          <AdminReferralAlerts />
        </div>
      );
      default: {
        const groupIds = SETTINGS_PAGES[id];
        return groupIds ? <AdminSettingsSection title={item.label} description={item.description} groupIds={groupIds} /> : null;
      }
    }
  };

  const activeItem = ITEM_BY_ID.get(active);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background md:flex-row">
      {/* Desktop: grouped menu. Its own scroll area so a long menu never scrolls the page. */}
      <aside className="hidden w-64 flex-shrink-0 flex-col border-r border-border/60 md:flex">
        <div className="px-4 pb-3 pt-5">
          <p className="text-base font-semibold text-foreground">Admin console</p>
          <p className="text-xs text-muted-foreground">Run Planora: people, revenue, growth and support.</p>
        </div>
        <div className="px-3 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={filter}
              onChange={e => setFilter(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && shownNav[0]?.items[0]) { go(shownNav[0].items[0].id); setFilter(''); } }}
              placeholder="Jump to a section"
              aria-label="Filter admin sections"
              className="h-8 w-full rounded-lg border border-input bg-background pl-8 pr-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </div>
        <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pb-4" aria-label="Admin sections">
          {shownNav.map(group => (
            <div key={group.label}>
              <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">{group.label}</p>
              <div className="space-y-0.5">
                {group.items.map(item => (
                  <NavButton key={item.id} item={item} active={active === item.id} unread={hasUnread} onGo={go} />
                ))}
              </div>
            </div>
          ))}
          {shownNav.length === 0 && <p className="px-2.5 text-sm text-muted-foreground">No section matches.</p>}
        </nav>
        {viewAsUser !== undefined && (
          <div className="border-t border-border/60 p-3">
            <p className="mb-2 text-xs text-muted-foreground">{viewAsUser ? 'You are seeing the app as a regular user.' : 'Admin-only features are visible in the app.'}</p>
            <button type="button" onClick={() => setViewAsUser(!viewAsUser)} className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-sm hover:bg-muted">
              {viewAsUser ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              {viewAsUser ? 'Back to admin view' : 'Preview as regular user'}
            </button>
          </div>
        )}
      </aside>

      {/* Mobile: one horizontal row of sections. */}
      <nav className="flex flex-shrink-0 gap-1 overflow-x-auto border-b border-border/60 px-3 py-2 md:hidden" aria-label="Admin sections">
        {ITEMS.map(item => <NavButton key={item.id} item={item} active={active === item.id} compact unread={hasUnread} onGo={go} />)}
      </nav>

      <main ref={mainRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="w-full px-4 py-6 md:px-8">
          {activeItem && <p className="mb-2 text-xs text-muted-foreground">Admin / {(activeItem as any).group}</p>}
          {visited.map(id => (
            <div key={id} hidden={id !== active}>
              <Suspense fallback={<SectionFallback id={id} />}>{renderSection(id)}</Suspense>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
};

const AdminDashboard: React.FC = () => (
  <AdminDataProvider>
    <AdminShell />
  </AdminDataProvider>
);

export default AdminDashboard;

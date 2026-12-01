// Overview: what an admin checks first. Things that need action come first,
// then the key numbers (revenue, people), then the latest activity.
// Renders immediately from the shared cache; numbers show "–" until the first answer.
import React from 'react';
import { format } from 'date-fns';
import { ArrowRight, CheckCircle2, Gift, Mail, MessageSquare, RefreshCw, Tag, Users } from 'lucide-react';
import { dateLocale } from '@/i18n/format';
import { useAdminData } from './useAdminData';
import { AdminBadge, AdminCard, AdminEmpty, AdminPageHeader, adminCls, tierLabel, tierTone } from './AdminUI';

const money = (n?: number) => (n == null ? '–' : `$${n.toLocaleString(dateLocale(), { maximumFractionDigits: 2 })}`);
const num = (n?: number) => (n == null ? '–' : n.toLocaleString(dateLocale()));

const Kpi: React.FC<{ label: string; value: React.ReactNode; hint: string }> = ({ label, value, hint }) => (
  <div className="rounded-xl border border-border/60 bg-card p-5">
    <p className="text-sm text-muted-foreground">{label}</p>
    <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
    <p className="mt-1 truncate text-xs text-muted-foreground">{hint}</p>
  </div>
);

const SHORTCUTS: { id: string; label: string; description: string; icon: React.ElementType }[] = [
  { id: 'users', label: 'Find a user', description: 'Look up an account or change a plan', icon: Users },
  { id: 'tickets', label: 'Answer tickets', description: 'Reply to support requests', icon: MessageSquare },
  { id: 'coupons', label: 'Create a coupon', description: 'Make a discount code', icon: Tag },
  { id: 'referrals', label: 'Review creators', description: 'Applications, referrals and payouts', icon: Gift },
  { id: 'emails', label: 'Email users', description: 'Send a broadcast to a group', icon: Mail },
];

const AdminOverviewSection: React.FC<{ onNavigate: (id: string) => void }> = ({ onNavigate }) => {
  const { stats, loading, refresh, updatedAt } = useAdminData();
  const [refreshing, setRefreshing] = React.useState(false);
  const s = stats?.summary;
  const conversion = s && s.totalUsers > 0 ? `${((s.activeSubscriptions / s.totalUsers) * 100).toFixed(1)}%` : '–';

  const attention = [
    (s?.openTickets ?? 0) > 0 && {
      key: 'tickets', title: `${s!.openTickets} open ticket${s!.openTickets === 1 ? '' : 's'}`,
      detail: `${num(s!.unreadMessages)} unread message${s!.unreadMessages === 1 ? '' : 's'} from users. Premium and Pro tickets are marked as priority.`,
      action: 'Open tickets', go: 'tickets',
    },
  ].filter(Boolean) as { key: string; title: string; detail: string; action: string; go: string }[];

  const doRefresh = async () => { setRefreshing(true); try { await refresh(); } finally { setRefreshing(false); } };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Dashboard"
        description="Revenue, growth and support load at a glance, so you can see what needs attention first."
        actions={(
          <>
            {/* Fixed width so the label changing never shifts the button. */}
            <span className="w-36 text-right text-xs text-muted-foreground">{updatedAt ? `Updated ${format(updatedAt, 'HH:mm')}` : loading ? 'Loading…' : ''}</span>
            <button type="button" onClick={doRefresh} disabled={refreshing} className={adminCls.btnSecondary}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
          </>
        )}
      />

      <AdminCard title="Needs attention" description="Things waiting on an admin. Empty means you're all caught up.">
        {attention.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Nothing is waiting on you right now.</p>
        ) : (
          <ul className="divide-y divide-border/60">
            {attention.map(a => (
              <li key={a.key} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{a.title}</p>
                  <p className="text-xs text-muted-foreground">{a.detail}</p>
                </div>
                <button type="button" onClick={() => onNavigate(a.go)} className={adminCls.btnSecondary}>{a.action} <ArrowRight className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </AdminCard>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">Revenue</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Total revenue" value={money(s?.totalEarnings)} hint="All completed payments to date" />
          <Kpi label="Revenue this month" value={money(s?.revenueThisMonth)} hint="Since the 1st of this month" />
          <Kpi label="Paying subscribers" value={num(s?.activeSubscriptions)} hint="Active Premium and Pro plans" />
          <Kpi label="Coupons redeemed" value={num(s?.totalCouponsUsed)} hint={`${num(s?.couponsCreated)} coupons created`} />
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="text-base font-semibold">People</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Total users" value={num(s?.totalUsers)} hint={`+${num(s?.newUsersThisMonth)} this month`} />
          <Kpi label="New users (7 days)" value={s ? `+${num(s.newUsersThisWeek)}` : '–'} hint="Sign-ups in the last week" />
          <Kpi label="Active users (7 days)" value={num(s?.activeUsers7d)} hint="Opened the app in the last week" />
          <Kpi label="Paid conversion" value={conversion} hint="Share of all users on a paid plan" />
        </div>
      </div>

      <AdminCard title="Shortcuts" description="Jump straight to the jobs admins do most.">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {SHORTCUTS.map(sc => (
            <button key={sc.id} type="button" onClick={() => onNavigate(sc.id)} className="flex items-start gap-3 rounded-lg border border-border/60 p-3 text-left transition-colors hover:bg-muted/50">
              <sc.icon className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{sc.label}</span>
                <span className="block truncate text-xs text-muted-foreground">{sc.description}</span>
              </span>
            </button>
          ))}
        </div>
      </AdminCard>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <AdminCard title="Recent transactions" description="The latest payments, so you can confirm billing is working." padded={false} className="xl:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className={adminCls.tr}>
                  <th className={adminCls.th}>User</th>
                  <th className={adminCls.th}>Plan</th>
                  <th className={adminCls.th}>Amount</th>
                  <th className={adminCls.th}>Status</th>
                  <th className={adminCls.th}>Date</th>
                </tr>
              </thead>
              <tbody>
                {(stats?.recentTransactions ?? []).map((tx: any) => (
                  <tr key={tx.id} className={adminCls.tr}>
                    <td className={adminCls.td}>
                      <p className="font-medium">{tx.userName || `User #${tx.userId}`}</p>
                      <p className="text-xs text-muted-foreground">{tx.userEmail}</p>
                    </td>
                    <td className={adminCls.td}><AdminBadge tone={tierTone(tx.plan)}>{tierLabel(tx.plan)}</AdminBadge></td>
                    <td className={`${adminCls.td} font-medium tabular-nums`}>${((tx.amount ?? 0) / 100).toFixed(2)}</td>
                    <td className={adminCls.td}><AdminBadge tone={tx.status === 'completed' ? 'success' : 'warning'}>{tx.status === 'completed' ? 'Paid' : String(tx.status || 'Pending').replace(/_/g, ' ')}</AdminBadge></td>
                    <td className={`${adminCls.td} whitespace-nowrap text-muted-foreground`}>{tx.createdAt ? format(new Date(tx.createdAt), 'MMM d, HH:mm') : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(stats?.recentTransactions?.length) && <AdminEmpty>{loading ? 'Loading transactions…' : 'No transactions yet.'}</AdminEmpty>}
          </div>
        </AdminCard>

        <div className="space-y-4">
          <AdminCard title="Newest users" description="Who signed up most recently.">
            <ul className="divide-y divide-border/60">
              {(stats?.recentRegistrations ?? []).map((u: any) => (
                <li key={u.id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{u.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                  </div>
                  <div className="flex flex-shrink-0 flex-col items-end gap-1">
                    <AdminBadge tone={tierTone(u.tier)}>{tierLabel(u.tier)}</AdminBadge>
                    <span className="text-xs text-muted-foreground">{u.createdAt ? format(new Date(u.createdAt), 'MMM d') : ''}</span>
                  </div>
                </li>
              ))}
            </ul>
            {!(stats?.recentRegistrations?.length) && <p className="text-sm text-muted-foreground">{loading ? 'Loading…' : 'No sign-ups yet.'}</p>}
          </AdminCard>

          <AdminCard title="Most used coupons" description="Which discount codes are actually being redeemed.">
            <ul className="divide-y divide-border/60">
              {(stats?.topCoupons ?? []).map((c: any) => (
                <li key={c.id} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                  <span className="font-mono text-sm font-medium">{c.code}</span>
                  <span className="text-xs text-muted-foreground">
                    {c.discountType === 'percentage' ? `${c.discountValue}% off` : `$${c.discountValue} off`} · {c.usedCount}/{c.maxUses || '∞'} used
                  </span>
                </li>
              ))}
            </ul>
            {!(stats?.topCoupons?.length) && <p className="text-sm text-muted-foreground">{loading ? 'Loading…' : 'No coupons yet.'}</p>}
          </AdminCard>
        </div>
      </div>
    </div>
  );
};

export default AdminOverviewSection;

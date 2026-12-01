// Users: find any account, change its plan, and open the full profile
// (personal details, usage, subscription, security actions).
import React, { lazy, Suspense, useDeferredValue, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { Search, Users } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAdminData } from './useAdminData';
import { fetchUserDetails } from './adminUserDetails';
import { AdminBadge, AdminCard, AdminEmpty, AdminPageHeader, AdminSegmented, adminApi, adminCls, tierLabel, tierTone } from './AdminUI';

const UserDetailView = lazy(() => import('@/components/UserDetailView'));
const PAGE = 100;

type TierFilter = 'all' | 'free' | 'premium' | 'pro';
/** Subscription status as plain words (the server sends keys like "past_due"). */
const statusText = (s?: string | null) => {
  const v = String(s || 'inactive');
  const map: Record<string, string> = { active: 'Active', trialing: 'Trial', past_due: 'Payment overdue', canceled: 'Cancelled', cancelled: 'Cancelled', inactive: 'Inactive', incomplete: 'Incomplete', unpaid: 'Unpaid' };
  return map[v] ?? v.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
};

const AdminUsersSection: React.FC = () => {
  const { users, loading, refresh } = useAdminData();
  const [activeUserView, setActiveUserView] = useState<any | null>(null);
  const [search, setSearch] = useState('');
  const [tier, setTier] = useState<TierFilter>('all');
  const [limit, setLimit] = useState(PAGE);
  const deferredSearch = useDeferredValue(search);

  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return users.filter(u =>
      (tier === 'all' || (u.tier || 'free') === tier) &&
      (!q || (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q) || (u.location || '').toLowerCase().includes(q)));
  }, [users, deferredSearch, tier]);

  const counts = useMemo(() => {
    const c = { free: 0, premium: 0, pro: 0 };
    users.forEach(u => { const t = (u.tier || 'free') as keyof typeof c; if (t in c) c[t] += 1; });
    return c;
  }, [users]);

  const openUser = async (userId: number) => {
    const data = await fetchUserDetails(userId, users);
    if (data) setActiveUserView(data);
    else toast({ title: 'Could not open this profile', variant: 'destructive' });
  };

  const updateTier = async (userId: number, nextTier: string) => {
    try {
      await adminApi(`/api/admin/users/${userId}`, 'PATCH', { tier: nextTier });
      toast({ title: 'Plan updated', description: `User moved to ${tierLabel(nextTier)}.` });
      void refresh();
    } catch (e: any) {
      toast({ title: 'Could not change plan', description: e.message, variant: 'destructive' });
    }
  };

  if (activeUserView) {
    return (
      <div className="h-[calc(100vh-7rem)] min-h-[480px] overflow-hidden rounded-xl border border-border/60 bg-card">
        <Suspense fallback={<div className="space-y-3 p-6"><Skeleton className="h-8 w-48" /><Skeleton className="h-4 w-full" /><Skeleton className="h-40 w-full rounded-xl" /></div>}>
          <UserDetailView
            details={activeUserView}
            onBack={() => setActiveUserView(null)}
            onUpdated={async () => {
              const id = activeUserView.user?.id;
              if (id) { const d = await fetchUserDetails(id, users); if (d) setActiveUserView(d); }
              void refresh();
            }}
          />
        </Suspense>
      </div>
    );
  }

  const shown = filtered.slice(0, limit);

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Users" description="Look up any account, change its plan, or click a row to open the full profile with usage and account actions." />

      <AdminCard padded={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-border/60 p-4">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={e => { setSearch(e.target.value); setLimit(PAGE); }}
              placeholder="Search by name, email or location"
              className={`${adminCls.input} pl-9`}
            />
          </div>
          <AdminSegmented<TierFilter>
            value={tier}
            onChange={v => { setTier(v); setLimit(PAGE); }}
            options={[
              { value: 'all', label: `All ${users.length}` },
              { value: 'free', label: `Free ${counts.free}` },
              { value: 'premium', label: `Premium ${counts.premium}` },
              { value: 'pro', label: `Pro ${counts.pro}` },
            ]}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className={adminCls.tr}>
                <th className={adminCls.th}>Name</th>
                <th className={adminCls.th}>Email</th>
                <th className={adminCls.th}>Plan</th>
                <th className={adminCls.th}>Status</th>
                <th className={adminCls.th}>Joined</th>
                <th className={adminCls.th}>Last active</th>
                <th className={`${adminCls.th} hidden lg:table-cell`}>Location</th>
                <th className={`${adminCls.th} text-right`}>Change plan</th>
              </tr>
            </thead>
            <tbody>
              {loading && users.length === 0 ? (
                <tr><td colSpan={8} className={`${adminCls.td} text-muted-foreground`}>Loading users…</td></tr>
              ) : shown.map(u => (
                <tr key={u.id} onClick={() => openUser(u.id)} className={`${adminCls.tr} cursor-pointer transition-colors hover:bg-muted/40`}>
                  <td className={`${adminCls.td} font-medium`}>{u.name || '—'}</td>
                  <td className={`${adminCls.td} text-muted-foreground`}>{u.email}</td>
                  <td className={adminCls.td}><AdminBadge tone={tierTone(u.tier)}>{tierLabel(u.tier)}</AdminBadge></td>
                  <td className={adminCls.td}>
                    <AdminBadge tone={u.status === 'active' || u.status === 'trialing' ? 'success' : 'neutral'}>{statusText(u.status)}</AdminBadge>
                  </td>
                  <td className={`${adminCls.td} whitespace-nowrap text-muted-foreground`}>{u.createdAt ? format(new Date(u.createdAt), 'MMM d, yyyy') : '—'}</td>
                  <td className={`${adminCls.td} whitespace-nowrap text-muted-foreground`}>{u.lastActiveAt ? format(new Date(u.lastActiveAt), 'MMM d, HH:mm') : '—'}</td>
                  <td className={`${adminCls.td} hidden text-muted-foreground lg:table-cell`}>{u.location || '—'}</td>
                  <td className={`${adminCls.td} text-right`} onClick={e => e.stopPropagation()}>
                    <Select value={u.tier || 'free'} onValueChange={v => updateTier(u.id, v)}>
                      <SelectTrigger className="ml-auto h-8 w-28 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="free">Free</SelectItem>
                        <SelectItem value="premium">Premium</SelectItem>
                        <SelectItem value="pro">Pro</SelectItem>
                      </SelectContent>
                    </Select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && filtered.length === 0 && <AdminEmpty icon={Users}>{users.length ? 'No users match these filters.' : 'No users yet.'}</AdminEmpty>}
        </div>
        {filtered.length > limit && (
          <div className="flex items-center justify-between border-t border-border/60 px-4 py-3 text-sm text-muted-foreground">
            <span>Showing {shown.length} of {filtered.length}</span>
            <button type="button" onClick={() => setLimit(l => l + PAGE)} className={adminCls.btnSecondary}>Show {Math.min(PAGE, filtered.length - limit)} more</button>
          </div>
        )}
      </AdminCard>
    </div>
  );
};

export default AdminUsersSection;

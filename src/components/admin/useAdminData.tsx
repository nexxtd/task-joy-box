// One place that loads the data several admin sections share (stats, coupons,
// coupon groups, users, settings). The last answer is kept in a module-level
// cache, so reopening the admin page paints instantly from memory and then
// refreshes in the background instead of showing skeletons again.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/hooks/use-toast';
import type { AdminStats, Coupon, CouponGroup, UserRow } from './adminTypes';

export interface AdminData {
  stats: AdminStats | null;
  coupons: Coupon[];
  couponGroups: CouponGroup[];
  users: UserRow[];
  settings: Record<string, string>;
}

interface AdminDataCtx extends AdminData {
  /** True only on the very first load when nothing is cached yet. */
  loading: boolean;
  /** When the shared data last arrived from the server (null before the first answer). */
  updatedAt: Date | null;
  /** Set when the server says the current user is not an admin. */
  error: string | null;
  refresh: () => Promise<void>;
  setCoupons: React.Dispatch<React.SetStateAction<Coupon[]>>;
  setCouponGroups: React.Dispatch<React.SetStateAction<CouponGroup[]>>;
  setSettings: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}

let cache: AdminData | null = null;
let cacheTime: Date | null = null;

const Ctx = createContext<AdminDataCtx | null>(null);

export const AdminDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [stats, setStats] = useState<AdminStats | null>(cache?.stats ?? null);
  const [coupons, setCoupons] = useState<Coupon[]>(cache?.coupons ?? []);
  const [couponGroups, setCouponGroups] = useState<CouponGroup[]>(cache?.couponGroups ?? []);
  const [users, setUsers] = useState<UserRow[]>(cache?.users ?? []);
  const [settings, setSettings] = useState<Record<string, string>>(cache?.settings ?? {});
  const [loading, setLoading] = useState(!cache);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(cacheTime);
  const inflight = useRef<Promise<void> | null>(null);

  const refresh = useCallback(() => {
    if (inflight.current) return inflight.current;
    const run = (async () => {
      try {
        const urls = ['/api/admin/stats', '/api/admin/coupons', '/api/admin/users', '/api/admin/coupon-groups', '/api/admin/settings'];
        const [statsRes, couponsRes, usersRes, groupsRes, settingsRes] = await Promise.all(urls.map(u => fetch(u, { credentials: 'include' })));
        const all = [statsRes, couponsRes, usersRes, groupsRes, settingsRes];
        // Only a real auth/permission answer means "no access". Any other failing
        // endpoint just leaves its section empty instead of blocking the whole page.
        const denied = all.find(res => res.status === 401 || res.status === 403);
        if (denied) {
          const body = await denied.json().catch(() => ({} as any));
          setError(body?.error || 'Access denied');
          return;
        }
        const failed = (['statistics', 'coupons', 'users', 'coupon groups', 'settings'] as const).filter((_, i) => !all[i].ok);
        if (failed.length) {
          toast({ title: 'Some admin data did not load', description: `Could not load: ${failed.join(', ')}. The rest of the dashboard still works.`, variant: 'destructive' });
        }
        const readJson = (res: Response) => res.json().catch(() => null);
        const asArray = (v: any) => (Array.isArray(v) ? v : []);
        const next: AdminData = { ...(cache ?? { stats: null, coupons: [], couponGroups: [], users: [], settings: {} }) };
        if (statsRes.ok) { const s = await readJson(statsRes); if (s?.summary) next.stats = s; }
        if (couponsRes.ok) next.coupons = asArray(await readJson(couponsRes));
        if (usersRes.ok) next.users = asArray(await readJson(usersRes));
        if (groupsRes.ok) next.couponGroups = asArray(await readJson(groupsRes));
        if (settingsRes.ok) {
          const map: Record<string, string> = {};
          asArray(await readJson(settingsRes)).forEach((row: any) => { if (row?.key) map[row.key] = row.value; });
          next.settings = map;
        }
        cache = next;
        cacheTime = new Date();
        setUpdatedAt(cacheTime);
        setStats(next.stats); setCoupons(next.coupons); setUsers(next.users); setCouponGroups(next.couponGroups); setSettings(next.settings);
      } catch (err) {
        // Network failure: keep the dashboard shell usable instead of showing "Access Denied".
        console.error('Error fetching admin data:', err);
        toast({ title: 'Could not reach the server', description: 'Admin data did not load. Please refresh the page.', variant: 'destructive' });
      } finally {
        setLoading(false);
        inflight.current = null;
      }
    })();
    inflight.current = run;
    return run;
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  // Keep the cache in sync with optimistic local edits (drag reorder, settings saves).
  useEffect(() => {
    if (cache) cache = { stats, coupons, couponGroups, users, settings };
  }, [stats, coupons, couponGroups, users, settings]);

  const value = useMemo<AdminDataCtx>(() => ({
    stats, coupons, couponGroups, users, settings, loading, updatedAt, error, refresh, setCoupons, setCouponGroups, setSettings,
  }), [stats, coupons, couponGroups, users, settings, loading, updatedAt, error, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export function useAdminData(): AdminDataCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAdminData must be used inside <AdminDataProvider>');
  return v;
}

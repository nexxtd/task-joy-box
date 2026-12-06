// Coupons: create discount codes, organise them into groups and drag to
// reorder. Codes are redeemed at checkout.
import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { format } from 'date-fns';
import {
  ChevronDown, ChevronUp, Crown, Gift, GripVertical, Heart, Package, Plus, Rocket, Search, Sparkles, Star, Tag, Ticket, Trash2, Trophy, X, Zap,
} from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { Skeleton } from '@/components/ui/skeleton';
import { PillSwitch } from '@/components/settings/SettingsUI';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CustomDatePicker } from '@/components/shared/CustomPickers';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { useAdminData } from './useAdminData';
import type { Coupon, CouponGroup, LayoutItem } from './adminTypes';
import { AdminBadge, AdminCard, AdminEmpty, AdminPageHeader, AdminSegmented, adminApi, adminCls } from './AdminUI';

export const GROUP_COLORS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f43f5e', '#6b7280'];
export const GROUP_ICONS: Record<string, React.ElementType> = {
  tag: Tag, gift: Gift, star: Star, heart: Heart, rocket: Rocket, zap: Zap,
  crown: Crown, sparkles: Sparkles, trophy: Trophy, package: Package,
};

const EMPTY_COUPON = { code: '', discountType: 'percentage', discountValue: 0, maxUses: '', restrictedToEmail: '', restrictedToPlan: 'all', startDate: '', expiresAt: '', oneTimePerUser: false, groupId: 'none' };
type CouponFilter = 'all' | 'active' | 'expired';

const isExpired = (c: Coupon) => Boolean((c.expiresAt && new Date(c.expiresAt) < new Date()) || !c.active);
const discountText = (c: { discountType: string; discountValue: number }) => (c.discountType === 'percentage' ? `${c.discountValue}% off` : `$${c.discountValue} off`);

const keyOf = (item: LayoutItem) => (item.kind === 'group' ? `g${item.group.id}` : `c${item.coupon.id}`);
const moveBlock = (items: LayoutItem[], from: number, size: number, before: number): LayoutItem[] => {
  const block = items.slice(from, from + size);
  const rest = items.filter((_, i) => i < from || i >= from + size);
  let target = before;
  if (before > from) target = before - Math.min(before - from, size);
  target = Math.max(0, Math.min(target, rest.length));
  return [...rest.slice(0, target), ...block, ...rest.slice(target)];
};
const buildLayout = (c: Coupon[], g: CouponGroup[]): LayoutItem[] => {
  const items: LayoutItem[] = [];
  for (const grp of [...g].sort((a, b) => a.sortOrder - b.sortOrder)) {
    items.push({ kind: 'group', group: grp, coupons: c.filter(x => x.groupId === grp.id).sort((a, b) => a.sortOrder - b.sortOrder) });
  }
  for (const cup of c.filter(x => !x.groupId).sort((a, b) => a.sortOrder - b.sortOrder)) items.push({ kind: 'coupon', coupon: cup });
  return items;
};

/** Shared form body for the create and edit coupon dialogs. */
const CouponFields: React.FC<{ value: any; onChange: (v: any) => void; groups: CouponGroup[] }> = ({ value, onChange, groups }) => {
  const set = (patch: any) => onChange({ ...value, ...patch });
  const groupValue = value.groupId === null || value.groupId === undefined || value.groupId === 'none' ? 'none' : String(value.groupId);
  return (
    <div className="space-y-4">
      <div>
        <label className={adminCls.label}>Code</label>
        <input required type="text" placeholder="e.g. SUMMER2026" className={`${adminCls.input} font-mono uppercase`} value={value.code || ''} onChange={e => set({ code: e.target.value.toUpperCase() })} />
        <p className={adminCls.hint}>What users type at checkout. Saved in uppercase.</p>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={adminCls.label}>Discount</label>
          <div className="relative">
            <input required type="number" min="1" max="100" placeholder="20" className={`${adminCls.input} pr-8`} value={value.discountValue || ''} onChange={e => set({ discountValue: Number(e.target.value) })} />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
          </div>
        </div>
        <div>
          <label className={adminCls.label}>Group</label>
          <Select value={groupValue} onValueChange={v => set({ groupId: value.id !== undefined ? (v === 'none' ? null : Number(v)) : v })}>
            <SelectTrigger className="h-9 w-full"><SelectValue placeholder="No group" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No group</SelectItem>
              {groups.map(g => <SelectItem key={g.id} value={String(g.id)}>{g.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div>
        <label className={adminCls.label}>Usage limit</label>
        <input type="number" min="1" placeholder="Unlimited" className={adminCls.input} value={value.maxUses ?? ''} onChange={e => set({ maxUses: value.id !== undefined ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value })} />
        <p className={adminCls.hint}>Total redemptions across all users. Leave empty for unlimited.</p>
      </div>
      <div className="flex items-center justify-between gap-4 rounded-lg border border-border/60 p-3">
        <div>
          <p className="text-sm font-medium">One use per user</p>
          <p className="text-xs text-muted-foreground">Stops the same account redeeming the code twice.</p>
        </div>
        <PillSwitch checked={!!value.oneTimePerUser} onChange={() => set({ oneTimePerUser: !value.oneTimePerUser })} label="One use per user" />
      </div>
      {value.id !== undefined && (
        <div className="flex items-center justify-between gap-4 rounded-lg border border-border/60 p-3">
          <div>
            <p className="text-sm font-medium">Active</p>
            <p className="text-xs text-muted-foreground">Turn off to pause the code without deleting it.</p>
          </div>
          <PillSwitch checked={!!value.active} onChange={() => set({ active: !value.active })} label="Coupon active" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={adminCls.label}>Starts</label>
          <CustomDatePicker value={value.startDate ? String(value.startDate).slice(0, 10) : ''} onChange={val => set({ startDate: val || (value.id !== undefined ? null : '') })} placeholder="Immediately" className="w-full" />
        </div>
        <div>
          <label className={adminCls.label}>Expires</label>
          <CustomDatePicker value={value.expiresAt ? String(value.expiresAt).slice(0, 10) : ''} onChange={val => set({ expiresAt: val || (value.id !== undefined ? null : '') })} placeholder="Never" className="w-full" />
        </div>
      </div>
      <div>
        <label className={adminCls.label}>Only for plan</label>
        <Select value={value.restrictedToPlan || 'all'} onValueChange={v => set({ restrictedToPlan: v })}>
          <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All plans</SelectItem>
            <SelectItem value="Free">Free</SelectItem>
            <SelectItem value="Premium">Premium</SelectItem>
            <SelectItem value="Pro">Pro</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div>
        <label className={adminCls.label}>Only for email</label>
        <input type="email" placeholder="Anyone can redeem" className={adminCls.input} value={value.restrictedToEmail || ''} onChange={e => set({ restrictedToEmail: e.target.value })} />
        <p className={adminCls.hint}>Lock the code to one person, e.g. a goodwill discount after a support issue.</p>
      </div>
    </div>
  );
};

const ModalShell: React.FC<{ title: string; description: string; onClose: () => void; onSubmit: (e: React.FormEvent) => void; children: React.ReactNode; footer: React.ReactNode; narrow?: boolean }> = ({ title, description, onClose, onSubmit, children, footer, narrow }) => createPortal(
  // Portaled to <body>: rendered inline, the fixed overlay was clipped by the
  // admin page's transformed/scrolling container and left a white band on top.
  <div className={adminCls.overlay} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <form role="dialog" aria-modal="true" onSubmit={onSubmit} className={`${adminCls.modal} ${narrow ? 'max-w-md' : ''}`}>
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold">{title}</h3>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <button type="button" onClick={onClose} className={adminCls.btnGhost} aria-label="Close"><X className="h-4 w-4" /></button>
      </div>
      {children}
      <div className="mt-6 flex gap-2">{footer}</div>
    </form>
  </div>,
  document.body,
);

const AdminCouponsSection: React.FC = () => {
  const { coupons, couponGroups, loading, refresh, setCoupons, setCouponGroups } = useAdminData();
  const [isAdding, setIsAdding] = useState(false);
  const [newCoupon, setNewCoupon] = useState<any>(EMPTY_COUPON);
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CouponFilter>('all');
  const [expandedCouponId, setExpandedCouponId] = useState<number | null>(null);
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<number>>(new Set());
  const [groupModal, setGroupModal] = useState<{ mode: 'add' | 'edit'; id?: number } | null>(null);
  const [groupForm, setGroupForm] = useState({ name: '', color: GROUP_COLORS[0], icon: 'tag' });
  const [draftLayout, setDraftLayout] = useState<LayoutItem[] | null>(null);
  const dragRef = useRef<{ kind: 'group' | 'coupon'; id: number } | null>(null);

  const run = async (fn: () => Promise<unknown>, ok: string, fail: string) => {
    try { await fn(); toast({ title: ok }); void refresh(); return true; }
    catch (e: any) { toast({ title: fail, description: e.message, variant: 'destructive' }); return false; }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await run(() => adminApi('/api/admin/coupons', 'POST', {
      ...newCoupon,
      discountValue: Number(newCoupon.discountValue),
      maxUses: newCoupon.maxUses ? Number(newCoupon.maxUses) : null,
      restrictedToPlan: newCoupon.restrictedToPlan === 'all' ? null : newCoupon.restrictedToPlan,
      restrictedToEmail: newCoupon.restrictedToEmail || null,
      startDate: newCoupon.startDate || null,
      expiresAt: newCoupon.expiresAt || null,
      groupId: newCoupon.groupId === 'none' ? null : Number(newCoupon.groupId),
    }), 'Coupon created', 'Could not create coupon');
    if (ok) { setIsAdding(false); setNewCoupon(EMPTY_COUPON); }
  };

  const handleUpdateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCoupon) return;
    const c = editingCoupon;
    const ok = await run(() => adminApi(`/api/admin/coupons/${c.id}`, 'PATCH', {
      code: c.code, discountType: c.discountType, discountValue: Number(c.discountValue), maxUses: c.maxUses || null,
      restrictedToEmail: c.restrictedToEmail || null, restrictedToPlan: c.restrictedToPlan && c.restrictedToPlan !== 'all' ? c.restrictedToPlan : null,
      startDate: c.startDate || null, expiresAt: c.expiresAt || null, oneTimePerUser: c.oneTimePerUser, active: c.active, groupId: c.groupId,
    }), 'Coupon saved', 'Could not save coupon');
    if (ok) setEditingCoupon(null);
  };

  const handleDeleteCoupon = async (id: number) => {
    if (!(await confirmDialog('Delete this coupon? Users will no longer be able to redeem it.'))) return;
    if (await run(() => adminApi(`/api/admin/coupons/${id}`, 'DELETE'), 'Coupon deleted', 'Could not delete coupon')) setEditingCoupon(null);
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupModal) return;
    const ok = groupModal.mode === 'add'
      ? await run(() => adminApi('/api/admin/coupon-groups', 'POST', groupForm), 'Group created', 'Could not create group')
      : await run(() => adminApi(`/api/admin/coupon-groups/${groupModal.id}`, 'PATCH', groupForm), 'Group saved', 'Could not save group');
    if (ok) setGroupModal(null);
  };

  const handleDeleteGroup = async (id: number) => {
    const group = couponGroups.find(g => g.id === id);
    const count = coupons.filter(c => c.groupId === id).length;
    if (!(await confirmDialog(`Delete group "${group?.name}"? Its ${count} coupon(s) will move to "No group".`))) return;
    if (await run(() => adminApi(`/api/admin/coupon-groups/${id}`, 'DELETE'), 'Group deleted', 'Could not delete group')) setGroupModal(null);
  };

  const openEditGroup = (group: CouponGroup) => {
    setGroupForm({ name: group.name, color: group.color || GROUP_COLORS[0], icon: group.icon || 'tag' });
    setGroupModal({ mode: 'edit', id: group.id });
  };

  // ---- Drag & drop (groups move with their coupons) ----
  const handleDragStart = (item: LayoutItem) => {
    dragRef.current = { kind: item.kind, id: item.kind === 'group' ? item.group.id : item.coupon.id };
    setDraftLayout(buildLayout(coupons, couponGroups));
  };

  const handleDragOver = (e: React.DragEvent, over: LayoutItem) => {
    e.preventDefault();
    const drag = dragRef.current;
    if (!drag || !draftLayout) return;
    const draggedKey = drag.kind === 'group' ? `g${drag.id}` : `c${drag.id}`;
    const overKey = keyOf(over);
    if (draggedKey === overKey) return;
    const items = draftLayout;
    const fromIdx = items.findIndex(i => keyOf(i) === draggedKey);
    if (fromIdx === -1) return;
    let blockSize = 1;
    if (items[fromIdx].kind === 'group') {
      let j = fromIdx + 1;
      while (j < items.length && items[j].kind === 'coupon') { blockSize += 1; j += 1; }
    }
    let insertBefore: number;
    if (over.kind === 'coupon' || drag.kind === 'group') {
      insertBefore = items.findIndex(i => keyOf(i) === overKey);
    } else {
      const gIdx = items.findIndex(i => keyOf(i) === overKey);
      let end = gIdx + 1;
      while (end < items.length && items[end].kind === 'coupon') end += 1;
      insertBefore = end;
    }
    const next = moveBlock(items, fromIdx, blockSize, insertBefore);
    const same = next.length === items.length && next.every((it, i) => keyOf(it) === keyOf(items[i]));
    if (!same) setDraftLayout(next);
  };

  const handleDragEnd = async () => {
    dragRef.current = null;
    if (!draftLayout) return;
    const items = draftLayout;
    setDraftLayout(null);
    let couponOrder = 0;
    let curGroup: number | null = null;
    const newGroups = [...couponGroups];
    const newCoupons = coupons.map(c => ({ ...c }));
    let gi = 0;
    for (const item of items) {
      if (item.kind === 'group') {
        curGroup = item.group.id;
        const idx = newGroups.findIndex(g => g.id === item.group.id);
        if (idx !== -1) newGroups[idx] = { ...newGroups[idx], sortOrder: gi };
        gi += 1;
      } else {
        const idx = newCoupons.findIndex(c => c.id === item.coupon.id);
        if (idx !== -1) { newCoupons[idx] = { ...newCoupons[idx], sortOrder: couponOrder, groupId: curGroup }; couponOrder += 1; }
      }
    }
    setCouponGroups(newGroups);
    setCoupons(newCoupons);
    let payloadGroup: number | null = null;
    const payload = items.map(item => {
      if (item.kind === 'group') { payloadGroup = item.group.id; return { type: 'group' as const, id: item.group.id }; }
      return { type: 'coupon' as const, id: item.coupon.id, groupId: payloadGroup };
    });
    try { await adminApi('/api/admin/coupons/layout', 'PATCH', { layout: payload }); } catch { void refresh(); }
  };

  // Search / status filter applies to coupons; while filtering, show a flat list (drag is disabled).
  const filtering = search.trim() !== '' || filter !== 'all';
  const flatFiltered = useMemo(() => {
    if (!filtering) return [];
    const q = search.trim().toLowerCase();
    return coupons.filter(c => (!q || c.code.toLowerCase().includes(q))
      && (filter === 'all' || (filter === 'expired' ? isExpired(c) : !isExpired(c))));
  }, [coupons, search, filter, filtering]);
  const layout = draftLayout || buildLayout(coupons, couponGroups);
  const draggingKey = dragRef.current ? `${dragRef.current.kind === 'group' ? 'g' : 'c'}${dragRef.current.id}` : null;

  const renderCouponRow = (coupon: Coupon, draggable: boolean) => {
    const expanded = expandedCouponId === coupon.id;
    const expired = isExpired(coupon);
    return (
      <div key={coupon.id} className="border-b border-border/60 last:border-0">
        <div
          draggable={draggable}
          onDragStart={draggable ? () => handleDragStart({ kind: 'coupon', coupon }) : undefined}
          onDragOver={draggable ? e => handleDragOver(e, { kind: 'coupon', coupon }) : undefined}
          onDragEnd={draggable ? handleDragEnd : undefined}
          className={`group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/30 ${draggingKey === `c${coupon.id}` ? 'opacity-50' : ''}`}
        >
          <GripVertical className={`h-4 w-4 flex-shrink-0 text-muted-foreground ${draggable ? 'cursor-grab opacity-40 group-hover:opacity-100' : 'opacity-0'}`} />
          <span className="font-mono text-sm font-medium">{coupon.code}</span>
          <AdminBadge tone={expired ? 'danger' : 'success'}>{expired ? (coupon.active ? 'Expired' : 'Paused') : 'Active'}</AdminBadge>
          <span className="hidden text-xs text-muted-foreground sm:inline">{discountText(coupon)}</span>
          <span className="text-xs tabular-nums text-muted-foreground">{coupon.usedCount} / {coupon.maxUses || '∞'} used</span>
          <div className="flex-1" />
          <button type="button" onClick={() => setEditingCoupon(coupon)} className={adminCls.btnGhost}>Edit</button>
          <button type="button" onClick={() => setExpandedCouponId(expanded ? null : coupon.id)} className={adminCls.btnGhost} aria-label="Details">
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
        {expanded && (
          <dl className="grid grid-cols-2 gap-4 bg-muted/20 px-11 py-4 text-sm md:grid-cols-4">
            {[
              ['Starts', coupon.startDate ? format(new Date(coupon.startDate), 'MMM d, yyyy') : 'Immediately'],
              ['Expires', coupon.expiresAt ? format(new Date(coupon.expiresAt), 'MMM d, yyyy') : 'Never'],
              ['Discount', discountText(coupon)],
              ['Usage limit', coupon.maxUses || 'Unlimited'],
              ['One use per user', coupon.oneTimePerUser ? 'Yes' : 'No'],
              ['Only for plan', coupon.restrictedToPlan || 'All plans'],
              ['Only for email', coupon.restrictedToEmail || 'Anyone'],
              ['Group', couponGroups.find(g => g.id === coupon.groupId)?.name || 'No group'],
            ].map(([k, v]) => (
              <div key={String(k)}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
        )}
      </div>
    );
  };

  const renderGroupRow = (item: Extract<LayoutItem, { kind: 'group' }>) => {
    const { group, coupons: gCoupons } = item;
    const expanded = expandedGroupIds.has(group.id);
    const Icon = GROUP_ICONS[group.icon || ''] || Tag;
    return (
      <div key={`g${group.id}`} className="border-b border-border/60 last:border-0">
        <div
          draggable
          onDragStart={() => handleDragStart(item)}
          onDragOver={e => handleDragOver(e, item)}
          onDragEnd={handleDragEnd}
          className={`group flex select-none items-center gap-3 bg-muted/20 px-4 py-3 ${draggingKey === `g${group.id}` ? 'opacity-50' : ''}`}
        >
          <GripVertical className="h-4 w-4 flex-shrink-0 cursor-grab text-muted-foreground opacity-40 group-hover:opacity-100" />
          <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: group.color || '#6b7280' }} />
          <Icon className="h-4 w-4 text-muted-foreground" />
          <button type="button" onClick={() => setExpandedGroupIds(prev => { const n = new Set(prev); n.has(group.id) ? n.delete(group.id) : n.add(group.id); return n; })} className="text-sm font-medium hover:underline">
            {group.name}
          </button>
          <AdminBadge>{gCoupons.length} coupon{gCoupons.length === 1 ? '' : 's'}</AdminBadge>
          <div className="flex-1" />
          <button type="button" onClick={() => handleDeleteGroup(group.id)} className={adminCls.btnGhost} aria-label="Delete group"><Trash2 className="h-4 w-4" /></button>
          <button type="button" onClick={() => openEditGroup(group)} className={adminCls.btnGhost}>Edit</button>
          <button type="button" onClick={() => setExpandedGroupIds(prev => { const n = new Set(prev); n.has(group.id) ? n.delete(group.id) : n.add(group.id); return n; })} className={adminCls.btnGhost} aria-label="Toggle group">
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
        {expanded && (
          <div className="border-t border-border/60 pl-6">
            {gCoupons.length === 0
              ? <p className="px-4 py-3 text-xs text-muted-foreground">No coupons in this group yet. Drag one here, or pick the group when creating a coupon.</p>
              : gCoupons.map(c => renderCouponRow(c, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Coupons"
        description="Discount codes users enter at checkout. Group them by campaign and drag to set their order."
        actions={(
          <>
            <button type="button" onClick={() => { setGroupForm({ name: '', color: GROUP_COLORS[0], icon: 'tag' }); setGroupModal({ mode: 'add' }); }} className={adminCls.btnSecondary}>
              <Plus className="h-4 w-4" /> New group
            </button>
            <button type="button" onClick={() => setIsAdding(true)} className={adminCls.btnPrimary}><Plus className="h-4 w-4" /> New coupon</button>
          </>
        )}
      />

      <AdminCard padded={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-border/60 p-4">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search codes" className={`${adminCls.input} pl-9`} />
          </div>
          <AdminSegmented<CouponFilter> value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'expired', label: 'Expired or paused' }]} />
        </div>
        {loading && coupons.length === 0 && couponGroups.length === 0 ? (
          <div className="space-y-2 p-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : filtering ? (
          flatFiltered.length ? flatFiltered.map(c => renderCouponRow(c, false)) : <AdminEmpty icon={Ticket}>No coupons match these filters.</AdminEmpty>
        ) : layout.length ? (
          layout.map(item => (item.kind === 'group' ? renderGroupRow(item) : renderCouponRow(item.coupon, true)))
        ) : (
          <AdminEmpty icon={Ticket}>No coupons yet. Create your first coupon to get started.</AdminEmpty>
        )}
      </AdminCard>

      {groupModal && (
        <ModalShell
          narrow
          title={groupModal.mode === 'add' ? 'New group' : 'Edit group'}
          description="Groups keep related coupons together, e.g. one per campaign."
          onClose={() => setGroupModal(null)}
          onSubmit={handleSaveGroup}
          footer={(
            <>
              {groupModal.mode === 'edit' && (
                <button type="button" onClick={() => groupModal.id && handleDeleteGroup(groupModal.id)} className={adminCls.btnDanger}><Trash2 className="h-4 w-4" /> Delete</button>
              )}
              <button type="button" onClick={() => setGroupModal(null)} className={`${adminCls.btnSecondary} flex-1`}>Cancel</button>
              <button type="submit" className={`${adminCls.btnPrimary} flex-1`}>{groupModal.mode === 'add' ? 'Create group' : 'Save'}</button>
            </>
          )}
        >
          <div className="space-y-4">
            <div>
              <label className={adminCls.label}>Name</label>
              <input required type="text" placeholder="e.g. Summer campaign" className={adminCls.input} value={groupForm.name} onChange={e => setGroupForm({ ...groupForm, name: e.target.value })} />
            </div>
            <div>
              <label className={adminCls.label}>Color</label>
              <div className="flex flex-wrap items-center gap-2">
                {GROUP_COLORS.map(color => (
                  <button key={color} type="button" aria-label={color} onClick={() => setGroupForm({ ...groupForm, color })}
                    className={`h-7 w-7 rounded-full ring-offset-2 ring-offset-card ${groupForm.color === color ? 'ring-2 ring-primary' : ''}`} style={{ backgroundColor: color }} />
                ))}
              </div>
            </div>
            <div>
              <label className={adminCls.label}>Icon</label>
              <div className="flex flex-wrap items-center gap-2">
                {Object.entries(GROUP_ICONS).map(([key, Icon]) => (
                  <button key={key} type="button" onClick={() => setGroupForm({ ...groupForm, icon: key })}
                    className={`flex h-9 w-9 items-center justify-center rounded-lg border ${groupForm.icon === key ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>
                    <Icon className="h-4 w-4" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </ModalShell>
      )}

      {isAdding && (
        <ModalShell
          title="New coupon"
          description="Create a discount code users can enter at checkout."
          onClose={() => setIsAdding(false)}
          onSubmit={handleCreateCoupon}
          footer={(
            <>
              <button type="button" onClick={() => setIsAdding(false)} className={`${adminCls.btnSecondary} flex-1`}>Cancel</button>
              <button type="submit" className={`${adminCls.btnPrimary} flex-1`}>Create coupon</button>
            </>
          )}
        >
          <CouponFields value={newCoupon} onChange={setNewCoupon} groups={couponGroups} />
        </ModalShell>
      )}

      {editingCoupon && (
        <ModalShell
          title="Edit coupon"
          description="Changes apply to the next redemption; past redemptions are kept."
          onClose={() => setEditingCoupon(null)}
          onSubmit={handleUpdateCoupon}
          footer={(
            <>
              <button type="button" onClick={() => handleDeleteCoupon(editingCoupon.id)} className={adminCls.btnDanger}><Trash2 className="h-4 w-4" /> Delete</button>
              <button type="button" onClick={() => setEditingCoupon(null)} className={`${adminCls.btnSecondary} flex-1`}>Cancel</button>
              <button type="submit" className={`${adminCls.btnPrimary} flex-1`}>Save changes</button>
            </>
          )}
        >
          <CouponFields value={editingCoupon} onChange={v => setEditingCoupon(v)} groups={couponGroups} />
        </ModalShell>
      )}
    </div>
  );
};

export default AdminCouponsSection;

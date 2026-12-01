// Shapes returned by /api/admin/* endpoints (see server/routes/admin.ts).

export interface AdminStats {
  summary: {
    totalUsers: number;
    totalEarnings: number;
    activeSubscriptions: number;
    totalCouponsUsed: number;
    revenueThisMonth: number;
    newUsersThisWeek: number;
    newUsersThisMonth: number;
    activeUsers7d: number;
    openTickets: number;
    totalTickets: number;
    unreadMessages: number;
    couponsCreated: number;
  };
  recentTransactions: any[];
  recentRegistrations: any[];
  topCoupons: any[];
}

export interface Coupon {
  id: number;
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maxUses: number | null;
  usedCount: number;
  restrictedToEmail: string | null;
  restrictedToPlan: string | null;
  startDate: string | null;
  expiresAt: string | null;
  oneTimePerUser: boolean;
  active: boolean;
  sortOrder: number;
  groupId: number | null;
  createdAt: string;
}

export interface CouponGroup {
  id: number;
  name: string;
  color: string;
  icon: string | null;
  sortOrder: number;
  createdAt: string;
}

export interface UserRow {
  id: number;
  name: string;
  email: string;
  tier: string;
  status: string;
  location: string | null;
  language: string;
  createdAt: string;
  lastActiveAt: string | null;
  avatarUrl: string | null;
}

export type LayoutItem =
  | { kind: 'group'; group: CouponGroup; coupons: Coupon[] }
  | { kind: 'coupon'; coupon: Coupon };

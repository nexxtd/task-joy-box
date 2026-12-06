import { Router, Response } from 'express';
import { db } from '../db.js';
import { users, workspaces, transactions, coupons, couponGroups, couponRedemptions, systemSettings, tasks, goals, boards, habits, labels, taskAttachments, deepFocusSessions, whiteboards, whiteboardItems, aiRequests, checklists, supportTickets, ticketMessages, boardSnapshots, noteSnapshots, goalSnapshots, habitSnapshots, dashboardWidgetUsage, dashboardUsageEvents, userSettings, milestones, pendingUserChanges, userNotifications, emailBroadcasts, projects, projectMembers } from '../../shared/schema.js';
import { eq, sql, desc, and, inArray, count, gte } from 'drizzle-orm';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { isAdmin as isAdminEmail } from '../lib/adminUtils.js';
import { invalidateSettingCache, getSettingNumber, validatePasswordPolicy } from '../lib/settings.js';
import { SETTINGS_KEYS } from '../../shared/settingsKeys.js';
import { normalizeLanguageCode } from '../lib/language.js';
import { sendEmail } from '../lib/email.js';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import path from 'path';
import fs from 'fs';

const router = Router();

// Apply admin protection to all routes in this file.
// The admin check uses the account's CURRENT email from the database (same as
// /api/auth/me, which decides whether the Admin Panel link shows). Checking only
// the email baked into the session JWT made the page answer "Access denied" for
// admins whose session predates an email change or used a different casing.
router.use(requireAuth);
router.use(async (req: AuthRequest, res: Response, next) => {
  try {
    if (!(process.env.ADMIN_EMAILS || '').trim()) {
      console.error('CRITICAL: ADMIN_EMAILS not configured');
      return res.status(403).json({ error: 'No administrators are configured on this server (ADMIN_EMAILS is empty).' });
    }
    let email = req.userEmail || '';
    if (req.userId) {
      const [row] = await db.select({ email: users.email }).from(users).where(eq(users.id, req.userId)).limit(1);
      if (row?.email) email = row.email;
    }
    if (!isAdminEmail(email) && !isAdminEmail(req.userEmail || '')) {
      return res.status(403).json({ error: 'Access denied: Admin privileges required' });
    }
    next();
  } catch (error) {
    console.error('Admin check failed:', error);
    res.status(500).json({ error: 'Could not verify admin access' });
  }
});

const ALLOWED_TICKET_MIMES = [
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml',
  'application/pdf', 'text/plain', 'text/csv', 'application/zip', 'application/x-zip-compressed',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/markdown',
];
const ALLOWED_TICKET_EXT = /\.(jpe?g|png|gif|webp|svg|pdf|txt|csv|md|zip|docx?)$/i;

const ticketStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = process.env.VERCEL === '1' ? path.join('/tmp', 'uploads', 'tickets') : path.join(process.cwd(), 'uploads', 'tickets');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '') || '';
    cb(null, unique + ext);
  },
});

const uploadTicket = multer({
  storage: ticketStorage,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_TICKET_MIMES.includes(file.mimetype) || ALLOWED_TICKET_EXT.test(file.originalname)) cb(null, true);
    else cb(new Error('File type not allowed'));
  },
});

async function deleteTicketContent(ticketId: number) {
  try {
    const msgs = await db.select({ attachmentUrl: ticketMessages.attachmentUrl }).from(ticketMessages).where(eq(ticketMessages.ticketId, ticketId));
    for (const m of msgs as any[]) {
      if (m.attachmentUrl) {
        const fileName = path.basename(m.attachmentUrl);
        const candidates = [
          path.join(process.cwd(), 'uploads', 'tickets', fileName),
          path.join('/tmp', 'uploads', 'tickets', fileName),
          path.join(process.cwd(), 'uploads', fileName),
          path.join('/tmp', 'uploads', fileName),
        ];
        for (const p of candidates) {
          try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch {}
        }
      }
    }
    await db.delete(ticketMessages).where(eq(ticketMessages.ticketId, ticketId));
  } catch (e) {
    console.error('Failed to delete ticket content', e);
  }
}

// Dashboard Statistics
router.get('/stats', async (req: AuthRequest, res: Response) => {
  // Each query falls back to an empty result so one failing metric (e.g. a
  // missing column on an older database) can't stop the whole Admin page.
  const safe = async <T,>(run: () => PromiseLike<T>, fallback: T): Promise<T> => {
    try { return await run(); } catch (e) { console.warn('Admin stats query failed:', (e as any)?.message || e); return fallback; }
  };
  try {
    // Total Users
    const [userCount] = await safe(() => db.select({ count: sql<number>`count(*)` }).from(users), [] as any[]);

    // Total Earnings
    const [earnings] = await safe(() => db.select({
      total: sql<number>`sum(amount)`
    }).from(transactions).where(eq(transactions.status, 'completed')), [] as any[]);

    // Earnings this month
    const [monthEarnings] = await safe(() => db.select({
      total: sql<number>`sum(amount)`
    }).from(transactions).where(and(eq(transactions.status, 'completed'), sql`created_at >= date_trunc('month', NOW())`)), [] as any[]);

    // Active Subscriptions
    const [activeSubs] = await safe(() => db.select({
      count: sql<number>`count(*)`
    }).from(users).where(eq(users.subscriptionStatus, 'active')), [] as any[]);

    // Coupon Usage
    const [couponUses] = await safe(() => db.select({
      total: sql<number>`sum(used_count)`
    }).from(coupons), [] as any[]);

    // New users this week / month
    const [newWeek] = await safe(() => db.select({ count: sql<number>`count(*)` }).from(users).where(sql`created_at >= NOW() - INTERVAL '7 days'`), [] as any[]);
    const [newMonth] = await safe(() => db.select({ count: sql<number>`count(*)` }).from(users).where(sql`created_at >= date_trunc('month', NOW())`), [] as any[]);

    // Active users in the last 7 days
    const [active7d] = await safe(() => db.select({ count: sql<number>`count(*)` }).from(users).where(sql`last_active_at >= NOW() - INTERVAL '7 days'`), [] as any[]);

    // Ticket stats
    const [openTickets] = await safe(() => db.select({ count: sql<number>`count(*)` }).from(supportTickets).where(sql`status != 'closed'`), [] as any[]);
    const [totalTickets] = await safe(() => db.select({ count: sql<number>`count(*)` }).from(supportTickets), [] as any[]);
    const [unreadMessages] = await safe(() => db.select({ count: sql<number>`count(*)` }).from(ticketMessages).where(and(eq(ticketMessages.senderType, 'user'), eq(ticketMessages.readByStaff, false))), [] as any[]);

    // Coupons created
    const [couponsCreated] = await safe(() => db.select({ count: sql<number>`count(*)` }).from(coupons), [] as any[]);

    // Recent Transactions (with user names)
    const recentTransactions = await safe(() => db.select({
      id: transactions.id,
      userId: transactions.userId,
      amount: transactions.amount,
      currency: transactions.currency,
      status: transactions.status,
      provider: transactions.provider,
      createdAt: transactions.createdAt,
      userName: users.name,
      userEmail: users.email,
      plan: users.subscriptionTier,
    })
      .from(transactions)
      .leftJoin(users, eq(transactions.userId, users.id))
      .orderBy(desc(transactions.createdAt))
      .limit(8), [] as any[]);

    // Recent registrations
    const recentRegistrations = await safe(() => db.select({
      id: users.id,
      name: users.name,
      email: users.email,
      tier: users.subscriptionTier,
      createdAt: users.createdAt,
    }).from(users).orderBy(desc(users.createdAt)).limit(6), [] as any[]);

    // Top coupons by usage
    const topCoupons = await safe(() => db.select({
      id: coupons.id,
      code: coupons.code,
      discountType: coupons.discountType,
      discountValue: coupons.discountValue,
      usedCount: coupons.usedCount,
      maxUses: coupons.maxUses,
    }).from(coupons).orderBy(desc(coupons.usedCount)).limit(5), [] as any[]);

    res.json({
      summary: {
        totalUsers: userCount?.count ?? 0,
        totalEarnings: (earnings?.total || 0) / 100, // Assuming cents to dollars
        activeSubscriptions: activeSubs?.count ?? 0,
        totalCouponsUsed: couponUses?.total || 0,
        revenueThisMonth: (monthEarnings?.total || 0) / 100,
        newUsersThisWeek: newWeek?.count ?? 0,
        newUsersThisMonth: newMonth?.count ?? 0,
        activeUsers7d: active7d?.count ?? 0,
        openTickets: openTickets?.count ?? 0,
        totalTickets: totalTickets?.count ?? 0,
        unreadMessages: unreadMessages?.count ?? 0,
        couponsCreated: couponsCreated?.count ?? 0,
      },
      recentTransactions,
      recentRegistrations,
      topCoupons,
    });
  } catch (error) {
    console.error('Failed to fetch admin stats:', error);
    res.status(500).json({ error: 'Failed to fetch dashboard statistics' });
  }
});

// Coupon Management
router.get('/coupons', async (req: AuthRequest, res: Response) => {
  try {
    const allCoupons = await db.select().from(coupons).orderBy(coupons.sortOrder, desc(coupons.createdAt));
    res.json(allCoupons);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch coupons' });
  }
});

router.post('/coupons', async (req: AuthRequest, res: Response) => {
  try {
    const { code, discountType, discountValue, maxUses, restrictedToEmail, restrictedToPlan, startDate, expiresAt, oneTimePerUser, groupId } = req.body;

    const [newCoupon] = await db.insert(coupons).values({
      code: code.toUpperCase(),
      discountType,
      discountValue,
      maxUses: maxUses || null,
      restrictedToEmail: restrictedToEmail || null,
      restrictedToPlan: restrictedToPlan || null,
      startDate: startDate || null,
      expiresAt: expiresAt || null,
      oneTimePerUser: oneTimePerUser || false,
      active: true,
      groupId: groupId || null,
    }).returning();

    res.json(newCoupon);
  } catch (error) {
    console.error('Failed to create coupon:', error);
    res.status(500).json({ error: 'Failed to create coupon. Code might already exist.' });
  }
});

router.delete('/coupons/:id', async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(coupons).where(eq(coupons.id, parseInt(req.params.id)));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete coupon' });
  }
});

// NOTE: /coupons/reorder and /coupons/layout MUST be registered before /coupons/:id

// Apply a full layout (groups + coupons in a single flat ordered list).
// Each item: { type: 'group', id } | { type: 'coupon', id, groupId }
// Coupon sortOrder is assigned by list position; groups sort by their position among groups.
router.patch('/coupons/layout', async (req: AuthRequest, res: Response) => {
  try {
    const { layout } = req.body;
    if (!Array.isArray(layout)) {
      return res.status(400).json({ error: 'layout must be an array' });
    }

    let couponOrder = 0;
    let groupOrder = 0;
    for (const item of layout) {
      if (item?.type === 'group') {
        await db.update(couponGroups).set({ sortOrder: groupOrder++ }).where(eq(couponGroups.id, item.id));
      } else if (item?.type === 'coupon') {
        await db.update(coupons).set({ sortOrder: couponOrder++, groupId: item.groupId || null }).where(eq(coupons.id, item.id));
      }
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Failed to apply coupon layout:', error);
    res.status(500).json({ error: 'Failed to apply coupon layout' });
  }
});

router.patch('/coupons/reorder', async (req: AuthRequest, res: Response) => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'orderedIds must be an array' });
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await db.update(coupons).set({ sortOrder: i }).where(eq(coupons.id, orderedIds[i]));
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Failed to reorder coupons:', error);
    res.status(500).json({ error: 'Failed to reorder coupons' });
  }
});

router.patch('/coupons/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { code, discountType, discountValue, maxUses, restrictedToEmail, restrictedToPlan, startDate, expiresAt, oneTimePerUser, active, groupId } = req.body;
    const couponId = parseInt(req.params.id);

    const updateData: any = {};
    if (discountType !== undefined) updateData.discountType = discountType;
    if (discountValue !== undefined) updateData.discountValue = discountValue;
    if (maxUses !== undefined) updateData.maxUses = maxUses || null;
    if (restrictedToEmail !== undefined) updateData.restrictedToEmail = restrictedToEmail || null;
    if (restrictedToPlan !== undefined) updateData.restrictedToPlan = restrictedToPlan || null;
    if (startDate !== undefined) updateData.startDate = startDate || null;
    if (expiresAt !== undefined) updateData.expiresAt = expiresAt || null;
    if (oneTimePerUser !== undefined) updateData.oneTimePerUser = oneTimePerUser || false;
    if (active !== undefined) updateData.active = active;
    if (code) updateData.code = code.toUpperCase();
    if (groupId !== undefined) updateData.groupId = groupId || null;

    await db.update(coupons).set(updateData).where(eq(coupons.id, couponId));

    res.json({ success: true });
  } catch (error) {
    console.error('Failed to update coupon:', error);
    res.status(500).json({ error: 'Failed to update coupon' });
  }
});

// Coupon Groups
router.get('/coupon-groups', async (req: AuthRequest, res: Response) => {
  try {
    const groups = await db.select().from(couponGroups).orderBy(couponGroups.sortOrder, desc(couponGroups.createdAt));
    res.json(groups);
  } catch (error) {
    console.error('Failed to fetch coupon groups:', error);
    res.status(500).json({ error: 'Failed to fetch coupon groups' });
  }
});

router.post('/coupon-groups', async (req: AuthRequest, res: Response) => {
  try {
    const { name, color, icon } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: 'Group name required' });

    const [group] = await db.insert(couponGroups).values({
      name: name.trim(),
      color: color || 'hsl(var(--muted-foreground))',
      icon: icon || null,
    }).returning();

    res.json(group);
  } catch (error) {
    console.error('Failed to create coupon group:', error);
    res.status(500).json({ error: 'Failed to create coupon group' });
  }
});

router.patch('/coupon-groups/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { name, color, icon } = req.body;
    const groupId = parseInt(req.params.id);

    const updateData: any = {};
    if (name !== undefined) updateData.name = name.trim();
    if (color !== undefined) updateData.color = color;
    if (icon !== undefined) updateData.icon = icon || null;

    await db.update(couponGroups).set(updateData).where(eq(couponGroups.id, groupId));
    res.json({ success: true });
  } catch (error) {
    console.error('Failed to update coupon group:', error);
    res.status(500).json({ error: 'Failed to update coupon group' });
  }
});

router.delete('/coupon-groups/:id', async (req: AuthRequest, res: Response) => {
  try {
    const groupId = parseInt(req.params.id);
    await db.update(coupons).set({ groupId: null }).where(eq(coupons.groupId, groupId));
    await db.delete(couponGroups).where(eq(couponGroups.id, groupId));
    res.json({ success: true });
  } catch (error) {
    console.error('Failed to delete coupon group:', error);
    res.status(500).json({ error: 'Failed to delete coupon group' });
  }
});

// System Settings (Feature Flags & Prices) — every key here is consumed by the
// app: maintenance_mode gates the whole UI, prices feed /api/payment/pricing,
// feature_*_tier gate AI/workspaces/whiteboards/deep-focus, signup_open and
// min_password_length/trial_days/default_language/session_timeout_hours affect
// auth, free_tier_*_limit cap creation, max_attachment_mb limits uploads and
// support_contact_email is shown on the Support page.
router.get('/settings', async (req: AuthRequest, res: Response) => {
  try {
    const settings = await db.select().from(systemSettings);
    res.json(settings);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch system settings' });
  }
});

router.patch('/settings', async (req: AuthRequest, res: Response) => {
  try {
    const { key } = req.body;
    let value: string = req.body?.value == null ? '' : String(req.body.value);

    if (!key || typeof key !== 'string') {
      return res.status(400).json({ error: 'Setting key is required' });
    }

    // Typed keys from shared/settingsKeys.ts (referral / XP / streak / plan limits)
    // must be non-negative numbers, and the level table a JSON array of increasing numbers.
    const isTypedKey = (Object.values(SETTINGS_KEYS) as string[]).includes(key) || /^limits\.(free|premium|pro)\./.test(key);
    if (isTypedKey && value.trim() !== '') {
      value = value.trim();
      if (key === SETTINGS_KEYS.xpLevelThresholds) {
        let arr: unknown;
        try { arr = JSON.parse(value.startsWith('[') ? value : `[${value}]`); } catch { arr = null; }
        if (!Array.isArray(arr) || arr.length < 2 || !arr.every((n, i) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && (i === 0 || n > (arr as number[])[i - 1]))) {
          return res.status(400).json({ error: 'Level thresholds must be a list of increasing numbers, e.g. 0, 50, 150, 300' });
        }
        value = JSON.stringify(arr);
      } else {
        const n = Number(value);
        if (!Number.isFinite(n) || n < 0) {
          return res.status(400).json({ error: `"${key}" must be a number of 0 or more` });
        }
        if (/Pct$/.test(key) && n > 100) {
          return res.status(400).json({ error: 'Percentages must be between 0 and 100' });
        }
      }
    }

    // Check if setting exists
    const existing = await db.select().from(systemSettings).where(eq(systemSettings.key, key)).limit(1);

    if (existing.length > 0) {
      await db.update(systemSettings)
        .set({ value, updatedAt: sql`NOW()` })
        .where(eq(systemSettings.key, key));
    } else {
      await db.insert(systemSettings).values({ key, value, description: null });
    }

    invalidateSettingCache();

    res.json({ success: true, key, value });
  } catch (error) {
    console.error('Failed to update setting:', error);
    res.status(500).json({ error: 'Failed to update setting' });
  }
});

// User Management (Briefly for the dashboard list)
router.get('/users', async (req: AuthRequest, res: Response) => {
  try {
    const allUsers = await db.select({
      id: users.id,
      name: users.name,
      email: users.email,
      tier: users.subscriptionTier,
      status: users.subscriptionStatus,
      location: users.location,
      createdAt: users.createdAt,
      updatedAt: users.updatedAt,
      lastActiveAt: users.lastActiveAt,
      avatarUrl: users.avatarUrl,
    }).from(users).orderBy(desc(users.createdAt)).limit(200);

    const usersWithLanguage = (() => {
      // Batch settings lookup in one query instead of N+1 per-user selects.
      return (async () => {
        const ids = allUsers.map(u => u.id);
        const settingsRows = ids.length
          ? await db.select({ userId: userSettings.userId, language: userSettings.language })
              .from(userSettings).where(inArray(userSettings.userId, ids))
          : [];
        const langByUser = new Map(settingsRows.map(r => [r.userId, r.language]));
        return allUsers.map(u => ({
          ...u,
          lastActiveAt: u.lastActiveAt ?? u.updatedAt ?? u.createdAt,
          language: langByUser.get(u.id) || 'en',
        }));
      })();
    })();

    res.json(await usersWithLanguage);
  } catch (error) {
    console.error('Failed to fetch users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// General user profile update (name, email, tier, status, location, language)
router.patch('/users/:id', async (req: AuthRequest, res: Response) => {
  try {
    const userId = parseInt(req.params.id);
    const { name, email, tier, status, location, language, password } = req.body;

    if (!name && email === undefined && tier === undefined && status === undefined && location === undefined && language === undefined && password === undefined) {
      return res.status(400).json({ error: 'Nothing to update' });
    }

    const userExists = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    if (!userExists.length) return res.status(404).json({ error: 'User not found' });

    if (email !== undefined) {
      const duplicate = await db.select({ id: users.id }).from(users)
        .where(and(eq(users.email, email), sql`id != ${userId}`)).limit(1);
      if (duplicate.length) return res.status(400).json({ error: 'Email already in use' });
    }

    if (tier !== undefined && !['free', 'pro', 'premium'].includes(tier)) {
      return res.status(400).json({ error: 'Invalid tier' });
    }
    if (status !== undefined && !['active', 'inactive', 'trialing'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    if (password !== undefined) {
      const pwError = typeof password === 'string' ? await validatePasswordPolicy(password) : 'Password must be text';
      if (pwError) return res.status(400).json({ error: pwError });
    }

    const updateData: any = {};
    if (name !== undefined) updateData.name = name.trim();
    if (email !== undefined) updateData.email = email.trim();
    if (password !== undefined) updateData.passwordHash = await bcrypt.hash(password, 12);
    if (tier !== undefined) {
      updateData.subscriptionTier = tier;
      updateData.subscriptionStatus = tier === 'free' && status === undefined ? 'inactive' : (status || (tier === 'free' ? 'inactive' : 'active'));
    }
    if (status !== undefined) updateData.subscriptionStatus = status;
    if (location !== undefined) updateData.location = location || null;

    await db.update(users).set(updateData).where(eq(users.id, userId));

    if (language !== undefined) {
      const languageCode = normalizeLanguageCode(language);
      const existing = await db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1);
      if (existing.length > 0) {
        await db.update(userSettings).set({ language: languageCode }).where(eq(userSettings.userId, userId));
      } else {
        await db.insert(userSettings).values({ userId, language: languageCode });
      }
    }

    const [updated] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    res.json(updated);
  } catch (error) {
    console.error('Failed to update user:', error);
    res.status(500).json({ error: 'Failed to update user' });
  }
});

router.patch('/users/:id/tier', async (req: AuthRequest, res: Response) => {
  try {
    const { tier } = req.body;
    if (!['free', 'pro', 'premium'].includes(tier)) {
      return res.status(400).json({ error: 'Invalid tier' });
    }

    await db.update(users)
      .set({ subscriptionTier: tier, subscriptionStatus: tier === 'free' ? 'inactive' : 'active' })
      .where(eq(users.id, parseInt(req.params.id)));

    res.json({ success: true, tier });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update user tier' });
  }
});

router.post('/users/:id/request-change', async (req: AuthRequest, res: Response) => {
  try {
    const userId = parseInt(req.params.id);
    const adminId = req.userId!;
    const { changeType, payload } = req.body;
    if (!changeType || !payload) return res.status(400).json({ error: 'changeType and payload required' });
    if (!['email', 'password', 'subscription', 'tier', 'general'].includes(changeType)) {
      return res.status(400).json({ error: 'Invalid changeType' });
    }
    const userExists = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    if (!userExists.length) return res.status(404).json({ error: 'User not found' });

    if (payload.email) {
      const dup = await db.select({ id: users.id }).from(users).where(and(eq(users.email, payload.email), sql`id != ${userId}`)).limit(1);
      if (dup.length) return res.status(400).json({ error: 'Email already in use' });
    }
    if (payload.password) {
      const pwError = typeof payload.password === 'string' ? await validatePasswordPolicy(payload.password) : 'Password must be text';
      if (pwError) return res.status(400).json({ error: pwError });
    }

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const [pending] = await db.insert(pendingUserChanges).values({
      userId,
      adminId,
      changeType,
      payload: JSON.stringify(payload),
      status: 'pending',
      expiresAt: expiresAt.toISOString() as any,
    } as any).returning();

    const titleMap: Record<string, string> = {
      email: 'Confirm email change',
      password: 'Confirm password change',
      subscription: 'Confirm subscription change',
      tier: 'Confirm plan change',
      general: 'Confirm account change',
    };
    const msgMap: Record<string, string> = {
      email: `Admin wants to change your email to "${payload.email}". Approve or deny. Auto-approves in 24h if no action.`,
      password: `Admin wants to change your password. Approve or deny. Auto-approves in 24h if no action.`,
      subscription: `Admin wants to change your subscription to "${payload.tier || payload.status}". Approve or deny. Auto-approves in 24h.`,
      tier: `Admin wants to change your plan to "${payload.tier}". Approve or deny. Auto-approves in 24h.`,
      general: `Admin requested changes to your account. Approve or deny. Auto-approves in 24h.`,
    };

    await db.insert(userNotifications).values({
      userId,
      type: 'pending_change',
      title: titleMap[changeType] || 'Confirm account change',
      message: msgMap[changeType] || 'Admin requested a change to your account.',
      data: JSON.stringify({ pendingId: (pending as any).id, changeType, payload }),
      read: false,
    } as any);

    res.json({ success: true, pendingId: (pending as any).id, expiresAt });
  } catch (error) {
    console.error('Failed to create pending change', error);
    res.status(500).json({ error: 'Failed to create request' });
  }
});

// Fetch tasks for a specific user (admin view)
router.get('/users/:id/tasks', async (req: AuthRequest, res: Response) => {
  try {
    const userId = parseInt(req.params.id);
    const userBoards = await db.select({ id: boards.id }).from(boards).where(eq(boards.userId, userId));
    const boardIds = userBoards.map(b => b.id);
    if (boardIds.length === 0) return res.json([]);
    const userTasks = await db.select().from(tasks).where(inArray(tasks.boardId, boardIds)).orderBy(desc(tasks.createdAt));
    res.json(userTasks);
  } catch (error) {
    console.error('Failed to fetch user tasks:', error);
    res.status(500).json({ error: 'Failed to fetch user tasks' });
  }
});

// Fetch goals for a specific user (admin view)
router.get('/users/:id/goals', async (req: AuthRequest, res: Response) => {
  try {
    const userId = parseInt(req.params.id);
    const userGoals = await db.select().from(goals).where(eq(goals.userId, userId)).orderBy(desc(goals.updatedAt));
    res.json(userGoals);
  } catch (error) {
    console.error('Failed to fetch user goals:', error);
    res.status(500).json({ error: 'Failed to fetch user goals' });
  }
});

// ---- TICKET MANAGEMENT ----

router.get('/tickets', async (req: AuthRequest, res: Response) => {
  try {
    const allTickets = await db.select({
      id: supportTickets.id,
      type: supportTickets.type,
      subject: supportTickets.subject,
      status: supportTickets.status,
      staffReplied: supportTickets.staffReplied,
      createdAt: supportTickets.createdAt,
      updatedAt: supportTickets.updatedAt,
      closedAt: supportTickets.closedAt,
      userId: supportTickets.userId,
      userName: users.name,
      userEmail: users.email,
      userSubscriptionTier: users.subscriptionTier,
    })
      .from(supportTickets)
      .leftJoin(users, eq(supportTickets.userId, users.id))
      .orderBy(desc(supportTickets.updatedAt));

    // Single aggregate query instead of one COUNT per ticket (N+1).
    const ticketIds = allTickets.map(t => t.id);
    const unreadRows = ticketIds.length
      ? await db.select({ ticketId: ticketMessages.ticketId, count: sql<number>`count(*)` })
          .from(ticketMessages)
          .where(and(
            inArray(ticketMessages.ticketId, ticketIds),
            eq(ticketMessages.senderType, 'user'),
            eq(ticketMessages.readByStaff, false),
          ))
          .groupBy(ticketMessages.ticketId)
      : [];
    const unreadByTicket = new Map(unreadRows.map(r => [r.ticketId, Number(r.count)]));
    const ticketsWithUnread = allTickets.map(t => ({ ...t, unreadCount: unreadByTicket.get(t.id) ?? 0 }));

    res.json(ticketsWithUnread);
  } catch (error) {
    console.error('Failed to fetch tickets:', error);
    res.status(500).json({ error: 'Failed to fetch tickets' });
  }
});

// Staff-started conversation: opens a ticket for a user with the first message
// already written by staff (used by "Start conversation" buttons, e.g. on a
// creator application). Answers { ticket, url } where url deep-links the admin
// dashboard straight to the new ticket.
router.post('/tickets', async (req: AuthRequest, res: Response) => {
  try {
    const userId = Number(req.body?.userId);
    const subject = String(req.body?.subject || '').trim().slice(0, 200);
    const message = String(req.body?.message || '').trim();
    const rawType = String(req.body?.type || 'support');
    const type = ['support', 'bug', 'suggestion', 'report', 'creator', 'referral'].includes(rawType) ? rawType : 'support';
    if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ error: 'A valid userId is required' });
    if (!subject) return res.status(400).json({ error: 'A subject is required' });
    const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const [ticket] = await db.insert(supportTickets).values({ userId, type, subject, status: 'open', staffReplied: !!message }).returning();
    if (message) {
      await db.insert(ticketMessages).values({
        ticketId: ticket.id, senderId: req.userId!, senderType: 'staff', message, readByUser: false, readByStaff: true,
      });
    }
    try {
      await db.insert(userNotifications).values({
        userId,
        type: 'support_ticket',
        title: 'The Planora team sent you a message',
        message: subject,
        data: JSON.stringify({ ticketId: ticket.id }),
        read: false,
      } as any);
    } catch { /* notification is best-effort */ }
    res.status(201).json({ ticket, url: `/admin?section=tickets&ticket=${ticket.id}` });
  } catch (error) {
    console.error('Failed to create ticket:', error);
    res.status(500).json({ error: 'Failed to create ticket' });
  }
});

router.get('/tickets/:id/messages', async (req: AuthRequest, res: Response) => {
  try {
    const ticketId = parseInt(req.params.id);
    if (!Number.isInteger(ticketId) || ticketId <= 0) return res.status(404).json({ error: 'Not found' });
    const ticket = await db.select().from(supportTickets).where(eq(supportTickets.id, ticketId)).limit(1);
    if (!ticket.length) return res.status(404).json({ error: 'Not found' });

    const messages = await db.select({
      id: ticketMessages.id,
      ticketId: ticketMessages.ticketId,
      senderId: ticketMessages.senderId,
      senderType: ticketMessages.senderType,
      message: ticketMessages.message,
      readByUser: ticketMessages.readByUser,
      readByStaff: ticketMessages.readByStaff,
      createdAt: ticketMessages.createdAt,
      senderName: users.name,
      attachmentUrl: ticketMessages.attachmentUrl,
      attachmentName: ticketMessages.attachmentName,
      attachmentType: ticketMessages.attachmentType,
      attachmentSize: ticketMessages.attachmentSize,
    })
      .from(ticketMessages)
      .leftJoin(users, eq(ticketMessages.senderId, users.id))
      .where(eq(ticketMessages.ticketId, ticketId))
      .orderBy(ticketMessages.createdAt);

    await db.update(ticketMessages)
      .set({ readByStaff: true })
      .where(and(eq(ticketMessages.ticketId, ticketId), eq(ticketMessages.senderType, 'user')));

    res.json({ ticket: ticket[0], messages });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

router.post('/tickets/:id/messages', uploadTicket.single('file'), async (req: any, res: Response) => {
  try {
    const ticketId = parseInt(req.params.id);
    const message = (req.body?.message || '').trim();
    const file = req.file as Express.Multer.File | undefined;
    if (!message && !file) return res.status(400).json({ error: 'Message or file is required' });

    const ticket = await db.select().from(supportTickets).where(eq(supportTickets.id, ticketId)).limit(1);
    if (!ticket.length) {
      if (file) fs.unlink(file.path, () => {});
      return res.status(404).json({ error: 'Not found' });
    }

    if (file) {
      const maxMb = await getSettingNumber('max_attachment_mb', 25);
      if (file.size > maxMb * 1024 * 1024) {
        fs.unlink(file.path, () => {});
        return res.status(400).json({ error: `File too large. Max ${maxMb}MB` });
      }
    }

    let attachmentUrl: string | null = null;
    let attachmentName: string | null = null;
    let attachmentType: string | null = null;
    let attachmentSize: number | null = null;
    if (file) {
      attachmentUrl = `/uploads/tickets/${path.basename(file.path)}`;
      attachmentName = file.originalname;
      attachmentType = file.mimetype;
      attachmentSize = file.size;
    }

    await db.insert(ticketMessages).values({
      ticketId,
      senderId: req.userId!,
      senderType: 'staff',
      message: message || (file ? `[Attachment] ${file.originalname}` : ''),
      readByUser: false,
      readByStaff: true,
      attachmentUrl,
      attachmentName,
      attachmentType,
      attachmentSize,
    });

    if (!ticket[0].staffReplied) {
      await db.update(supportTickets)
        .set({ staffReplied: true, updatedAt: sql`NOW()` })
        .where(eq(supportTickets.id, ticketId));
    } else {
      await db.update(supportTickets)
        .set({ updatedAt: sql`NOW()` })
        .where(eq(supportTickets.id, ticketId));
    }

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to send message' });
  }
});

router.patch('/tickets/:id/status', async (req: AuthRequest, res: Response) => {
  try {
    const ticketId = parseInt(req.params.id);
    const { status } = req.body;

    if (!['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const updateData: any = { status, updatedAt: sql`NOW()` };
    if (status === 'closed') {
      updateData.closedAt = new Date().toISOString();
    }

    await db.update(supportTickets)
      .set(updateData)
      .where(eq(supportTickets.id, ticketId));
    res.json({ success: true, status });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update ticket status' });
  }
});

router.patch('/tickets/:id/close', async (req: AuthRequest, res: Response) => {
  try {
    const ticketId = parseInt(req.params.id);
    await db.update(supportTickets)
      .set({ status: 'closed', closedAt: new Date().toISOString(), updatedAt: sql`NOW()` })
      .where(eq(supportTickets.id, ticketId));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to close ticket' });
  }
});

// ---- ENHANCED USER DETAILS ----

type StatsPeriod = 'all' | '6m' | '3m' | '1m' | '1w' | '1d';
const statsPeriods = new Set<StatsPeriod>(['all', '6m', '3m', '1m', '1w', '1d']);

function statsPeriodStart(period: StatsPeriod): number | null {
  if (period === 'all') return null;
  const start = new Date();
  if (period === '6m') start.setMonth(start.getMonth() - 6);
  else if (period === '3m') start.setMonth(start.getMonth() - 3);
  else if (period === '1m') start.setMonth(start.getMonth() - 1);
  else if (period === '1w') start.setDate(start.getDate() - 7);
  else start.setDate(start.getDate() - 1);
  return start.getTime();
}

function snapshotItems(snapshot: string | undefined): any[] {
  if (!snapshot) return [];
  try {
    const data = JSON.parse(snapshot);
    return Array.isArray(data?.tasks) ? data.tasks : [];
  } catch { return []; }
}

function inStatsPeriod(value: unknown, since: number | null): boolean {
  if (since === null) return true;
  if (!value) return false;
  const time = new Date(String(value)).getTime();
  return Number.isFinite(time) && time >= since && time <= Date.now();
}

router.get('/users/:id/full-details', async (req: AuthRequest, res: Response) => {
  try {
    const userId = parseInt(req.params.id);
    const requestedPeriod = String(req.query.period || 'all');
    if (!statsPeriods.has(requestedPeriod as StatsPeriod)) {
      return res.status(400).json({ error: 'Invalid statistics period' });
    }
    const period = requestedPeriod as StatsPeriod;
    const since = statsPeriodStart(period);
    const inPeriod = (value: unknown) => inStatsPeriod(value, since);

    const [userRow] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!userRow) return res.status(404).json({ error: 'User not found' });

    const [userSettingsRow] = await db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1);

    const userBoards = await db.select({ id: boards.id }).from(boards).where(eq(boards.userId, userId));
    const boardIds = userBoards.map(b => b.id);

    // Projects live in their own tables (owned + member). Counting boards
    // here was wrong — it reported e.g. 1 project when the user had many.
    const ownedProjects = await db.select({ id: projects.id, createdAt: projects.createdAt }).from(projects).where(eq(projects.ownerId, userId));
    const memberRows = await db.select({ projectId: projectMembers.projectId, createdAt: projectMembers.createdAt }).from(projectMembers).where(eq(projectMembers.userId, userId));
    const projectIds = Array.from(new Set([
      ...ownedProjects.map(p => p.id),
      ...memberRows.map(m => m.projectId),
    ]));
    const projectCount = new Set([
      ...ownedProjects.filter(p => inPeriod(p.createdAt)).map(p => p.id),
      ...memberRows.filter(m => inPeriod(m.createdAt)).map(m => m.projectId),
    ]).size;

    // The current Tasks page persists its board in board_snapshots. The SQL
    // tasks table belongs to an older flow and does not reflect current edits.
    const [snapshotRow] = await db.select().from(boardSnapshots).where(eq(boardSnapshots.userId, userId)).orderBy(desc(boardSnapshots.updatedAt)).limit(1);
    const taskRows = snapshotItems(snapshotRow?.snapshot).filter(t => inPeriod(t.createdAt));

    const [goalSnapshotRow] = await db.select().from(goalSnapshots).where(eq(goalSnapshots.userId, userId)).orderBy(desc(goalSnapshots.updatedAt)).limit(1);
    const [habitSnapshotRow] = await db.select().from(habitSnapshots).where(eq(habitSnapshots.userId, userId)).orderBy(desc(habitSnapshots.updatedAt)).limit(1);
    const goalRows = (goalSnapshotRow ? snapshotItems(goalSnapshotRow.snapshot) : await db.select().from(goals).where(eq(goals.userId, userId))).filter(g => inPeriod(g.createdAt));
    const allHabitRows = habitSnapshotRow ? snapshotItems(habitSnapshotRow.snapshot) : await db.select().from(habits).where(eq(habits.userId, userId));
    const habitRows = allHabitRows.filter(h => inPeriod(h.createdAt));
    // Notes live in the note-board snapshot (same Task model as tasks: images,
    // attachments, checklists, subtasks, labels). The legacy `notes` table is
    // not written by the app, so all note stats must come from the snapshot.
    const [noteSnapshotRow] = await db.select().from(noteSnapshots).where(eq(noteSnapshots.userId, userId)).orderBy(desc(noteSnapshots.updatedAt)).limit(1);
    const noteTasks = snapshotItems(noteSnapshotRow?.snapshot).filter(t => inPeriod(t.createdAt));
    const noteStats = (() => {
      const total = noteTasks.length;
      const completed = noteTasks.filter(t => t.completed || t.status === 'completed').length;
      let images = 0, files = 0, checklists = 0, checklistItems = 0, checklistItemsDone = 0;
      let subtasks = 0, subtasksDone = 0, tagAssignments = 0, inProjects = 0;
      let withImages = 0, withFiles = 0, withChecklists = 0, withSubtasks = 0, withTags = 0;
      const distinctTags = new Set<string>();
      for (const t of noteTasks) {
        const imgs = Array.isArray(t.images) ? t.images.length : 0;
        const fls = Array.isArray(t.attachments) ? t.attachments.length : 0;
        images += imgs; files += fls;
        if (imgs > 0) withImages += 1;
        if (fls > 0) withFiles += 1;
        // Mirror the app: a checklist literally titled "subtasks" is legacy
        // subtask storage, not a real checklist.
        const lists = Array.isArray(t.checklists) ? t.checklists : [];
        const legacy = lists.find((l: any) => String(l?.title || '').toLowerCase().trim() === 'subtasks');
        const realLists = lists.filter((l: any) => l !== legacy);
        const effSubtasks = (Array.isArray(t.subtasks) && t.subtasks.length > 0)
          ? t.subtasks
          : (Array.isArray(legacy?.items) ? legacy.items : []);
        subtasks += effSubtasks.length;
        subtasksDone += effSubtasks.filter((s: any) => s?.completed).length;
        if (effSubtasks.length > 0) withSubtasks += 1;
        checklists += realLists.length;
        if (realLists.length > 0) withChecklists += 1;
        for (const l of realLists) {
          const items = Array.isArray(l?.items) ? l.items : [];
          checklistItems += items.length;
          checklistItemsDone += items.filter((i: any) => i?.completed).length;
        }
        const lbs = Array.isArray(t.labels) ? t.labels : [];
        tagAssignments += lbs.length;
        if (lbs.length > 0) withTags += 1;
        for (const lb of lbs) {
          const key = String(lb?.name || '').trim().toLowerCase();
          if (key) distinctTags.add(key);
        }
        if (t.projectId != null) inProjects += 1;
      }
      return {
        total, completed, active: Math.max(0, total - completed),
        images, files, checklists, checklistItems, checklistItemsDone, subtasks, subtasksDone,
        tagAssignments, distinctTags: distinctTags.size, inProjects, personal: Math.max(0, total - inProjects),
        withImages, withFiles, withChecklists, withSubtasks, withTags,
      };
    })();
    const focusRows = (await db.select().from(deepFocusSessions).where(eq(deepFocusSessions.userId, userId))).filter(f => inPeriod(f.createdAt));
    const allWhiteboardRows = await db.select().from(whiteboards).where(eq(whiteboards.userId, userId));
    const whiteboardRows = allWhiteboardRows.filter(w => inPeriod(w.createdAt));
    const aiRows = (await db.select().from(aiRequests).where(eq(aiRequests.userId, userId))).filter(a => inPeriod(a.createdAt));
    const milestoneRows = projectIds.length > 0
      ? await db.select({ id: milestones.id, createdAt: milestones.createdAt }).from(milestones)
        .where(inArray(milestones.projectId, projectIds))
      : [];
    const ticketRows = (await db.select().from(supportTickets).where(eq(supportTickets.userId, userId))).filter(t => inPeriod(t.createdAt));
    const redemptions = (await db.select({ couponId: couponRedemptions.couponId, createdAt: couponRedemptions.createdAt }).from(couponRedemptions).where(eq(couponRedemptions.userId, userId))).filter(r => inPeriod(r.createdAt));
    const userTransactions = (await db.select().from(transactions).where(eq(transactions.userId, userId))).filter(t => inPeriod(t.createdAt));
    const widgetUsage = period === 'all'
      ? await db.select().from(dashboardWidgetUsage).where(eq(dashboardWidgetUsage.userId, userId))
      : await db.select({ widgetType: dashboardUsageEvents.widgetType, count: sql<number>`count(*)` })
          .from(dashboardUsageEvents)
          .where(and(eq(dashboardUsageEvents.userId, userId), gte(dashboardUsageEvents.createdAt, new Date(since!).toISOString())))
          .groupBy(dashboardUsageEvents.widgetType);

    const whiteboardIds = allWhiteboardRows.map(w => w.id);
    const wbItemRows = whiteboardIds.length > 0
      ? await db.select({ type: whiteboardItems.type, createdAt: whiteboardItems.createdAt }).from(whiteboardItems).where(inArray(whiteboardItems.whiteboardId, whiteboardIds))
      : [];

    const completedGoals = goalRows.filter(g => g.completed || g.status === 'completed').length;
    const totalHabitCompletions = allHabitRows.reduce((sum, h) => {
      try {
        const days = Array.isArray(h.completedDays) ? h.completedDays : JSON.parse(String(h.completedDays || '[]'));
        return sum + (Array.isArray(days) ? days.filter(inPeriod).length : 0);
      } catch { return sum; }
    }, 0);
    const maxStreak = habitRows.reduce((max, h) => Math.max(max, h.streak || 0), 0);

    const wbCounts: Record<string, number> = {};
    wbItemRows.filter(item => inPeriod(item.createdAt)).forEach(item => { wbCounts[item.type] = (wbCounts[item.type] || 0) + 1; });

    // Granular task content from the latest board snapshot (subtasks, checklists, images, attachments)
    let snapshotCounts = { subtasks: 0, checklistLists: 0, checklistItems: 0, images: 0, attachments: 0, labels: 0, overdue: 0 };
    taskRows.forEach((t: any) => {
      if (!t.completed && t.status !== 'completed' && t.dueDate && new Date(String(t.dueDate)).getTime() < Date.now()) snapshotCounts.overdue += 1;
      const lists = Array.isArray(t.checklists) ? t.checklists : [];
      const legacy = lists.find((l: any) => String(l?.title || '').trim().toLowerCase() === 'subtasks');
      const realLists = lists.filter((l: any) => l !== legacy);
      snapshotCounts.subtasks += Array.isArray(t.subtasks) && t.subtasks.length ? t.subtasks.length : (Array.isArray(legacy?.items) ? legacy.items.length : 0);
      snapshotCounts.checklistLists += realLists.length;
      realLists.forEach((cl: any) => { snapshotCounts.checklistItems += Array.isArray(cl.items) ? cl.items.length : 0; });
      snapshotCounts.images += Array.isArray(t.images) ? t.images.length : 0;
      snapshotCounts.attachments += Array.isArray(t.attachments) ? t.attachments.length : 0;
      snapshotCounts.labels += Array.isArray(t.labels) ? t.labels.length : 0;
    });

    const totalFocusMinutes = focusRows.reduce((sum, f) => sum + (f.durationMinutes || 0), 0);
    const completedFocus = focusRows.filter(f => f.completed).length;
    const totalSpentCents = userTransactions.filter(t => t.status === 'completed').reduce((sum, t) => sum + (t.amount || 0), 0);
    const openUserTickets = ticketRows.filter(t => t.status !== 'closed').length;

    const widgetUsageMap: Record<string, number> = {};
    widgetUsage.forEach(w => {
      if (!w.widgetType.startsWith('ui:')) widgetUsageMap[w.widgetType] = (widgetUsageMap[w.widgetType] || 0) + (Number(w.count) || 0);
    });

    // Per-button UI usage: widgetType `ui:<page>:<feature>` -> {page: {feature: count}}.
    // Tracked per button press (not just per page visit) via src/lib/usage.ts.
    const uiUsage: Record<string, Record<string, number>> = {};
    for (const w of widgetUsage) {
      const t = String((w as any).widgetType || '');
      if (!t.startsWith('ui:')) continue;
      const parts = t.split(':');
      if (parts.length < 3) continue;
      const page = (parts[1] || 'unknown').toLowerCase();
      const feature = parts.slice(2).join(':').toLowerCase();
      uiUsage[page] = uiUsage[page] || {};
      uiUsage[page][feature] = ((uiUsage[page][feature]) || 0) + (Number((w as any).count) || 0);
    }

    res.json({
      user: {
        id: userRow.id,
        name: userRow.name,
        email: userRow.email,
        tier: userRow.subscriptionTier,
        status: userRow.subscriptionStatus,
        location: userRow.location,
        language: userSettingsRow?.language || 'en',
        avatarUrl: userRow.avatarUrl,
        createdAt: userRow.createdAt,
        lastActiveAt: userRow.lastActiveAt,
        subscriptionEndsAt: userRow.subscriptionEndsAt,
      },
      stats: {
        tasks: taskRows.length,
        completedTasks: taskRows.filter(t => t.completed || t.status === 'completed').length,
        goals: goalRows.length,
        completedGoals,
        habits: habitRows.length,
        notes: noteStats.total,
      },
      featureUsage: {
        tasks: {
          total: taskRows.length,
          completed: taskRows.filter(t => t.completed || t.status === 'completed').length,
          overdue: snapshotCounts.overdue,
          subtasks: snapshotCounts.subtasks,
          checklists: snapshotCounts.checklistLists,
          checklistItems: snapshotCounts.checklistItems,
          images: snapshotCounts.images,
          attachments: snapshotCounts.attachments,
          labels: snapshotCounts.labels,
          deepFocusSessions: focusRows.length,
        },
        projects: {
          boards: projectCount,
          milestones: milestoneRows.filter(m => inPeriod(m.createdAt)).length,
          whiteboards: whiteboardRows.length,
        },
        goals: {
          total: goalRows.length,
          completed: completedGoals,
        },
        habits: {
          total: habitRows.length,
          totalCompletions: totalHabitCompletions,
          highestStreak: maxStreak,
        },
        notes: {
          total: noteStats.total,
          completed: noteStats.completed,
          active: noteStats.active,
          images: noteStats.images,
          notesWithImages: noteStats.withImages,
          files: noteStats.files,
          notesWithFiles: noteStats.withFiles,
          checklists: noteStats.checklists,
          checklistItems: noteStats.checklistItems,
          checklistItemsDone: noteStats.checklistItemsDone,
          notesWithChecklists: noteStats.withChecklists,
          subtasks: noteStats.subtasks,
          subtasksDone: noteStats.subtasksDone,
          notesWithSubtasks: noteStats.withSubtasks,
          tagAssignments: noteStats.tagAssignments,
          distinctTags: noteStats.distinctTags,
          notesWithTags: noteStats.withTags,
          inProjects: noteStats.inProjects,
          personal: noteStats.personal,
        },
        whiteboard: {
          whiteboardsCreated: whiteboardRows.length,
          items: wbCounts,
        },
        ai: {
          totalMessages: aiRows.length,
        },
        focus: {
          sessions: focusRows.length,
          totalMinutes: totalFocusMinutes,
          completed: completedFocus,
        },
        dashboard: {
          widgets: widgetUsageMap,
        },
        // Per-button presses per page (Dashboard, Insights, Tasks, Projects,
        // Notes, Settings, AI Assistant, Support). Same depth as Insights.
        uiUsage,
        insights: {
          widgets: widgetUsageMap,
          buttonPresses: uiUsage['insights'] || {},
        },
        tasksPage: {
          buttonPresses: uiUsage['tasks'] || {},
        },
        projectsPage: {
          buttonPresses: uiUsage['projects'] || {},
        },
        notesPage: {
          buttonPresses: uiUsage['notes'] || {},
        },
        settingsPage: {
          buttonPresses: uiUsage['settings'] || {},
        },
        aiAssistant: {
          buttonPresses: uiUsage['ai-assistant'] || uiUsage['ai'] || {},
        },
        supportPage: {
          buttonPresses: uiUsage['support'] || {},
        },
        dashboardPage: {
          buttonPresses: uiUsage['dashboard'] || {},
        },
        engagement: {
          tickets: ticketRows.length,
          openTickets: openUserTickets,
          couponsRedeemed: redemptions.length,
          transactions: userTransactions.length,
          totalSpent: totalSpentCents / 100,
        },
      },
    });
  } catch (error) {
    console.error('Failed to fetch full user details:', error);
    res.status(500).json({ error: 'Failed to fetch user details' });
  }
});

// ---- BULK EMAIL / BROADCAST (admin only) ----
// Audience variables: tier (free/pro/premium), status (active/inactive/trialing),
// verified (verified/unverified), activeWithin (7d/30d/inactive_30d), search (name/email).
// Message supports {{name}}, {{first_name}}, {{email}}, {{tier}}, {{status}}.

const BROADCAST_CAP = 2000;

function normalizeAudience(input: any) {
  const tier = typeof input?.tier === 'string' ? input.tier.toLowerCase() : 'all';
  const status = typeof input?.status === 'string' ? input.status.toLowerCase() : 'all';
  const verified = typeof input?.verified === 'string' ? input.verified.toLowerCase() : 'all';
  const activeWithin = typeof input?.activeWithin === 'string' ? input.activeWithin.toLowerCase() : 'all';
  const search = typeof input?.search === 'string' ? input.search.trim().slice(0, 100) : '';
  const joinedWithin = typeof input?.joinedWithin === 'string' ? input.joinedWithin.toLowerCase() : 'all';
  // Query strings arrive as 'true'/'false'; JSON bodies as booleans. Default: honour opt-outs.
  const respectOptOut = !(input?.respectOptOut === false || input?.respectOptOut === 'false');
  const exclude = String(input?.exclude ?? '').split(/[\s,;]+/).map((e: string) => e.trim().toLowerCase()).filter((e: string) => e.includes('@')).slice(0, 500);
  return {
    joinedWithin: ['all', '7d', '30d', '90d'].includes(joinedWithin) ? joinedWithin : 'all',
    respectOptOut,
    exclude,
    tier: ['all', 'free', 'pro', 'premium'].includes(tier) ? tier : 'all',
    status: ['all', 'active', 'inactive', 'trialing'].includes(status) ? status : 'all',
    verified: ['all', 'verified', 'unverified'].includes(verified) ? verified : 'all',
    activeWithin: ['all', '7d', '30d', 'inactive_30d'].includes(activeWithin) ? activeWithin : 'all',
    search,
  };
}

function audienceConditions(f: ReturnType<typeof normalizeAudience>) {
  const conds: any[] = [];
  if (f.tier !== 'all') conds.push(eq(users.subscriptionTier, f.tier));
  if (f.status !== 'all') conds.push(eq(users.subscriptionStatus, f.status));
  if (f.verified === 'verified') conds.push(eq(users.emailVerified, true));
  if (f.verified === 'unverified') conds.push(eq(users.emailVerified, false));
  if (f.activeWithin === '7d') conds.push(sql`last_active_at >= NOW() - INTERVAL '7 days'`);
  if (f.activeWithin === '30d') conds.push(sql`last_active_at >= NOW() - INTERVAL '30 days'`);
  if (f.activeWithin === 'inactive_30d') conds.push(sql`(last_active_at IS NULL OR last_active_at < NOW() - INTERVAL '30 days')`);
  if (f.joinedWithin === '7d') conds.push(sql`users.created_at >= NOW() - INTERVAL '7 days'`);
  if (f.joinedWithin === '30d') conds.push(sql`users.created_at >= NOW() - INTERVAL '30 days'`);
  if (f.joinedWithin === '90d') conds.push(sql`users.created_at >= NOW() - INTERVAL '90 days'`);
  // Users who switched off email notifications in Settings are skipped.
  if (f.respectOptOut) conds.push(sql`NOT EXISTS (SELECT 1 FROM user_settings us WHERE us.user_id = users.id AND us.email_notifs = false)`);
  if (f.exclude.length) conds.push(sql`lower(users.email) NOT IN (${sql.join(f.exclude.map(e => sql`${e}`), sql`, `)})`);
  if (f.search) {
    const like = `%${f.search.replace(/[%_\\]/g, '')}%`;
    conds.push(sql`(users.name ILIKE ${like} OR users.email ILIKE ${like})`);
  }
  return conds;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderTemplate(tpl: string, u: { name: string; email: string; tier: string; status: string }): string {
  const firstName = (u.name || '').trim().split(/\s+/)[0] || u.name || 'there';
  return tpl.replace(/\{\{\s*(name|first_name|firstname|email|tier|plan|status)\s*\}\}/gi, (m, key) => {
    const k = String(key).toLowerCase();
    if (k === 'name') return u.name || 'there';
    if (k === 'first_name' || k === 'firstname') return firstName;
    if (k === 'email') return u.email || '';
    if (k === 'tier' || k === 'plan') return u.tier || 'free';
    if (k === 'status') return u.status || '';
    return m;
  });
}

interface BroadcastStyle { greeting: boolean; ctaLabel: string; ctaUrl: string }

function normalizeStyle(input: any): BroadcastStyle {
  const ctaUrl = typeof input?.ctaUrl === 'string' ? input.ctaUrl.trim().slice(0, 500) : '';
  const ctaLabel = typeof input?.ctaLabel === 'string' ? input.ctaLabel.trim().slice(0, 60) : '';
  const okUrl = /^https?:\/\/[^\s"'<>]+$/i.test(ctaUrl);
  return { greeting: input?.greeting === true, ctaLabel: okUrl ? (ctaLabel || 'Open the app') : '', ctaUrl: okUrl ? ctaUrl : '' };
}

/** Escaped text with **bold** and bare https links made clickable. */
function formatBody(text: string): string {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" style="color:#4f46e5">$1</a>')
    .replace(/\n/g, '<br>');
}

function plainText(name: string, message: string, style: BroadcastStyle): string {
  return (style.greeting ? `Hi ${name || 'there'},\n\n` : '') + message + (style.ctaUrl ? `\n\n${style.ctaLabel}: ${style.ctaUrl}` : '');
}

function broadcastHtml(recipientName: string, messageText: string, style: BroadcastStyle = { greeting: false, ctaLabel: '', ctaUrl: '' }): string {
  const safeName = escapeHtml(recipientName || 'there');
  const body = formatBody(messageText);
  const cta = style.ctaUrl
    ? `<p style="margin:20px 0 0"><a href="${escapeHtml(style.ctaUrl)}" style="display:inline-block;background-color:#6366f1;background-image:linear-gradient(135deg,#6366f1,#a855f7);color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px">${escapeHtml(style.ctaLabel)}</a></p>`
    : '';
  return `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111">`
    + (style.greeting ? `<p style="font-size:15px;margin:0 0 12px">Hi ${safeName},</p>` : '')
    + `<div style="font-size:14px;line-height:1.65;white-space:normal">${body}</div>`
    + cta
    + `<p style="font-size:11px;color:#999;margin-top:24px;border-top:1px solid #eee;padding-top:12px">You receive this because you have an account with us. Manage email preferences in Settings → Notifications.</p>`
    + `</div>`;
}

async function fetchAudience(f: ReturnType<typeof normalizeAudience>, limit = BROADCAST_CAP) {
  const conds = audienceConditions(f);
  const rows = await db.select({
    id: users.id,
    name: users.name,
    email: users.email,
    tier: users.subscriptionTier,
    status: users.subscriptionStatus,
  }).from(users).where(conds.length ? and(...conds) : undefined).orderBy(desc(users.createdAt)).limit(limit);
  return rows.map(r => ({
    id: r.id,
    name: r.name || '',
    email: r.email || '',
    tier: (r.tier || 'free').toLowerCase(),
    status: (r.status || 'inactive').toLowerCase(),
  }));
}

// Preview counts + sample for the admin UI
router.get('/email-audience', async (req: AuthRequest, res: Response) => {
  try {
    const f = normalizeAudience(req.query);
    const recipients = await fetchAudience(f, BROADCAST_CAP);
    const breakdown: Record<string, number> = { free: 0, pro: 0, premium: 0 };
    for (const r of recipients) {
      if (r.tier in breakdown) breakdown[r.tier]++;
      else breakdown[r.tier] = (breakdown[r.tier] || 0) + 1;
    }
    res.json({
      filter: f,
      total: recipients.length,
      capped: recipients.length >= BROADCAST_CAP,
      breakdown,
      sample: recipients.slice(0, 10),
    });
  } catch (error) {
    console.error('Failed to fetch email audience:', error);
    res.status(500).json({ error: 'Failed to fetch audience' });
  }
});

// Recent broadcasts (history)
router.get('/broadcasts', async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db.select().from(emailBroadcasts).orderBy(desc(emailBroadcasts.createdAt)).limit(20);
    res.json(rows);
  } catch (error) {
    // Table may not exist yet on older DBs — return empty instead of failing the dashboard
    console.error('Failed to fetch broadcasts:', error);
    res.json([]);
  }
});

// Send a test email to a single address (resolves variables against first matching user)
router.post('/broadcast-test', async (req: AuthRequest, res: Response) => {
  try {
    const f = normalizeAudience(req.body);
    const { subject, message, testEmail } = req.body || {};
    if (!testEmail || typeof testEmail !== 'string' || !testEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid testEmail required' });
    }
    if (!subject || typeof subject !== 'string' || !subject.trim()) {
      return res.status(400).json({ error: 'Subject required' });
    }
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Message required' });
    }
    const style = normalizeStyle(req.body);
    const recipients = await fetchAudience(f, 1);
    const sample = recipients[0] || { name: 'there', email: testEmail, tier: 'free', status: '' };
    const resolvedSubject = renderTemplate(subject.slice(0, 200), sample as any);
    const resolvedMessage = renderTemplate(message.slice(0, 20000), sample as any);
    const ok = await sendEmail({
      to: testEmail.trim(),
      subject: resolvedSubject,
      html: broadcastHtml(sample.name, resolvedMessage, style),
      text: plainText(sample.name, resolvedMessage, style),
    });
    if (!ok) return res.status(500).json({ error: 'Failed to send test email — check email provider settings' });
    res.json({ success: true, sentTo: testEmail.trim() });
  } catch (error) {
    console.error('Failed to send test broadcast:', error);
    res.status(500).json({ error: 'Failed to send test email' });
  }
});

// Send bulk email to the whole filtered audience
router.post('/broadcast-email', async (req: AuthRequest, res: Response) => {
  try {
    const f = normalizeAudience(req.body);
    const { subject, message } = req.body || {};
    if (!subject || typeof subject !== 'string' || !subject.trim()) {
      return res.status(400).json({ error: 'Subject required' });
    }
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Message required' });
    }
    if (subject.length > 200) return res.status(400).json({ error: 'Subject too long (max 200 chars)' });
    if (message.length > 20000) return res.status(400).json({ error: 'Message too long (max 20000 chars)' });

    const style = normalizeStyle(req.body);
    const recipients = await fetchAudience(f, BROADCAST_CAP);
    if (recipients.length === 0) return res.status(400).json({ error: 'No users match this audience' });

    let sent = 0;
    const failures: string[] = [];
    for (const r of recipients) {
      if (!r.email || !r.email.includes('@')) { failures.push(`${r.name || r.id}: invalid email`); continue; }
      try {
        const resolvedSubject = renderTemplate(subject.trim(), r);
        const resolvedMessage = renderTemplate(message.trim(), r);
        const ok = await sendEmail({
          to: r.email,
          subject: resolvedSubject,
          html: broadcastHtml(r.name, resolvedMessage, style),
          text: plainText(r.name, resolvedMessage, style),
        });
        if (ok) sent++;
        else failures.push(r.email);
      } catch (e: any) {
        failures.push(`${r.email}: ${e?.message || 'send failed'}`);
      }
    }

    // Record history (best effort)
    let broadcastId: number | null = null;
    try {
      const [row] = await db.insert(emailBroadcasts).values({
        subject: subject.trim().slice(0, 200),
        message: message.trim().slice(0, 20000),
        audienceFilter: JSON.stringify({ ...f, style }),
        recipientCount: recipients.length,
        sentCount: sent,
        failedCount: recipients.length - sent,
        createdBy: req.userId || null,
      } as any).returning({ id: emailBroadcasts.id });
      broadcastId = (row as any)?.id ?? null;
    } catch (e) {
      console.error('Failed to record broadcast history:', e);
    }

    res.json({
      success: true,
      broadcastId,
      total: recipients.length,
      sent,
      failed: recipients.length - sent,
      failures: failures.slice(0, 20),
    });
  } catch (error) {
    console.error('Failed to send broadcast:', error);
    res.status(500).json({ error: 'Failed to send broadcast' });
  }
});

export default router;

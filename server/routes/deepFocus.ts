import { Router } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { db } from '../db.js';
import { deepFocusSessions, users } from '../../shared/schema.js';
import { eq, desc, sql } from 'drizzle-orm';
import { getSetting } from '../lib/settings.js';
import { tierRank } from '../lib/tier.js';
import { resolveEffectiveUserPlan } from '../lib/orgLifecycle.js';
import { recordFocusXp } from '../lib/xp.js';
import { isAdmin } from '../lib/adminUtils.js';

const router = Router();

async function requireFocusTier(req: AuthRequest, res: any): Promise<boolean> {
  const requiredTier = (await getSetting('feature_deepfocus_tier', 'free')) || 'free';
  if (requiredTier === 'free') return true;
  const effectivePlan = await resolveEffectiveUserPlan(req.userId!);
  const userTier = effectivePlan.tier;
  const active = ['active', 'trialing'].includes(effectivePlan.status);
  if (tierRank(userTier) < tierRank(requiredTier) || !active) {
    res.status(403).json({
      error: 'Feature locked',
      message: `${requiredTier.charAt(0).toUpperCase() + requiredTier.slice(1)} or higher subscription required for Deep Focus`,
      currentTier: userTier,
      requiredTier,
    });
    return false;
  }
  return true;
}

router.get('/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const sessions = await db
      .select()
      .from(deepFocusSessions)
      .where(eq(deepFocusSessions.userId, userId))
      .orderBy(desc(deepFocusSessions.createdAt));
    res.json(sessions);
  } catch (err) {
    console.error('Error fetching deep focus sessions:', err);
    res.status(500).json({ error: 'Failed to fetch sessions' });
  }
});

router.get('/sessions/today', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    // Client passes Date#getTimezoneOffset() so "today" and the streak follow
    // the user's local day rather than the server's UTC day.
    const rawTz = Number(req.query.tz);
    const tzOffsetMin = Number.isFinite(rawTz) && Math.abs(rawTz) <= 14 * 60 ? rawTz : 0;

    const sessions = await db
      .select()
      .from(deepFocusSessions)
      .where(eq(deepFocusSessions.userId, userId))
      .orderBy(desc(deepFocusSessions.createdAt));

    const toMs = (value: string) => {
      const s = String(value).replace(' ', 'T');
      return Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`);
    };
    const localDay = (ms: number) => new Date(ms - tzOffsetMin * 60000).toISOString().slice(0, 10);
    const today = localDay(Date.now());

    const minutesByDay = new Map<string, number>();
    for (const s of sessions) {
      const ms = toMs(s.createdAt);
      if (!Number.isFinite(ms)) continue;
      const day = localDay(ms);
      minutesByDay.set(day, (minutesByDay.get(day) || 0) + s.durationMinutes);
    }
    const todaySessions = sessions.filter(s => {
      const ms = toMs(s.createdAt);
      return Number.isFinite(ms) && localDay(ms) === today;
    });
    const totalMinutes = todaySessions.reduce((acc, s) => acc + s.durationMinutes, 0);

    // Streak: consecutive local days with at least one session, ending today
    // (or yesterday, so the streak isn't shown as broken before today's first session).
    const DAY = 86400000;
    let cursor = Date.now();
    if (!minutesByDay.has(today)) cursor -= DAY;
    let streakDays = 0;
    while (minutesByDay.has(localDay(cursor))) {
      streakDays += 1;
      cursor -= DAY;
    }

    const last7 = Array.from({ length: 7 }, (_, i) => {
      const day = localDay(Date.now() - (6 - i) * DAY);
      return { date: day, minutes: minutesByDay.get(day) || 0 };
    });

    res.json({
      sessions: todaySessions.length,
      minutes: totalMinutes,
      totalMinutes,
      sessionsCompleted: todaySessions.filter(s => s.completed).length,
      streakDays,
      last7,
    });
  } catch (err) {
    console.error('Error fetching today deep focus stats:', err);
    res.status(500).json({ error: 'Failed to fetch today stats' });
  }
});

router.post('/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (!(await requireFocusTier(req, res))) return;
    const userId = req.userId!;
    const { taskId, taskName, durationMinutes, completed } = req.body;

    if (!taskName || typeof durationMinutes !== 'number') {
      return res.status(400).json({ error: 'taskName and durationMinutes are required' });
    }

    const [session] = await db
      .insert(deepFocusSessions)
      .values({
        userId,
        taskId: taskId || null,
        taskName,
        durationMinutes,
        completed: !!completed,
      })
      .returning();

    if (!isAdmin(req.userEmail ?? '')) return res.status(201).json(session);

    // The Pet preview is only available to site administrators.
    const fullSession = typeof req.body.fullSession === 'boolean' ? req.body.fullSession : !!completed;
    const xp = await recordFocusXp(userId, session.id, durationMinutes, fullSession);
    res.status(201).json({ ...session, xpAwarded: xp.awarded, xp });
  } catch (err) {
    console.error('Error saving deep focus session:', err);
    res.status(500).json({ error: 'Failed to save session' });
  }
});

export default router;

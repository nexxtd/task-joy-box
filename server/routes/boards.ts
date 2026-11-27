import { Router, Response } from 'express';
import { db } from '../db.js';
import { boardSnapshots } from '../../shared/schema.js';
import { eq, desc, and, ne } from 'drizzle-orm';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { SERVER_PLAN_LIMITS } from '../lib/tier.js';
import { resolveEffectiveUserPlan } from '../lib/orgLifecycle.js';
import { applySnapshotXp, loadLatestSnapshotItems } from '../lib/xp.js';

const router = Router();

// Plan limits must never reject a whole snapshot: that silently stopped ALL
// edits (renames, moves, tags, completions) from persisting once a user was
// over the limit. Only NEW active items (ids not present in the previously
// stored snapshot) beyond the remaining allowance are held back; everything
// else — including edits/moves/completions/reopens of existing items — saves.
function capNewActiveItems(prevItems: any[], nextItems: any[], limit: number): { items: any[]; dropped: number } {
  const isActive = (t: any) => !(t?.completed || t?.status === 'completed');
  const prevIds = new Set(prevItems.map((t: any) => String(t?.id)));
  const existingActive = nextItems.filter((t: any) => isActive(t) && prevIds.has(String(t?.id))).length;
  let allowance = Math.max(0, limit - existingActive);
  let dropped = 0;
  const items = nextItems.filter((t: any) => {
    if (!t || typeof t !== 'object' || !isActive(t) || prevIds.has(String(t.id))) return true;
    if (allowance > 0) { allowance -= 1; return true; }
    dropped += 1;
    return false;
  });
  return { items, dropped };
}

// Get user's latest board snapshot
router.get('/snapshot', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const [snapshot] = await db.select()
      .from(boardSnapshots)
      .where(eq(boardSnapshots.userId, userId))
      .orderBy(desc(boardSnapshots.updatedAt))
      .limit(1);

    if (!snapshot) {
      return res.json({ board: null });
    }

    try {
      res.json({ board: JSON.parse(snapshot.snapshot) });
    } catch {
      console.error('Failed to parse board snapshot');
      res.json({ board: null });
    }
  } catch (error) {
    console.error('Failed to fetch board snapshot:', error);
    res.json({ board: null });
  }
});

// Save board snapshot
router.post('/snapshot', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { boardData } = req.body;
    if (!boardData) {
      return res.status(400).json({ error: 'Invalid board data' });
    }

    const effectivePlan = await resolveEffectiveUserPlan(userId);
    const tier = effectivePlan.tier;

    // Auto-delete completed tasks based on tier: Free 5 days, Premium 30 days, Pro never
    const autoDeleteDays = SERVER_PLAN_LIMITS.taskAutoDeleteDays[tier];
    if (Number.isFinite(autoDeleteDays) && Array.isArray(boardData.tasks)) {
      const cutoffMs = Date.now() - autoDeleteDays * 24 * 60 * 60 * 1000;
      boardData.tasks = boardData.tasks.filter((task: any) => {
        const isDone = Boolean(task.completed || task.status === 'completed');
        if (!isDone) return true;
        const ts = new Date(task.completedAt || task.updatedAt || task.createdAt || 0).getTime();
        return ts >= cutoffMs;
      });
    }

    // Active tasks limit: Free 25, Premium 100, Pro unlimited. Only blocks NEW
    // active tasks beyond the limit (compared to the stored snapshot).
    let droppedForLimit = 0;
    const maxActiveTasks = SERVER_PLAN_LIMITS.activeTasks[tier];
    if (Number.isFinite(maxActiveTasks) && Array.isArray(boardData.tasks)) {
      const [prev] = await db.select()
        .from(boardSnapshots)
        .where(eq(boardSnapshots.userId, userId))
        .orderBy(desc(boardSnapshots.updatedAt))
        .limit(1);
      let prevTasks: any[] = [];
      try {
        const parsed = prev ? JSON.parse(prev.snapshot) : null;
        prevTasks = Array.isArray(parsed?.tasks) ? parsed.tasks : [];
      } catch { prevTasks = []; }
      const capped = capNewActiveItems(prevTasks, boardData.tasks, maxActiveTasks);
      boardData.tasks = capped.items;
      droppedForLimit = capped.dropped;
    }

    // XP: diff against the stored snapshot (must be read before the insert).
    const xpPrevTasks = await loadLatestSnapshotItems('task', userId);

    // Insert first, then prune older rows, so a failed insert can never leave
    // the user with no snapshot at all (the old delete-then-insert could).
    const [inserted] = await db.insert(boardSnapshots).values({
      userId,
      snapshot: JSON.stringify(boardData),
    }).returning({ id: boardSnapshots.id });
    if (inserted?.id != null) {
      await db.delete(boardSnapshots).where(and(eq(boardSnapshots.userId, userId), ne(boardSnapshots.id, inserted.id)));
    }
    await applySnapshotXp(userId, 'task', xpPrevTasks, Array.isArray(boardData.tasks) ? boardData.tasks : null);

    if (droppedForLimit > 0) {
      return res.json({
        success: true,
        limitReached: true,
        dropped: droppedForLimit,
        limit: maxActiveTasks,
        message: `${tier === 'free' ? 'Free' : 'Premium'} plan allows up to ${maxActiveTasks} active tasks. ${droppedForLimit} new task${droppedForLimit === 1 ? '' : 's'} could not be saved — complete or delete some tasks, or upgrade. Your other changes were saved.`,
      });
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Failed to save board snapshot:', error);
    res.status(500).json({ error: 'Failed to save board snapshot' });
  }
});

export default router;
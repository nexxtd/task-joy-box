import { Router, Response } from 'express';
import { db } from '../db.js';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { tags } from '../../shared/schema.js';
import { and, eq, sql } from 'drizzle-orm';
import { SERVER_PLAN_LIMITS } from '../lib/tier.js';
import { resolveEffectiveUserPlan } from '../lib/orgLifecycle.js';

const router = Router();

router.get('/', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await db
      .select()
      .from(tags)
      .where(eq(tags.userId, req.userId!))
      .orderBy(tags.name);
    res.json({ tags: result });
  } catch (error) {
    console.error('Get tags error:', error);
    res.status(500).json({ error: 'Failed to get tags' });
  }
});

router.post('/', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { name, color } = req.body;
    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Tag name is required' });
      return;
    }

    const normalized = name.trim();
    const existing = await db
      .select()
      .from(tags)
      .where(and(eq(tags.userId, req.userId!), sql`lower(${tags.name}) = lower(${normalized})`));

    if (existing.length > 0) {
      res.json(existing[0]);
      return;
    }

    const effectivePlan = await resolveEffectiveUserPlan(req.userId!);
    const tier = effectivePlan.tier;
    const maxTags = SERVER_PLAN_LIMITS.tags[tier];
    const currentTags = await db.select({ count: sql<number>`count(*)` }).from(tags).where(eq(tags.userId, req.userId!));
    if (Number(currentTags[0]?.count || 0) >= maxTags) {
      return res.status(403).json({ error: `Tag limit reached (${maxTags} max for your plan). Upgrade to add more.` });
    }

    try {
      const [tag] = await db
        .insert(tags)
        .values({ userId: req.userId!, name: normalized, color: color || '#3b82f6' })
        .returning();
      res.json(tag);
    } catch (insertError: any) {
      // Two near-simultaneous creates of the same name hit the unique
      // (user_id, lower(name)) index — return the row that won instead of 500.
      if (insertError?.code === '23505' || insertError?.cause?.code === '23505') {
        const [winner] = await db
          .select()
          .from(tags)
          .where(and(eq(tags.userId, req.userId!), sql`lower(${tags.name}) = lower(${normalized})`));
        if (winner) { res.json(winner); return; }
      }
      throw insertError;
    }
  } catch (error) {
    console.error('Create tag error:', error);
    res.status(500).json({ error: 'Failed to create tag' });
  }
});

router.patch('/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const tagId = parseInt(req.params.id, 10);
    if (isNaN(tagId)) { res.status(400).json({ error: 'Invalid tag ID' }); return; }

    const { name, color } = req.body;
    if ((!name || typeof name !== 'string' || !name.trim()) && !color) {
      res.status(400).json({ error: 'Tag name or color is required' });
      return;
    }

    const normalized = name && typeof name === 'string' ? name.trim() : undefined;
    if (normalized) {
      const existing = await db
        .select()
        .from(tags)
        .where(and(
          eq(tags.userId, req.userId!),
          sql`lower(${tags.name}) = lower(${normalized})`,
          sql`${tags.id} != ${tagId}`
        ));
      if (existing.length > 0) {
        res.status(409).json({ error: 'Tag name already exists' });
        return;
      }
    }

    const [updated] = await db
      .update(tags)
      .set({
        ...(normalized ? { name: normalized } : {}),
        ...(typeof color === 'string' && color ? { color } : {}),
      })
      .where(and(eq(tags.id, tagId), eq(tags.userId, req.userId!)))
      .returning();
    if (!updated) { res.status(404).json({ error: 'Tag not found' }); return; }
    res.json(updated);
  } catch (error) {
    console.error('Rename tag error:', error);
    res.status(500).json({ error: 'Failed to rename tag' });
  }
});

router.delete('/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const tagId = parseInt(req.params.id, 10);
    if (isNaN(tagId)) { res.status(400).json({ error: 'Invalid tag ID' }); return; }

    const [tag] = await db
      .select()
      .from(tags)
      .where(and(eq(tags.id, tagId), eq(tags.userId, req.userId!)));
    if (!tag) { res.status(404).json({ error: 'Tag not found' }); return; }

    await db.delete(tags).where(and(eq(tags.id, tagId), eq(tags.userId, req.userId!)));
    res.json({ success: true });
  } catch (error) {
    console.error('Delete tag error:', error);
    res.status(500).json({ error: 'Failed to delete tag' });
  }
});

export default router;

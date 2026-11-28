import { Router, Response } from 'express';
import { db, pool } from '../db.js';
import { dashboardWidgetUsage, dashboardUsageEvents, userWidgetLayouts } from '../../shared/schema.js';
import { eq, and, sql } from 'drizzle-orm';
import { requireAuth, AuthRequest } from '../middleware/auth.js';

const router = Router();

// Record dashboard widget usage for the current user.
// Body: { widgetTypes: string[] } - the set of widget types currently placed on the dashboard.
router.post('/widget-usage', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId!;
    const { widgetTypes } = req.body;
    if (!Array.isArray(widgetTypes)) {
      return res.status(400).json({ error: 'widgetTypes must be an array' });
    }

    const uniqueTypes = [...new Set(widgetTypes.map((w: any) => String(w?.type || w)).filter(Boolean))].slice(0, 100);

    for (const widgetType of uniqueTypes) {
      const existing = await db.select({ id: dashboardWidgetUsage.id })
        .from(dashboardWidgetUsage)
        .where(and(eq(dashboardWidgetUsage.userId, userId), eq(dashboardWidgetUsage.widgetType, widgetType)))
        .limit(1);

      if (existing.length > 0) {
        await db.update(dashboardWidgetUsage)
          .set({ count: sql`count + 1` })
          .where(eq(dashboardWidgetUsage.id, existing[0].id));
      } else {
        await db.insert(dashboardWidgetUsage).values({ userId, widgetType, count: 1 });
      }
    }

    if (uniqueTypes.length) {
      await db.insert(dashboardUsageEvents).values(uniqueTypes.map(widgetType => ({ userId, widgetType })));
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Failed to record widget usage:', error);
    res.status(500).json({ error: 'Failed to record widget usage' });
  }
});

// ---- Widget grid layouts ------------------------------------------------
// One row per (user, layout key). The client keeps a localStorage copy for
// instant paint and treats this as the source of truth across devices.
const LAYOUT_KEY_RE = /^[a-z0-9_-]{1,64}$/i;
const MAX_LAYOUT_WIDGETS = 100;
const MAX_LAYOUT_BYTES = 64 * 1024;

// The table is created by initDatabase(), but the Vercel cold-start path only
// runs a slim migration list, so on that deployment every save failed with
// "relation does not exist" and layouts never persisted. Create it lazily.
let layoutsTableReady: Promise<void> | null = null;
function ensureLayoutsTable(): Promise<void> {
  if (!layoutsTableReady) {
    layoutsTableReady = pool.query(`
      CREATE TABLE IF NOT EXISTS user_widget_layouts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        layout_key TEXT NOT NULL,
        layout_json TEXT NOT NULL,
        customized BOOLEAN DEFAULT FALSE NOT NULL,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS user_widget_layouts_user_key_idx
        ON user_widget_layouts(user_id, layout_key);
      ALTER TABLE user_widget_layouts ENABLE ROW LEVEL SECURITY;
    `).then(() => undefined).catch(err => { layoutsTableReady = null; throw err; });
  }
  return layoutsTableReady;
}

const isFiniteInt = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** Keeps only well-formed widget entries; returns null when the payload is unusable. */
export function sanitizeLayoutPayload(input: unknown): Array<Record<string, unknown>> | null {
  if (!Array.isArray(input) || input.length > MAX_LAYOUT_WIDGETS) return null;
  const out: Array<Record<string, unknown>> = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') return null;
    const w = raw as Record<string, unknown>;
    if (typeof w.id !== 'string' || typeof w.type !== 'string') return null;
    if (![w.col, w.row, w.w, w.h].every(isFiniteInt)) return null;
    out.push(w);
  }
  return out;
}

router.get('/layouts/:key', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const key = String(req.params.key || '');
    if (!LAYOUT_KEY_RE.test(key)) return res.status(400).json({ error: 'Invalid layout key' });
    await ensureLayoutsTable();
    const rows = await db.select().from(userWidgetLayouts)
      .where(and(eq(userWidgetLayouts.userId, req.userId!), eq(userWidgetLayouts.layoutKey, key)))
      .limit(1);
    if (rows.length === 0) return res.json({ layout: null, customized: false, updatedAt: null });
    let layout: unknown = null;
    try { layout = JSON.parse(rows[0].layoutJson); } catch { layout = null; }
    res.json({ layout: sanitizeLayoutPayload(layout), customized: rows[0].customized, updatedAt: rows[0].updatedAt });
  } catch (error) {
    console.error('Failed to load widget layout:', error);
    res.status(500).json({ error: 'Failed to load layout' });
  }
});

router.put('/layouts/:key', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const key = String(req.params.key || '');
    if (!LAYOUT_KEY_RE.test(key)) return res.status(400).json({ error: 'Invalid layout key' });
    const layout = sanitizeLayoutPayload(req.body?.layout);
    if (!layout) return res.status(400).json({ error: 'layout must be an array of widgets' });
    const layoutJson = JSON.stringify(layout);
    if (layoutJson.length > MAX_LAYOUT_BYTES) return res.status(413).json({ error: 'Layout too large' });
    const customized = Boolean(req.body?.customized);
    const updatedAt = new Date().toISOString();
    await ensureLayoutsTable();
    await db.insert(userWidgetLayouts)
      .values({ userId: req.userId!, layoutKey: key, layoutJson, customized, updatedAt })
      .onConflictDoUpdate({
        target: [userWidgetLayouts.userId, userWidgetLayouts.layoutKey],
        set: { layoutJson, customized, updatedAt },
      });
    res.json({ success: true, updatedAt });
  } catch (error) {
    console.error('Failed to save widget layout:', error);
    res.status(500).json({ error: 'Failed to save layout' });
  }
});

export default router;

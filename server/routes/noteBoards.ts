import { Router, Response } from 'express';
import { db } from '../db.js';
import { noteSnapshots } from '../../shared/schema.js';
import { eq, desc, inArray } from 'drizzle-orm';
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

function stripNoteBody(note: any) {
  const checklists = Array.isArray(note.checklists) ? note.checklists : [];
  const attachments = Array.isArray(note.attachments) ? note.attachments : [];
  const images = Array.isArray(note.images) ? note.images : [];
  const comments = Array.isArray(note.comments) ? note.comments : [];
  const hasHeavyBody = Boolean(
    (typeof note.description === 'string' && note.description.length > 0) ||
    checklists.length > 0 ||
    attachments.length > 0 ||
    images.length > 0
  );
  if (!hasHeavyBody) {
    return { ...note, _bodyDeferred: false };
  }
  return {
    ...note,
    description: '',
    checklists: [],
    attachments: [],
    images: [],
    hasDescription: Boolean(note.description),
    checklistCount: checklists.length,
    attachmentCount: attachments.length,
    imageCount: images.length,
    commentCount: comments.length,
    _bodyDeferred: true,
  };
}

// Get board snapshot (supports ?summary=1 to defer heavy note bodies until opened)
router.get('/snapshot', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const snapshot = await db.select()
      .from(noteSnapshots)
      .where(eq(noteSnapshots.userId, req.userId!))
      .orderBy(desc(noteSnapshots.updatedAt))
      .limit(1);
      
    if (snapshot.length === 0) {
      return res.json({ board: null });
    }
    try {
      const boardData = JSON.parse(snapshot[0].snapshot);
      if (req.query.summary === '1' && Array.isArray(boardData?.tasks)) {
        return res.json({
          board: { ...boardData, tasks: boardData.tasks.map(stripNoteBody) },
          summary: true,
        });
      }
      res.json({ board: boardData });
    } catch {
      console.error('Failed to parse note board snapshot');
      res.json({ board: null });
    }
  } catch (error) {
    console.error('Failed to fetch board snapshot:', error);
    res.status(500).json({ error: 'Failed to fetch board snapshot' });
  }
});

// Get full single note payload (body, checklists, images, attachments) on demand
router.get('/note/:noteId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const noteId = String(req.params.noteId || '');
    const snapshot = await db.select()
      .from(noteSnapshots)
      .where(eq(noteSnapshots.userId, req.userId!))
      .orderBy(desc(noteSnapshots.updatedAt))
      .limit(1);
    if (snapshot.length === 0) {
      return res.status(404).json({ error: 'Note not found' });
    }
    const boardData = JSON.parse(snapshot[0].snapshot);
    const note = Array.isArray(boardData?.tasks)
      ? boardData.tasks.find((item: any) => String(item.id) === noteId)
      : null;
    if (!note) {
      return res.status(404).json({ error: 'Note not found' });
    }
    res.json({ note: { ...note, _bodyDeferred: false } });
  } catch (error) {
    console.error('Failed to fetch note body:', error);
    res.status(500).json({ error: 'Failed to fetch note body' });
  }
});

// Save board snapshot
router.post('/snapshot', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { boardData } = req.body;
    if (!boardData) {
      return res.status(400).json({ error: 'Invalid board data' });
    }

    const effectivePlan = await resolveEffectiveUserPlan(req.userId!);
    const tier = effectivePlan.tier;

    // Previously stored snapshot: used to restore deferred bodies and to tell
    // new notes from existing ones for the plan limit below.
    const maxActiveNotes = SERVER_PLAN_LIMITS.activeNotes[tier];
    const needsPrev = Array.isArray(boardData.tasks)
      && (boardData.tasks.some((n: any) => n?._bodyDeferred || n?._mediaDeferred) || Number.isFinite(maxActiveNotes));
    const latest = needsPrev
      ? await db.select()
        .from(noteSnapshots)
        .where(eq(noteSnapshots.userId, req.userId!))
        .orderBy(desc(noteSnapshots.updatedAt))
        .limit(1)
      : [];
    let prevNotes: any[] = [];
    if (latest.length > 0) {
      try {
        const parsedPrev = JSON.parse(latest[0].snapshot);
        prevNotes = Array.isArray(parsedPrev?.tasks) ? parsedPrev.tasks : [];
      } catch { prevNotes = []; }
    }

    // Preserve deferred note bodies so saving metadata/column changes never wipes unopened bodies.
    if (Array.isArray(boardData.tasks) && boardData.tasks.some((n: any) => n?._bodyDeferred)) {
      if (latest.length > 0) {
        try {
          const prevBoard = { tasks: prevNotes };
          const prevById = new Map<string, any>(
            Array.isArray(prevBoard?.tasks) ? prevBoard.tasks.map((n: any) => [String(n.id), n]) : []
          );
          boardData.tasks = boardData.tasks.map((note: any) => {
            if (!note?._bodyDeferred) return note;
            const prev = prevById.get(String(note.id));
            const clean = { ...note };
            delete clean._bodyDeferred;
            delete clean.hasDescription;
            if (!prev) return clean;
            return {
              ...clean,
              description: note.description ? note.description : (prev.description ?? ''),
              checklists: Array.isArray(note.checklists) && note.checklists.length > 0 ? note.checklists : (prev.checklists ?? []),
              attachments: Array.isArray(note.attachments) && note.attachments.length > 0 ? note.attachments : (prev.attachments ?? []),
              images: Array.isArray(note.images) && note.images.length > 0 ? note.images : (prev.images ?? []),
            };
          });
        } catch { /* ignore */ }
      }
    }
    // The client's local cache omits note media (_mediaDeferred); keep the
    // stored images/attachments for such notes unless new ones were sent.
    if (Array.isArray(boardData.tasks) && boardData.tasks.some((n: any) => n?._mediaDeferred)) {
      const prevById = new Map<string, any>(prevNotes.map((n: any) => [String(n?.id), n]));
      boardData.tasks = boardData.tasks.map((note: any) => {
        if (!note?._mediaDeferred) return note;
        const prev = prevById.get(String(note.id));
        if (!prev) return note;
        return {
          ...note,
          images: Array.isArray(note.images) && note.images.length > 0 ? note.images : (prev.images ?? []),
          attachments: Array.isArray(note.attachments) && note.attachments.length > 0 ? note.attachments : (prev.attachments ?? []),
        };
      });
    }
    if (Array.isArray(boardData.tasks)) {
      boardData.tasks = boardData.tasks.map((note: any) => {
        if (!note || typeof note !== 'object') return note;
        const clean = { ...note };
        delete clean._bodyDeferred;
        delete clean._mediaDeferred;
        delete clean.hasDescription;
        return clean;
      });
    }

    // Auto-delete completed notes based on tier: Free 5 days, Premium 30 days, Pro never
    const autoDeleteDays = SERVER_PLAN_LIMITS.noteAutoDeleteDays[tier];
    if (Number.isFinite(autoDeleteDays) && Array.isArray(boardData.tasks)) {
      const cutoffMs = Date.now() - autoDeleteDays * 24 * 60 * 60 * 1000;
      boardData.tasks = boardData.tasks.filter((note: any) => {
        const isDone = Boolean(note.completed || note.status === 'completed');
        if (!isDone) return true;
        const ts = new Date(note.completedAt || note.updatedAt || note.createdAt || 0).getTime();
        return ts >= cutoffMs;
      });
    }

    // Active notes limit: Free 25, Premium 100, Pro unlimited. Only blocks NEW
    // active notes beyond the limit; edits to existing notes always save.
    let droppedForLimit = 0;
    if (Number.isFinite(maxActiveNotes) && Array.isArray(boardData.tasks)) {
      const capped = capNewActiveItems(prevNotes, boardData.tasks, maxActiveNotes);
      boardData.tasks = capped.items;
      droppedForLimit = capped.dropped;
    }
    
    // XP: diff against the stored snapshot (must be read before the insert).
    const xpPrevNotes = await loadLatestSnapshotItems('note', req.userId!);

    // Save as JSON string
    const snapshotString = JSON.stringify(boardData);
    
    const result = await db.insert(noteSnapshots)
      .values({
        userId: req.userId!,
        snapshot: snapshotString
      })
      .returning();
      
    // Optional: cleanup old snapshots to save space
    const userSnapshots = await db.select({ id: noteSnapshots.id })
      .from(noteSnapshots)
      .where(eq(noteSnapshots.userId, req.userId!))
      .orderBy(desc(noteSnapshots.updatedAt));
      
    await applySnapshotXp(req.userId!, 'note', xpPrevNotes, Array.isArray(boardData.tasks) ? boardData.tasks : null);

    if (userSnapshots.length > 10) {
      const idsToDelete = userSnapshots.slice(10).map(s => s.id);
      if (idsToDelete.length > 0) {
        await db.delete(noteSnapshots).where(inArray(noteSnapshots.id, idsToDelete));
      }
    }
      
    if (droppedForLimit > 0) {
      return res.json({
        success: true,
        id: result[0].id,
        limitReached: true,
        dropped: droppedForLimit,
        limit: maxActiveNotes,
        message: `${tier === 'free' ? 'Free' : 'Premium'} plan allows up to ${maxActiveNotes} active notes. ${droppedForLimit} new note${droppedForLimit === 1 ? '' : 's'} could not be saved — complete or delete some notes, or upgrade. Your other changes were saved.`,
      });
    }
    res.json({ success: true, id: result[0].id });
  } catch (error) {
    console.error('Failed to save board snapshot:', error);
    res.status(500).json({ error: 'Failed to save board snapshot' });
  }
});

export default router;

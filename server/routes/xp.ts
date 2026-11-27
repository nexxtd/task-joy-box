import { Router, Response } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { getXpSummary, getMascotState, saveMascot, checkNudge, normalizeTz } from '../lib/xp.js';

const router = Router();
router.use(requireAuth);

// GET /api/xp/summary?tz=<Date#getTimezoneOffset()>
router.get('/summary', async (req: AuthRequest, res: Response) => {
  try {
    res.json(await getXpSummary(req.userId!, normalizeTz(req.query.tz)));
  } catch (err) {
    console.error('XP summary failed:', err);
    res.status(500).json({ error: 'Failed to load XP summary' });
  }
});

router.get('/mascot', async (req: AuthRequest, res: Response) => {
  try {
    res.json(await getMascotState(req.userId!));
  } catch (err) {
    console.error('Mascot load failed:', err);
    res.status(500).json({ error: 'Failed to load mascot' });
  }
});

router.put('/mascot', async (req: AuthRequest, res: Response) => {
  try {
    const result = await saveMascot(req.userId!, req.body);
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    res.json(result.state);
  } catch (err) {
    console.error('Mascot save failed:', err);
    res.status(500).json({ error: 'Failed to save mascot' });
  }
});

// Client calls this every few minutes; the server decides whether a reminder is due.
router.post('/nudge/check', async (req: AuthRequest, res: Response) => {
  try {
    res.json(await checkNudge(req.userId!, normalizeTz(req.body?.tz)));
  } catch (err) {
    console.error('Mascot nudge failed:', err);
    res.json({ nudge: null });
  }
});

export default router;

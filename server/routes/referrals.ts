import { Router, Request, Response } from 'express';
import multer from 'multer';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { requireAdmin } from '../middleware/admin.js';
import { getSetting } from '../lib/settings.js';
import { REFERRAL_SETTING_KEYS } from '../lib/referralRules.js';
import {
  ReferralError, validateReferralCode, recordClick, getUserOverview, changeCode, updatePreferences, redeemReward,
  getLeaderboard, getCreatorDashboard, submitCreatorApplication, listKitFiles, getKitFile, isApprovedCreator,
  adminOverview, adminApproveAnyway, adminBlockReferral, decideCreatorApplication, adminSetCreatorStatus, adminMarkPaid,
  adminUpsertReward, adminDeleteReward, adminReserveCode, adminEditCode, adminSetCodeStatus, adminRemoveCode,
  adminSetLeaderboardHidden, adminAdjustCredits, setReferralSetting, upsertKitFile, deleteKitFile, runReferralMaintenance,
  audit, reverseReferralPayment, adminStartCreatorConversation, adminStartUserConversation,
} from '../lib/referrals.js';
import { isAdmin } from '../lib/adminUtils.js';
import { ensureBillingSchema, ensureReferralSchema, requireSchema } from '../lib/schemaGuards.js';

const router = Router();
// Referral/creator tables aren't created by the slim Vercel bootstrap; make sure they exist.
router.use(requireSchema(ensureReferralSchema, ensureBillingSchema));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

function fail(res: Response, e: unknown, fallback: string) {
  if (e instanceof ReferralError) return res.status(e.status).json({ error: e.message });
  console.error('[referrals]', fallback, (e as any)?.message || e);
  return res.status(500).json({ error: fallback });
}
const idParam = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// ---------------------------------------------------------------- public

router.get('/public/check', async (req: Request, res: Response) => {
  try {
    const r = await validateReferralCode(str(req.query.code, 40), null, str(req.query.deviceId) || null);
    res.json({ valid: r.valid, error: r.error, discountPct: r.valid ? r.discountPct : 0, kind: r.kind });
  } catch (e) { fail(res, e, 'Could not check that code.'); }
});

router.post('/click', async (req: Request, res: Response) => {
  try {
    const ok = await recordClick(str(req.body?.code, 40), str(req.body?.deviceId) || null, req.ip || null);
    res.json({ ok });
  } catch (e) { fail(res, e, 'Could not record click.'); }
});

router.get('/terms', async (_req: Request, res: Response) => {
  try {
    res.set('Cache-Control', 'private, max-age=30');
    res.json({ text: await getSetting(REFERRAL_SETTING_KEYS.termsText, '') });
  } catch (e) { fail(res, e, 'Could not load the terms.'); }
});

// ---------------------------------------------------------------- user

router.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try { res.json(await getUserOverview(req.userId!)); } catch (e) { fail(res, e, 'Could not load referrals.'); }
});

router.put('/me/code', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await changeCode(req.userId!, str(req.body?.code, 40));
    res.json(await getUserOverview(req.userId!));
  } catch (e) { fail(res, e, 'Could not change your code.'); }
});

router.patch('/me/preferences', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await updatePreferences(req.userId!, req.body || {});
    res.json({ ok: true });
  } catch (e) { fail(res, e, 'Could not save your preferences.'); }
});

router.post('/me/redeem', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const r = await redeemReward(req.userId!, idParam(req.body?.rewardId));
    res.json({ ...r, overview: await getUserOverview(req.userId!) });
  } catch (e) { fail(res, e, 'Could not redeem that reward.'); }
});

router.get('/leaderboard', requireAuth, async (req: AuthRequest, res: Response) => {
  try { res.json(await getLeaderboard(req.userId!, req.query.period === 'all' ? 'all' : 'month')); } catch (e) { fail(res, e, 'Could not load the leaderboard.'); }
});

/** Checkout code box (logged-in). Pricing applies the bigger of coupon vs referral discount. */
router.get('/checkout/validate', requireAuth, async (req: AuthRequest, res: Response) => {
  try { res.json(await validateReferralCode(str(req.query.code, 40) || null, req.userId!, str(req.query.deviceId) || null)); } catch (e) { fail(res, e, 'Could not check that code.'); }
});

router.get('/creator', requireAuth, async (req: AuthRequest, res: Response) => {
  try { res.json(await getCreatorDashboard(req.userId!)); } catch (e) { fail(res, e, 'Could not load the creator dashboard.'); }
});

router.post('/creator/apply', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await submitCreatorApplication(req.userId!, req.body || {});
    res.json(await getCreatorDashboard(req.userId!));
  } catch (e) { fail(res, e, 'Could not send your application.'); }
});

async function canSeeKit(req: AuthRequest): Promise<boolean> {
  return (req.userEmail ? isAdmin(req.userEmail) : false) || (await isApprovedCreator(req.userId!));
}

router.get('/creator/kit', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!(await canSeeKit(req))) return res.status(403).json({ error: 'The creator kit is for approved creators.' });
    res.json({ files: await listKitFiles() });
  } catch (e) { fail(res, e, 'Could not load the creator kit.'); }
});

router.get('/creator/kit/:id/download', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (!(await canSeeKit(req))) return res.status(403).json({ error: 'The creator kit is for approved creators.' });
    const f = await getKitFile(idParam(req.params.id));
    if (!f) return res.status(404).json({ error: 'File not found.' });
    res.setHeader('Content-Type', f.file_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${String(f.file_name).replace(/["\\\r\n]/g, '_')}"`);
    res.send(Buffer.from(String(f.file_data), 'base64'));
  } catch (e) { fail(res, e, 'Could not download that file.'); }
});

// ---------------------------------------------------------------- admin

const admin = Router();
admin.use(requireAuth, requireAdmin as any);

admin.get('/overview', async (_req: AuthRequest, res: Response) => {
  try { res.json(await adminOverview()); } catch (e) { fail(res, e, 'Could not load referral admin data.'); }
});
admin.post('/referrals/:id/approve', async (req: AuthRequest, res: Response) => {
  try { await adminApproveAnyway(idParam(req.params.id), req.userId!); res.json({ ok: true }); } catch (e) { fail(res, e, 'Could not approve.'); }
});
admin.post('/referrals/:id/block', async (req: AuthRequest, res: Response) => {
  try { await adminBlockReferral(idParam(req.params.id), str(req.body?.reason, 200), req.userId!); res.json({ ok: true }); } catch (e) { fail(res, e, 'Could not block.'); }
});
admin.post('/creators/:appId/decide', async (req: AuthRequest, res: Response) => {
  try { await decideCreatorApplication(idParam(req.params.appId), req.body?.approve === true, str(req.body?.note, 500) || null, req.userId!); res.json({ ok: true }); } catch (e) { fail(res, e, 'Could not save the decision.'); }
});
/** Opens (or reuses) a support ticket with the applicant so admins can ask follow-up questions. */
admin.post('/creators/:appId/conversation', async (req: AuthRequest, res: Response) => {
  try { res.json(await adminStartCreatorConversation(idParam(req.params.appId), req.userId!, str(req.body?.message, 4000) || null)); } catch (e) { fail(res, e, 'Could not start the conversation.'); }
});
admin.post('/creators/:userId/status', async (req: AuthRequest, res: Response) => {
  try {
    const s = str(req.body?.status, 20);
    if (!['approved', 'paused', 'banned'].includes(s)) return res.status(400).json({ error: 'Invalid status.' });
    await adminSetCreatorStatus(idParam(req.params.userId), s as any, req.userId!);
    res.json({ ok: true });
  } catch (e) { fail(res, e, 'Could not update the creator.'); }
});
admin.post('/creators/:userId/mark-paid', async (req: AuthRequest, res: Response) => {
  try { res.json(await adminMarkPaid(idParam(req.params.userId), req.userId!, str(req.body?.note, 300) || null)); } catch (e) { fail(res, e, 'Could not mark as paid.'); }
});
admin.post('/rewards', async (req: AuthRequest, res: Response) => {
  try { res.json(await adminUpsertReward(req.body || {}, req.userId!)); } catch (e) { fail(res, e, 'Could not save the reward.'); }
});
admin.delete('/rewards/:id', async (req: AuthRequest, res: Response) => {
  try { await adminDeleteReward(idParam(req.params.id), req.userId!); res.json({ ok: true }); } catch (e) { fail(res, e, 'Could not delete the reward.'); }
});
admin.post('/codes/reserve', async (req: AuthRequest, res: Response) => {
  try { await adminReserveCode(str(req.body?.code, 40), req.userId!); res.json({ ok: true }); } catch (e) { fail(res, e, 'Could not reserve the code.'); }
});
admin.patch('/codes/:id', async (req: AuthRequest, res: Response) => {
  try {
    const id = idParam(req.params.id);
    if (req.body?.code) await adminEditCode(id, str(req.body.code, 40), req.userId!);
    if (req.body?.status) {
      const s = str(req.body.status, 20);
      if (!['active', 'paused', 'banned'].includes(s)) return res.status(400).json({ error: 'Invalid status.' });
      await adminSetCodeStatus(id, s as any, req.userId!);
    }
    res.json({ ok: true });
  } catch (e) { fail(res, e, 'Could not update the code.'); }
});
admin.delete('/codes/:id', async (req: AuthRequest, res: Response) => {
  try { await adminRemoveCode(idParam(req.params.id), req.userId!); res.json({ ok: true }); } catch (e) { fail(res, e, 'Could not remove the code.'); }
});
admin.post('/users/:userId/leaderboard', async (req: AuthRequest, res: Response) => {
  try { await adminSetLeaderboardHidden(idParam(req.params.userId), req.body?.hidden === true, req.userId!); res.json({ ok: true }); } catch (e) { fail(res, e, 'Could not update the leaderboard.'); }
});
/** Opens (or reuses) a support ticket with any referrer so admins can talk to them. */
admin.post('/users/:userId/conversation', async (req: AuthRequest, res: Response) => {
  try { res.json(await adminStartUserConversation(idParam(req.params.userId), req.userId!, str(req.body?.message, 4000) || null)); } catch (e) { fail(res, e, 'Could not start the conversation.'); }
});
admin.post('/users/:userId/credits', async (req: AuthRequest, res: Response) => {
  try { res.json({ credits: await adminAdjustCredits(idParam(req.params.userId), Number(req.body?.delta), str(req.body?.reason, 200), req.userId!) }); } catch (e) { fail(res, e, 'Could not adjust credits.'); }
});

const NUMBER_KEYS = new Set<string>([
  REFERRAL_SETTING_KEYS.friendDiscountPct, REFERRAL_SETTING_KEYS.creditsPerReferral, REFERRAL_SETTING_KEYS.creatorCutPct,
  REFERRAL_SETTING_KEYS.creatorEarningMonths, REFERRAL_SETTING_KEYS.minPayoutUsd, REFERRAL_SETTING_KEYS.holdDays,
]);
const BOOL_KEYS = new Set<string>([REFERRAL_SETTING_KEYS.leaderboardEnabled, REFERRAL_SETTING_KEYS.programEnabled]);

admin.put('/settings', async (req: AuthRequest, res: Response) => {
  try {
    const key = str(req.body?.key, 80);
    const raw = req.body?.value;
    let value: string;
    if (key === REFERRAL_SETTING_KEYS.termsText) value = typeof raw === 'string' ? raw.slice(0, 50000) : '';
    else if (BOOL_KEYS.has(key)) value = raw === true || raw === 'true' ? 'true' : 'false';
    else if (NUMBER_KEYS.has(key)) {
      const n = Number(raw);
      if (!Number.isFinite(n) || n <= 0 || n > 100000) return res.status(400).json({ error: 'Enter a positive number.' });
      value = String(n);
    } else return res.status(400).json({ error: 'Unknown setting.' });
    await setReferralSetting(key, value);
    await audit(req.userId!, 'setting_changed', null, null, { key, value: key === REFERRAL_SETTING_KEYS.termsText ? '(terms text)' : value });
    res.json({ ok: true, key, value });
  } catch (e) { fail(res, e, 'Could not save the setting.'); }
});

admin.post('/kit', upload.single('file'), async (req: AuthRequest, res: Response) => {
  try {
    const file = (req as any).file as { originalname: string; mimetype: string; buffer: Buffer } | undefined;
    if (!file) return res.status(400).json({ error: 'Choose a file to upload.' });
    const row = await upsertKitFile({
      id: idParam(req.body?.id) || null,
      category: str(req.body?.category, 40),
      name: str(req.body?.name, 120),
      fileName: file.originalname.slice(0, 200),
      fileType: file.mimetype || 'application/octet-stream',
      buffer: file.buffer,
    }, req.userId!);
    res.json(row);
  } catch (e) { fail(res, e, 'Could not upload the file.'); }
});
admin.delete('/kit/:id', async (req: AuthRequest, res: Response) => {
  try { await deleteKitFile(idParam(req.params.id), req.userId!); res.json({ ok: true }); } catch (e) { fail(res, e, 'Could not delete the file.'); }
});
/** Refund / chargeback handled outside the app: reverses credits and creator earnings for a payment. */
admin.post('/payments/:paymentId/reverse', async (req: AuthRequest, res: Response) => {
  try { res.json(await reverseReferralPayment(str(req.params.paymentId, 200), req.userId!)); } catch (e) { fail(res, e, 'Could not reverse that payment.'); }
});
admin.post('/maintenance', async (_req: AuthRequest, res: Response) => {
  try { res.json(await runReferralMaintenance()); } catch (e) { fail(res, e, 'Maintenance failed.'); }
});

router.use('/admin', admin);

// Cron-friendly trigger (x-cron-secret) for serverless hosts without timers.
router.post('/cron/maintenance', async (req: Request, res: Response) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers['x-cron-secret'] !== secret) return res.status(401).json({ error: 'Unauthorized cron' });
  res.json(await runReferralMaintenance());
});

// Hourly in-process sweep on long-running servers.
if (process.env.VERCEL !== '1' && process.env.NODE_ENV !== 'test' && !process.env.VITEST) {
  const kick = setTimeout(() => { void runReferralMaintenance(); }, 90_000);
  const timer = setInterval(() => { void runReferralMaintenance(); }, 60 * 60 * 1000);
  (kick as any).unref?.();
  (timer as any).unref?.();
}

export default router;

// Referral + creator program: database layer.
//
// Public API for other modules (pricing / payment agent):
//   validateReferralCode(code, userId, deviceId)    -> is a referral discount available at checkout?
//   recordReferralPayment(userId, amountPaidUsd, paymentId, opts?) -> call after EVERY successful payment
//   reverseReferralPayment(paymentId)                -> call on refund / chargeback
// Sign-up wiring (auth routes):
//   storeSignupIntent(email, code, deviceId) / consumeSignupIntent(email, userId) / applySignupReferral(userId, code, deviceId)
import crypto from 'crypto';
import { pool } from '../db.js';
import { getSetting, getSettingNumber, getSettingBoolean, invalidateSettingCache } from './settings.js';
import { sendEmail } from './email.js';
import { tierRank, normalizeTier } from './tier.js';
import {
  REFERRAL_DEFAULTS, REFERRAL_SETTING_KEYS as K, DEFAULT_REWARDS, DAY_MS, DEVICE_BLOCK_MESSAGE,
  normalizeCode, validateCustomCodeFormat, generateRandomCode, computeCreatorEarning, isWithinEarningWindow,
  earningAvailableAt, isPayoutEligible, canAffordReward, stackRewardEnd, creditsForPayment, checkDeviceLock,
  checkCodeUse, monthStart, rankLeaderboard, roundUsd, REFERRAL_MILESTONES, milestonesDue, nextMilestone,
  parseCreatorAnswers, totalFollowers, type CreatorAnswers,
} from './referralRules.js';

export { DEVICE_BLOCK_MESSAGE } from './referralRules.js';

type Row = Record<string, any>;
async function q(sql: string, params: unknown[] = []): Promise<Row[]> {
  const r = await pool.query(sql, params as any[]);
  return r.rows as Row[];
}
async function one(sql: string, params: unknown[] = []): Promise<Row | null> {
  const rows = await q(sql, params);
  return rows[0] ?? null;
}

export class ReferralError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

// ---------------------------------------------------------------- config

export async function getReferralConfig() {
  const [friendDiscountPct, creditsPerReferral, creatorCutPct, creatorEarningMonths, minPayoutUsd, holdDays, leaderboardEnabled, programEnabled] = await Promise.all([
    getSettingNumber(K.friendDiscountPct, REFERRAL_DEFAULTS.friendDiscountPct),
    getSettingNumber(K.creditsPerReferral, REFERRAL_DEFAULTS.creditsPerReferral),
    getSettingNumber(K.creatorCutPct, REFERRAL_DEFAULTS.creatorCutPct),
    getSettingNumber(K.creatorEarningMonths, REFERRAL_DEFAULTS.creatorEarningMonths),
    getSettingNumber(K.minPayoutUsd, REFERRAL_DEFAULTS.minPayoutUsd),
    getSettingNumber(K.holdDays, REFERRAL_DEFAULTS.holdDays),
    getSettingBoolean(K.leaderboardEnabled, true),
    getSettingBoolean(K.programEnabled, true),
  ]);
  return { friendDiscountPct, creditsPerReferral, creatorCutPct, creatorEarningMonths, minPayoutUsd, holdDays, leaderboardEnabled, programEnabled };
}

export async function setReferralSetting(key: string, value: string): Promise<void> {
  await q(
    `INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, value],
  );
  invalidateSettingCache();
}

let rewardsSeeded = false;
async function seedRewards(): Promise<void> {
  if (rewardsSeeded) return;
  const existing = await one('SELECT COUNT(*)::int AS n FROM referral_rewards');
  if (existing && existing.n === 0) {
    let i = 0;
    for (const r of DEFAULT_REWARDS) {
      await q('INSERT INTO referral_rewards (name, tier, days, cost, sort_order) VALUES ($1,$2,$3,$4,$5)', [r.name, r.tier, r.days, r.cost, i++]);
    }
  }
  rewardsSeeded = true;
}

// ---------------------------------------------------------------- helpers

export async function audit(actorUserId: number | null, action: string, targetUserId: number | null, amount: string | number | null, details: unknown): Promise<void> {
  try {
    await q('INSERT INTO referral_audit_log (actor_user_id, action, target_user_id, amount, details) VALUES ($1,$2,$3,$4,$5)', [
      actorUserId, action, targetUserId, amount == null ? null : String(amount), details == null ? null : (typeof details === 'string' ? details : JSON.stringify(details)),
    ]);
  } catch (e) { console.error('[referrals] audit failed', (e as any)?.message || e); }
}

export async function ensureProfile(userId: number): Promise<Row> {
  await q('INSERT INTO referral_profiles (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [userId]);
  return (await one('SELECT * FROM referral_profiles WHERE user_id = $1', [userId]))!;
}

/** Each user has exactly one active code; creates a random one on first use. */
export async function ensureUserCode(userId: number): Promise<Row> {
  const existing = await one(`SELECT * FROM referral_codes WHERE user_id = $1 AND status IN ('active','paused','banned') ORDER BY id DESC LIMIT 1`, [userId]);
  if (existing) return existing;
  const profile = await ensureProfile(userId);
  const kind = profile.creator_status === 'approved' || profile.creator_status === 'paused' || profile.creator_status === 'banned' ? 'creator' : 'user';
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = generateRandomCode(8);
    try {
      const row = await one('INSERT INTO referral_codes (user_id, code, kind) VALUES ($1,$2,$3) RETURNING *', [userId, code, kind]);
      if (row) return row;
    } catch (e: any) {
      if (!/duplicate|unique/i.test(String(e?.message))) throw e;
    }
  }
  throw new ReferralError('Could not create a referral code. Please try again.', 500);
}

function frontendBase(): string {
  return (process.env.FRONTEND_URL || process.env.BACKEND_URL || 'http://localhost:5173').replace(/\/$/, '');
}
export function referralLink(code: string): string {
  return `${frontendBase()}/r/${encodeURIComponent(code)}`;
}

// Notification switches (Settings > Notifications > Referrals). All default ON.
export const REFERRAL_NOTIF_KEYS = [
  'friendJoined', 'friendPaid', 'referralBlocked', 'creditsSpent', 'rewardEnding',
  'creatorDecision', 'creatorReferredPaid', 'creatorEarningsReady', 'creatorPayoutSent',
  'adminNewApplication', 'adminDeviceBlock',
] as const;
export type ReferralNotifKey = typeof REFERRAL_NOTIF_KEYS[number];

function parsePrefs(raw: unknown): Record<string, boolean> {
  try { const v = JSON.parse(String(raw || '{}')); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

async function notify(userId: number, key: ReferralNotifKey, title: string, message: string, data: Record<string, unknown> = {}): Promise<void> {
  try {
    const profile = await ensureProfile(userId);
    const prefs = parsePrefs(profile.notif_prefs);
    if (prefs[key] === false) return;
    await q('INSERT INTO user_notifications (user_id, type, title, message, data, read) VALUES ($1,$2,$3,$4,$5,false)', [
      userId, `referral_${key}`, title, message, JSON.stringify({ ...data, link: data.link ?? '/settings?tab=referrals' }),
    ]);
    if (prefs[`${key}Email`] === false) return;
    const u = await one('SELECT email, name FROM users WHERE id = $1', [userId]);
    if (u?.email) {
      const link = `${frontendBase()}${String(data.link ?? '/settings?tab=referrals')}`;
      const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#111827">
        <h2 style="margin:0 0 12px;font-size:18px">${escapeHtml(title)}</h2>
        <p style="margin:0 0 16px;line-height:1.6">${escapeHtml(message)}</p>
        <a href="${link}" style="display:inline-block;padding:10px 18px;background:#111827;color:#fff;text-decoration:none;border-radius:8px">Open</a></div>`;
      void sendEmail({ to: u.email, subject: title, html, text: `${message}\n\n${link}` }).catch(() => {});
    }
  } catch (e) { console.error('[referrals] notify failed', (e as any)?.message || e); }
}

function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

async function adminUserIds(): Promise<number[]> {
  const emails = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
  if (!emails.length) return [];
  const rows = await q('SELECT id FROM users WHERE LOWER(email) = ANY($1::text[])', [emails]);
  return rows.map(r => Number(r.id));
}
async function notifyAdmins(key: ReferralNotifKey, title: string, message: string, data: Record<string, unknown> = {}): Promise<void> {
  for (const id of await adminUserIds()) await notify(id, key, title, message, { link: '/admin?tab=referrals', ...data });
}

async function addCredits(userId: number, delta: number, kind: string, description: string, refs: { referralId?: number | null; rewardId?: number | null; paymentId?: string | null; actorUserId?: number | null } = {}): Promise<number> {
  await ensureProfile(userId);
  const row = await one('UPDATE referral_profiles SET credits = credits + $2, updated_at = NOW() WHERE user_id = $1 RETURNING credits', [userId, delta]);
  await q('INSERT INTO referral_credit_ledger (user_id, delta, kind, description, referral_id, reward_id, payment_id, actor_user_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [
    userId, delta, kind, description, refs.referralId ?? null, refs.rewardId ?? null, refs.paymentId ?? null, refs.actorUserId ?? null,
  ]);
  await audit(refs.actorUserId ?? null, `credits_${kind}`, userId, delta, { description, ...refs });
  return Number(row?.credits ?? 0);
}

async function lookupCode(code: string): Promise<{ row: Row | null; ownerBanned: boolean }> {
  const c = normalizeCode(code);
  if (!c) return { row: null, ownerBanned: false };
  const row = await one('SELECT rc.*, rp.creator_status, rp.creator_months, rp.creator_cut_pct FROM referral_codes rc LEFT JOIN referral_profiles rp ON rp.user_id = rc.user_id WHERE rc.code = $1', [c]);
  const ownerBanned = !!row && row.kind === 'creator' && (row.creator_status === 'banned' || row.creator_status === 'paused');
  return { row, ownerBanned };
}

async function hasPaidBefore(userId: number): Promise<boolean> {
  const ref = await one('SELECT first_payment_at FROM referrals WHERE referred_user_id = $1', [userId]);
  if (ref?.first_payment_at) return true;
  try {
    const t = await one(`SELECT 1 AS x FROM transactions WHERE user_id = $1 AND LOWER(status) NOT IN ('failed','pending','created','cancelled','canceled','refunded','voided') LIMIT 1`, [userId]);
    return !!t;
  } catch { return false; }
}

async function deviceFacts(deviceId: string | null | undefined, referrerUserId: number) {
  const d = (deviceId || '').trim();
  const refDevices = await q(
    `SELECT device_id FROM referral_profiles WHERE user_id = $1 AND device_id IS NOT NULL
     UNION SELECT device_id FROM referral_devices WHERE account_user_id = $1`, [referrerUserId]);
  const dev = d ? await one('SELECT * FROM referral_devices WHERE device_id = $1', [d]) : null;
  return {
    referrerDeviceIds: refDevices.map(r => String(r.device_id)),
    deviceAlreadyReferredUserId: dev?.referred_user_id ? Number(dev.referred_user_id) : null,
    deviceAccountOwnerUserId: dev?.account_user_id ? Number(dev.account_user_id) : null,
  };
}

/** Remembers which account a device created first (one counted account per device). */
export async function registerDevice(userId: number, deviceId: string | null | undefined): Promise<void> {
  const d = (deviceId || '').trim().slice(0, 200);
  if (!d) return;
  await q('INSERT INTO referral_devices (device_id, account_user_id) VALUES ($1,$2) ON CONFLICT (device_id) DO NOTHING', [d, userId]);
  await ensureProfile(userId);
  await q('UPDATE referral_profiles SET device_id = COALESCE(device_id, $2) WHERE user_id = $1', [userId, d]);
}

// ---------------------------------------------------------------- public: code checks

export type ReferralValidation = {
  valid: boolean;
  error?: string;
  discountPct: number;
  kind?: 'user' | 'creator';
  code?: string;
  referrerUserId?: number;
  referralId?: number;
};

/**
 * Checkout helper. With no code, reports the discount the user locked in at
 * sign-up (if any). With a code, checks it can be used by this user/device.
 * Never mutates anything. Coupon vs referral ("bigger wins") is decided by the
 * caller using discountPct.
 */
export async function validateReferralCode(code: string | null | undefined, userId: number | null, deviceId?: string | null): Promise<ReferralValidation> {
  const cfg = await getReferralConfig();
  if (!cfg.programEnabled) return { valid: false, discountPct: 0, error: code ? 'Referral codes are not available right now.' : undefined };
  const c = normalizeCode(code);
  const existing = userId ? await one('SELECT * FROM referrals WHERE referred_user_id = $1', [userId]) : null;

  if (existing) {
    if (c && c !== existing.code) return { valid: false, discountPct: 0, error: 'You have already used a referral code.' };
    if (existing.status === 'blocked') return { valid: false, discountPct: 0, error: String(existing.block_reason || '').toLowerCase().includes('device') ? DEVICE_BLOCK_MESSAGE : 'This referral is blocked.' };
    if (existing.status === 'refunded' || existing.discount_used || existing.first_payment_at) {
      return { valid: false, discountPct: 0, error: c ? 'Referral discounts only apply to your first plan purchase.' : undefined };
    }
    const { row, ownerBanned } = await lookupCode(existing.code);
    if (!row || row.status !== 'active' || ownerBanned) {
      return { valid: false, discountPct: 0, error: c ? 'That code is not active right now.' : undefined };
    }
    if (deviceId) {
      const facts = await deviceFacts(deviceId, Number(existing.referrer_user_id));
      const reason = checkDeviceLock({ deviceId, ...facts, referredUserId: userId });
      if (reason) return { valid: false, discountPct: 0, error: DEVICE_BLOCK_MESSAGE };
    }
    return { valid: true, discountPct: Number(existing.discount_pct) || 0, kind: existing.code_kind, code: existing.code, referrerUserId: Number(existing.referrer_user_id), referralId: Number(existing.id) };
  }

  if (!c) return { valid: false, discountPct: 0 };
  const { row, ownerBanned } = await lookupCode(c);
  const err = checkCodeUse({
    codeExists: !!row, codeStatus: row?.status ?? null, ownerUserId: row?.user_id ? Number(row.user_id) : null, ownerBanned,
    userId, alreadyReferred: false, hasPaidBefore: userId ? await hasPaidBefore(userId) : false,
  });
  if (err) return { valid: false, discountPct: 0, error: err };
  if (deviceId) {
    const facts = await deviceFacts(deviceId, Number(row!.user_id));
    const reason = checkDeviceLock({ deviceId, ...facts, referredUserId: userId });
    if (reason) return { valid: false, discountPct: 0, error: DEVICE_BLOCK_MESSAGE };
  }
  return { valid: true, discountPct: cfg.friendDiscountPct, kind: row!.kind, code: row!.code, referrerUserId: Number(row!.user_id) };
}

/** Creates the referral link between a new (or not-yet-paying) user and a code owner. */
export async function applySignupReferral(userId: number, code: string | null | undefined, deviceId?: string | null): Promise<{ applied: boolean; blocked?: boolean; error?: string }> {
  try {
    await registerDevice(userId, deviceId);
    const c = normalizeCode(code);
    if (!c) return { applied: false };
    const cfg = await getReferralConfig();
    if (!cfg.programEnabled) return { applied: false, error: 'Referral codes are not available right now.' };
    if (await one('SELECT id FROM referrals WHERE referred_user_id = $1', [userId])) return { applied: false, error: 'You have already used a referral code.' };
    const { row, ownerBanned } = await lookupCode(c);
    const err = checkCodeUse({
      codeExists: !!row, codeStatus: row?.status ?? null, ownerUserId: row?.user_id ? Number(row.user_id) : null, ownerBanned,
      userId, alreadyReferred: false, hasPaidBefore: await hasPaidBefore(userId),
    });
    if (err) return { applied: false, error: err };
    const referrerId = Number(row!.user_id);
    const facts = await deviceFacts(deviceId, referrerId);
    const reason = checkDeviceLock({ deviceId, ...facts, referredUserId: userId });
    const user = await one('SELECT name, email_verified FROM users WHERE id = $1', [userId]);
    const status = reason ? 'blocked' : (user?.email_verified ? 'verified' : 'joined');
    const isCreator = row!.kind === 'creator';
    const inserted = await one(
      `INSERT INTO referrals (referrer_user_id, referred_user_id, code, code_kind, status, block_reason, discount_pct, device_id, creator_months, creator_cut_pct)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (referred_user_id) DO NOTHING RETURNING id`,
      [referrerId, userId, row!.code, row!.kind, status, reason, cfg.friendDiscountPct, (deviceId || '').slice(0, 200) || null,
        isCreator ? Number(row!.creator_months) || cfg.creatorEarningMonths : null,
        isCreator ? Number(row!.creator_cut_pct) || cfg.creatorCutPct : null],
    );
    if (!inserted) return { applied: false, error: 'You have already used a referral code.' };
    if (deviceId) await q('UPDATE referral_devices SET referred_user_id = COALESCE(referred_user_id, $2) WHERE device_id = $1', [deviceId.trim(), userId]);
    const friendName = user?.name || 'A friend';
    if (reason) {
      await audit(null, 'referral_blocked', referrerId, null, { referralId: inserted.id, reason, referredUserId: userId });
      await notify(referrerId, 'referralBlocked', 'Referral blocked', `${friendName}'s sign-up with your code was blocked (${reason}).`);
      await notifyAdmins('adminDeviceBlock', 'Referral blocked by device lock', `Referral #${inserted.id} was blocked: ${reason}.`);
      return { applied: false, blocked: true, error: DEVICE_BLOCK_MESSAGE };
    }
    await notify(referrerId, 'friendJoined', 'A friend joined', `${friendName} signed up with your code.`);
    return { applied: true };
  } catch (e: any) {
    console.error('[referrals] applySignupReferral failed', e?.message || e);
    return { applied: false };
  }
}

export async function storeSignupIntent(email: string, code: string | null | undefined, deviceId: string | null | undefined): Promise<void> {
  const c = normalizeCode(code);
  const d = (deviceId || '').trim().slice(0, 200);
  if (!c && !d) return;
  try {
    await q(`INSERT INTO referral_signup_intents (email, code, device_id) VALUES ($1,$2,$3)
      ON CONFLICT (email) DO UPDATE SET code = EXCLUDED.code, device_id = EXCLUDED.device_id, created_at = NOW()`, [email.toLowerCase(), c || null, d || null]);
  } catch (e) { console.error('[referrals] storeSignupIntent failed', (e as any)?.message || e); }
}

export async function consumeSignupIntent(email: string, userId: number): Promise<void> {
  try {
    const row = await one('DELETE FROM referral_signup_intents WHERE email = $1 RETURNING *', [email.toLowerCase()]);
    if (row) await applySignupReferral(userId, row.code, row.device_id);
  } catch (e) { console.error('[referrals] consumeSignupIntent failed', (e as any)?.message || e); }
}

// ---------------------------------------------------------------- public: payments

/**
 * Call after every successful payment (first and renewals, up/downgrades).
 * Idempotent per paymentId. amountPaidUsd = what the user actually paid,
 * after any discount. opts.code lets a code typed in the checkout box attach
 * the referral at the user's first purchase.
 */
export async function recordReferralPayment(
  userId: number, amountPaidUsd: number, paymentId: string,
  opts: { deviceId?: string | null; code?: string | null } = {},
): Promise<{ creditsAwarded: number; earningUsd: number; blocked?: boolean }> {
  const result = { creditsAwarded: 0, earningUsd: 0, blocked: false };
  try {
    const pid = String(paymentId || '').trim();
    if (!userId || !pid) return result;
    const cfg = await getReferralConfig();
    let ref = await one('SELECT * FROM referrals WHERE referred_user_id = $1', [userId]);
    if (!ref && opts.code) {
      await applySignupReferral(userId, opts.code, opts.deviceId);
      ref = await one('SELECT * FROM referrals WHERE referred_user_id = $1', [userId]);
    }
    if (!ref || ref.status === 'blocked' || ref.status === 'refunded') return result;
    const referrerId = Number(ref.referrer_user_id);
    const isFirst = !ref.first_payment_at;
    const now = new Date();

    // Device lock again at first payment.
    if (isFirst && !ref.admin_override) {
      const facts = await deviceFacts(opts.deviceId || ref.device_id, referrerId);
      const reason = checkDeviceLock({ deviceId: opts.deviceId || ref.device_id, ...facts, referredUserId: userId });
      if (reason) {
        await q(`UPDATE referrals SET status = 'blocked', block_reason = $2, updated_at = NOW() WHERE id = $1`, [ref.id, reason]);
        await audit(null, 'referral_blocked', referrerId, null, { referralId: ref.id, reason, at: 'first_payment' });
        await notify(referrerId, 'referralBlocked', 'Referral blocked', `A referral was blocked at payment (${reason}).`);
        await notifyAdmins('adminDeviceBlock', 'Referral blocked by device lock', `Referral #${ref.id} was blocked at first payment: ${reason}.`);
        result.blocked = true;
        return result;
      }
    }

    const friend = await one('SELECT name FROM users WHERE id = $1', [userId]);
    const friendName = friend?.name || 'Your friend';

    if (isFirst) {
      const updated = await one(
        `UPDATE referrals SET status = 'paid', first_payment_at = $2, first_payment_id = $3, discount_used = TRUE, updated_at = NOW()
         WHERE id = $1 AND first_payment_at IS NULL RETURNING *`, [ref.id, now.toISOString(), pid]);
      if (!updated) return result; // raced with another call
      ref = updated;
      if (ref.code_kind === 'user') {
        const credits = creditsForPayment({ isFirstPayment: true, alreadyAwarded: Number(ref.credits_awarded) || 0, creditsPerReferral: cfg.creditsPerReferral, blocked: false });
        if (credits > 0) {
          await q('UPDATE referrals SET credits_awarded = $2 WHERE id = $1', [ref.id, credits]);
          await addCredits(referrerId, credits, 'earn', `${friendName} made their first payment`, { referralId: Number(ref.id), paymentId: pid });
          result.creditsAwarded = credits;
          await notify(referrerId, 'friendPaid', `+${credits} credits`, `${friendName} paid for a plan. You earned ${credits} credits.`);
        }
        await grantReferralMilestones(referrerId);
      }
    }

    if (ref.code_kind === 'creator') {
      const creator = await one('SELECT rp.creator_status, rc.status AS code_status FROM referral_profiles rp LEFT JOIN referral_codes rc ON rc.code = $2 WHERE rp.user_id = $1', [referrerId, ref.code]);
      const active = creator && creator.creator_status === 'approved' && (creator.code_status === 'active' || creator.code_status == null || creator.code_status === 'retired');
      const months = Number(ref.creator_months) || cfg.creatorEarningMonths;
      const cut = Number(ref.creator_cut_pct) || cfg.creatorCutPct;
      if (active && isWithinEarningWindow(isFirst ? null : ref.first_payment_at, months, now)) {
        const earning = computeCreatorEarning(Number(amountPaidUsd) || 0, cut);
        if (earning > 0) {
          const ins = await one(
            `INSERT INTO creator_earnings (creator_user_id, referral_id, referred_user_id, payment_id, kind, amount_paid_usd, earning_usd, status, available_at)
             VALUES ($1,$2,$3,$4,'earning',$5,$6,'held',$7) ON CONFLICT (payment_id, creator_user_id, kind) DO NOTHING RETURNING id`,
            [referrerId, ref.id, userId, pid, roundUsd(amountPaidUsd), earning, earningAvailableAt(now, cfg.holdDays).toISOString()]);
          if (ins) {
            result.earningUsd = earning;
            await audit(null, 'earning_recorded', referrerId, earning, { paymentId: pid, referralId: ref.id });
            await notify(referrerId, 'creatorReferredPaid', 'A referred user paid', `You earned $${earning.toFixed(2)} (available after ${cfg.holdDays} days).`, { link: '/settings?tab=creator' });
          }
        }
      }
    }
  } catch (e: any) {
    console.error('[referrals] recordReferralPayment failed', e?.message || e);
  }
  return result;
}

/** Refund / chargeback: reverses creator earnings and (for a first payment) the referrer's credits. */
export async function reverseReferralPayment(paymentId: string, actorUserId: number | null = null): Promise<{ creditsRemoved: number; earningsReversed: number }> {
  const out = { creditsRemoved: 0, earningsReversed: 0 };
  try {
    const pid = String(paymentId || '').trim();
    if (!pid) return out;
    const earnings = await q(`SELECT * FROM creator_earnings WHERE payment_id = $1 AND kind = 'earning' AND status <> 'reversed'`, [pid]);
    for (const e of earnings) {
      if (e.status === 'paid') {
        // Already paid out: book a negative adjustment against the next payout.
        await q(`INSERT INTO creator_earnings (creator_user_id, referral_id, referred_user_id, payment_id, kind, amount_paid_usd, earning_usd, status, available_at)
          VALUES ($1,$2,$3,$4,'adjustment',0,$5,'payable',NOW()) ON CONFLICT (payment_id, creator_user_id, kind) DO NOTHING`,
          [e.creator_user_id, e.referral_id, e.referred_user_id, pid, -Number(e.earning_usd)]);
      } else {
        await q(`UPDATE creator_earnings SET status = 'reversed' WHERE id = $1`, [e.id]);
      }
      out.earningsReversed = roundUsd(out.earningsReversed + Number(e.earning_usd));
      await audit(actorUserId, 'earning_reversed', Number(e.creator_user_id), Number(e.earning_usd), { paymentId: pid });
    }
    const ref = await one('SELECT * FROM referrals WHERE first_payment_id = $1', [pid]);
    if (ref) {
      await q(`UPDATE referrals SET status = 'refunded', block_reason = 'Payment refunded', updated_at = NOW() WHERE id = $1`, [ref.id]);
      out.creditsRemoved = await clawBackCredits(ref, 'Friend payment refunded', actorUserId);
    }
  } catch (e: any) {
    console.error('[referrals] reverseReferralPayment failed', e?.message || e);
  }
  return out;
}

async function clawBackCredits(ref: Row, reason: string, actorUserId: number | null): Promise<number> {
  const awarded = Number(ref.credits_awarded) || 0;
  if (awarded <= 0) return 0;
  await q('UPDATE referrals SET credits_awarded = 0 WHERE id = $1', [ref.id]);
  await addCredits(Number(ref.referrer_user_id), -awarded, 'reverse', reason, { referralId: Number(ref.id), actorUserId });
  return awarded;
}

// ---------------------------------------------------------------- user-facing

export async function getUserOverview(userId: number) {
  await seedRewards();
  // Catch-up: grants any milestone reached while a payment hook was missed.
  await grantReferralMilestones(userId);
  const [profile, codeRow, cfg] = await Promise.all([ensureProfile(userId), ensureUserCode(userId), getReferralConfig()]);
  const [friends, history, rewards, milestoneRows, paidCount] = await Promise.all([
    q(`SELECT r.id, r.status, r.block_reason, r.created_at, r.first_payment_at, r.credits_awarded, r.code_kind, u.name
       FROM referrals r LEFT JOIN users u ON u.id = r.referred_user_id WHERE r.referrer_user_id = $1 ORDER BY r.created_at DESC LIMIT 200`, [userId]),
    q('SELECT id, delta, kind, description, created_at FROM referral_credit_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200', [userId]),
    q('SELECT id, name, tier, days, cost FROM referral_rewards WHERE active = TRUE ORDER BY sort_order, cost'),
    q('SELECT threshold, created_at FROM referral_milestones WHERE user_id = $1', [userId]),
    paidFriendCount(userId),
  ]);
  const grantedAt = new Map(milestoneRows.map(r => [Number(r.threshold), r.created_at]));
  const next = nextMilestone(paidCount);
  const app = await one('SELECT status, admin_note, created_at FROM creator_applications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [userId]);
  return {
    code: codeRow.code,
    codeStatus: codeRow.status,
    codeKind: codeRow.kind,
    link: referralLink(codeRow.code),
    credits: Number(profile.credits) || 0,
    showName: !!profile.show_name,
    notifPrefs: parsePrefs(profile.notif_prefs),
    rewardEndsAt: profile.reward_ends_at,
    rewardTier: profile.reward_tier,
    rewardBankDays: Number(profile.reward_bank_days) || 0,
    friendDiscountPct: cfg.friendDiscountPct,
    creditsPerReferral: cfg.creditsPerReferral,
    leaderboardEnabled: cfg.leaderboardEnabled,
    programEnabled: cfg.programEnabled,
    creatorStatus: profile.creator_status || (app?.status ?? null),
    friends: friends.map(f => ({
      id: Number(f.id),
      name: firstNameOnly(f.name),
      status: f.status,
      blockReason: f.block_reason,
      joinedAt: f.created_at,
      paidAt: f.first_payment_at,
      credits: Number(f.credits_awarded) || 0,
      kind: f.code_kind,
    })),
    history: history.map(h => ({ id: Number(h.id), delta: Number(h.delta), kind: h.kind, description: h.description, createdAt: h.created_at })),
    rewards: rewards.map(r => ({ id: Number(r.id), name: r.name, tier: r.tier, days: Number(r.days), cost: Number(r.cost) })),
    paidFriends: paidCount,
    nextMilestone: next ? next.threshold : null,
    milestones: REFERRAL_MILESTONES.map(m => ({
      threshold: m.threshold, name: m.name, description: m.description, credits: m.credits, tier: m.tier, days: m.days,
      granted: grantedAt.has(m.threshold), grantedAt: grantedAt.get(m.threshold) ?? null,
    })),
  };
}

function firstNameOnly(name: unknown): string {
  const s = String(name || '').trim();
  if (!s) return 'Friend';
  const [first, last] = s.split(/\s+/);
  return last ? `${first} ${last[0]}.` : first;
}

/** Changes the user's code. The old code stops working immediately. */
export async function changeCode(userId: number, rawCode: string, actorUserId: number | null = null): Promise<Row> {
  const err = validateCustomCodeFormat(rawCode);
  if (err) throw new ReferralError(err);
  const code = normalizeCode(rawCode);
  const current = await ensureUserCode(userId);
  if (current.code === code) return current;
  if (current.status === 'banned') throw new ReferralError('Your code has been disabled. Contact support.', 403);
  const taken = await one('SELECT id, user_id, reserved FROM referral_codes WHERE code = $1', [code]);
  if (taken) throw new ReferralError('That code is taken', 409);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`UPDATE referral_codes SET status = 'retired', retired_at = NOW() WHERE id = $1`, [current.id]);
    const ins = await client.query('INSERT INTO referral_codes (user_id, code, kind, status) VALUES ($1,$2,$3,$4) RETURNING *', [userId, code, current.kind, current.status === 'paused' ? 'paused' : 'active']);
    await client.query('COMMIT');
    await audit(actorUserId ?? userId, 'code_changed', userId, null, { from: current.code, to: code });
    return ins.rows[0];
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (/duplicate|unique/i.test(String(e?.message))) throw new ReferralError('That code is taken', 409);
    throw e;
  } finally {
    client.release();
  }
}

export async function updatePreferences(userId: number, body: { showName?: unknown; notifPrefs?: unknown; deviceId?: unknown }): Promise<void> {
  const profile = await ensureProfile(userId);
  if (typeof body.showName === 'boolean') {
    await q('UPDATE referral_profiles SET show_name = $2, updated_at = NOW() WHERE user_id = $1', [userId, body.showName]);
  }
  if (body.notifPrefs && typeof body.notifPrefs === 'object') {
    const merged = { ...parsePrefs(profile.notif_prefs) };
    for (const [k, v] of Object.entries(body.notifPrefs as Record<string, unknown>)) {
      const base = k.replace(/Email$/, '');
      if ((REFERRAL_NOTIF_KEYS as readonly string[]).includes(base) && typeof v === 'boolean') merged[k] = v;
    }
    await q('UPDATE referral_profiles SET notif_prefs = $2, updated_at = NOW() WHERE user_id = $1', [userId, JSON.stringify(merged)]);
  }
  if (typeof body.deviceId === 'string') await registerDevice(userId, body.deviceId);
}

/** Spend credits on a reward. Time stacks on the current plan; pauses while an org covers the user. */
export async function redeemReward(userId: number, rewardId: number): Promise<{ credits: number; endsAt: string | null; bankedDays: number }> {
  const reward = await one('SELECT * FROM referral_rewards WHERE id = $1 AND active = TRUE', [rewardId]);
  if (!reward) throw new ReferralError('That reward is not available.', 404);
  const profile = await ensureProfile(userId);
  if (!canAffordReward(Number(profile.credits) || 0, Number(reward.cost))) throw new ReferralError('Not enough credits for this reward.');
  // Deduct first with a guard so two quick clicks can't double spend.
  const spent = await one('UPDATE referral_profiles SET credits = credits - $2, updated_at = NOW() WHERE user_id = $1 AND credits >= $2 RETURNING credits', [userId, reward.cost]);
  if (!spent) throw new ReferralError('Not enough credits for this reward.');
  await q('INSERT INTO referral_credit_ledger (user_id, delta, kind, description, reward_id) VALUES ($1,$2,$3,$4,$5)', [userId, -Number(reward.cost), 'spend', `Redeemed: ${reward.name}`, reward.id]);
  await audit(userId, 'credits_spend', userId, -Number(reward.cost), { rewardId: reward.id, name: reward.name });

  let endsAt: string | null = null;
  let bankedDays = 0;
  try {
    ({ endsAt, bankedDays } = await applyRewardTime(userId, reward.tier, Number(reward.days) || 0));
  } catch (e) {
    // Plan update failed: refund the credits so nothing is lost.
    await addCredits(userId, Number(reward.cost), 'admin', `Refund: ${reward.name} could not be applied`, { rewardId: Number(reward.id) });
    throw new ReferralError('Could not apply the reward. Your credits were returned.', 500);
  }
  await notify(userId, 'creditsSpent', 'Reward redeemed', `You spent ${reward.cost} credits on ${reward.name}.`);
  return { credits: Number(spent.credits), endsAt, bankedDays };
}


/**
 * Adds plan time for a reward (redeemed or milestone). Time stacks on the
 * current plan, is banked while an open-ended paid plan runs, and goes into
 * the paused personal plan while an organization covers the user.
 */
async function applyRewardTime(userId: number, rawTier: string | null | undefined, days: number): Promise<{ endsAt: string | null; bankedDays: number }> {
  const tier = normalizeTier(rawTier);
  const u = await one('SELECT subscription_tier, subscription_status, subscription_ends_at, paused_personal_tier, paused_personal_remaining_ms FROM users WHERE id = $1', [userId]);
  let endsAt: string | null = null;
  let bankedDays = 0;
  const status = String(u?.subscription_status || '').toLowerCase();
  const curTier = normalizeTier(u?.subscription_tier);
  {
    if (status === 'paused') {
      // An organization covers the user: add the time to the paused personal plan.
      const remaining = Number(u?.paused_personal_remaining_ms);
      const pausedTier = normalizeTier(u?.paused_personal_tier);
      if (Number.isFinite(remaining) && remaining >= 0) {
        await q('UPDATE users SET paused_personal_remaining_ms = $2, paused_personal_tier = $3 WHERE id = $1', [userId, String(remaining + days * DAY_MS), tierRank(tier) > tierRank(pausedTier) ? tier : pausedTier]);
      } else {
        bankedDays = days;
      }
    } else if (curTier !== 'free' && ['active', 'trialing'].includes(status) && !u?.subscription_ends_at) {
      // Open-ended paid plan: bank the days until it ends.
      bankedDays = days;
    } else {
      const active = curTier !== 'free' && ['active', 'trialing'].includes(status);
      const newTier = active && tierRank(curTier) > tierRank(tier) ? curTier : tier;
      const end = stackRewardEnd(active ? u?.subscription_ends_at : null, days);
      endsAt = end.toISOString();
      await q(`UPDATE users SET subscription_tier = $2, subscription_status = 'active', subscription_ends_at = $3, updated_at = NOW() WHERE id = $1`, [userId, newTier, endsAt]);
      await q('UPDATE referral_profiles SET reward_ends_at = $2, reward_tier = $3, reward_warned_7d = FALSE, reward_warned_1d = FALSE WHERE user_id = $1', [userId, endsAt, newTier]);
    }
    if (bankedDays > 0) {
      await q('UPDATE referral_profiles SET reward_bank_days = reward_bank_days + $2, reward_tier = $3 WHERE user_id = $1', [userId, bankedDays, tier]);
    }
    try {
      const { reconcileUserOrgState } = await import('./orgLifecycle.js');
      await reconcileUserOrgState(userId);
    } catch { /* org reconcile is best effort */ }
  }
  return { endsAt, bankedDays };
}

// ---------------------------------------------------------------- milestones

/** Paid friends that count toward milestones (normal referral codes only; creators earn money instead). */
async function paidFriendCount(userId: number): Promise<number> {
  const r = await one(`SELECT COUNT(*)::int AS n FROM referrals WHERE referrer_user_id = $1 AND status = 'paid' AND code_kind = 'user'`, [userId]);
  return Number(r?.n) || 0;
}

/**
 * Grants every milestone the user has reached but not received. Idempotent:
 * the unique (user_id, threshold) row is claimed before anything is given,
 * so concurrent calls can't double-grant.
 */
export async function grantReferralMilestones(userId: number): Promise<Array<{ threshold: number; name: string }>> {
  const granted: Array<{ threshold: number; name: string }> = [];
  try {
    await ensureProfile(userId);
    const [paid, rows] = await Promise.all([
      paidFriendCount(userId),
      q('SELECT threshold FROM referral_milestones WHERE user_id = $1', [userId]),
    ]);
    for (const m of milestonesDue(paid, rows.map(r => Number(r.threshold)))) {
      const claimed = await one(
        'INSERT INTO referral_milestones (user_id, threshold, name, credits, tier, days) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (user_id, threshold) DO NOTHING RETURNING id',
        [userId, m.threshold, m.name, m.credits, m.tier, m.days]);
      if (!claimed) continue;
      if (m.credits > 0) await addCredits(userId, m.credits, 'bonus', `Milestone: ${m.name} (${m.threshold} paid friends)`);
      if (m.tier && m.days > 0) {
        try {
          await applyRewardTime(userId, m.tier, m.days);
          await q('INSERT INTO referral_credit_ledger (user_id, delta, kind, description) VALUES ($1,0,$2,$3)', [userId, 'bonus', `Milestone: ${m.name} - ${m.description}`]);
        } catch (e: any) {
          // Free the claim so the next sweep retries the plan time.
          await q('DELETE FROM referral_milestones WHERE id = $1', [claimed.id]);
          if (m.credits > 0) await addCredits(userId, -m.credits, 'reverse', `Milestone ${m.name} retry`);
          console.error('[referrals] milestone plan time failed', e?.message || e);
          continue;
        }
      }
      await audit(null, 'milestone_granted', userId, m.credits || null, { threshold: m.threshold, name: m.name, tier: m.tier, days: m.days });
      await notify(userId, 'friendPaid', `Milestone reached: ${m.name}`, `${m.threshold} friends have paid with your code. You got ${m.description}.`);
      granted.push({ threshold: m.threshold, name: m.name });
    }
  } catch (e: any) {
    console.error('[referrals] grantReferralMilestones failed', e?.message || e);
  }
  return granted;
}

// ---------------------------------------------------------------- creator

function parseAnswers(raw: unknown): CreatorAnswers | null {
  if (!raw) return null;
  try { const v = JSON.parse(String(raw)); return v && typeof v === 'object' ? v as CreatorAnswers : null; } catch { return null; }
}

/** In-depth creator application. Answers are validated by parseCreatorAnswers and stored as JSON. */
export async function submitCreatorApplication(userId: number, body: Record<string, unknown>): Promise<Row> {
  const name = String(body.name || '').trim().slice(0, 120);
  if (!name) throw new ReferralError('Enter your name or creator name.');
  const parsed = parseCreatorAnswers(body);
  if ('error' in parsed) throw new ReferralError(parsed.error);
  if (body.agreed !== true) throw new ReferralError('You must agree to the referral terms.');
  const a = parsed.answers;
  const last = await one('SELECT status FROM creator_applications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [userId]);
  if (last?.status === 'pending') throw new ReferralError('Your application is already being reviewed.');
  if (last?.status === 'approved') throw new ReferralError('You are already an approved creator.');
  // platforms / content_link keep a readable summary for older admin views and exports.
  const platforms = a.channels.map(c => `${c.platform}${c.followers ? ` (${c.followers.toLocaleString('en-US')})` : ''}`).join(', ').slice(0, 500);
  const contentLink = a.channels[0].url;
  const row = await one('INSERT INTO creator_applications (user_id, name, platforms, content_link, agreed_terms, answers) VALUES ($1,$2,$3,$4,TRUE,$5) RETURNING *',
    [userId, name, platforms, contentLink, JSON.stringify(a)]);
  await ensureProfile(userId);
  await q(`UPDATE referral_profiles SET creator_status = 'pending' WHERE user_id = $1 AND (creator_status IS NULL OR creator_status = 'denied')`, [userId]);
  await notifyAdmins('adminNewApplication', 'New creator application', `${name} applied to the creator program (${totalFollowers(a.channels).toLocaleString('en-US')} followers, ${a.niche}).`);
  return row!;
}

/**
 * Admin "Start conversation": opens a support ticket with the applicant (or
 * returns the one already opened) so both sides can talk in the normal ticket
 * thread. The ticket id is stored on the application.
 */
export async function adminStartCreatorConversation(appId: number, actorUserId: number, message: string | null): Promise<{ ticketId: number; created: boolean }> {
  const app = await one('SELECT ca.*, u.name AS user_name FROM creator_applications ca JOIN users u ON u.id = ca.user_id WHERE ca.id = $1', [appId]);
  if (!app) throw new ReferralError('Application not found.', 404);
  if (app.ticket_id) {
    const existing = await one('SELECT id, status FROM support_tickets WHERE id = $1', [app.ticket_id]);
    if (existing) {
      if (message) {
        await q(`INSERT INTO ticket_messages (ticket_id, sender_id, sender_type, message, read_by_user, read_by_staff) VALUES ($1,$2,'staff',$3,FALSE,TRUE)`, [existing.id, actorUserId, message]);
        await q(`UPDATE support_tickets SET status = 'open', staff_replied = TRUE, updated_at = NOW() WHERE id = $1`, [existing.id]);
      }
      return { ticketId: Number(existing.id), created: false };
    }
  }
  const first = String(app.name || app.user_name || 'there').split(/\s+/)[0];
  const text = message || `Hi ${first},\n\nThanks for applying to the Planora creator program. We'd like to talk about your application before we make a decision. Reply here and we'll get back to you.\n\nThe Planora team`;
  const ticket = await openStaffTicket(Number(app.user_id), actorUserId, 'creator', `Creator application: ${app.name}`, text);
  await q('UPDATE creator_applications SET ticket_id = $2 WHERE id = $1', [appId, ticket.id]);
  await audit(actorUserId, 'creator_conversation_started', Number(app.user_id), null, { appId, ticketId: ticket.id });
  await notify(Number(app.user_id), 'creatorDecision', 'Message about your creator application', 'The Planora team sent you a message about your application.', { link: '/settings?tab=tickets' });
  return { ticketId: Number(ticket.id), created: true };
}

/**
 * Opens a support ticket started by staff: the first message comes from the
 * admin, so the user sees it as an unread reply in their Tickets page.
 */
async function openStaffTicket(userId: number, staffId: number, type: string, subject: string, message: string): Promise<{ id: number }> {
  const t = await one(`INSERT INTO support_tickets (user_id, type, subject, status, staff_replied, updated_at) VALUES ($1,$2,$3,'open',TRUE,NOW()) RETURNING id`,
    [userId, type, subject.slice(0, 200)]);
  if (!t) throw new ReferralError('Could not open the ticket.', 500);
  await q(`INSERT INTO ticket_messages (ticket_id, sender_id, sender_type, message, read_by_user, read_by_staff) VALUES ($1,$2,'staff',$3,FALSE,TRUE)`, [t.id, staffId, message]);
  return { id: Number(t.id) };
}

/**
 * Admin "Message" on a referrer: reuses their open referral ticket when there
 * is one (adding the message), otherwise opens a new one.
 */
export async function adminStartUserConversation(userId: number, actorUserId: number, message: string | null): Promise<{ ticketId: number; created: boolean }> {
  const u = await one('SELECT id, name FROM users WHERE id = $1', [userId]);
  if (!u) throw new ReferralError('User not found.', 404);
  const existing = await one(`SELECT id FROM support_tickets WHERE user_id = $1 AND type = 'referral' AND status <> 'closed' ORDER BY id DESC LIMIT 1`, [userId]);
  if (existing) {
    if (message) {
      await q(`INSERT INTO ticket_messages (ticket_id, sender_id, sender_type, message, read_by_user, read_by_staff) VALUES ($1,$2,'staff',$3,FALSE,TRUE)`, [existing.id, actorUserId, message]);
      await q(`UPDATE support_tickets SET status = 'open', staff_replied = TRUE, updated_at = NOW() WHERE id = $1`, [existing.id]);
    }
    return { ticketId: Number(existing.id), created: false };
  }
  const first = String(u.name || 'there').trim().split(/\s+/)[0] || 'there';
  const text = message || `Hi ${first},\n\nThanks for inviting people to Planora. We'd like to talk with you about your referrals. Reply here and we'll get back to you.\n\nThe Planora team`;
  const ticket = await openStaffTicket(userId, actorUserId, 'referral', 'About your Planora referrals', text);
  await audit(actorUserId, 'referrer_conversation_started', userId, null, { ticketId: ticket.id });
  return { ticketId: ticket.id, created: true };
}

export async function decideCreatorApplication(appId: number, approve: boolean, note: string | null, actorUserId: number): Promise<void> {
  const app = await one('SELECT * FROM creator_applications WHERE id = $1', [appId]);
  if (!app) throw new ReferralError('Application not found.', 404);
  const userId = Number(app.user_id);
  const cfg = await getReferralConfig();
  await q('UPDATE creator_applications SET status = $2, admin_note = $3, decided_by = $4, decided_at = NOW() WHERE id = $1', [appId, approve ? 'approved' : 'denied', note, actorUserId]);
  await ensureProfile(userId);
  if (approve) {
    // Snapshot earning length and cut at approval.
    await q(`UPDATE referral_profiles SET creator_status = 'approved', creator_months = $2, creator_cut_pct = $3, updated_at = NOW() WHERE user_id = $1`, [userId, cfg.creatorEarningMonths, cfg.creatorCutPct]);
    const code = await ensureUserCode(userId);
    await q(`UPDATE referral_codes SET kind = 'creator' WHERE id = $1`, [code.id]);
    await notify(userId, 'creatorDecision', 'Creator application approved', 'You are now a creator. Your code and link are in Settings > Creator.', { link: '/settings?tab=creator' });
  } else {
    await q(`UPDATE referral_profiles SET creator_status = 'denied', updated_at = NOW() WHERE user_id = $1`, [userId]);
    await notify(userId, 'creatorDecision', 'Creator application not approved', note ? `Your application was not approved: ${note}` : 'Your application was not approved. You can apply again.', { link: '/settings?tab=creator' });
  }
  await audit(actorUserId, approve ? 'creator_approved' : 'creator_denied', userId, null, { appId, note });
}

export async function getCreatorDashboard(userId: number) {
  const cfg = await getReferralConfig();
  const profile = await ensureProfile(userId);
  const appRow = await one('SELECT id, name, platforms, content_link, status, admin_note, created_at, answers, ticket_id FROM creator_applications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [userId]);
  const app: Row | null = appRow ? { ...appRow, answers: parseAnswers(appRow.answers), ticket_id: appRow.ticket_id ? Number(appRow.ticket_id) : null } : null;
  const base = { status: profile.creator_status || app?.status || null, application: app, minPayoutUsd: cfg.minPayoutUsd, holdDays: cfg.holdDays, cutPct: Number(profile.creator_cut_pct) || cfg.creatorCutPct, months: Number(profile.creator_months) || cfg.creatorEarningMonths };
  if (!['approved', 'paused', 'banned'].includes(String(profile.creator_status))) return base;
  const code = await ensureUserCode(userId);
  const ms = monthStart().toISOString();
  const [clicks, signups, paying, sums, payouts] = await Promise.all([
    one('SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE created_at >= $2)::int AS month FROM referral_clicks WHERE owner_user_id = $1', [userId, ms]),
    one(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE created_at >= $2)::int AS month FROM referrals WHERE referrer_user_id = $1 AND code_kind = 'creator' AND status <> 'blocked'`, [userId, ms]),
    one(`SELECT COUNT(*)::int AS total FROM referrals WHERE referrer_user_id = $1 AND code_kind = 'creator' AND status = 'paid'`, [userId]),
    one(`SELECT
        COALESCE(SUM(earning_usd) FILTER (WHERE status <> 'reversed' AND created_at >= $2), 0) AS month,
        COALESCE(SUM(earning_usd) FILTER (WHERE status = 'held' AND available_at > NOW()), 0) AS held,
        COALESCE(SUM(earning_usd) FILTER (WHERE status = 'payable' OR (status = 'held' AND available_at <= NOW())), 0) AS payable,
        COALESCE(SUM(earning_usd) FILTER (WHERE status = 'paid'), 0) AS paid
       FROM creator_earnings WHERE creator_user_id = $1`, [userId, ms]),
    q('SELECT id, amount_usd, note, created_at FROM creator_payouts WHERE creator_user_id = $1 ORDER BY created_at DESC LIMIT 100', [userId]),
  ]);
  return {
    ...base,
    code: code.code,
    codeStatus: code.status,
    link: referralLink(code.code),
    clicks: { total: clicks?.total ?? 0, month: clicks?.month ?? 0 },
    signups: { total: signups?.total ?? 0, month: signups?.month ?? 0 },
    payingUsers: paying?.total ?? 0,
    earnings: {
      month: roundUsd(Number(sums?.month)),
      pending: roundUsd(Number(sums?.held)),
      payable: roundUsd(Number(sums?.payable)),
      paid: roundUsd(Number(sums?.paid)),
      payoutEligible: isPayoutEligible(Number(sums?.payable), cfg.minPayoutUsd),
    },
    payouts: payouts.map(p => ({ id: Number(p.id), amountUsd: roundUsd(Number(p.amount_usd)), note: p.note, createdAt: p.created_at })),
  };
}

export async function recordClick(rawCode: string, deviceId: string | null, ip: string | null): Promise<boolean> {
  const { row } = await lookupCode(rawCode);
  if (!row || row.status !== 'active') return false;
  const ipHash = ip ? crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32) : null;
  // One click per device/IP per code per hour.
  const recent = await one(
    `SELECT 1 AS x FROM referral_clicks WHERE code = $1 AND created_at > NOW() - INTERVAL '1 hour' AND ((device_id IS NOT NULL AND device_id = $2) OR (ip_hash IS NOT NULL AND ip_hash = $3)) LIMIT 1`,
    [row.code, deviceId, ipHash]);
  if (recent) return true;
  await q('INSERT INTO referral_clicks (code, owner_user_id, device_id, ip_hash) VALUES ($1,$2,$3,$4)', [row.code, row.user_id, deviceId ? deviceId.slice(0, 200) : null, ipHash]);
  return true;
}

export async function getLeaderboard(viewerId: number, period: 'month' | 'all') {
  const cfg = await getReferralConfig();
  if (!cfg.leaderboardEnabled) return { enabled: false, rows: [], you: null };
  const params: unknown[] = [];
  let since = '';
  if (period === 'month') { params.push(monthStart().toISOString()); since = 'AND r.first_payment_at >= $1'; }
  const rows = await q(
    `SELECT r.referrer_user_id AS user_id, u.name, COUNT(*)::int AS paid, COALESCE(rp.show_name, FALSE) AS show_name
     FROM referrals r JOIN users u ON u.id = r.referrer_user_id
     LEFT JOIN referral_profiles rp ON rp.user_id = r.referrer_user_id
     WHERE r.status = 'paid' AND COALESCE(rp.leaderboard_hidden, FALSE) = FALSE ${since}
     GROUP BY r.referrer_user_id, u.name, rp.show_name ORDER BY paid DESC LIMIT 500`, params);
  const ranked = rankLeaderboard(rows.map(r => ({ userId: Number(r.user_id), name: r.name, paidFriends: Number(r.paid), showName: !!r.show_name })), viewerId);
  const you = ranked.find(r => r.isYou) || null;
  return { enabled: true, rows: ranked.slice(0, 50).map(({ userId: _u, ...rest }) => rest), you: you ? { rank: you.rank, paidFriends: you.paidFriends } : { rank: null, paidFriends: 0 } };
}

// ---------------------------------------------------------------- maintenance

/** Moves held earnings to payable, sends reward-ending reminders, applies banked reward days. */
export async function runReferralMaintenance(): Promise<{ madePayable: number; remindersSent: number; bankApplied: number }> {
  const out = { madePayable: 0, remindersSent: 0, bankApplied: 0 };
  try {
    const ready = await q(`UPDATE creator_earnings SET status = 'payable' WHERE status = 'held' AND available_at <= NOW() RETURNING creator_user_id, earning_usd`);
    out.madePayable = ready.length;
    const byCreator = new Map<number, number>();
    for (const r of ready) byCreator.set(Number(r.creator_user_id), roundUsd((byCreator.get(Number(r.creator_user_id)) || 0) + Number(r.earning_usd)));
    for (const [uid, amt] of byCreator) {
      await notify(uid, 'creatorEarningsReady', 'Earnings ready', `$${amt.toFixed(2)} of earnings finished the hold period and are ready for payout.`, { link: '/settings?tab=creator' });
    }

    const now = Date.now();
    const ending = await q(`SELECT user_id, reward_ends_at, reward_warned_7d, reward_warned_1d FROM referral_profiles WHERE reward_ends_at IS NOT NULL`);
    for (const p of ending) {
      const end = new Date(p.reward_ends_at).getTime();
      if (!Number.isFinite(end)) continue;
      const left = end - now;
      if (left <= 0) {
        await q('UPDATE referral_profiles SET reward_ends_at = NULL, reward_warned_7d = FALSE, reward_warned_1d = FALSE WHERE user_id = $1', [p.user_id]);
        continue;
      }
      if (left <= DAY_MS && !p.reward_warned_1d) {
        await q('UPDATE referral_profiles SET reward_warned_1d = TRUE, reward_warned_7d = TRUE WHERE user_id = $1', [p.user_id]);
        await notify(Number(p.user_id), 'rewardEnding', 'Your reward ends today', 'Your reward time ends within a day. You will move to Free and keep all your data.');
        out.remindersSent++;
      } else if (left <= 7 * DAY_MS && !p.reward_warned_7d) {
        await q('UPDATE referral_profiles SET reward_warned_7d = TRUE WHERE user_id = $1', [p.user_id]);
        await notify(Number(p.user_id), 'rewardEnding', 'Your reward ends in 7 days', 'Your reward time ends in a week. Redeem more credits or upgrade to keep your plan.');
        out.remindersSent++;
      }
    }

    const banked = await q(`SELECT rp.user_id, rp.reward_bank_days, rp.reward_tier FROM referral_profiles rp JOIN users u ON u.id = rp.user_id
      WHERE rp.reward_bank_days > 0 AND (LOWER(COALESCE(u.subscription_tier,'free')) = 'free' OR LOWER(COALESCE(u.subscription_status,'')) IN ('inactive','canceled','cancelled','expired'))`);
    for (const b of banked) {
      const tier = normalizeTier(b.reward_tier) === 'free' ? 'premium' : normalizeTier(b.reward_tier);
      const endsAt = stackRewardEnd(null, Number(b.reward_bank_days)).toISOString();
      await q(`UPDATE users SET subscription_tier = $2, subscription_status = 'active', subscription_ends_at = $3 WHERE id = $1`, [b.user_id, tier, endsAt]);
      await q('UPDATE referral_profiles SET reward_bank_days = 0, reward_ends_at = $2, reward_tier = $3, reward_warned_7d = FALSE, reward_warned_1d = FALSE WHERE user_id = $1', [b.user_id, endsAt, tier]);
      out.bankApplied++;
    }
  } catch (e: any) {
    console.error('[referrals] maintenance failed', e?.message || e);
  }
  return out;
}

// ---------------------------------------------------------------- admin

/** One failing query (e.g. a table missing on an old database) must not take down the whole admin page. */
async function safeRows(label: string, p: Promise<Row[]>, errors: string[]): Promise<Row[]> {
  try { return await p; } catch (e: any) { console.error('[referrals] admin query failed:', label, e?.message || e); errors.push(label); return []; }
}

export async function adminOverview() {
  await seedRewards().catch(() => {});
  const cfg = await getReferralConfig();
  const errors: string[] = [];
  const [topReferrers, referralsList, creators, blocked, rewards, codes, auditRows, kit, totalsRows, milestones] = await Promise.all([
    safeRows('top referrers', q(`SELECT u.id, u.name, u.email, COUNT(r.id) FILTER (WHERE r.status = 'paid')::int AS paid, COUNT(r.id)::int AS total,
        COALESCE(SUM(r.credits_awarded), 0)::int AS credits_given, COALESCE(rp.leaderboard_hidden, FALSE) AS hidden, COALESCE(rp.credits, 0)::int AS balance
       FROM referrals r JOIN users u ON u.id = r.referrer_user_id LEFT JOIN referral_profiles rp ON rp.user_id = u.id
       GROUP BY u.id, u.name, u.email, rp.leaderboard_hidden, rp.credits ORDER BY paid DESC, total DESC LIMIT 100`), errors),
    safeRows('referrals', q(`SELECT r.id, r.status, r.block_reason, r.code, r.code_kind, r.created_at, r.first_payment_at, r.credits_awarded, r.device_id,
        a.name AS referrer_name, a.email AS referrer_email, b.name AS friend_name, b.email AS friend_email
       FROM referrals r LEFT JOIN users a ON a.id = r.referrer_user_id LEFT JOIN users b ON b.id = r.referred_user_id ORDER BY r.created_at DESC LIMIT 300`), errors),
    // Was failing with "missing FROM-clause entry for table rp": referral_profiles was never joined.
    safeRows('creators', q(`SELECT ca.id, ca.user_id, ca.name, ca.platforms, ca.content_link, ca.status, ca.admin_note, ca.created_at, ca.decided_at, ca.answers, ca.ticket_id,
        u.email, rp.creator_status,
        (SELECT COUNT(*)::int FROM creator_applications c2 WHERE c2.user_id = ca.user_id) AS application_count,
        (SELECT COUNT(*)::int FROM referrals r WHERE r.referrer_user_id = ca.user_id AND r.code_kind = 'creator' AND r.status <> 'blocked') AS signups,
        (SELECT COUNT(*)::int FROM referrals r WHERE r.referrer_user_id = ca.user_id AND r.code_kind = 'creator' AND r.status = 'paid') AS paying,
        (SELECT COALESCE(SUM(earning_usd),0) FROM creator_earnings e WHERE e.creator_user_id = ca.user_id AND (e.status = 'payable' OR (e.status = 'held' AND e.available_at <= NOW()))) AS owed,
        (SELECT COALESCE(SUM(earning_usd),0) FROM creator_earnings e WHERE e.creator_user_id = ca.user_id AND e.status = 'held' AND e.available_at > NOW()) AS held,
        (SELECT COALESCE(SUM(earning_usd),0) FROM creator_earnings e WHERE e.creator_user_id = ca.user_id AND e.status = 'paid') AS paid
       FROM creator_applications ca JOIN users u ON u.id = ca.user_id LEFT JOIN referral_profiles rp ON rp.user_id = ca.user_id
       WHERE ca.id IN (SELECT MAX(id) FROM creator_applications GROUP BY user_id) ORDER BY (ca.status = 'pending') DESC, ca.created_at DESC LIMIT 300`), errors),
    safeRows('blocked', q(`SELECT r.id, r.block_reason, r.created_at, r.device_id, r.code, a.email AS referrer_email, b.email AS friend_email
       FROM referrals r LEFT JOIN users a ON a.id = r.referrer_user_id LEFT JOIN users b ON b.id = r.referred_user_id WHERE r.status = 'blocked' ORDER BY r.created_at DESC LIMIT 200`), errors),
    safeRows('rewards', q('SELECT * FROM referral_rewards ORDER BY sort_order, cost'), errors),
    safeRows('codes', q(`SELECT rc.id, rc.code, rc.kind, rc.status, rc.reserved, rc.user_id, rc.created_at, u.email FROM referral_codes rc LEFT JOIN users u ON u.id = rc.user_id
       WHERE rc.status <> 'retired' ORDER BY rc.created_at DESC LIMIT 500`), errors),
    safeRows('audit log', q(`SELECT l.*, a.email AS actor_email, t.email AS target_email FROM referral_audit_log l LEFT JOIN users a ON a.id = l.actor_user_id LEFT JOIN users t ON t.id = l.target_user_id ORDER BY l.created_at DESC LIMIT 300`), errors),
    safeRows('creator kit', q('SELECT id, category, name, file_name, file_type, file_size, updated_at FROM creator_kit_files ORDER BY category, name'), errors),
    safeRows('totals', q(`SELECT (SELECT COALESCE(SUM(delta),0) FROM referral_credit_ledger WHERE kind IN ('earn','bonus'))::int AS credits_given,
        (SELECT COUNT(*)::int FROM referrals) AS referrals, (SELECT COUNT(*)::int FROM referrals WHERE status = 'paid') AS paid,
        (SELECT COUNT(*)::int FROM creator_applications ca WHERE ca.status = 'pending' AND ca.id IN (SELECT MAX(id) FROM creator_applications GROUP BY user_id)) AS pending_creators,
        (SELECT COUNT(*)::int FROM referral_profiles WHERE creator_status = 'approved') AS active_creators,
        (SELECT COALESCE(SUM(earning_usd),0) FROM creator_earnings WHERE status = 'payable' OR (status = 'held' AND available_at <= NOW())) AS creator_owed,
        (SELECT COUNT(*)::int FROM referral_clicks WHERE created_at >= NOW() - INTERVAL '30 days') AS clicks_30d`), errors),
    safeRows('milestones', q(`SELECT m.id, m.threshold, m.name, m.credits, m.tier, m.days, m.created_at, u.email FROM referral_milestones m LEFT JOIN users u ON u.id = m.user_id ORDER BY m.created_at DESC LIMIT 200`), errors),
  ]);
  const terms = await getSetting(K.termsText, '').catch(() => '');
  return {
    config: cfg, terms, totals: totalsRows[0] || {}, topReferrers, referrals: referralsList,
    creators: creators.map(c => ({ ...c, answers: parseAnswers(c.answers), ticket_id: c.ticket_id ? Number(c.ticket_id) : null })),
    blocked, rewards, codes, audit: auditRows, kit,
    milestoneLadder: REFERRAL_MILESTONES, milestones,
    errors,
  };
}

export async function adminApproveAnyway(referralId: number, actorUserId: number): Promise<void> {
  const ref = await one('SELECT * FROM referrals WHERE id = $1', [referralId]);
  if (!ref) throw new ReferralError('Referral not found.', 404);
  if (ref.status !== 'blocked') throw new ReferralError('This referral is not blocked.');
  const next = ref.first_payment_at ? 'paid' : 'verified';
  await q('UPDATE referrals SET status = $2, block_reason = NULL, admin_override = TRUE, updated_at = NOW() WHERE id = $1', [referralId, next]);
  await audit(actorUserId, 'referral_approved_anyway', Number(ref.referrer_user_id), null, { referralId });
  if (next === 'paid') await grantReferralMilestones(Number(ref.referrer_user_id));
}

export async function adminBlockReferral(referralId: number, reason: string, actorUserId: number): Promise<void> {
  const ref = await one('SELECT * FROM referrals WHERE id = $1', [referralId]);
  if (!ref) throw new ReferralError('Referral not found.', 404);
  await q(`UPDATE referrals SET status = 'blocked', block_reason = $2, updated_at = NOW() WHERE id = $1`, [referralId, reason || 'Blocked by admin']);
  await clawBackCredits(ref, `Referral blocked: ${reason || 'by admin'}`, actorUserId);
  await q(`UPDATE creator_earnings SET status = 'reversed' WHERE referral_id = $1 AND status IN ('held','payable')`, [referralId]);
  await audit(actorUserId, 'referral_blocked_admin', Number(ref.referrer_user_id), null, { referralId, reason });
  await notify(Number(ref.referrer_user_id), 'referralBlocked', 'Referral blocked', `A referral was blocked: ${reason || 'by an administrator'}.`);
}

export async function adminSetCodeStatus(codeId: number, status: 'active' | 'paused' | 'banned' | 'retired', actorUserId: number): Promise<void> {
  const row = await one('UPDATE referral_codes SET status = $2, retired_at = CASE WHEN $2 = \'retired\' THEN NOW() ELSE retired_at END WHERE id = $1 RETURNING *', [codeId, status]);
  if (!row) throw new ReferralError('Code not found.', 404);
  await audit(actorUserId, `code_${status}`, row.user_id ? Number(row.user_id) : null, null, { code: row.code });
}

export async function adminEditCode(codeId: number, newCode: string, actorUserId: number): Promise<void> {
  const row = await one('SELECT * FROM referral_codes WHERE id = $1', [codeId]);
  if (!row) throw new ReferralError('Code not found.', 404);
  const c = normalizeCode(newCode);
  if (!/^[A-Z0-9]{4,16}$/.test(c)) throw new ReferralError('Codes are 4-16 letters or numbers.');
  if (row.user_id) { await changeCode(Number(row.user_id), c, actorUserId); return; }
  if (await one('SELECT id FROM referral_codes WHERE code = $1 AND id <> $2', [c, codeId])) throw new ReferralError('That code is taken', 409);
  await q('UPDATE referral_codes SET code = $2 WHERE id = $1', [codeId, c]);
  await audit(actorUserId, 'code_edited', null, null, { from: row.code, to: c });
}

/** Reserve a code so nobody can claim it (admins may skip the word filter). */
export async function adminReserveCode(rawCode: string, actorUserId: number): Promise<void> {
  const c = normalizeCode(rawCode);
  if (!/^[A-Z0-9]{4,16}$/.test(c)) throw new ReferralError('Codes are 4-16 letters or numbers.');
  try {
    await q(`INSERT INTO referral_codes (user_id, code, kind, status, reserved) VALUES (NULL, $1, 'user', 'paused', TRUE)`, [c]);
  } catch (e: any) {
    if (/duplicate|unique/i.test(String(e?.message))) throw new ReferralError('That code is taken', 409);
    throw e;
  }
  await audit(actorUserId, 'code_reserved', null, null, { code: c });
}

export async function adminRemoveCode(codeId: number, actorUserId: number): Promise<void> {
  const row = await one('SELECT * FROM referral_codes WHERE id = $1', [codeId]);
  if (!row) throw new ReferralError('Code not found.', 404);
  if (row.user_id) {
    await adminSetCodeStatus(codeId, 'retired', actorUserId);
    await ensureUserCode(Number(row.user_id)); // user gets a fresh random code
  } else {
    await q('DELETE FROM referral_codes WHERE id = $1', [codeId]);
    await audit(actorUserId, 'code_removed', null, null, { code: row.code });
  }
}

export async function adminSetCreatorStatus(userId: number, status: 'approved' | 'paused' | 'banned', actorUserId: number): Promise<void> {
  await ensureProfile(userId);
  await q('UPDATE referral_profiles SET creator_status = $2, updated_at = NOW() WHERE user_id = $1', [userId, status]);
  await audit(actorUserId, `creator_${status}`, userId, null, null);
}

export async function adminSetLeaderboardHidden(userId: number, hidden: boolean, actorUserId: number): Promise<void> {
  await ensureProfile(userId);
  await q('UPDATE referral_profiles SET leaderboard_hidden = $2 WHERE user_id = $1', [userId, hidden]);
  await audit(actorUserId, hidden ? 'leaderboard_hide' : 'leaderboard_show', userId, null, null);
}

export async function adminAdjustCredits(userId: number, delta: number, reason: string, actorUserId: number): Promise<number> {
  if (!Number.isInteger(delta) || delta === 0) throw new ReferralError('Enter a whole number of credits.');
  return addCredits(userId, delta, 'admin', reason || 'Admin adjustment', { actorUserId });
}

export async function adminMarkPaid(creatorUserId: number, actorUserId: number, note: string | null): Promise<{ amountUsd: number }> {
  const cfg = await getReferralConfig();
  await q(`UPDATE creator_earnings SET status = 'payable' WHERE creator_user_id = $1 AND status = 'held' AND available_at <= NOW()`, [creatorUserId]);
  const sum = await one(`SELECT COALESCE(SUM(earning_usd),0) AS s FROM creator_earnings WHERE creator_user_id = $1 AND status = 'payable'`, [creatorUserId]);
  const amount = roundUsd(Number(sum?.s));
  if (!isPayoutEligible(amount, cfg.minPayoutUsd)) throw new ReferralError(`Payable balance $${amount.toFixed(2)} is below the $${cfg.minPayoutUsd} minimum.`);
  const payout = await one('INSERT INTO creator_payouts (creator_user_id, amount_usd, note, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [creatorUserId, amount, note, actorUserId]);
  await q(`UPDATE creator_earnings SET status = 'paid', payout_id = $2 WHERE creator_user_id = $1 AND status = 'payable'`, [creatorUserId, payout!.id]);
  await audit(actorUserId, 'payout_marked_paid', creatorUserId, amount, { payoutId: payout!.id, note });
  await notify(creatorUserId, 'creatorPayoutSent', 'Payout sent', `We sent you $${amount.toFixed(2)}.`, { link: '/settings?tab=creator' });
  return { amountUsd: amount };
}

export async function adminUpsertReward(body: { id?: unknown; name?: unknown; tier?: unknown; days?: unknown; cost?: unknown; active?: unknown; sortOrder?: unknown }, actorUserId: number): Promise<Row> {
  const name = String(body.name || '').trim().slice(0, 80);
  const tier = normalizeTier(String(body.tier || ''));
  const days = Math.floor(Number(body.days));
  const cost = Math.floor(Number(body.cost));
  if (!name) throw new ReferralError('Give the reward a name.');
  if (tier === 'free') throw new ReferralError('Pick Premium or Pro.');
  if (!(days > 0 && days <= 3650)) throw new ReferralError('Days must be between 1 and 3650.');
  if (!(cost > 0 && cost <= 100000)) throw new ReferralError('Cost must be a positive number of credits.');
  const active = body.active === undefined ? true : !!body.active;
  const sort = Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 0;
  let row: Row | null;
  if (body.id) {
    row = await one('UPDATE referral_rewards SET name=$2, tier=$3, days=$4, cost=$5, active=$6, sort_order=$7 WHERE id=$1 RETURNING *', [Number(body.id), name, tier, days, cost, active, sort]);
    if (!row) throw new ReferralError('Reward not found.', 404);
  } else {
    row = await one('INSERT INTO referral_rewards (name, tier, days, cost, active, sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [name, tier, days, cost, active, sort]);
  }
  await audit(actorUserId, body.id ? 'reward_updated' : 'reward_created', null, cost, row);
  return row!;
}

export async function adminDeleteReward(id: number, actorUserId: number): Promise<void> {
  await q('DELETE FROM referral_rewards WHERE id = $1', [id]);
  await audit(actorUserId, 'reward_deleted', null, null, { id });
}

export const KIT_CATEGORIES = ['logos-light', 'logos-dark', 'banners', 'story-images', 'brand', 'sample-post', 'disclosure'] as const;

export async function listKitFiles(): Promise<Row[]> {
  return q('SELECT id, category, name, file_name, file_type, file_size, updated_at FROM creator_kit_files ORDER BY category, name');
}

export async function upsertKitFile(f: { id?: number | null; category: string; name: string; fileName: string; fileType: string; buffer: Buffer }, actorUserId: number): Promise<Row> {
  const category = (KIT_CATEGORIES as readonly string[]).includes(f.category) ? f.category : 'brand';
  const name = (f.name || f.fileName).trim().slice(0, 120);
  const data = f.buffer.toString('base64');
  let row: Row | null;
  if (f.id) {
    row = await one('UPDATE creator_kit_files SET category=$2, name=$3, file_name=$4, file_type=$5, file_size=$6, file_data=$7, updated_at=NOW() WHERE id=$1 RETURNING id, category, name, file_name, file_type, file_size, updated_at',
      [f.id, category, name, f.fileName, f.fileType, f.buffer.length, data]);
    if (!row) throw new ReferralError('File not found.', 404);
  } else {
    row = await one('INSERT INTO creator_kit_files (category, name, file_name, file_type, file_size, file_data) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, category, name, file_name, file_type, file_size, updated_at',
      [category, name, f.fileName, f.fileType, f.buffer.length, data]);
  }
  await audit(actorUserId, f.id ? 'kit_file_replaced' : 'kit_file_added', null, null, { id: row!.id, name });
  return row!;
}

export async function getKitFile(id: number): Promise<Row | null> {
  return one('SELECT * FROM creator_kit_files WHERE id = $1', [id]);
}

export async function deleteKitFile(id: number, actorUserId: number): Promise<void> {
  await q('DELETE FROM creator_kit_files WHERE id = $1', [id]);
  await audit(actorUserId, 'kit_file_deleted', null, null, { id });
}

export async function isApprovedCreator(userId: number): Promise<boolean> {
  const p = await one('SELECT creator_status FROM referral_profiles WHERE user_id = $1', [userId]);
  return p?.creator_status === 'approved';
}


/**
 * Adapter used by server/routes/pricing.ts fulfil(): called after every
 * successful personal-plan payment. Converts the charged amount to USD (via
 * fx_rates when the checkout currency isn't USD) and records it.
 */
export async function recordReferralPurchase(opts: {
  code?: string | null; userId: number; deviceId?: string | null; amountUsd: number; currency?: string | null;
  tier?: string; period?: string; paymentId?: string | null;
}): Promise<{ creditsAwarded: number; earningUsd: number; blocked?: boolean }> {
  let amount = Number(opts.amountUsd) || 0;
  const cur = String(opts.currency || 'USD').toUpperCase();
  if (cur !== 'USD' && amount > 0) {
    try {
      const fx = await one('SELECT rate FROM fx_rates WHERE currency = $1', [cur]);
      const rate = Number(fx?.rate);
      if (rate > 0) amount = amount / rate;
    } catch { /* keep the raw amount */ }
  }
  amount = roundUsd(amount);
  if (!(amount > 0)) {
    // Nothing paid (100% discount / credit): still attach a typed code so the friend is linked.
    if (opts.code) await applySignupReferral(opts.userId, opts.code, opts.deviceId);
    return { creditsAwarded: 0, earningUsd: 0 };
  }
  const pid = String(opts.paymentId || `purchase-${opts.userId}-${Date.now()}`);
  return recordReferralPayment(opts.userId, amount, pid, { deviceId: opts.deviceId, code: opts.code });
}

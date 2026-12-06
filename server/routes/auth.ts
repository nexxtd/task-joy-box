import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import crypto from 'crypto';
import { db } from '../db.js';
import { pool } from '../db.js';
import { users, passwordResetTokens, emailVerificationTokens, pendingSignups, twoFactorTokens, userSettings, organizations, organizationMembers } from '../../shared/schema.js';
import { eq, desc, and } from 'drizzle-orm';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import { isAdmin } from '../lib/adminUtils.js'; // Import the new utility
import { getSettingNumber, getSettingBoolean, getSetting, validatePasswordPolicy, checkSignupEmailDomain, getNewUserAppearanceDefaults } from '../lib/settings.js';
import { sendEmail, verificationEmailHtml, resetEmailHtml } from '../lib/email.js';
import { normalizeLanguageCode } from '../lib/language.js';
import { resolveEffectiveUserPlan, type EffectiveUserPlan } from '../lib/orgLifecycle.js';
import { normalizeTier } from '../lib/tier.js';
import { validateReferralCode, storeSignupIntent, consumeSignupIntent, applySignupReferral } from '../lib/referrals.js';

export async function resolveEffectiveSubscriptionTier(userId: number, _ownTier?: string | null): Promise<string> {
  try {
    const plan = await resolveEffectiveUserPlan(userId);
    return plan.tier;
  } catch {
    return 'free';
  }
}

async function safeResolveEffectiveUserPlan(user: any): Promise<EffectiveUserPlan> {
  try {
    return await resolveEffectiveUserPlan(user.id);
  } catch (err) {
    console.error('resolveEffectiveUserPlan fallback in auth:', err);
    const personalTier = normalizeTier(user?.subscriptionTier);
    const rawStatus = String(user?.subscriptionStatus || 'inactive');
    const status: EffectiveUserPlan['status'] =
      rawStatus === 'active' || rawStatus === 'paused' || rawStatus === 'trialing'
        ? rawStatus
        : 'inactive';
    return {
      tier: personalTier,
      status,
      source: personalTier !== 'free' && status === 'active' ? 'personal' : 'free',
      personalTier,
      personalStatus: rawStatus,
      personalPlanPaused: false,
      pausedPersonalTier: null,
      pausedPersonalRemainingMs: null,
      bestOrgTier: 'free',
      bestOrgId: null,
      bestOrgName: null,
      reservedOrgTier: null,
      archivedAttachmentCount: 0,
      oldestArchiveExpiresAt: null,
    };
  }
}

function buildPlanUserFields(plan: Awaited<ReturnType<typeof resolveEffectiveUserPlan>>) {
  return {
    subscriptionTier: plan.tier,
    subscriptionStatus: plan.status,
    planSource: plan.source,
    personalPlanPaused: plan.personalPlanPaused,
    pausedPersonalTier: plan.pausedPersonalTier,
    reservedOrgTier: plan.reservedOrgTier,
    bestOrgName: plan.bestOrgName,
    archivedAttachmentCount: plan.archivedAttachmentCount,
    oldestArchiveExpiresAt: plan.oldestArchiveExpiresAt,
  };
}

const router = Router();
const IS_PROD = process.env.NODE_ENV === 'production';
const MAX_2FA_ATTEMPTS = 5;
const twoFactorFailureMap = new Map<number, { count: number; resetAt: number }>();

function generateTwoFactorCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

async function recordTwoFactorFailure(userId: number): Promise<boolean> {
  const now = Date.now();
  const entry = twoFactorFailureMap.get(userId);
  const count = entry && entry.resetAt > now ? entry.count + 1 : 1;
  twoFactorFailureMap.set(userId, { count, resetAt: now + 15 * 60 * 1000 });
  if (count >= MAX_2FA_ATTEMPTS) {
    try {
      await db.update(twoFactorTokens).set({ used: true }).where(and(eq(twoFactorTokens.userId, userId), eq(twoFactorTokens.used, false)));
    } catch {}
    return true;
  }
  return false;
}

function clearTwoFactorFailures(userId: number) {
  twoFactorFailureMap.delete(userId);
}

function getGoogleAllowedAudiences(): string[] {
  // Backend must accept the ID the frontend used to mint the token.
  // VITE_GOOGLE_CLIENT_ID is baked into the client bundle at build time and
  // can drift from GOOGLE_CLIENT_ID if the server env was changed without a
  // frontend rebuild — accept both (plus comma-separated lists for rotation).
  const raw = [process.env.GOOGLE_CLIENT_ID || '', process.env.VITE_GOOGLE_CLIENT_ID || '']
    .flatMap((v) => v.split(','))
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(raw)];
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  return false;
}

function getCookieOpts(req: Request, maxAge = 24 * 60 * 60 * 1000) {
  const isHttps = isSecureRequest(req);
  const useCrossSiteNone = IS_PROD && isHttps;
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: useCrossSiteNone ? ('none' as const) : ('lax' as const),
    path: '/',
    maxAge,
  };
}

// Function to issue JWT token
async function issueToken(req: Request, res: Response, userId: number, email: string) {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) throw new Error('JWT_SECRET is not configured');
  const sessionHours = await getSettingNumber('session_timeout_hours', 24);
  const token = jwt.sign({ userId, email }, jwtSecret, { expiresIn: `${sessionHours}h` });
  const cookieOpts = getCookieOpts(req, sessionHours * 60 * 60 * 1000);
  res.cookie('token', token, cookieOpts);
}

function sanitize(str: string): string {
  return str.trim().replace(/<[^>]*>/g, '').slice(0, 500);
}

router.post('/signup', async (req: Request, res: Response) => {
  try {
    const name = sanitize(req.body.name || '');
    const email = sanitize(req.body.email || '').toLowerCase();
    const password = req.body.password || '';

    if (!name || !email || !password) return res.status(400).json({ error: 'All fields are required' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Invalid email' });

    if (!(await getSettingBoolean('signup_open', true))) {
      return res.status(403).json({ error: 'Registrations are currently closed. Please try again later.' });
    }

    const domainError = await checkSignupEmailDomain(email);
    if (domainError) return res.status(403).json({ error: domainError });

    const passwordError = await validatePasswordPolicy(password);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }

    const existingUser = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existingUser.length > 0) return res.status(400).json({ error: 'Email already in use' });
    const existingPending = await db.select().from(pendingSignups).where(eq(pendingSignups.email, email)).limit(1);
    if (existingPending.length > 0) {
      if (new Date(existingPending[0].expiresAt) > new Date()) {
        return res.status(400).json({ error: 'Verification email already sent. Please check your inbox.' });
      } else {
        await db.delete(pendingSignups).where(eq(pendingSignups.email, email));
      }
    }

    const referralCode = typeof req.body.referralCode === 'string' ? req.body.referralCode.trim().slice(0, 40) : '';
    const deviceId = typeof req.body.deviceId === 'string' ? req.body.deviceId.trim().slice(0, 200) : '';
    if (referralCode) {
      const check = await validateReferralCode(referralCode, null, deviceId || null);
      if (!check.valid) return res.status(400).json({ error: check.error || "That referral code can't be used.", field: 'referralCode' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const vToken = crypto.randomBytes(32).toString('hex');
    const vExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await db.insert(pendingSignups).values({ name, email, passwordHash, token: vToken, expiresAt: vExpiresAt });
    await storeSignupIntent(email, referralCode, deviceId);

    const frontend = process.env.FRONTEND_URL || process.env.BACKEND_URL || 'http://localhost:5173';
    const link = `${frontend.replace(/\/$/, '')}/verify-email?token=${vToken}`;
    let emailSent = false;
    try {
      emailSent = await sendEmail({ to: email, subject: 'Verify your email — MyPlanner', html: verificationEmailHtml(name, link), text: `Hi ${name}, verify your email: ${link}` });
    } catch (e) { console.error('verification email failed', e); }
    if (!emailSent) console.log(`[signup] verification link for ${email}: ${link}`);

    res.status(201).json({
      message: emailSent
        ? 'Verification email sent. Please check your inbox (and spam) and click the link to create your account. No account has been created yet.'
        : 'Verification email could not be delivered — check server logs for the link. No account has been created yet.',
      email,
      requiresVerification: true,
      debugLink: link,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/login', async (req: Request, res: Response) => {
  try {
    const email = sanitize(req.body.email || '').toLowerCase();
    const password = req.body.password || '';

    if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user || !user.passwordHash) return res.status(401).json({ error: 'Invalid email or password' });

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) return res.status(401).json({ error: 'Invalid email or password' });

    if (!(user as any).emailVerified && !user.googleId) {
      return res.status(403).json({ error: 'Please verify your email before logging in. Check your inbox for the verification link.', code: 'EMAIL_NOT_VERIFIED', email: user.email });
    }

    if ((user as any).twoFactorEnabled) {
      const code = generateTwoFactorCode();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      // Invalidate older unused codes so only the newest one works.
      try {
        await db.update(twoFactorTokens).set({ used: true }).where(and(eq(twoFactorTokens.userId, user.id), eq(twoFactorTokens.used, false)));
      } catch {}
      await db.insert(twoFactorTokens).values({ userId: user.id, code, expiresAt });
      clearTwoFactorFailures(user.id);
      let emailSent = false;
      try {
        const { twoFactorEmailHtml } = await import('../lib/email.js');
        const { sendEmail: send2FA } = await import('../lib/email.js');
        emailSent = await send2FA({ to: user.email, subject: 'Your login code — MyPlanner', html: twoFactorEmailHtml(user.name, code), text: `Your code is ${code} (expires in 10 min)` });
      } catch (e) { console.error('2fa email failed', e); emailSent = false; }
      if (!IS_PROD) {
        console.log(`[2FA] code for ${user.email}: ${code} emailSent=${emailSent}`);
      }
      const exposeCode = !IS_PROD || !emailSent;
      return res.json({
        requires2FA: true,
        email: user.email,
        emailSent,
        debugCode: exposeCode ? code : undefined,
        message: emailSent
          ? 'Two-factor code sent to your email. Please enter it to continue.'
          : IS_PROD
            ? 'Unable to deliver verification email right now. Use the code shown below or click Resend.'
            : 'Email delivery is not configured in dev. Use the dev code shown here or click Resend.',
      });
    }

    // Trial enforcement: once the trial window has passed, fall back to free/inactive.
    const trialDays = await getSettingNumber('trial_days', 0);
    if (user.subscriptionStatus === 'trialing' && trialDays > 0 && user.createdAt) {
      const trialEnd = new Date(new Date(user.createdAt).getTime() + trialDays * 24 * 60 * 60 * 1000);
      if (new Date() > trialEnd && user.subscriptionTier === 'free') {
        await db.update(users).set({ subscriptionStatus: 'inactive' }).where(eq(users.id, user.id));
        user.subscriptionStatus = 'inactive';
      }
    }

    const effectivePlan = await safeResolveEffectiveUserPlan(user);
    await issueToken(req, res, user.id, user.email);
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatarUrl: user.avatarUrl,
        emailVerified: (user as any).emailVerified ?? false,
        twoFactorEnabled: (user as any).twoFactorEnabled ?? false,
        ...buildPlanUserFields(effectivePlan),
        isAdmin: isAdmin(user.email),
      },
    });
  } catch (e: any) {
    console.error('Login error:', e?.message || e, e?.stack || '');
    res.status(500).json({ error: 'Server error' });
  }
});

// Public (Client IDs are public — they ship in the frontend bundle). Lets the
// client / operator compare the backend's expected audience with the ID the
// frontend bundle was built with, to diagnose "Wrong recipient" mismatches.
router.get('/google-config', (_req: Request, res: Response) => {
  const audiences = getGoogleAllowedAudiences();
  res.json({ configured: audiences.length > 0, audiences });
});

router.post('/google', async (req: Request, res: Response) => {
  const audiences = getGoogleAllowedAudiences();
  if (audiences.length === 0) {
    console.error('GOOGLE_CLIENT_ID is not configured');
    return res.status(503).json({
      error: 'Google authentication is not configured. Contact the administrator to set up Google authentication.'
    });
  }

  const { credential } = req.body;
  if (!credential) return res.status(400).json({ error: 'Missing credential' });

  // Step 1: verify the Google ID token. Failures here are client/token
  // problems (wrong audience, expired token, network to Google) — report 401
  // with an actionable message instead of a generic 500.
  let payload;
  try {
    const googleClient = new OAuth2Client();
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: audiences.length === 1 ? audiences[0] : audiences,
    });
    payload = ticket.getPayload();
  } catch (e: any) {
    const msg = String(e?.message || e || '');
    console.error('Google token verification failed:', msg, e?.stack || '');
    if (msg.includes('Wrong recipient') || msg.includes('audience') || msg.includes('Audience')) {
      return res.status(401).json({
        error: 'Google token audience mismatch: the frontend Client ID does not match the backend GOOGLE_CLIENT_ID. Rebuild/redeploy the frontend with the same VITE_GOOGLE_CLIENT_ID, or update GOOGLE_CLIENT_ID on the server.',
      });
    }
    if (msg.includes('Token used too late') || msg.includes('Expired') || msg.includes('expired')) {
      return res.status(401).json({ error: 'Google sign-in expired. Please try again.' });
    }
    if (msg.includes('Invalid token') || msg.includes('invalid')) {
      return res.status(401).json({ error: 'Invalid Google sign-in. Please try again.' });
    }
    return res.status(401).json({ error: 'Google authentication failed: unable to verify token.' });
  }

  if (!payload?.email) return res.status(400).json({ error: 'Invalid Google token - no email' });

  // Step 2: find/create the local user and issue a session. Failures here
  // are genuine server problems — log the full error and report 500.
  try {
    const email = payload.email.toLowerCase();
    const name = payload.name || email.split('@')[0];
    const googleId = payload.sub;
    const avatarUrl = payload.picture || null;

    let [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) {
      if (!(await getSettingBoolean('signup_open', true))) {
        return res.status(403).json({ error: 'Registrations are currently closed. Please try again later.' });
      }
      const googleDomainError = await checkSignupEmailDomain(email);
      if (googleDomainError) return res.status(403).json({ error: googleDomainError });
      // Create new user if doesn't exist
      const trialDays = await getSettingNumber('trial_days', 0);
      const defaultLanguage = normalizeLanguageCode(await getSetting('default_language', 'en'));
      const googleInsert: Record<string, any> = { name, email, googleId, avatarUrl, emailVerified: true };
      if (trialDays > 0) googleInsert.subscriptionStatus = 'trialing';
      [user] = await db.insert(users).values(googleInsert as any).returning();
      await db.insert(userSettings).values({ userId: user.id, language: defaultLanguage, ...(await getNewUserAppearanceDefaults()) }).onConflictDoNothing();
      await applySignupReferral(
        user.id,
        typeof req.body.referralCode === 'string' ? req.body.referralCode : null,
        typeof req.body.deviceId === 'string' ? req.body.deviceId : null,
      );
    } else {
      const updates: Record<string, any> = {};
      if (!user.googleId) updates.googleId = googleId;
      if (avatarUrl && user.avatarUrl !== avatarUrl) updates.avatarUrl = avatarUrl;
      if (!(user as any).emailVerified) updates.emailVerified = true;
      if (Object.keys(updates).length) await db.update(users).set(updates).where(eq(users.id, user.id));
    }

    // Two-factor: Google sign-in must also require the email code when enabled.
    // Previously this path issued a session immediately, so enabling 2FA then
    // logging out/back in via Google skipped the code step entirely.
    // Re-fetch the flag to include just-created users, then send exactly one code.
    try {
      const [fresh] = await db.select().from(users).where(eq(users.id, user.id)).limit(1);
      if ((fresh as any)?.twoFactorEnabled) {
        const code = generateTwoFactorCode();
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
        try {
          await db.update(twoFactorTokens).set({ used: true }).where(and(eq(twoFactorTokens.userId, user.id), eq(twoFactorTokens.used, false)));
        } catch {}
        await db.insert(twoFactorTokens).values({ userId: user.id, code, expiresAt });
        clearTwoFactorFailures(user.id);
        let emailSent = false;
        try {
          const { twoFactorEmailHtml } = await import('../lib/email.js');
          const { sendEmail: send2FA } = await import('../lib/email.js');
          emailSent = await send2FA({ to: user.email, subject: 'Your login code — MyPlanner', html: twoFactorEmailHtml(fresh.name || name, code), text: `Your code is ${code} (expires in 10 min)` });
        } catch (e) { console.error('2fa google email failed', e); emailSent = false; }
        if (!IS_PROD) {
          console.log(`[2FA google] code for ${user.email}: ${code} emailSent=${emailSent}`);
        }
        const exposeCode = !IS_PROD || !emailSent;
        return res.json({
          requires2FA: true,
          email: user.email,
          emailSent,
          debugCode: exposeCode ? code : undefined,
          message: emailSent
            ? 'Two-factor code sent to your email. Please enter it to continue.'
            : IS_PROD
              ? 'Unable to deliver verification email right now. Use the code shown below or click Resend.'
              : 'Email delivery is not configured in dev. Use the dev code shown here or click Resend.',
        });
      }
    } catch (e) {
      console.error('2fa google check failed', e);
    }

    const effectivePlan = await safeResolveEffectiveUserPlan(user);
    await issueToken(req, res, user.id, user.email);
    res.json({
      user: {
        id: user.id,
        name: user.name || name,
        email: user.email,
        avatarUrl: avatarUrl || user.avatarUrl,
        emailVerified: true,
        twoFactorEnabled: (user as any).twoFactorEnabled ?? false,
        ...buildPlanUserFields(effectivePlan),
        isAdmin: isAdmin(user.email),
      },
    });
  } catch (e: any) {
    console.error('Google sign-in failed after token verification:', e?.message || e, e?.stack || '');
    if (String(e?.message || '').includes('JWT_SECRET')) {
      return res.status(500).json({ error: 'Server configuration error (JWT_SECRET). Contact the administrator.' });
    }
    res.status(500).json({ error: 'Google authentication failed (server error). Check server logs.' });
  }
});

router.post('/forgot-password', async (req: Request, res: Response) => {
  try {
    const email = sanitize(req.body.email || '').toLowerCase();
    if (!email) return res.status(400).json({ error: 'Email required' });

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) {
      return res.json({ message: 'If that email exists, a reset link has been sent.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await db.insert(passwordResetTokens).values({ userId: user.id, token, expiresAt });

    try {
      const frontend = process.env.FRONTEND_URL || process.env.BACKEND_URL || 'http://localhost:5173';
      const link = `${frontend.replace(/\/$/, '')}/reset-password?token=${token}`;
      await sendEmail({ to: email, subject: 'Reset your password — MyPlanner', html: resetEmailHtml(user.name || email, link), text: `Hi ${user.name || email}, reset your password: ${link}` });
    } catch (e) { console.error('reset email failed', e); }

    const shouldExposeResetToken =
      process.env.NODE_ENV !== 'production' && process.env.EXPOSE_RESET_TOKEN === 'true';
    res.json({
      message: 'If that email exists, a reset link has been sent.',
      resetToken: shouldExposeResetToken ? token : undefined,
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/reset-password', async (req: Request, res: Response) => {
  try {
    const { token, password } = req.body;
    if (!token || !password) return res.status(400).json({ error: 'Token and password required' });
    const resetPasswordError = await validatePasswordPolicy(String(password));
    if (resetPasswordError) return res.status(400).json({ error: resetPasswordError });

    const [resetRecord] = await db.select().from(passwordResetTokens).where(eq(passwordResetTokens.token, token)).limit(1);
    if (!resetRecord || resetRecord.used || new Date(resetRecord.expiresAt) < new Date()) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await db.update(users).set({ passwordHash }).where(eq(users.id, resetRecord.userId));
    await db.update(passwordResetTokens).set({ used: true }).where(eq(passwordResetTokens.id, resetRecord.id));

    res.json({ message: 'Password updated successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Change (or, for Google sign-ups without one, set) the signed-in user's password.
router.post('/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || !newPassword) return res.status(400).json({ error: 'New password is required' });
    const policyError = await validatePasswordPolicy(newPassword);
    if (policyError) return res.status(400).json({ error: policyError });
    const [user] = await db.select().from(users).where(eq(users.id, req.userId!)).limit(1);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.passwordHash) {
      if (typeof currentPassword !== 'string' || !currentPassword) return res.status(400).json({ error: 'Enter your current password' });
      const ok = await bcrypt.compare(currentPassword, user.passwordHash);
      if (!ok) return res.status(400).json({ error: 'Your current password is incorrect' });
      if (await bcrypt.compare(newPassword, user.passwordHash)) return res.status(400).json({ error: 'Choose a password you have not used here before' });
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await db.update(users).set({ passwordHash }).where(eq(users.id, user.id));
    res.json({ message: 'Password updated', hadPassword: !!user.passwordHash });
  } catch (e) {
    console.error('change-password failed:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Whether the signed-in user has a password (Google-only accounts do not).
router.get('/password-status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [user] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, req.userId!)).limit(1);
    res.json({ hasPassword: !!user?.passwordHash });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

router.get('/me', async (req: Request, res: Response) => {
  try {
    const token = (req as any).cookies?.token || req.headers.authorization?.replace('Bearer ', '');
    if (!token) return res.json({ user: null });
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) return res.json({ user: null });
    let payload: any;
    try { payload = jwt.verify(token, jwtSecret) as any; } catch { return res.json({ user: null }); }
    const userId = payload.userId;
    if (!userId) return res.json({ user: null });
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      res.clearCookie('token', getCookieOpts(req, 0));
      return res.json({ user: null });
    }
    
    const effectivePlan = await safeResolveEffectiveUserPlan(user);
    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatarUrl: user.avatarUrl,
        emailVerified: (user as any).emailVerified ?? false,
        twoFactorEnabled: (user as any).twoFactorEnabled ?? false,
        ...buildPlanUserFields(effectivePlan),
        isAdmin: isAdmin(user.email),
      },
    });
  } catch (e) {
    console.error('Error in /api/auth/me:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/verify-email', async (req: Request, res: Response) => {
  try {
    const token = sanitize(req.body.token || req.query.token as string || '');
    if (!token) return res.status(400).json({ error: 'Token required' });
    const [pending] = await db.select().from(pendingSignups).where(eq(pendingSignups.token, token)).limit(1);
    if (pending) {
      if (new Date(pending.expiresAt) < new Date()) return res.status(400).json({ error: 'Invalid or expired token' });
      const existing = await db.select().from(users).where(eq(users.email, pending.email)).limit(1);
      if (existing.length > 0) {
        await db.delete(pendingSignups).where(eq(pendingSignups.token, token));
        return res.json({ message: 'Email already verified. Please log in.' });
      }
      const trialDays = await getSettingNumber('trial_days', 0);
      const defaultLanguage = normalizeLanguageCode(await getSetting('default_language', 'en'));
      const insertValues: Record<string, any> = { name: pending.name, email: pending.email, passwordHash: pending.passwordHash, emailVerified: true };
      if (trialDays > 0) insertValues.subscriptionStatus = 'trialing';
      const [user] = await db.insert(users).values(insertValues as any).returning();
      await db.insert(userSettings).values({ userId: user.id, language: defaultLanguage, ...(await getNewUserAppearanceDefaults()) }).onConflictDoNothing();
      await consumeSignupIntent(pending.email, user.id);
      await db.delete(pendingSignups).where(eq(pendingSignups.token, token));
      return res.json({ message: 'Email verified successfully. You can now log in.' });
    }
    const [record] = await db.select().from(emailVerificationTokens).where(eq(emailVerificationTokens.token, token)).limit(1);
    if (!record || record.used || new Date(record.expiresAt) < new Date()) return res.status(400).json({ error: 'Invalid or expired token' });
    await db.update(users).set({ emailVerified: true } as any).where(eq(users.id, record.userId));
    await db.update(emailVerificationTokens).set({ used: true }).where(eq(emailVerificationTokens.id, record.id));
    res.json({ message: 'Email verified successfully' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.get('/verify-email', async (req: Request, res: Response) => {
  const token = sanitize((req.query.token as string) || '');
  if (!token) return res.status(400).send('Missing token');
  const [pending] = await db.select().from(pendingSignups).where(eq(pendingSignups.token, token)).limit(1);
  if (pending) {
    if (new Date(pending.expiresAt) < new Date()) return res.status(400).send('Invalid or expired token');
    const existing = await db.select().from(users).where(eq(users.email, pending.email)).limit(1);
    if (existing.length > 0) {
      await db.delete(pendingSignups).where(eq(pendingSignups.token, token));
      const frontend2 = process.env.FRONTEND_URL || '/';
      return res.redirect(`${frontend2.replace(/\/$/, '')}/verify-email?success=1`);
    }
    const trialDays = await getSettingNumber('trial_days', 0);
    const defaultLanguage = normalizeLanguageCode(await getSetting('default_language', 'en'));
    const insertValues: Record<string, any> = { name: pending.name, email: pending.email, passwordHash: pending.passwordHash, emailVerified: true };
    if (trialDays > 0) insertValues.subscriptionStatus = 'trialing';
    const [user] = await db.insert(users).values(insertValues as any).returning();
    await db.insert(userSettings).values({ userId: user.id, language: defaultLanguage, ...(await getNewUserAppearanceDefaults()) }).onConflictDoNothing();
    await consumeSignupIntent(pending.email, user.id);
    await db.delete(pendingSignups).where(eq(pendingSignups.token, token));
    const frontend = process.env.FRONTEND_URL || '/';
    return res.redirect(`${frontend.replace(/\/$/, '')}/verify-email?success=1`);
  }
  const [record] = await db.select().from(emailVerificationTokens).where(eq(emailVerificationTokens.token, token)).limit(1);
  if (!record || record.used || new Date(record.expiresAt) < new Date()) return res.status(400).send('Invalid or expired token');
  await db.update(users).set({ emailVerified: true } as any).where(eq(users.id, record.userId));
  await db.update(emailVerificationTokens).set({ used: true }).where(eq(emailVerificationTokens.id, record.id));
  const frontend = process.env.FRONTEND_URL || '/';
  return res.redirect(`${frontend.replace(/\/$/, '')}/verify-email?success=1`);
});

router.post('/resend-verification', async (req: Request, res: Response) => {
  try {
    const email = sanitize(req.body.email || '').toLowerCase();
    if (!email) return res.status(400).json({ error: 'Email required' });
    const [pending] = await db.select().from(pendingSignups).where(eq(pendingSignups.email, email)).limit(1);
    if (pending) {
      if (new Date(pending.expiresAt) > new Date()) {
        const frontend = process.env.FRONTEND_URL || process.env.BACKEND_URL || 'http://localhost:5173';
        const link = `${frontend.replace(/\/$/, '')}/verify-email?token=${pending.token}`;
        await sendEmail({ to: email, subject: 'Verify your email — MyPlanner', html: verificationEmailHtml(pending.name, link), text: `Verify: ${link}` });
        return res.json({ message: 'Verification email resent. Please check your inbox.' });
      } else {
        await db.delete(pendingSignups).where(eq(pendingSignups.email, email));
      }
    }
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) return res.json({ message: 'If that email exists, a verification link has been sent.' });
    if ((user as any).emailVerified) return res.json({ message: 'Email already verified' });
    const vToken = crypto.randomBytes(32).toString('hex');
    const vExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await db.insert(emailVerificationTokens).values({ userId: user.id, token: vToken, expiresAt: vExpiresAt });
    const frontend = process.env.FRONTEND_URL || process.env.BACKEND_URL || 'http://localhost:5173';
    const link = `${frontend.replace(/\/$/, '')}/verify-email?token=${vToken}`;
    await sendEmail({ to: email, subject: 'Verify your email — MyPlanner', html: verificationEmailHtml(user.name, link), text: `Verify: ${link}` });
    res.json({ message: 'If that email exists, a verification link has been sent.' });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.post('/two-factor/verify', async (req: Request, res: Response) => {
  try {
    const email = sanitize(req.body.email || '').toLowerCase();
    const code = sanitize(req.body.code || '').replace(/\D/g, '').slice(0, 6);
    if (!email || !code) return res.status(400).json({ error: 'Email and code required' });
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) return res.status(400).json({ error: 'Invalid code' });
    // Look up the newest tokens first — the old code fetched an arbitrary (oldest) row,
    // so re-logins invalidated the code the user just received.
    const recent = await db.select().from(twoFactorTokens).where(eq(twoFactorTokens.userId, user.id)).orderBy(desc(twoFactorTokens.id)).limit(10);
    const record = recent.find((r) => r.code === code && !r.used && new Date(r.expiresAt) > new Date());
    if (!record) {
      const match = recent.find((r) => r.code === code);
      if (match && match.used) return res.status(400).json({ error: 'Code already used. Please log in again to get a new code.' });
      if (match && new Date(match.expiresAt) <= new Date()) return res.status(400).json({ error: 'Code expired. Please log in again to get a new code.' });
      const locked = await recordTwoFactorFailure(user.id);
      if (locked) {
        return res.status(429).json({ error: 'Too many invalid codes. Current codes were invalidated; please request a new code.' });
      }
      return res.status(400).json({ error: 'Invalid code' });
    }
    clearTwoFactorFailures(user.id);
    await db.update(twoFactorTokens).set({ used: true }).where(eq(twoFactorTokens.id, record.id));
    const effectivePlan = await safeResolveEffectiveUserPlan(user);
    await issueToken(req, res, user.id, user.email);
    res.json({ user: { id: user.id, name: user.name, email: user.email, avatarUrl: user.avatarUrl, emailVerified: (user as any).emailVerified ?? true, twoFactorEnabled: true, ...buildPlanUserFields(effectivePlan), isAdmin: isAdmin(user.email) } });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.post('/two-factor/resend', async (req: Request, res: Response) => {
  try {
    const email = sanitize(req.body.email || '').toLowerCase();
    if (!email) return res.status(400).json({ error: 'Email required' });
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) return res.json({ message: 'If that email exists, a new code has been sent.' });
    if (!(user as any).twoFactorEnabled) return res.status(400).json({ error: 'Two-factor is not enabled for this account' });
    const code = generateTwoFactorCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    try {
      await db.update(twoFactorTokens).set({ used: true }).where(and(eq(twoFactorTokens.userId, user.id), eq(twoFactorTokens.used, false)));
    } catch {}
    await db.insert(twoFactorTokens).values({ userId: user.id, code, expiresAt });
    clearTwoFactorFailures(user.id);
    let emailSent = false;
    try {
      const { twoFactorEmailHtml } = await import('../lib/email.js');
      const { sendEmail } = await import('../lib/email.js');
      emailSent = await sendEmail({ to: user.email, subject: 'Your login code — MyPlanner', html: twoFactorEmailHtml(user.name, code), text: `Your code is ${code} (expires in 10 min)` });
    } catch (e) { console.error('2fa resend email failed', e); emailSent = false; }
    if (!IS_PROD) {
      console.log(`[2FA resend] code for ${user.email}: ${code} emailSent=${emailSent}`);
    }
    const exposeCode = !IS_PROD || !emailSent;
    return res.json({
      message: emailSent
        ? 'New code sent. Check your inbox (and spam).'
        : IS_PROD
          ? 'Unable to deliver verification email right now. Use the code shown below or try again later.'
          : 'Email delivery failed — use the dev code shown here.',
      emailSent,
      debugCode: exposeCode ? code : undefined,
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.post('/two-factor/send-disable-code', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const [user] = await db.select().from(users).where(eq(users.id, req.userId!)).limit(1);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (!(user as any).twoFactorEnabled) {
      return res.status(400).json({ error: 'Two-factor authentication is not currently enabled.' });
    }

    const code = generateTwoFactorCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    try {
      await db.update(twoFactorTokens).set({ used: true }).where(and(eq(twoFactorTokens.userId, user.id), eq(twoFactorTokens.used, false)));
    } catch {}
    await db.insert(twoFactorTokens).values({ userId: user.id, code, expiresAt });
    clearTwoFactorFailures(user.id);

    let emailSent = false;
    try {
      const { twoFactorEmailHtml, sendEmail } = await import('../lib/email.js');
      emailSent = await sendEmail({
        to: user.email,
        subject: 'Security verification code — MyPlanner',
        html: twoFactorEmailHtml(user.name, code),
        text: `Your verification code to disable 2FA is ${code} (expires in 10 minutes)`,
      });
    } catch (e) {
      console.error('2FA disable code email failed:', e);
    }

    const exposeCode = !IS_PROD || !emailSent;
    return res.json({
      success: true,
      message: emailSent
        ? 'Verification code sent to your email.'
        : IS_PROD
          ? 'Unable to deliver verification email right now. Use the code shown below or try again later.'
          : 'Code generated (email delivery simulated in dev).',
      debugCode: exposeCode ? code : undefined,
    });
  } catch (e) {
    console.error('Send disable 2FA code error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/two-factor/disable', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ error: 'Verification code is required.' });

    const [user] = await db.select().from(users).where(eq(users.id, req.userId!)).limit(1);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const recent = await db
      .select()
      .from(twoFactorTokens)
      .where(and(eq(twoFactorTokens.userId, user.id), eq(twoFactorTokens.used, false)))
      .orderBy(desc(twoFactorTokens.id))
      .limit(5);

    const match = recent.find(r => r.code === String(code).trim());
    if (!match) {
      const locked = await recordTwoFactorFailure(user.id);
      if (locked) {
        return res.status(429).json({ error: 'Too many invalid attempts. Existing verification codes have been invalidated — please request a new code.' });
      }
      return res.status(400).json({ error: 'Invalid verification code. Please check and try again.' });
    }
    clearTwoFactorFailures(user.id);

    if (new Date(match.expiresAt).getTime() < Date.now()) {
      return res.status(400).json({ error: 'Verification code has expired. Please request a new code.' });
    }

    await db.update(twoFactorTokens).set({ used: true }).where(eq(twoFactorTokens.id, match.id));
    await db.update(users).set({ twoFactorEnabled: false } as any).where(eq(users.id, user.id));

    res.json({ enabled: false, message: 'Two-factor authentication disabled successfully.' });
  } catch (e) {
    console.error('Disable 2FA error:', e);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/two-factor/enable', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const enabled = Boolean(req.body.enabled);
    if (!enabled) {
      return res.status(400).json({
        error: 'Verification required to disable two-factor authentication.',
        requiresVerification: true,
      });
    }
    await db.update(users).set({ twoFactorEnabled: true } as any).where(eq(users.id, req.userId!));
    // Do NOT send any email here. Exactly one email is sent per login attempt
    // in POST /login (and Google 2FA path / resend).
    res.json({ enabled: true, emailSent: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.post('/logout', (req, res: Response) => {
  res.clearCookie('token', getCookieOpts(req, 0));
  res.json({ message: 'Logged out' });
});

router.delete('/account', requireAuth, async (req: AuthRequest, res: Response) => {
  const userId = req.userId!;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // pending_signups has no user_id column (keyed by email) — handle via email.
    const [me] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1);
    const byUserId = ['email_verification_tokens','password_reset_tokens','two_factor_tokens','sessions','user_settings','board_snapshots','note_snapshots','goal_snapshots','habit_snapshots','tags','notes','goals','habits','documents','deep_focus_sessions','support_tickets','pending_user_changes','user_notifications','activity_logs','energy_logs','ai_requests','google_calendar_tokens','dashboard_widget_usage','task_templates','note_templates','goal_templates','habit_templates','project_chat_messages'];
    const byOwnerId = ['projects','workspaces','organizations'];
    const byMember = ['project_members','workspace_members','organization_members','group_members'];
    // chat_messages uses user_id; ticket_messages uses sender_id.
    const run = async (sqlText: string, params: any[] = []) => {
      try { await client.query(sqlText, params); } catch (e) { console.error('cleanup failed:', sqlText, (e as any)?.message); }
    };
    // Children before parents to satisfy FKs. Boards hierarchy has no
    // ON DELETE CASCADE in Drizzle-managed DBs, so delete explicitly.
    const orderedUserTables = [
      'task_tag_assignments',
      'note_tag_assignments',
      'goal_tag_assignments',
      'habit_tag_assignments',
    ];
    for (const tbl of orderedUserTables) {
      await run(`DELETE FROM ${tbl} WHERE tag_id IN (SELECT id FROM tags WHERE user_id = $1)`, [userId]);
    }
    for (const tbl of byUserId) {
      await run(`DELETE FROM ${tbl} WHERE user_id = $1`, [userId]);
    }
    if (me?.email) {
      await run(`DELETE FROM pending_signups WHERE email = $1`, [me.email]);
    }
    await run(`DELETE FROM ticket_messages WHERE sender_id = $1`, [userId]);
    await run(`DELETE FROM chat_messages WHERE user_id = $1`, [userId]);
    for (const tbl of byMember) {
      await run(`DELETE FROM ${tbl} WHERE user_id = $1`, [userId]);
    }
    // Owned parents: members cascade, but delete explicitly first for safety.
    await run(`DELETE FROM project_members WHERE project_id IN (SELECT id FROM projects WHERE owner_id = $1)`, [userId]);
    await run(`DELETE FROM milestones WHERE project_id IN (SELECT id FROM projects WHERE owner_id = $1)`, [userId]);
    for (const tbl of byOwnerId) {
      await run(`DELETE FROM ${tbl} WHERE owner_id = $1`, [userId]);
    }
    // Legacy task hierarchy (may not exist on all installs).
    await run(`DELETE FROM task_attachments WHERE task_id IN (SELECT id::text FROM tasks WHERE board_id IN (SELECT id FROM boards WHERE user_id = $1))`, [userId]);
    await run(`DELETE FROM checklist_items WHERE checklist_id IN (SELECT c.id FROM checklists c JOIN tasks t ON t.id = c.task_id JOIN boards b ON b.id = t.board_id WHERE b.user_id = $1)`, [userId]);
    await run(`DELETE FROM checklists WHERE task_id IN (SELECT t.id FROM tasks t JOIN boards b ON b.id = t.board_id WHERE b.user_id = $1)`, [userId]);
    await run(`DELETE FROM labels WHERE task_id IN (SELECT t.id FROM tasks t JOIN boards b ON b.id = t.board_id WHERE b.user_id = $1)`, [userId]);
    await run(`DELETE FROM tasks WHERE board_id IN (SELECT id FROM boards WHERE user_id = $1)`, [userId]);
    await run(`DELETE FROM columns WHERE board_id IN (SELECT id FROM boards WHERE user_id = $1)`, [userId]);
    await run(`DELETE FROM boards WHERE user_id = $1`, [userId]);
    await run(`DELETE FROM whiteboard_connections WHERE whiteboard_id IN (SELECT id FROM whiteboards WHERE user_id = $1)`, [userId]);
    await run(`DELETE FROM whiteboard_items WHERE whiteboard_id IN (SELECT id FROM whiteboards WHERE user_id = $1)`, [userId]);
    await run(`DELETE FROM whiteboards WHERE user_id = $1`, [userId]);
    await run(`DELETE FROM shared_tasks WHERE workspace_id IN (SELECT id FROM workspaces WHERE owner_id = $1)`, [userId]);
    await run(`DELETE FROM group_members WHERE group_id IN (SELECT g.id FROM groups g JOIN workspaces w ON w.id = g.workspace_id WHERE w.owner_id = $1)`, [userId]);
    await run(`DELETE FROM groups WHERE workspace_id IN (SELECT id FROM workspaces WHERE owner_id = $1)`, [userId]);
    await run(`DELETE FROM users WHERE id = $1`, [userId]);
    await client.query('COMMIT');
    res.clearCookie('token', getCookieOpts(req, 0));
    res.json({ message: 'Account deleted' });
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch {}
    console.error('delete account failed', e);
    res.status(500).json({ error: 'Failed to delete account. Please contact support.' });
  } finally {
    client.release();
  }
});

export default router;
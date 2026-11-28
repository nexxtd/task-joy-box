import { Router } from 'express';
import { db, pool } from '../db.js';
import { users, userSettings, type UpdateUserSettings } from '../../shared/schema.js';
import { eq } from 'drizzle-orm';
import { requireAuth } from '../middleware/auth.js';
import { normalizeLanguageCode } from '../lib/language.js';
import { getSetting, getSettingBoolean, getSettingNumber, getNewUserAppearanceDefaults } from '../lib/settings.js';

const router = Router();

// Booleans may arrive as true/false, 'true'/'false' or 0/1 — Boolean('false') would be true.
const toBool = (v: unknown): boolean => v === true || v === 'true' || v === 1 || v === '1';

// Public, unauthenticated app configuration driven by Admin > Settings.
// Consumed by the client for banners, feature toggles and sign-up rules.
// Never put secrets here.
router.get('/public', async (_req, res) => {
  try {
    const [
      maintenanceMode, maintenanceMessage, signupOpen, announcementOn, announcementMessage,
      announcementTone, announcementLink, supportEmail, maxAttachmentMb, minPasswordLength,
      requireUpper, requireNumber, requireSymbol, defaultTheme, defaultAccent,
      fAi, fChat, fTemplates, fIntegrations, fWhiteboards, fDeepFocus, publicTemplates, allowGoogle,
    ] = await Promise.all([
      getSettingBoolean('maintenance_mode', false),
      getSetting('maintenance_message', 'We are currently performing scheduled maintenance. Please check back shortly.'),
      getSettingBoolean('signup_open', true),
      getSettingBoolean('announcement_banner', false),
      getSetting('announcement_banner_message', ''),
      getSetting('announcement_banner_tone', 'info'),
      getSetting('announcement_banner_link', ''),
      getSetting('support_contact_email', 'support@myplanner.app'),
      getSettingNumber('max_attachment_mb', 25),
      getSettingNumber('min_password_length', 8),
      getSettingBoolean('password_require_uppercase', false),
      getSettingBoolean('password_require_number', false),
      getSettingBoolean('password_require_symbol', false),
      getSetting('default_theme', 'system'),
      getSetting('default_accent_color', '#000000'),
      getSettingBoolean('feature_ai_enabled', true),
      getSettingBoolean('feature_project_chat_enabled', true),
      getSettingBoolean('feature_templates_enabled', true),
      getSettingBoolean('feature_integrations_enabled', true),
      getSettingBoolean('feature_whiteboards_enabled', true),
      getSettingBoolean('feature_deepfocus_enabled', true),
      getSettingBoolean('enable_public_templates', true),
      getSettingBoolean('allow_google_auth', true),
    ]);
    const tone = ['info', 'success', 'warning', 'critical'].includes(announcementTone) ? announcementTone : 'info';
    const link = /^https?:\/\//i.test(announcementLink.trim()) || announcementLink.trim().startsWith('/') ? announcementLink.trim() : '';
    res.set('Cache-Control', 'public, max-age=30');
    res.json({
      maintenance: { enabled: maintenanceMode, message: maintenanceMode ? maintenanceMessage : null },
      announcement: {
        enabled: announcementOn && announcementMessage.trim().length > 0,
        message: announcementOn ? announcementMessage.trim() : '',
        tone,
        link,
      },
      signup: { open: signupOpen, googleEnabled: allowGoogle },
      passwordPolicy: { minLength: minPasswordLength, requireUppercase: requireUpper, requireNumber, requireSymbol },
      uploads: { maxAttachmentMb },
      appearance: { defaultTheme, defaultAccentColor: defaultAccent },
      supportEmail,
      features: {
        ai: fAi,
        projectChat: fChat,
        templates: fTemplates,
        publicTemplates: fTemplates && publicTemplates,
        integrations: fIntegrations,
        whiteboards: fWhiteboards,
        deepFocus: fDeepFocus,
      },
    });
  } catch (error) {
    console.error('Error fetching public settings:', error);
    res.status(500).json({ error: 'Failed to fetch public settings' });
  }
});

// ── Hidden projects (Tasks / Notes pages) ───────────────────────────────────
// Stored as JSON text { tasks: number[], notes: number[] } in
// user_settings.hidden_projects. The column is added lazily so older DBs work.
const HIDDEN_PAGES = new Set(['tasks', 'notes']);
let hiddenColumnReady: Promise<void> | null = null;
const ensureHiddenColumn = () => {
  if (!hiddenColumnReady) {
    hiddenColumnReady = pool
      .query('ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS hidden_projects TEXT')
      .then(() => undefined)
      .catch((e) => { hiddenColumnReady = null; throw e; });
  }
  return hiddenColumnReady;
};
const parseHidden = (raw: unknown): Record<string, number[]> => {
  try {
    const obj = typeof raw === 'string' && raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch { return {}; }
};
const cleanIds = (v: unknown): number[] =>
  Array.isArray(v)
    ? Array.from(new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))).slice(0, 1000)
    : [];

router.get('/hidden-projects', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).userId;
    await ensureHiddenColumn();
    const { rows } = await pool.query('SELECT hidden_projects FROM user_settings WHERE user_id = $1 LIMIT 1', [userId]);
    const all = parseHidden(rows[0]?.hidden_projects);
    const page = String(req.query.page || '');
    res.set('Cache-Control', 'no-store');
    if (HIDDEN_PAGES.has(page)) return res.json({ page, ids: cleanIds(all[page]) });
    res.json({ tasks: cleanIds(all.tasks), notes: cleanIds(all.notes) });
  } catch (error) {
    console.error('Error fetching hidden projects:', error);
    res.status(500).json({ error: 'Failed to fetch hidden projects' });
  }
});

router.put('/hidden-projects', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).userId;
    const page = String(req.body?.page || '');
    if (!HIDDEN_PAGES.has(page)) return res.status(400).json({ error: 'Invalid page' });
    const ids = cleanIds(req.body?.ids);
    await ensureHiddenColumn();
    const [existing] = await db.select({ id: userSettings.id }).from(userSettings).where(eq(userSettings.userId, userId)).limit(1);
    if (!existing) {
      await db.insert(userSettings).values({ userId, ...(await getNewUserAppearanceDefaults()) } as any).onConflictDoNothing();
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT hidden_projects FROM user_settings WHERE user_id = $1 FOR UPDATE', [userId]);
      const all = parseHidden(rows[0]?.hidden_projects);
      all[page] = ids;
      await client.query('UPDATE user_settings SET hidden_projects = $2, updated_at = NOW() WHERE user_id = $1', [userId, JSON.stringify(all)]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    res.json({ page, ids });
  } catch (error) {
    console.error('Error saving hidden projects:', error);
    res.status(500).json({ error: 'Failed to save hidden projects' });
  }
});

// Get user settings
router.get('/', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).userId;
    let [settings] = await db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1);

    if (!settings) {
      // Create default settings if they don't exist (honoring admin appearance defaults)
      const [newSettings] = await db.insert(userSettings).values({
        userId,
        ...(await getNewUserAppearanceDefaults()),
      }).returning();
      settings = newSettings;
    }

    res.set('Cache-Control', 'no-store');
    res.json(settings);
  } catch (error) {
    console.error('Error fetching settings:', error);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// Update user settings
router.patch('/', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).userId;
    const { theme, fontFamily, accentColor, accentHsl, language, dashboardShortcut, normalAlerts, smartAlerts, emailNotifs, weeklyAiSummary, energyMorning, energyAfternoon, energyEvening, energyTrackerEnabled, tutorialCompleted, reduceMotion } = req.body;

    // Only language CODES (en, zh, ...) are stored on the account — never
    // display names ("中文"), which broke non-Latin locales client-side.
    // Legacy name values are normalized so old accounts self-heal.
    const languageCode = language !== undefined ? normalizeLanguageCode(language) : undefined;

    const allowedAccents = new Set(['#000000', '#2563EB', '#7C3AED', '#059669', '#D97706', '#DC2626', '#DB2777'].map(s => s.toLowerCase()));
    const isCustomAccent = accentColor !== undefined && !allowedAccents.has(String(accentColor).toLowerCase());
    const isCustomFont = fontFamily !== undefined && fontFamily !== 'Inter';
    const isCustomTheme = theme !== undefined && theme !== 'system' && theme !== 'light';
    if (isCustomAccent || isCustomFont || isCustomTheme) {
      const { resolveEffectiveUserPlan } = await import('../lib/orgLifecycle.js');
      const effectivePlan = await resolveEffectiveUserPlan(userId);
      const isPaid = effectivePlan.tier === 'pro' || effectivePlan.tier === 'premium';
      if (!isPaid) {
        return res.status(403).json({ error: 'Custom colors, fonts and themes require Premium or Pro. Please upgrade.' });
      }
    }

    const VALID_SHORTCUTS = new Set(['/projects', '/tasks', '/insights', '/notes', '/calendar', '/ai-chat', '/support', '/settings']);
    const cleanShortcut = dashboardShortcut !== undefined && VALID_SHORTCUTS.has(String(dashboardShortcut)) ? String(dashboardShortcut) : undefined;

    const buildSet = (withShortcut: boolean) => ({
        ...(theme !== undefined ? { theme } : {}),
        ...(fontFamily !== undefined ? { fontFamily } : {}),
        ...(accentColor !== undefined ? { accentColor } : {}),
        ...(accentHsl !== undefined ? { accentHsl } : {}),
        ...(languageCode !== undefined ? { language: languageCode } : {}),
        ...(withShortcut && cleanShortcut !== undefined ? { dashboardShortcut: cleanShortcut } : {}),
        ...(normalAlerts !== undefined ? { normalAlerts: toBool(normalAlerts) } : {}),
        ...(smartAlerts !== undefined ? { smartAlerts: toBool(smartAlerts) } : {}),
        ...(emailNotifs !== undefined ? { emailNotifs: toBool(emailNotifs) } : {}),
        ...(weeklyAiSummary !== undefined ? { weeklyAiSummary: toBool(weeklyAiSummary) } : {}),
        ...(energyMorning !== undefined ? { energyMorning } : {}),
        ...(energyAfternoon !== undefined ? { energyAfternoon } : {}),
        ...(energyEvening !== undefined ? { energyEvening } : {}),
        ...(energyTrackerEnabled !== undefined ? { energyTrackerEnabled } : {}),
        ...(tutorialCompleted === true ? { tutorialCompleted: true } : {}),
        ...(reduceMotion !== undefined ? { reduceMotion: toBool(reduceMotion) } : {}),
        updatedAt: new Date().toISOString(),
      } as UpdateUserSettings as any);

    let updatedSettings: any = null;
    try {
      [updatedSettings] = await db.update(userSettings)
        .set(buildSet(true))
        .where(eq(userSettings.userId, userId))
        .returning();
    } catch (e: any) {
      // Old DBs without the dashboard_shortcut column (pre-migration):
      // retry without it so language/other saves never fail.
      if (cleanShortcut !== undefined && String(e?.message || '').includes('dashboard_shortcut')) {
        [updatedSettings] = await db.update(userSettings)
          .set(buildSet(false))
          .where(eq(userSettings.userId, userId))
          .returning();
      } else {
        throw e;
      }
    }

    if (!updatedSettings) {
      try {
        const [created] = await db.insert(userSettings).values({
          userId,
          ...(theme !== undefined ? { theme } : {}),
          ...(fontFamily !== undefined ? { fontFamily } : {}),
          ...(accentColor !== undefined ? { accentColor } : {}),
          ...(accentHsl !== undefined ? { accentHsl } : {}),
          ...(languageCode !== undefined ? { language: languageCode } : {}),
          ...(cleanShortcut !== undefined ? { dashboardShortcut: cleanShortcut } : {}),
          ...(normalAlerts !== undefined ? { normalAlerts: toBool(normalAlerts) } : {}),
          ...(smartAlerts !== undefined ? { smartAlerts: toBool(smartAlerts) } : {}),
          ...(emailNotifs !== undefined ? { emailNotifs: toBool(emailNotifs) } : {}),
          ...(weeklyAiSummary !== undefined ? { weeklyAiSummary: toBool(weeklyAiSummary) } : {}),
          ...(energyMorning !== undefined ? { energyMorning } : {}),
          ...(energyAfternoon !== undefined ? { energyAfternoon } : {}),
          ...(energyEvening !== undefined ? { energyEvening } : {}),
          ...(energyTrackerEnabled !== undefined ? { energyTrackerEnabled } : {}),
          ...(tutorialCompleted === true ? { tutorialCompleted: true } : {}),
          ...(reduceMotion !== undefined ? { reduceMotion: toBool(reduceMotion) } : {}),
        } as any).returning();
        return res.json(created);
      } catch (e: any) {
        if (cleanShortcut !== undefined && String(e?.message || '').includes('dashboard_shortcut')) {
          const [created] = await db.insert(userSettings).values({
            userId,
            ...(theme !== undefined ? { theme } : {}),
            ...(fontFamily !== undefined ? { fontFamily } : {}),
            ...(accentColor !== undefined ? { accentColor } : {}),
            ...(accentHsl !== undefined ? { accentHsl } : {}),
            ...(languageCode !== undefined ? { language: languageCode } : {}),
            ...(normalAlerts !== undefined ? { normalAlerts: toBool(normalAlerts) } : {}),
            ...(smartAlerts !== undefined ? { smartAlerts: toBool(smartAlerts) } : {}),
            ...(emailNotifs !== undefined ? { emailNotifs: toBool(emailNotifs) } : {}),
            ...(weeklyAiSummary !== undefined ? { weeklyAiSummary: toBool(weeklyAiSummary) } : {}),
            ...(energyMorning !== undefined ? { energyMorning } : {}),
            ...(energyAfternoon !== undefined ? { energyAfternoon } : {}),
            ...(energyEvening !== undefined ? { energyEvening } : {}),
            ...(energyTrackerEnabled !== undefined ? { energyTrackerEnabled } : {}),
            ...(tutorialCompleted === true ? { tutorialCompleted: true } : {}),
          } as any).returning();
          return res.json(created);
        }
        throw e;
      }
    }
    res.json(updatedSettings);
  } catch (error) {
    console.error('Error updating settings:', error);
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

export default router;

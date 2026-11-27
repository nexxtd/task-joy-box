import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import jwt from 'jsonwebtoken';
import cookieParser from 'cookie-parser';
import session from 'express-session';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import authRoutes from './routes/auth.js';
import aiRoutes from './routes/ai.js';
import calendarRoutes from './routes/calendar.js';
import paymentRoutes from './routes/payment.js';
import collaborationRoutes from './routes/collaboration.js';
import organizationsRoutes from './routes/organizations.js';
import orgManagementRoutes from './routes/orgManagement.js';
import workspaceRoutes from './routes/workspace.js';
import projectsRoutes from './routes/projects.js';
import goalsRoutes from './routes/goals.js';
import habitsRoutes from './routes/habits.js';
import notesRoutes from './routes/notes.js';
import tagsRoutes from './routes/tags.js';
import settingsRoutes from './routes/settings.js';
import attachmentRoutes from './routes/attachments.js';
import adminRoutes from './routes/admin.js';
import boardRoutes from './routes/boards.js';
import noteBoardRoutes from './routes/noteBoards.js';
import goalBoardRoutes from './routes/goalBoards.js';
import habitBoardRoutes from './routes/habitBoards.js';
import whiteboardsRoutes from './routes/whiteboards.js';
import deepFocusRoutes from './routes/deepFocus.js';
import energyRoutes from './routes/energy.js';
import supportRoutes from './routes/support.js';
import { getSettingBoolean, getSetting, getSettingNumber, requireFeatureEnabled } from './lib/settings.js';
import { firewall, sanitizePrototypePollution, inspectRequestBody } from './middleware/firewall.js';
import milestonesRoutes from './routes/milestones.js';
import taskTemplatesRoutes from './routes/taskTemplates.js';
import noteTemplatesRoutes from './routes/noteTemplates.js';
import goalTemplatesRoutes from './routes/goalTemplates.js';
import habitTemplatesRoutes from './routes/habitTemplates.js';
import notificationsRoutes from './routes/notifications.js';
import dashboardRoutes from './routes/dashboard.js';
import documentsRoutes from './routes/documents.js';
import integrationsRoutes from './routes/integrations.js';
import cronRoutes from './routes/cron.js';
import pricingRoutes, { billingRouter } from './routes/pricing.js';
import referralsRoutes from './routes/referrals.js';
import xpRoutes from './routes/xp.js';
import path from 'path';
import connectPg from 'connect-pg-simple';
import { pool } from './db.js';
import { initDatabase } from './init-db.js';

const PostgresStore = connectPg(session);
const sessionStore = new PostgresStore({
  pool: pool,
  createTableIfMissing: true
});

sessionStore.on('error', (error: any) => {
  console.error('Session store error:', error);
});

const app = express();
app.disable('x-powered-by');
const isProduction = process.env.NODE_ENV === 'production';
const vercelHost = (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '').trim();
const vercelOrigin = vercelHost ? (vercelHost.startsWith('http') ? vercelHost.replace(/\/+$/, '') : `https://${vercelHost.replace(/\/+$/, '')}`) : '';
const renderExternalUrl = process.env.RENDER_EXTERNAL_URL || vercelOrigin || 'https://task-joy-box.onrender.com';
const frontendUrl = process.env.FRONTEND_URL || vercelOrigin || renderExternalUrl || 'http://localhost:5173';
const sessionSecret = process.env.SESSION_SECRET;
const jwtSecret = process.env.JWT_SECRET;
const crossSiteCookies = process.env.CROSS_SITE_COOKIES === 'true';

const additionalAllowedOrigins = process.env.ADDITIONAL_ALLOWED_ORIGINS?.split(',') || [];
const cfTunnelOrigins = process.env.CF_TUNNEL_URL ? [process.env.CF_TUNNEL_URL] : [];

if (isProduction) {
  const missingVars = ['FRONTEND_URL', 'SESSION_SECRET', 'JWT_SECRET'].filter((key) => !process.env[key]);
  if (missingVars.length > 0) {
    console.error(`MISSING REQUIRED ENVIRONMENT VARIABLES IN PRODUCTION: ${missingVars.join(', ')}`);
  }
} else {
  if (!process.env.SESSION_SECRET) {
    console.warn('WARNING: Using fallback session secret. Set SESSION_SECRET in production.');
  }
  if (!process.env.JWT_SECRET) {
    console.warn('WARNING: Using fallback JWT secret. Set JWT_SECRET in production.');
  }
}

app.set('trust proxy', 1);

// Application Firewall / WAF protection against scanners, path traversal, and malicious probes
app.use(firewall);

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));

app.use(compression({ threshold: 1024 }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
  next();
});

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  // Admin > Settings > Rate limits (cached 30s in lib/settings).
  max: () => getSettingNumber('rate_limit_api_per_15min', 1500),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/api/health' || req.method === 'OPTIONS',
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.method === 'GET' && (req.path === '/me' || req.path === '/session'),
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

const twoFactorLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many verification code attempts. Please wait a few minutes.' },
});

const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many payment requests. Please wait a moment and try again.' },
});

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: () => getSettingNumber('rate_limit_ai_per_15min', 100),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many AI requests. Please try again later.' },
});

function normalizeOrigin(url: string) {
  return url.replace(/\/+$/, '');
}
const allowedOrigins = new Set<string>();
if (frontendUrl) {
  const n = normalizeOrigin(frontendUrl);
  allowedOrigins.add(n);
  allowedOrigins.add(n + '/');
}

if (process.env.RENDER_EXTERNAL_URL) {
  const n = normalizeOrigin(process.env.RENDER_EXTERNAL_URL);
  allowedOrigins.add(n);
  allowedOrigins.add(n + '/');
}

if (process.env.NGROK_URL) {
  allowedOrigins.add(process.env.NGROK_URL);
}

if (process.env.CF_TUNNEL_URL) {
  allowedOrigins.add(process.env.CF_TUNNEL_URL);
}

const additionalOriginsVar = process.env.ADDITIONAL_ALLOWED_ORIGINS;
if (additionalOriginsVar) {
  additionalOriginsVar.split(',').forEach(origin => {
    const trimmedOrigin = origin.trim().replace(/\/+$/, '');
    if (trimmedOrigin) {
      allowedOrigins.add(trimmedOrigin);
      allowedOrigins.add(trimmedOrigin + '/');
    }
  });
}

// Local dev origins must always be allowed — even when NODE_ENV=production is
// set locally (e.g. a production .env used for local testing). Localhost can
// never be an external attacker origin, so this is safe in production.
allowedOrigins.add('http://localhost:5000');
allowedOrigins.add('http://127.0.0.1:5000');
allowedOrigins.add('http://localhost:5173');
allowedOrigins.add('http://127.0.0.1:5173');
allowedOrigins.add('http://localhost:3000');
allowedOrigins.add('http://127.0.0.1:3000');
allowedOrigins.add('http://localhost:3001');
allowedOrigins.add('http://127.0.0.1:3001');

// Vercel domains must always be allowed even when FRONTEND_URL is stale.
// VERCEL_URL / VERCEL_PROJECT_PRODUCTION_URL come without protocol.
for (const v of [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL]) {
  const host = (v || '').trim();
  if (host) {
    const origin = host.startsWith('http') ? host.replace(/\/+$/, '') : `https://${host.replace(/\/+$/, '')}`;
    allowedOrigins.add(origin);
    allowedOrigins.add(origin + '/');
  }
}
allowedOrigins.add('https://aiplanner-iota.vercel.app');
allowedOrigins.add('https://aiplanner-iota.vercel.app/');

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }

    // Localhost is always trusted (local dev), regardless of NODE_ENV.
    if (/^http:\/\/localhost:\d+$/.test(origin)) {
      return callback(null, true);
    }

    if (/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
      return callback(null, true);
    }

    // Private LAN origins are always trusted for local dev (e.g. opening the
    // Vite dev server via the machine's 192.168.x.x address). These can never
    // be an external production origin.
    if (/^http:\/\/(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+):\d+$/.test(origin)) {
      return callback(null, true);
    }

    if (!isProduction && (/\.replit\.dev$/.test(origin) || /\.riker\.replit\.dev$/.test(origin))) {
      return callback(null, true);
    }

    if (allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    return callback(new Error('CORS origin not allowed'));
  },
  credentials: true,
}));

// Rate-limit after CORS so OPTIONS preflights are never counted.
app.use(globalLimiter);

app.use(express.json({ limit: '50mb' }));
app.use((req, _res, next) => {
  if (req.body && typeof req.body === 'object') {
    sanitizePrototypePollution(req.body);
  }
  next();
});
app.use(inspectRequestBody);
app.use(cookieParser());

const uploadsDir = process.env.VERCEL === '1'
  ? path.join('/tmp', 'uploads')
  : path.join(process.cwd(), 'uploads');

try { if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true }); } catch {}
try { if (!fs.existsSync(path.join(uploadsDir, 'tickets'))) fs.mkdirSync(path.join(uploadsDir, 'tickets'), { recursive: true }); } catch {}

app.use('/uploads', (req, res, next) => {
  const token = req.cookies?.token || req.headers.authorization?.replace('Bearer ', '');
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!process.env.JWT_SECRET) {
    return res.status(500).json({ error: 'Server configuration error' });
  }
  try {
    jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}, express.static(uploadsDir, {
  maxAge: '7d',
  etag: true,
  lastModified: true,
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'private, max-age=604800');
  },
}));

// Serve hashed production assets BEFORE session/JSON middleware so every
// /assets/* request skips the Postgres session-store lookup. express.static
// only responds when a file exists on disk and falls through to the API
// routes otherwise, so this cannot swallow API traffic.
if (isProduction) {
  const distPath = path.join(process.cwd(), 'dist');
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath, {
      index: false,
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        if (normalized.includes('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }));
  }
}

app.use(session({
  store: sessionStore,
  secret: sessionSecret || 'dev-only-fallback',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: isProduction ? 'auto' : false,
    httpOnly: true,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    sameSite: crossSiteCookies ? 'none' : 'lax',
  },
  name: 'sessionId',
}));

// Log 5xx responses without allocating a closure per request.
app.use((req, res, next) => {
  res.on('finish', () => {
    if (res.statusCode >= 500) {
      console.error(`${new Date().toISOString()} - ${req.method} ${req.path} - Status: ${res.statusCode}`);
    }
  });
  next();
});

// Defense-in-depth CSRF / cross-site state-change guard for cookie-authenticated API calls
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  if (req.path === '/payment/webhook' || req.path.startsWith('/cron/')) {
    next();
    return;
  }
  const secFetchSite = req.headers['sec-fetch-site'];
  if (secFetchSite === 'cross-site') {
    const rawOrigin = req.headers.origin;
    const reqOrigin = typeof rawOrigin === 'string' ? normalizeOrigin(rawOrigin) : '';
    const isTrustedLocalOrigin =
      /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+):\d+$/.test(reqOrigin);
    if (!reqOrigin || (!allowedOrigins.has(reqOrigin) && !isTrustedLocalOrigin)) {
      res.status(403).json({ error: 'Cross-site request blocked by security policy.', code: 'CSRF_BLOCKED' });
      return;
    }
  }
  const referer = req.headers.referer;
  const host = req.headers.host;
  if (!req.headers.origin && typeof referer === 'string' && host) {
    try {
      const refOrigin = normalizeOrigin(new URL(referer).origin);
      const refHost = new URL(referer).host;
      const isTrustedLocal =
        /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+):\d+$/.test(refOrigin);
      if (refHost !== host && !allowedOrigins.has(refOrigin) && !isTrustedLocal) {
        res.status(403).json({ error: 'Invalid request referer.', code: 'CSRF_REFERER_BLOCKED' });
        return;
      }
    } catch { /* ignore malformed referer */ }
  }
  next();
});

app.use('/api/auth/two-factor', twoFactorLimiter);
app.use('/api/auth/forgot-password', twoFactorLimiter);
app.use('/api/auth/reset-password', twoFactorLimiter);
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/ai', aiLimiter, requireFeatureEnabled('feature_ai_enabled', 'The AI assistant'), aiRoutes);
app.use('/api/collaboration', collaborationRoutes);
app.use('/api/organizations', orgManagementRoutes);
app.use('/api/organizations', organizationsRoutes);
app.use('/api/workspace', workspaceRoutes);
app.use('/api/projects/:projectId/chat', requireFeatureEnabled('feature_project_chat_enabled', 'Project chat'));
app.use('/api/projects', projectsRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/payment', paymentLimiter, paymentRoutes);
app.use('/api/goals', goalsRoutes);
app.use('/api/habits', habitsRoutes);
app.use('/api/notes', notesRoutes);
app.use('/api/tags', tagsRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/attachments', attachmentRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/boards', boardRoutes);
app.use('/api/note-boards', noteBoardRoutes);
app.use('/api/goal-boards', goalBoardRoutes);
app.use('/api/habit-boards', habitBoardRoutes);
app.use('/api/whiteboards', requireFeatureEnabled('feature_whiteboards_enabled', 'Whiteboards'), whiteboardsRoutes);
app.use('/api/deep-focus', requireFeatureEnabled('feature_deepfocus_enabled', 'Deep Focus'), deepFocusRoutes);
app.use('/api/energy', energyRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/milestones', milestonesRoutes);
app.use('/api/task-templates', requireFeatureEnabled('feature_templates_enabled', 'Templates'), taskTemplatesRoutes);
app.use('/api/note-templates', requireFeatureEnabled('feature_templates_enabled', 'Templates'), noteTemplatesRoutes);
app.use('/api/goal-templates', requireFeatureEnabled('feature_templates_enabled', 'Templates'), goalTemplatesRoutes);
app.use('/api/habit-templates', requireFeatureEnabled('feature_templates_enabled', 'Templates'), habitTemplatesRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/documents', documentsRoutes);
app.use('/api/integrations', integrationsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/cron', cronRoutes);
app.use('/api/pricing', pricingRoutes);
app.use('/api/billing', paymentLimiter, billingRouter);
app.use('/api/referrals', referralsRoutes);
app.use('/api/xp', xpRoutes);

app.get('/api/health', async (_req, res) => {
  try {
    const dbTest = await pool.query('SELECT NOW()');
    res.json({
      ok: true,
      database: 'connected',
      dbTime: dbTest.rows[0].now,
    });
  } catch (error: any) {
    console.error('Health check failed:', error);
    res.status(500).json({
      ok: false,
      database: 'failed',
    });
  }
});

// Public maintenance status - consumed by the client boot check
app.get('/api/status', async (_req, res) => {
  try {
    const maintenanceMode = await getSettingBoolean('maintenance_mode', false);
    const message = maintenanceMode ? await getSetting('maintenance_message', 'We are currently performing scheduled maintenance. Please check back shortly.') : null;
    const supportEmail = await getSetting('support_contact_email', 'support@myplanner.app');
    // Short private cache: the boot check runs on every protected mount, and
    // maintenance flips rarely. 30s cuts repeated DB reads on back-nav.
    res.set('Cache-Control', 'private, max-age=30, must-revalidate');
    res.json({ maintenance_mode: maintenanceMode, message, support_email: supportEmail });
  } catch (error) {
    res.status(500).json({ maintenance_mode: false, message: null });
  }
});

// Public admin-mirrored changelog (Update Log) - written by admins via
// PATCH /api/admin/settings {key:'app_changelog_extra'}. Validated lightly;
// clients merge it with the bundled CHANGELOG. Empty on any failure so the
// Support page always has something to render.
app.get('/api/updates', async (_req, res) => {
  try {
    const raw = await getSetting('app_changelog_extra', '[]');
    let list: unknown = [];
    try {
      list = JSON.parse(raw);
    } catch {
      list = [];
    }
    res.set('Cache-Control', 'private, max-age=30, must-revalidate');
    res.json(Array.isArray(list) ? list.slice(0, 50) : []);
  } catch (error) {
    res.json([]);
  }
});

// Unknown API routes (dev + prod without dist) — avoids hanging / HTML fallback.
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

// Serve static files in production (assets are served earlier, before the
// session middleware — here only the SPA fallback remains).
if (isProduction) {
  const distPath = path.join(process.cwd(), 'dist');
  if (fs.existsSync(distPath)) {
    app.get('*', (req, res) => {
      if (!req.path.startsWith('/api/')) {
        res.set('Cache-Control', 'no-cache');
        res.sendFile(path.join(distPath, 'index.html'));
      } else {
        res.status(404).json({ error: 'API route not found' });
      }
    });
  } else {
    console.warn('WARNING: "dist" directory not found. Frontend might not be served correctly.');
  }
}

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && err.message === 'CORS origin not allowed') {
    console.error(`CORS blocked origin ${req.headers.origin} for ${req.method} ${req.path}`);
    res.status(403).json({ error: `CORS origin not allowed: ${req.headers.origin}` });
    return;
  }
  console.error('Unhandled error occurred:', err);
  res.status(err.statusCode || err.status || 500).json({ error: 'Internal server error' });
});

export { app, allowedOrigins, frontendUrl, isProduction };
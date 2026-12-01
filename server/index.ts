import 'dotenv/config';
import { app, allowedOrigins, frontendUrl } from './app.js';
import { initDatabase } from './init-db.js';
import { pool } from './db.js';
import { runArchiveLifecycleSweep } from './lib/orgLifecycle.js';
import { sendWeeklyEmails } from './lib/weeklyEmail.js';

const PORT = parseInt(process.env.PORT || '3001');

// Avoid silent crashes / hanging promises taking down throughput.
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
});

// Initialize database and start server
async function startServer() {
  await initDatabase();

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`API server running on port ${PORT}`);
    console.log(`Frontend URL configured as: ${frontendUrl}`);
    console.log(`Additional allowed origins:`, [...allowedOrigins].join(', '));
  });

  // Run archive lifecycle maintenance (10-day deletion warning emails, 30-day purge, expiry checks) daily
  setTimeout(() => { void runArchiveLifecycleSweep(); }, 60_000).unref();
  setInterval(() => { void runArchiveLifecycleSweep(); }, 24 * 60 * 60 * 1000).unref();

  // Weekly AI summary emails, Mondays 08:00 UTC. On Vercel this was a platform
  // cron (vercel.json); on Render the long-running server schedules it itself.
  // Set DISABLE_WEEKLY_CRON=true if an external cron calls /api/cron/weekly-ai-summary instead.
  if (process.env.VERCEL !== '1' && process.env.DISABLE_WEEKLY_CRON !== 'true') {
    let lastWeeklyRun = '';
    setInterval(() => {
      const now = new Date();
      if (now.getUTCDay() !== 1 || now.getUTCHours() !== 8) return;
      const key = now.toISOString().slice(0, 10);
      if (lastWeeklyRun === key) return;
      lastWeeklyRun = key;
      sendWeeklyEmails()
        .then(r => console.log('Weekly AI summary sent:', r.sent, 'skipped:', r.skipped, 'errors:', r.errors.length))
        .catch(err => console.error('Weekly AI summary failed:', err));
    }, 5 * 60 * 1000).unref();
  }

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      pool.end().then(
        () => process.exit(0),
        () => process.exit(0),
      );
    });
    // Force exit if graceful shutdown hangs
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer();
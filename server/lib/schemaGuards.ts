import { pool } from '../db.js';

/**
 * Schema guards for the billing and referral/creator features.
 *
 * initDatabase() runs these on long-lived servers, but the Vercel cold-start
 * path (api/index.ts) only runs a slim migration list, so these tables were
 * never created there and Settings > Billing / Referrals / Creator failed with
 * "relation does not exist". The routers call these lazily (memoized, so it is
 * one round trip per warm instance) before handling a request.
 */

const BILLING_SQL = `
      ALTER TABLE IF EXISTS pending_payments ADD COLUMN IF NOT EXISTS currency TEXT;
      ALTER TABLE IF EXISTS pending_payments ADD COLUMN IF NOT EXISTS meta TEXT;
      ALTER TABLE IF EXISTS coupons ADD COLUMN IF NOT EXISTS duration TEXT DEFAULT 'once';
      ALTER TABLE IF EXISTS coupons ADD COLUMN IF NOT EXISTS duration_months INTEGER;
      ALTER TABLE IF EXISTS coupons ADD COLUMN IF NOT EXISTS allowed_plans TEXT;
      ALTER TABLE IF EXISTS coupon_redemptions ADD COLUMN IF NOT EXISTS device_id TEXT;

      CREATE TABLE IF NOT EXISTS billing_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        tier TEXT NOT NULL DEFAULT 'free',
        period TEXT NOT NULL DEFAULT 'monthly',
        currency TEXT NOT NULL DEFAULT 'USD',
        price_minor INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active',
        current_period_start TEXT,
        current_period_end TEXT,
        cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
        pending_tier TEXT,
        pending_period TEXT,
        discount_kind TEXT,
        discount_label TEXT,
        discount_pct INTEGER,
        discount_amount_usd TEXT,
        discount_coupon_id INTEGER,
        discount_months_left INTEGER,
        discount_forever BOOLEAN NOT NULL DEFAULT FALSE,
        first_purchase_at TEXT,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE TABLE IF NOT EXISTS billing_receipts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        number TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL,
        tier TEXT NOT NULL,
        period TEXT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        subtotal_minor INTEGER NOT NULL DEFAULT 0,
        discount_minor INTEGER NOT NULL DEFAULT 0,
        credit_minor INTEGER NOT NULL DEFAULT 0,
        amount_minor INTEGER NOT NULL DEFAULT 0,
        code_label TEXT,
        provider TEXT NOT NULL DEFAULT 'paypal',
        provider_transaction_id TEXT,
        status TEXT NOT NULL DEFAULT 'paid',
        created_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS billing_receipts_user_id_idx ON billing_receipts(user_id);
      CREATE TABLE IF NOT EXISTS fx_rates (
        currency TEXT PRIMARY KEY,
        rate TEXT NOT NULL,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        overrides TEXT,
        source TEXT,
        updated_at TIMESTAMP DEFAULT NOW() NOT NULL
      );
      ALTER TABLE billing_subscriptions ENABLE ROW LEVEL SECURITY;
      ALTER TABLE billing_receipts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE fx_rates ENABLE ROW LEVEL SECURITY;
`;

const REFERRAL_TABLES = [
  'referral_codes', 'referral_profiles', 'referrals', 'referral_credit_ledger', 'referral_rewards',
  'creator_applications', 'creator_earnings', 'creator_payouts', 'referral_clicks', 'referral_devices',
  'referral_signup_intents', 'referral_audit_log', 'creator_kit_files', 'referral_milestones',
];

const REFERRAL_SQL = `
        CREATE TABLE IF NOT EXISTS referral_codes (
          id SERIAL PRIMARY KEY,
          user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
          code TEXT NOT NULL UNIQUE,
          kind TEXT NOT NULL DEFAULT 'user',
          status TEXT NOT NULL DEFAULT 'active',
          reserved BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          retired_at TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS referral_codes_user_idx ON referral_codes(user_id, kind, status);
        CREATE TABLE IF NOT EXISTS referral_profiles (
          user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          credits INTEGER NOT NULL DEFAULT 0,
          show_name BOOLEAN NOT NULL DEFAULT FALSE,
          leaderboard_hidden BOOLEAN NOT NULL DEFAULT FALSE,
          notif_prefs TEXT NOT NULL DEFAULT '{}',
          device_id TEXT,
          creator_status TEXT,
          creator_months INTEGER,
          creator_cut_pct NUMERIC(6,2),
          reward_ends_at TEXT,
          reward_tier TEXT,
          reward_bank_days INTEGER NOT NULL DEFAULT 0,
          reward_warned_7d BOOLEAN NOT NULL DEFAULT FALSE,
          reward_warned_1d BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS referrals (
          id SERIAL PRIMARY KEY,
          referrer_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          referred_user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
          code TEXT NOT NULL,
          code_kind TEXT NOT NULL DEFAULT 'user',
          status TEXT NOT NULL DEFAULT 'joined',
          block_reason TEXT,
          discount_pct INTEGER NOT NULL DEFAULT 0,
          discount_used BOOLEAN NOT NULL DEFAULT FALSE,
          device_id TEXT,
          first_payment_at TIMESTAMP,
          first_payment_id TEXT,
          credits_awarded INTEGER NOT NULL DEFAULT 0,
          creator_months INTEGER,
          creator_cut_pct NUMERIC(6,2),
          admin_override BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS referrals_referrer_idx ON referrals(referrer_user_id, status);
        CREATE INDEX IF NOT EXISTS referrals_device_idx ON referrals(device_id);
        CREATE TABLE IF NOT EXISTS referral_credit_ledger (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          delta INTEGER NOT NULL,
          kind TEXT NOT NULL,
          description TEXT NOT NULL,
          referral_id INTEGER,
          reward_id INTEGER,
          payment_id TEXT,
          actor_user_id INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS referral_credit_ledger_user_idx ON referral_credit_ledger(user_id, created_at);
        CREATE TABLE IF NOT EXISTS referral_rewards (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          tier TEXT NOT NULL,
          days INTEGER NOT NULL,
          cost INTEGER NOT NULL,
          active BOOLEAN NOT NULL DEFAULT TRUE,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS creator_applications (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          platforms TEXT NOT NULL,
          content_link TEXT NOT NULL,
          agreed_terms BOOLEAN NOT NULL DEFAULT FALSE,
          status TEXT NOT NULL DEFAULT 'pending',
          admin_note TEXT,
          decided_by INTEGER,
          decided_at TIMESTAMP,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS creator_applications_user_idx ON creator_applications(user_id, created_at);
        ALTER TABLE creator_applications ADD COLUMN IF NOT EXISTS answers TEXT;
        ALTER TABLE creator_applications ADD COLUMN IF NOT EXISTS ticket_id INTEGER;
        CREATE TABLE IF NOT EXISTS referral_milestones (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          threshold INTEGER NOT NULL,
          name TEXT NOT NULL,
          credits INTEGER NOT NULL DEFAULT 0,
          tier TEXT,
          days INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS referral_milestones_user_threshold_uniq ON referral_milestones(user_id, threshold);
        CREATE TABLE IF NOT EXISTS creator_earnings (
          id SERIAL PRIMARY KEY,
          creator_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          referral_id INTEGER,
          referred_user_id INTEGER,
          payment_id TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'earning',
          amount_paid_usd NUMERIC(12,2) NOT NULL DEFAULT 0,
          earning_usd NUMERIC(12,2) NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'held',
          available_at TIMESTAMP NOT NULL,
          ready_notified BOOLEAN NOT NULL DEFAULT FALSE,
          payout_id INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS creator_earnings_payment_uniq ON creator_earnings(payment_id, creator_user_id, kind);
        CREATE INDEX IF NOT EXISTS creator_earnings_creator_idx ON creator_earnings(creator_user_id, status);
        CREATE TABLE IF NOT EXISTS creator_payouts (
          id SERIAL PRIMARY KEY,
          creator_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          amount_usd NUMERIC(12,2) NOT NULL,
          note TEXT,
          created_by INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS referral_clicks (
          id SERIAL PRIMARY KEY,
          code TEXT NOT NULL,
          owner_user_id INTEGER,
          device_id TEXT,
          ip_hash TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS referral_clicks_owner_idx ON referral_clicks(owner_user_id, created_at);
        CREATE TABLE IF NOT EXISTS referral_devices (
          device_id TEXT PRIMARY KEY,
          account_user_id INTEGER,
          referred_user_id INTEGER,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS referral_signup_intents (
          email TEXT PRIMARY KEY,
          code TEXT,
          device_id TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE TABLE IF NOT EXISTS referral_audit_log (
          id SERIAL PRIMARY KEY,
          actor_user_id INTEGER,
          action TEXT NOT NULL,
          target_user_id INTEGER,
          amount TEXT,
          details TEXT,
          created_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
        CREATE INDEX IF NOT EXISTS referral_audit_log_created_idx ON referral_audit_log(created_at);
        CREATE TABLE IF NOT EXISTS creator_kit_files (
          id SERIAL PRIMARY KEY,
          category TEXT NOT NULL,
          name TEXT NOT NULL,
          file_name TEXT NOT NULL,
          file_type TEXT NOT NULL,
          file_size INTEGER NOT NULL,
          file_data TEXT NOT NULL,
          updated_at TIMESTAMP DEFAULT NOW() NOT NULL
        );
${REFERRAL_TABLES.map((t) => `        ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`).join('\n')}
`;

function memo(sql: string) {
  let ready: Promise<void> | null = null;
  return (): Promise<void> => {
    if (!ready) {
      ready = Promise.resolve().then(() => pool.query(sql)).then(() => undefined).catch((err) => { ready = null; throw err; });
    }
    return ready;
  };
}

/** billing_subscriptions, billing_receipts, fx_rates + newer coupon/payment columns. */
export const ensureBillingSchema = memo(BILLING_SQL);

/** All referral + creator program tables. */
export const ensureReferralSchema = memo(REFERRAL_SQL);

/** Express middleware: makes sure the given schema exists before the route runs. */
export function requireSchema(...guards: Array<() => Promise<void>>) {
  return (_req: unknown, res: any, next: (err?: unknown) => void) => {
    Promise.all(guards.map((g) => g())).then(() => next(), (err) => {
      console.error('[schema] ensure failed:', (err as any)?.message || err);
      if (!res.headersSent) res.status(503).json({ error: 'This page is temporarily unavailable. Please try again in a moment.' });
    });
  };
}

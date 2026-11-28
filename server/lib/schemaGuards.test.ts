import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const state = vi.hoisted(() => ({ sql: [] as string[], fail: false }));

vi.mock('../db.js', () => ({
  pool: {
    query: vi.fn(async (sql: string) => {
      state.sql.push(sql);
      if (state.fail) throw new Error('db down');
      return { rows: [] };
    }),
  },
}));

const tablesIn = (src: string, re: RegExp) => new Set([...src.matchAll(re)].map((m) => m[1]));

describe('schemaGuards', () => {
  beforeEach(() => { state.sql = []; state.fail = false; vi.resetModules(); });

  it('creates every table the referral library and billing routes use', async () => {
    const { ensureBillingSchema, ensureReferralSchema } = await import('./schemaGuards.js');
    await ensureBillingSchema();
    await ensureReferralSchema();
    const ddl = state.sql.join('\n');
    const created = tablesIn(ddl, /CREATE TABLE IF NOT EXISTS ([a-z_]+)/g);

    const libSrc = readFileSync(resolve(process.cwd(), 'server/lib/referrals.ts'), 'utf8');
    const used = tablesIn(libSrc, /(?:FROM|INTO|UPDATE|JOIN)\s+((?:referral|creator)_[a-z_]+|referrals)\b/g);
    expect(used.size).toBeGreaterThan(5);
    for (const t of used) expect(created, t).toContain(t);
    for (const t of ['billing_subscriptions', 'billing_receipts', 'fx_rates']) expect(created).toContain(t);
    expect(ddl).toContain('coupons ADD COLUMN IF NOT EXISTS allowed_plans');
  });

  it('runs once per instance and retries after a failure', async () => {
    const { ensureReferralSchema } = await import('./schemaGuards.js');
    state.fail = true;
    await expect(ensureReferralSchema()).rejects.toThrow('db down');
    state.fail = false;
    await ensureReferralSchema();
    await ensureReferralSchema();
    expect(state.sql).toHaveLength(2);
  });

  it('middleware answers 503 with a friendly message when the schema cannot be ensured', async () => {
    const { requireSchema } = await import('./schemaGuards.js');
    state.fail = true;
    const res: any = { headersSent: false, status: vi.fn(() => res), json: vi.fn(() => res) };
    const next = vi.fn();
    await new Promise<void>((resolve) => {
      res.json = vi.fn(() => { resolve(); return res; });
      requireSchema(async () => { throw new Error('nope'); })({}, res, next);
    });
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
  });
});

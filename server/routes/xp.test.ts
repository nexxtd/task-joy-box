import type { NextFunction, Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import router from './xp';

vi.mock('../middleware/auth.js', () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock('../lib/xp.js', () => ({
  normalizeTz: () => 0,
  getXpSummary: async () => ({ level: 3 }),
}));

function request(method: string, url: string, userEmail: string) {
  return new Promise<{ status: number; data: unknown }>((resolve, reject) => {
    let status = 200;
    const res = {
      status(code: number) { status = code; return this; },
      json(data: unknown) { resolve({ status, data }); },
    };
    router({ method, url, userEmail, userId: 1, query: {} } as unknown as Request, res as unknown as Response, reject);
  });
}

describe('Pet preview API', () => {
  beforeEach(() => { vi.stubEnv('ADMIN_EMAILS', 'admin@example.test'); });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['GET', '/summary'], ['GET', '/history'], ['GET', '/mascot'], ['PUT', '/mascot'], ['POST', '/nudge/check'],
  ])('blocks regular users before %s %s can read or write pet data', async (method, path) => {
    expect((await request(method, path, 'member@example.test')).status).toBe(403);
  });

  it('allows the admin preview', async () => {
    expect(await request('GET', '/summary', 'admin@example.test')).toEqual({ status: 200, data: { level: 3 } });
  });
});

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import ai from './ai';

const { complete, selectRows, calendar } = vi.hoisted(() => {
  vi.stubEnv('OPENROUTER_API_KEY', 'test');
  return { complete: vi.fn(), selectRows: vi.fn(), calendar: vi.fn() };
});
vi.mock('openai', () => ({
  default: class { chat = { completions: { create: complete } }; },
}));
vi.mock('../middleware/auth.js', () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock('../lib/orgLifecycle.js', () => ({ resolveEffectiveUserPlan: async () => ({ tier: 'pro', status: 'active' }) }));
vi.mock('../lib/settings.js', () => ({ getSetting: async () => 'premium' }));
vi.mock('./calendar.js', () => ({ getCalendarEventsForAI: calendar }));
vi.mock('../db.js', () => ({
  db: { select: () => ({
    from() { return this; }, leftJoin() { return this; }, where() { return this; }, limit: selectRows,
  }) },
}));

function ask(context: unknown) {
  return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    let status = 200;
    const req = { method: 'POST', userId: 7, url: '/assist', body: { context, message: 'Prioritize this' } };
    const res = {
      status(code: number) { status = code; return this; },
      json(body: unknown) { resolve({ status, body }); },
    };
    ai(req as unknown as Request, res as unknown as Response, reject);
  });
}

const proposal = { message: 'A suggestion', changes: [{ target: 'item', fields: { priority: 'high' } }] };
describe('scoped editor assistant', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    selectRows.mockResolvedValueOnce([{ id: 7, name: 'Private name', email: 'personal@example.test' }]);
    complete.mockResolvedValue({ choices: [{ message: { content: JSON.stringify(proposal) } }] });
  });
  afterAll(() => vi.unstubAllEnvs());

  it('passes the single editor scope directly without loading global tasks or calendar history', async () => {
    const context = { kind: 'task', items: [{ title: 'Print proof', target: 'item' }] };
    expect(await ask(context)).toEqual({ status: 200, body: proposal });
    expect(selectRows).toHaveBeenCalledTimes(1);
    expect(calendar).not.toHaveBeenCalled();
    const { messages } = complete.mock.calls[0][0];
    expect(JSON.parse(messages[1].content)).toEqual({ context, request: 'Prioritize this' });
    expect(JSON.stringify(messages)).not.toContain('personal@example.test');
  });

  it('rejects requests from former members before contacting the model', async () => {
    selectRows.mockResolvedValueOnce([{ owner: 1, role: null }]);
    expect((await ask({ kind: 'note', projectId: 42 })).status).toBe(403);
    expect(complete).not.toHaveBeenCalled();
  });

  it('strips suggested writes for read-only users even when the model ignores the prompt', async () => {
    selectRows.mockResolvedValueOnce([{ owner: 1, role: 'view' }]);
    expect(await ask({ kind: 'project', projectId: 42 })).toEqual({
      status: 200, body: { message: proposal.message, changes: [] },
    });
  });

  it('does not pass on truncated responses', async () => {
    complete.mockResolvedValue({ choices: [{ finish_reason: 'length', message: { content: JSON.stringify(proposal) } }] });
    expect((await ask({ kind: 'note' })).status).toBe(502);
  });
});

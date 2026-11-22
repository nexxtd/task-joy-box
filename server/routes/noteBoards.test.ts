import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response, Router } from 'express';

const { selectQueue, insertQueue, deleteQueue, insertedSnapshots, updateCalls } = vi.hoisted(() => ({
  selectQueue: [] as any[],
  insertQueue: [] as any[],
  deleteQueue: [] as any[],
  insertedSnapshots: [] as any[],
  updateCalls: [] as any[],
}));

function makeChain(queue: any[], onInsert?: (payload: any) => void, onUpdate?: (payload: any) => void) {
  const chain: any = {
    from: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    set: (payload: any) => {
      onUpdate?.(payload);
      return chain;
    },
    values: (payload: any) => {
      onInsert?.(payload);
      return chain;
    },
    returning: () => chain,
    then: (onFulfilled: (v: any) => any, onRejected?: (r: any) => any) => {
      const next = queue.length > 0 ? queue.shift() : [];
      return Promise.resolve(next).then(onFulfilled, onRejected);
    },
  };
  return chain;
}

vi.mock('../db.js', () => ({
  pool: { query: vi.fn() },
  db: {
    select: () => makeChain(selectQueue),
    insert: () => makeChain(insertQueue, payload => insertedSnapshots.push(payload)),
    update: () => makeChain([], undefined, payload => updateCalls.push(payload)),
    delete: () => makeChain(deleteQueue),
  },
}));

vi.mock('../middleware/auth.js', () => ({
  requireAuth: (req: any, _res: any, next: NextFunction) => {
    req.userId = Number(req.headers['x-test-user-id'] || 7);
    next();
  },
}));

vi.mock('../lib/orgLifecycle.js', () => ({
  DAY_MS: 86_400_000,
  resolveEffectiveUserPlan: async () => ({ tier: 'pro' }),
}));

import noteBoardsRouter from './noteBoards';

function invokeRouter(
  router: Router,
  opts: { method: string; url: string; body?: any; query?: Record<string, string> },
): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    let statusCode = 200;
    const req = {
      method: opts.method.toUpperCase(),
      url: opts.url,
      originalUrl: opts.url,
      headers: {},
      body: opts.body ?? {},
      query: opts.query ?? {},
      params: {},
      userId: 7,
    } as unknown as Request;

    const res = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: any) {
        resolve({ status: statusCode, json: payload });
        return this;
      },
    } as unknown as Response;

    (router as any).handle(req, res, (err: any) => {
      if (err) reject(err);
      else resolve({ status: 404, json: null });
    });
  });
}

describe('noteBoards summary & lazy note body loading', () => {
  beforeEach(() => {
    selectQueue.length = 0;
    insertQueue.length = 0;
    deleteQueue.length = 0;
    insertedSnapshots.length = 0;
    updateCalls.length = 0;
  });

  it('strips heavy note descriptions & checklists when ?summary=1 while marking _bodyDeferred and loads full note via GET /note/:noteId', async () => {
    const snapshot = JSON.stringify({
      columns: [{ id: 'notes-1', title: 'Notes', order: 0 }],
      tasks: [
        {
          id: 'note-heavy',
          title: 'Architecture Spec',
          description: 'A very long project specification body that should load lazily.',
          columnId: 'notes-1',
          projectId: 12,
          checklists: [{ id: 'c1', title: 'Items', items: [{ id: 'i1', text: 'Check', completed: false }] }],
          attachments: [{ id: 'a1', fileName: 'spec.pdf', fileType: 'application/pdf', fileSize: 100, fileUrl: '/a' }],
          images: ['data:image/png;base64,AAA'],
        },
      ],
    });

    selectQueue.push([{ id: 1, userId: 7, snapshot }]);
    const summaryRes = await invokeRouter(noteBoardsRouter, {
      method: 'GET',
      url: '/snapshot?summary=1',
      query: { summary: '1' },
    });

    expect(summaryRes.status).toBe(200);
    expect(summaryRes.json.summary).toBe(true);
    expect(summaryRes.json.board.tasks).toHaveLength(1);
    expect(summaryRes.json.board.tasks[0].title).toBe('Architecture Spec');
    expect(summaryRes.json.board.tasks[0].description).toBe('');
    expect(summaryRes.json.board.tasks[0].hasDescription).toBe(true);
    expect(summaryRes.json.board.tasks[0]._bodyDeferred).toBe(true);
    expect(summaryRes.json.board.tasks[0].images).toEqual([]);

    selectQueue.push([{ id: 1, userId: 7, snapshot }]);
    const noteRes = await invokeRouter(noteBoardsRouter, {
      method: 'GET',
      url: '/note/note-heavy',
    });

    expect(noteRes.status).toBe(200);
    expect(noteRes.json.note.description).toBe('A very long project specification body that should load lazily.');
    expect(noteRes.json.note.images).toHaveLength(1);
  });

  it('preserves deferred note descriptions during POST /snapshot saves without overwriting unopened note bodies', async () => {
    const existingSnapshot = JSON.stringify({
      columns: [],
      tasks: [
        {
          id: 'note-heavy',
          title: 'Architecture Spec',
          description: 'Original untouched note body',
          checklists: [{ id: 'c1', title: 'List', items: [] }],
          attachments: [],
          images: [],
        },
      ],
    });

    // selectQueue: [latest snapshot to hydrate deferred bodies, userSnapshots cleanup list]
    selectQueue.push([{ id: 1, userId: 7, snapshot: existingSnapshot }]);
    insertQueue.push([{ id: 2 }]);
    selectQueue.push([{ id: 2 }]);

    const saveRes = await invokeRouter(noteBoardsRouter, {
      method: 'POST',
      url: '/snapshot',
      body: {
        boardData: {
          columns: [],
          tasks: [
            {
              id: 'note-heavy',
              title: 'Renamed Architecture Spec',
              description: '',
              _bodyDeferred: true,
              hasDescription: true,
              checklists: [],
              attachments: [],
              images: [],
            },
          ],
        },
      },
    });

    expect(saveRes.status).toBe(200);
    expect(insertedSnapshots).toHaveLength(1);
    const savedBoard = JSON.parse(insertedSnapshots[0].snapshot);
    expect(savedBoard.tasks[0].title).toBe('Renamed Architecture Spec');
    expect(savedBoard.tasks[0].description).toBe('Original untouched note body');
    expect(savedBoard.tasks[0]._bodyDeferred).toBeUndefined();
    expect(savedBoard.tasks[0].hasDescription).toBeUndefined();
  });
});

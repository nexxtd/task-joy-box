import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response, Router } from 'express';

const { selectQueue, updatePayloads, poolQueries } = vi.hoisted(() => ({
  selectQueue: [] as any[],
  updatePayloads: [] as Array<{ table: string; payload: any }>,
  poolQueries: [] as Array<{ sql: string; params: any[] }>,
}));

function makeChain(queue: any[], onSet?: (payload: any) => void) {
  const chain: any = {
    from: () => chain,
    innerJoin: () => chain,
    leftJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    set: (payload: any) => {
      onSet?.(payload);
      return chain;
    },
    values: () => chain,
    returning: () => chain,
    then: (onFulfilled: (v: any) => any, onRejected?: (r: any) => any) => {
      const next = queue.length > 0 ? queue.shift() : [];
      return Promise.resolve(next).then(onFulfilled, onRejected);
    },
  };
  return chain;
}

vi.mock('../db.js', () => ({
  pool: {
    query: vi.fn(async (sql: string, params: any[] = []) => {
      poolQueries.push({ sql, params });
      if (sql.includes('INSERT INTO project_chat_messages')) {
        return {
          rows: [{
            id: 900,
            userId: params[1],
            message: params[2],
            createdAt: '2026-11-20T12:00:00.000Z',
            attachmentName: params[3],
            attachmentType: params[4],
            attachmentSize: params[5],
            linkedType: params[7],
            linkedId: params[8],
            linkedTitle: params[9],
            linkedColumn: params[10],
          }],
        };
      }
      if (sql.includes('SELECT name FROM users')) {
        return { rows: [{ name: 'Member Bob' }] };
      }
      return { rows: [] };
    }),
  },
  db: {
    select: () => makeChain(selectQueue),
    update: (table: any) => makeChain([], payload => updatePayloads.push({ table: String(table?._?.name || 'snapshot'), payload })),
    insert: () => makeChain([]),
    delete: () => makeChain([]),
  },
}));

vi.mock('../middleware/auth.js', () => ({
  requireAuth: (req: any, _res: any, next: NextFunction) => {
    req.userId = Number(req.headers['x-test-user-id'] || 2);
    next();
  },
}));

vi.mock('../lib/orgLifecycle.js', () => ({
  DAY_MS: 86_400_000,
  resolveEffectiveUserPlan: async () => ({ tier: 'pro' }),
}));

vi.mock('../lib/settings.js', () => ({
  getSettingNumber: async (_key: string, fallback: number) => fallback,
}));

import projectsRouter from './projects';

function invokeRouter(
  router: Router,
  opts: { method: string; url: string; userId?: number; body?: any },
): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    let statusCode = 200;
    const req = {
      method: opts.method.toUpperCase(),
      url: opts.url,
      originalUrl: opts.url,
      headers: { 'x-test-user-id': String(opts.userId ?? 2) },
      body: opts.body ?? {},
      query: {},
      params: {},
      userId: opts.userId ?? 2,
      protocol: 'http',
      get: () => 'localhost',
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

describe('projects member departure assignment cleanup and chat link-card posting', () => {
  beforeEach(() => {
    selectQueue.length = 0;
    updatePayloads.length = 0;
    poolQueries.length = 0;
  });

  it('clears leaving member assignments from board & note snapshots when POST /:projectId/leave runs', async () => {
    const taskBoard = JSON.stringify({
      tasks: [
        {
          id: 't1',
          projectId: 42,
          title: 'Project Task',
          assignedToUsers: [{ id: 2, name: 'Bob' }, { id: 1, name: 'Owner' }],
          assignedToUserIds: [2, 1],
          assignedToUserId: 2,
          assignedToUserName: 'Bob',
        },
        {
          id: 't2',
          projectId: 99,
          title: 'Different Project Task',
          assignedToUsers: [{ id: 2, name: 'Bob' }],
          assignedToUserIds: [2],
          assignedToUserId: 2,
          assignedToUserName: 'Bob',
        },
      ],
    });
    const noteBoard = JSON.stringify({
      tasks: [
        {
          id: 'n1',
          projectId: 42,
          title: 'Project Note',
          assignedToUsers: [{ id: 2, name: 'Bob' }],
          assignedToUserIds: [2],
          assignedToUserId: 2,
          assignedToUserName: 'Bob',
        },
      ],
    });

    selectQueue.push(
      [{ id: 42, ownerId: 1 }], // project lookup in /leave
      [{ userId: 1 }], // remaining projectMembers
      [{ ownerId: 1 }], // project owner lookup inside helper
      [{ id: 101, snapshot: taskBoard }], // boardSnapshots
      [{ id: 201, snapshot: noteBoard }], // noteSnapshots for user 1
    );

    const res = await invokeRouter(projectsRouter, {
      method: 'POST',
      url: '/42/leave',
      userId: 2,
    });

    expect(res.status).toBe(200);
    expect(updatePayloads.length).toBeGreaterThanOrEqual(2);
    const updatedTasks = JSON.parse(updatePayloads[0].payload.snapshot).tasks;
    // Project 42 task loses Bob and promotes Owner; Project 99 task is untouched
    expect(updatedTasks[0].assignedToUserIds).toEqual([1]);
    expect(updatedTasks[0].assignedToUserId).toBe(1);
    expect(updatedTasks[1].assignedToUserIds).toEqual([2]);

    const updatedNotes = JSON.parse(updatePayloads[1].payload.snapshot).tasks;
    expect(updatedNotes[0].assignedToUserIds).toEqual([]);
    expect(updatedNotes[0].assignedToUserId).toBeNull();
  });

  it('accepts link-card chat messages with an empty text body when linkedType and linkedId are present', async () => {
    selectQueue.push([{ projectId: 42, userId: 2 }]); // project membership check

    const res = await invokeRouter(projectsRouter, {
      method: 'POST',
      url: '/42/chat',
      userId: 2,
      body: {
        message: '',
        linkedType: 'task',
        linkedId: 'task-123',
        linkedTitle: 'Ship Release',
        linkedColumn: 'In Progress',
      },
    });

    expect(res.status).toBe(200);
    expect(res.json.message.linkedType).toBe('task');
    expect(res.json.message.linkedId).toBe('task-123');
    expect(res.json.message.linkedTitle).toBe('Ship Release');
  });

  it('includes the project owner in GET /api/projects even when omitted from projectMembers rows', async () => {
    selectQueue.push(
      [{ projectId: 42 }], // memberships from projectMembers
      [{ id: 42 }], // ownedProjects from projects
      [{ id: 42, name: 'Legacy Project', color: '#3b82f6', description: '', ownerId: 1, archived: false, completed: false, inviteCode: 'ABC' }], // projectRows
      [{ projectId: 42, id: 2, name: 'Member Bob', email: 'bob@example.com', role: 'edit' }], // memberRows without owner 1
      [{ id: 1, name: 'Owner Orel', email: 'orel@example.com' }], // missing owner lookup
    );

    const res = await invokeRouter(projectsRouter, {
      method: 'GET',
      url: '/',
      userId: 1,
    });

    expect(res.status).toBe(200);
    expect(res.json.projects).toHaveLength(1);
    expect(res.json.projects[0].members.map((m: any) => m.id)).toEqual([1, 2]);
    expect(res.json.projects[0].members[0].role).toBe('owner');
  });

  it('allows project owner to post and read project chat even when omitted from projectMembers', async () => {
    selectQueue.push(
      [], // no row in projectMembers
      [{ ownerId: 1 }], // owner lookup on projects succeeds
    );

    const postRes = await invokeRouter(projectsRouter, {
      method: 'POST',
      url: '/42/chat',
      userId: 1,
      body: { message: 'Owner message without project_members row' },
    });

    expect(postRes.status).toBe(200);
    expect(postRes.json.message.message).toBe('Owner message without project_members row');

    selectQueue.push(
      [], // no row in projectMembers
      [], // not owner either
    );

    const deniedRes = await invokeRouter(projectsRouter, {
      method: 'POST',
      url: '/42/chat',
      userId: 99,
      body: { message: 'Outsider attempt' },
    });
    expect(deniedRes.status).toBe(403);
  });
});


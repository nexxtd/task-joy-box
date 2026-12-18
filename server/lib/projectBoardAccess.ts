import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db.js';
import { projects, projectMembers } from '../../shared/schema.js';
import { boardProjectIds, visibleProjectBoard, type ProjectBoard } from '../../shared/projectBoard.js';

type Snapshot = {
  columns: ProjectBoard['columns'];
  tasks: Array<ProjectBoard['tasks'][number] & Record<string, unknown>>;
};

export function parseSnapshot(snapshot?: string): Snapshot {
  const parsed = snapshot ? JSON.parse(snapshot) : {};
  // Legacy boards used bare arrays, a nested board, or a notes list.
  if (Array.isArray(parsed)) return { columns: [], tasks: parsed };
  const { board, notes, ...data } = parsed;
  const source = Array.isArray(board?.tasks) ? board : data;
  return {
    ...source,
    columns: Array.isArray(source.columns) ? source.columns : [],
    tasks: Array.isArray(source.tasks) ? source.tasks : Array.isArray(notes) ? notes : [],
  };
}

async function projectAccess(userId: number, ...boards: ProjectBoard[]) {
  const ids = new Set(boards.flatMap(board => [...boardProjectIds(board)]));
  const projectIds = [...ids].filter(id => Number.isInteger(id) && id > 0 && id <= 2147483647);
  const allowed = new Set<number>();
  const existing = new Set<number>();
  if (projectIds.length) {
    // Match GET /projects, including owners without a project_members row.
    const rows = await db.select({
      id: projects.id, ownerId: projects.ownerId, memberId: projectMembers.userId,
    }).from(projects).leftJoin(projectMembers, and(
      eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, userId),
    )).where(inArray(projects.id, projectIds));
    for (const row of rows) {
      existing.add(row.id);
      if (row.ownerId === userId || row.memberId === userId) allowed.add(row.id);
    }
  }
  return { allowed, existing };
}

export async function readVisibleSnapshot(userId: number, snapshot: string) {
  const board = parseSnapshot(snapshot);
  const { allowed } = await projectAccess(userId, board);
  return visibleProjectBoard(board, allowed);
}

// The client replaces the whole snapshot on every edit. Keep existing copies
// from projects the user left out of the response and active-item allowance,
// but preserve them unchanged on disk in case the user rejoins. A deleted
// project follows the owner's explicit move-to-personal or delete choice.
export async function prepareSnapshotSave<B extends ProjectBoard>(userId: number, previous: ProjectBoard, incoming: B) {
  const { allowed, existing } = await projectAccess(userId, previous, incoming);
  const board = visibleProjectBoard(incoming, allowed);
  if (allowed.size === existing.size) return { board, serialize: () => JSON.stringify(board) };

  const retained = visibleProjectBoard(previous, existing);
  const visible = visibleProjectBoard(previous, allowed);
  function hiddenEntries(all: ProjectBoard['tasks'], shown: ProjectBoard['tasks']) {
    const ids = new Set(shown.map(item => item.id));
    return all.filter(item => !ids.has(item.id));
  }
  const tasks = hiddenEntries(retained.tasks, visible.tasks);
  const columns = hiddenEntries(retained.columns, visible.columns);
  // A stale client cannot reclassify a hidden item as personal and fetch
  // its deferred description or attachments.
  const taskIds = new Set(tasks.map(task => task.id));
  const columnIds = new Set(columns.map(column => column.id));
  board.tasks = board.tasks.filter(task => !taskIds.has(task.id));
  board.columns = board.columns.filter(column => !columnIds.has(column.id));
  return {
    board,
    serialize: () => JSON.stringify({
      ...board, tasks: [...board.tasks, ...tasks], columns: [...board.columns, ...columns],
    }),
  };
}

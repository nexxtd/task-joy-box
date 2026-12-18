// Both task and note snapshots may predate a project leave or removal. A
// project name on an item is only display metadata, never proof of membership.
type ProjectEntry = { id: string; projectId?: number | null; columnId?: string };
export type ProjectBoard = { columns: ProjectEntry[]; tasks: ProjectEntry[] };

function projectFor(entry: ProjectEntry, columnProjects?: Map<string, number>) {
  // Null means a deliberate move to the personal board. Legacy notes may
  // have only a task-board column reference, with no projectId property.
  if (entry.projectId !== undefined) return entry.projectId === null ? null : Number(entry.projectId);
  if (!entry.columnId) return null;
  const id = columnProjects?.get(entry.columnId) ?? /^col-proj-(\d+)-/.exec(entry.columnId)?.[1];
  return id == null ? null : Number(id);
}

export function boardProjectIds(board: ProjectBoard): Set<number> {
  const ids = new Set<number>();
  for (const entry of [...board.columns, ...board.tasks]) {
    const id = projectFor(entry);
    if (id != null) ids.add(id);
  }
  return ids;
}

export function visibleProjectBoard<B extends ProjectBoard>(board: B, allowed: ReadonlySet<number>): B {
  const columnProjects = new Map<string, number>();
  for (const col of board.columns) {
    if (col.projectId != null) columnProjects.set(col.id, Number(col.projectId));
  }
  function visible(entries: ProjectEntry[]) {
    const result: ProjectEntry[] = [];
    let changed = false;
    for (const entry of entries) {
      const projectId = projectFor(entry, columnProjects);
      if (projectId == null) result.push(entry);
      else if (!allowed.has(projectId)) changed = true;
      else if (entry.projectId === projectId) result.push(entry);
      else {
        // Grouping in the list and table uses strict numeric equality.
        result.push({ ...entry, projectId });
        changed = true;
      }
    }
    return changed ? result : entries;
  }
  const columns = visible(board.columns);
  const tasks = visible(board.tasks);
  return tasks === board.tasks && columns === board.columns ? board : { ...board, columns, tasks };
}

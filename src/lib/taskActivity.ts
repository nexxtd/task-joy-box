import type { Column, Task, TaskActivity } from '@/types/board';

export interface ActivityActorLike {
  name?: string | null;
  email?: string | null;
}

/** Resolves a display name for activity log attribution from a user object. */
export function resolveActivityActor(user?: ActivityActorLike | null): string | undefined {
  if (!user) return undefined;
  const trimmed = user.name?.trim();
  if (trimmed) return trimmed;
  const emailName = user.email?.split('@')[0]?.trim();
  return emailName || 'Member';
}

/** Appends one or more timestamped, actor-attributed entries to an item's activity log. */
export function appendActivityEntries(
  task: Task,
  texts: string[],
  actor: string | undefined,
  genId: () => string,
  now = new Date().toISOString(),
): Task {
  if (texts.length === 0) return task;
  const added: TaskActivity[] = texts.map(text => ({
    id: genId(),
    text,
    createdAt: now,
    actor,
  }));
  return {
    ...task,
    updatedAt: now,
    activityLog: [...(task.activityLog || []), ...added],
  };
}

/** Computes human-readable activity log descriptions for a partial task/note update. */
export function computeTaskUpdateActivityTexts(
  task: Task,
  updates: Partial<Task>,
  columns: Column[],
): string[] {
  const texts: string[] = [];
  if (updates.title !== undefined && updates.title !== task.title) {
    texts.push(`Title changed to "${updates.title}"`);
  }
  if (updates.completed !== undefined && updates.completed !== task.completed) {
    texts.push(updates.completed ? 'Marked completed' : 'Marked incomplete');
  }
  if (updates.priority !== undefined && updates.priority !== task.priority) {
    texts.push(`Priority set to ${updates.priority}`);
  }
  if (updates.status !== undefined && updates.status !== task.status) {
    texts.push(`Status changed to ${updates.status}`);
  }
  if (updates.columnId !== undefined && updates.columnId !== task.columnId) {
    const toCol = columns.find(c => c.id === updates.columnId);
    texts.push(`Moved to "${toCol?.title || 'unknown'}"`);
  }
  if (updates.description !== undefined && updates.description !== task.description) {
    texts.push('Description updated');
  }
  if (updates.dueDate !== undefined && updates.dueDate !== task.dueDate) {
    texts.push(`Due date ${updates.dueDate ? `set to ${updates.dueDate}` : 'removed'}`);
  }
  if (updates.dueTime !== undefined && updates.dueTime !== task.dueTime) {
    texts.push(`Due time ${updates.dueTime ? `set to ${updates.dueTime}` : 'removed'}`);
  }
  if (updates.startDate !== undefined && updates.startDate !== task.startDate) {
    texts.push(`Start date ${updates.startDate ? `set to ${updates.startDate}` : 'removed'}`);
  }
  if (updates.startTime !== undefined && updates.startTime !== task.startTime) {
    texts.push(`Start time ${updates.startTime ? `set to ${updates.startTime}` : 'removed'}`);
  }
  if (updates.duration !== undefined && updates.duration !== task.duration) {
    texts.push(`Duration ${updates.duration ? `set to ${updates.duration} min` : 'removed'}`);
  }
  if (updates.projectId !== undefined && updates.projectId !== task.projectId) {
    const projName = updates.projectName || (updates.projectId ? 'a project' : 'no project');
    texts.push(`Assigned to ${projName}`);
  }
  if (updates.assignedToUsers !== undefined) {
    const prevKey = (task.assignedToUsers || []).map(u => u.id).join(',');
    const nextKey = updates.assignedToUsers.map(u => u.id).join(',');
    if (prevKey !== nextKey) {
      const names = updates.assignedToUsers.map(u => u.name).filter(Boolean).join(', ');
      texts.push(names ? `Assigned members: ${names}` : 'Cleared assigned members');
    }
  }
  if (updates.labels) texts.push('Tags updated');
  if (updates.comments !== undefined && updates.comments.length > (task.comments?.length || 0)) {
    texts.push('Comment added');
  }
  if (updates.subtasks) {
    if (!task.subtasks || updates.subtasks.length > task.subtasks.length) {
      texts.push('Subtask added');
    } else if (updates.subtasks.length < (task.subtasks?.length || 0)) {
      texts.push('Subtask removed');
    }
    const changed = updates.subtasks.filter((s, i) => {
      const existing = task.subtasks?.[i];
      return existing && s.completed !== existing.completed;
    });
    changed.forEach(s => texts.push(s.completed ? `Subtask "${s.text}" completed` : `Subtask "${s.text}" uncompleted`));
  }
  return texts;
}


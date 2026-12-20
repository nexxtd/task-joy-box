import type { Task } from '@/types/board';

/** A date with no time remains open through the local day. */
export function deadlineTime(task: Pick<Task, 'dueDate' | 'dueTime'>) {
  if (!task.dueDate) return NaN;
  const date = task.dueDate.slice(0, 10);
  return new Date(`${date}T${task.dueTime || '23:59:59.999'}`).getTime();
}

export function widgetDeadlines(active: Task[], now = new Date()) {
  const horizon = new Date(now);
  horizon.setDate(now.getDate() + 7);
  const overdue: Task[] = [];
  const upcoming: Task[] = [];
  for (const task of active) {
    const due = deadlineTime(task);
    if (due < now.getTime()) overdue.push(task);
    else if (due <= horizon.getTime()) upcoming.push(task);
  }
  return { overdue, upcoming };
}

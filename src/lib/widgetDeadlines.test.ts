import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@/types/board';
import { buildAnalyticsWidgetHeader } from './analyticsWidgetHeaders';
import { deadlineTime, widgetDeadlines } from './widgetDeadlines';

const task = (id: string, dueDate?: string, dueTime?: string): Task => ({
  id, title: id, description: '', priority: 'none', labels: [], checklists: [], subtasks: [],
  createdAt: '2026-06-01', columnId: 'open', order: 0, dueDate, dueTime,
});

describe('widget deadlines', () => {
  const now = new Date(2026, 5, 10, 18, 30);
  afterEach(() => { vi.useRealTimers(); });

  it('keeps date-only tasks open until the end of their local day', () => {
    expect(deadlineTime(task('today', '2026-06-10'))).toBe(new Date(2026, 5, 10, 23, 59, 59, 999).getTime());
    const earlier = task('earlier', '2026-06-10', '18:29');
    const dueNow = task('now', '2026-06-10', '18:30');
    const today = task('today', '2026-06-10');
    expect(widgetDeadlines([earlier, dueNow, today, task('none'), task('invalid', 'bad')], now))
      .toEqual({ overdue: [earlier], upcoming: [dueNow, today] });
  });

  it('counts the nearest tasks and includes the seven-day boundary', () => {
    const tomorrow = task('tomorrow', '2026-06-11');
    const edge = task('edge', '2026-06-17', '18:30');
    const later = task('later', '2026-06-17', '18:31');
    expect(widgetDeadlines([tomorrow, edge, later], now).upcoming).toEqual([tomorrow, edge]);
  });

  it('keeps the headline and today count in sync with the open tasks', () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const active = [task('late', '2026-06-09'), task('today', '2026-06-10'), task('soon', '2026-06-11')];
    const tasks = [...active, { ...task('done', '2026-06-10'), completed: true }];
    const input = { tasks, columns: [], navigate: vi.fn() };
    const deadlines = buildAnalyticsWidgetHeader({ ...input, type: 'deadlines' });
    expect(deadlines?.headline).toBe(widgetDeadlines(active, now).upcoming.length);
    expect(deadlines?.breakdown).toContainEqual({ label: 'Today', value: 1 });
    expect(buildAnalyticsWidgetHeader({ ...input, type: 'overdue' })?.headline).toBe(1);
  });
});

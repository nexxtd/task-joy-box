import type { Column, Task } from '@/types/board';
import type { WidgetMetricHeaderProps } from '@/components/shared/WidgetMetricHeader';
import { comparePeriodCounts } from '@/lib/widgetTrends';

export interface AnalyticsHeaderInput {
  type: string;
  tasks: Task[];
  columns: Column[];
  notes?: Task[];
  projectId?: number | null;
  deepFocusMinutes?: number;
  aiScore?: number | null;
  bottleneckCount?: number | null;
  navigate: (path: string) => void;
  t?: (phrase: string, vars?: Record<string, string | number>) => string;
}

/**
 * Computes consistent headline KPI, period-over-period trend, concise breakdown,
 * and drill-down link metadata for both Dashboard and Insights widget cards.
 */
export function buildAnalyticsWidgetHeader({
  type,
  tasks,
  columns,
  notes = [],
  projectId,
  deepFocusMinutes = 0,
  aiScore = null,
  bottleneckCount = null,
  navigate,
  t = (s) => s,
}: AnalyticsHeaderInput): WidgetMetricHeaderProps | null {
  const doneCols = new Set(
    columns.filter(c => c.title.toLowerCase().trim() === 'completed' || c.title.toLowerCase().trim() === 'done').map(c => c.id),
  );
  const isDone = (task: Task) => Boolean(task.completed || task.status === 'completed' || doneCols.has(task.columnId));
  const now = new Date();
  const active = tasks.filter(x => !isDone(x));
  const done = tasks.filter(isDone);
  const overdue = active.filter(x => x.dueDate && new Date(x.dueDate) < now);
  const completionPct = tasks.length > 0 ? Math.round((done.length / tasks.length) * 100) : 0;

  const doneTrend = comparePeriodCounts(tasks, x => x.completedAt || x.updatedAt, 7, '', t('vs prev 7d'), isDone);
  const createdTrend = comparePeriodCounts(tasks, x => x.createdAt, 7, '', t('vs prev 7d'));
  const notesTrend = comparePeriodCounts(notes, n => n.updatedAt || n.createdAt, 7, '', t('vs prev 7d'));

  switch (type) {
    case 'tasks':
      return {
        headline: active.length,
        headlineLabel: t('active tasks'),
        trend: { label: createdTrend.label, direction: createdTrend.direction },
        breakdown: [
          { label: t('High/Urgent'), value: active.filter(x => x.priority === 'urgent' || x.priority === 'high').length, tone: 'warn' },
          { label: t('Overdue'), value: overdue.length, tone: overdue.length > 0 ? 'bad' : 'ok' },
          { label: t('Done'), value: done.length, tone: 'ok' },
        ],
        linkLabel: t('View tasks'),
        onLinkClick: () => navigate('/tasks'),
      };

    case 'overdue':
    case 'active-vs-overdue':
      return {
        headline: overdue.length,
        headlineLabel: t('overdue'),
        trend: {
          label: overdue.length === 0 ? t('All clear vs schedule') : `${Math.round((overdue.length / Math.max(1, active.length)) * 100)}% of active`,
          direction: overdue.length === 0 ? 'up' : 'down',
          positiveIsGood: overdue.length === 0,
        },
        breakdown: [
          { label: t('Active'), value: active.length },
          { label: t('Due soon'), value: active.filter(x => x.dueDate && new Date(x.dueDate) >= now && new Date(x.dueDate).getTime() <= now.getTime() + 7 * 86400000).length, tone: 'warn' },
          { label: t('Urgent'), value: overdue.filter(x => x.priority === 'urgent' || x.priority === 'high').length, tone: 'bad' },
        ],
        linkLabel: t('Resolve tasks'),
        onLinkClick: () => navigate('/tasks'),
      };

    case 'deadlines': {
      const horizon = now.getTime() + 7 * 86400000;
      const due7 = active.filter(x => x.dueDate && new Date(x.dueDate) >= now && new Date(x.dueDate).getTime() <= horizon);
      return {
        headline: due7.length,
        headlineLabel: t('due in 7d'),
        trend: { label: `${overdue.length} ${t('overdue')}`, direction: overdue.length > 0 ? 'down' : 'flat', positiveIsGood: overdue.length === 0 },
        breakdown: [
          { label: t('Today'), value: active.filter(x => x.dueDate?.slice(0, 10) === now.toISOString().slice(0, 10)).length },
          { label: t('Active'), value: active.length },
        ],
        linkLabel: t('Open tasks'),
        onLinkClick: () => navigate('/tasks'),
      };
    }

    case 'weekly':
    case 'weekly-activity':
    case 'completion-trend':
      return {
        headline: doneTrend.current,
        headlineLabel: t('done last 7d'),
        trend: { label: doneTrend.label, direction: doneTrend.direction, positiveIsGood: true },
        breakdown: [
          { label: t('Prev 7d'), value: doneTrend.previous },
          { label: t('Total done'), value: done.length, tone: 'ok' },
          { label: t('Open'), value: active.length },
        ],
        linkLabel: t('View completed'),
        onLinkClick: () => navigate('/tasks'),
      };

    case 'insights':
    case 'completion-overview':
    case 'advanced-insights':
      return {
        headline: `${completionPct}%`,
        headlineLabel: t('completed'),
        trend: { label: doneTrend.label, direction: doneTrend.direction, positiveIsGood: true },
        breakdown: [
          { label: t('Done'), value: done.length, tone: 'ok' },
          { label: t('Open'), value: active.length },
          { label: t('Focus today'), value: `${deepFocusMinutes}m`, tone: 'primary' },
        ],
        linkLabel: t('All tasks'),
        onLinkClick: () => navigate('/tasks'),
      };

    case 'projects':
    case 'project-progress':
    case 'project-breakdown':
    case 'multi-project':
    case 'multi-project-comparison': {
      const projIds = new Set(tasks.filter(x => x.projectId != null).map(x => x.projectId));
      const inProjects = tasks.filter(x => x.projectId != null);
      const projDone = inProjects.filter(isDone).length;
      return {
        headline: projIds.size,
        headlineLabel: t('active projects'),
        trend: { label: `${inProjects.length > 0 ? Math.round((projDone / inProjects.length) * 100) : 0}% project rate`, direction: projDone > 0 ? 'up' : 'flat', positiveIsGood: true },
        breakdown: [
          { label: t('Project tasks'), value: inProjects.length },
          { label: t('Done'), value: projDone, tone: 'ok' },
          { label: t('Overdue'), value: inProjects.filter(x => !isDone(x) && x.dueDate && new Date(x.dueDate) < now).length, tone: 'bad' },
        ],
        linkLabel: t('Open Projects'),
        onLinkClick: () => navigate('/projects'),
      };
    }

    case 'project-tasks': {
      const projTasks = projectId != null ? tasks.filter(x => x.projectId === projectId) : tasks;
      const projActive = projTasks.filter(x => !isDone(x));
      const pTrend = comparePeriodCounts(projTasks, x => x.completedAt || x.updatedAt, 7, '', t('vs prev 7d'), isDone);
      return {
        headline: projActive.length,
        headlineLabel: t('open in project'),
        trend: { label: pTrend.label, direction: pTrend.direction, positiveIsGood: true },
        breakdown: [
          { label: t('Total'), value: projTasks.length },
          { label: t('Done'), value: projTasks.length - projActive.length, tone: 'ok' },
        ],
        linkLabel: t('Open project'),
        onLinkClick: () => navigate(projectId ? `/projects?project=${projectId}` : '/projects'),
      };
    }

    case 'recently-completed':
      return {
        headline: done.length,
        headlineLabel: t('completed total'),
        trend: { label: doneTrend.label, direction: doneTrend.direction, positiveIsGood: true },
        breakdown: [
          { label: t('Last 7d'), value: doneTrend.current, tone: 'ok' },
          { label: t('Rate'), value: `${completionPct}%` },
        ],
        linkLabel: t('All tasks'),
        onLinkClick: () => navigate('/tasks'),
      };

    case 'priority-breakdown':
    case 'tasks-by-priority': {
      const highCount = active.filter(x => x.priority === 'urgent' || x.priority === 'high').length;
      return {
        headline: highCount,
        headlineLabel: t('urgent / high'),
        trend: { label: `${active.length} ${t('active')}`, direction: highCount > 0 ? 'down' : 'flat', positiveIsGood: highCount === 0 },
        breakdown: [
          { label: t('Urgent'), value: active.filter(x => x.priority === 'urgent').length, tone: 'bad' },
          { label: t('Medium'), value: active.filter(x => x.priority === 'medium').length, tone: 'warn' },
          { label: t('Low/None'), value: active.filter(x => x.priority === 'low' || x.priority === 'none').length },
        ],
        linkLabel: t('Open tasks'),
        onLinkClick: () => navigate('/tasks'),
      };
    }

    case 'tags-overview': {
      const taggedTasks = tasks.filter(x => (x.labels || []).length > 0);
      const tagIds = new Set(tasks.flatMap(x => (x.labels || []).map(l => l.id)));
      return {
        headline: tagIds.size,
        headlineLabel: t('tags in use'),
        trend: { label: `${taggedTasks.length}/${tasks.length} ${t('tagged')}`, direction: taggedTasks.length > 0 ? 'up' : 'flat' },
        breakdown: [
          { label: t('Active tagged'), value: active.filter(x => (x.labels || []).length > 0).length },
        ],
        linkLabel: t('Filter tasks'),
        onLinkClick: () => navigate('/tasks'),
      };
    }

    case 'notes-overview':
    case 'recent-notes': {
      const projectNotesCount = notes.filter(n => n.projectId != null).length;
      return {
        headline: notes.length,
        headlineLabel: t('notes'),
        trend: { label: notesTrend.label, direction: notesTrend.direction },
        breakdown: [
          { label: t('Personal'), value: notes.length - projectNotesCount },
          { label: t('In projects'), value: projectNotesCount, tone: 'primary' },
        ],
        linkLabel: t('Open Notes'),
        onLinkClick: () => navigate('/notes'),
      };
    }

    case 'avg-completion-time':
    case 'busiest-days-times':
    case 'subtask-checklist-health':
    case 'custom-report':
      return {
        headline: `${completionPct}%`,
        headlineLabel: t('throughput'),
        trend: { label: doneTrend.label, direction: doneTrend.direction, positiveIsGood: true },
        breakdown: [
          { label: t('Completed'), value: done.length, tone: 'ok' },
          { label: t('Active'), value: active.length },
        ],
        linkLabel: t('View tasks'),
        onLinkClick: () => navigate('/tasks'),
      };

    case 'energy-insights':
      return {
        headline: t('Energy'),
        headlineLabel: t('circadian check'),
        trend: { label: `${deepFocusMinutes}m ${t('focus today')}`, direction: deepFocusMinutes > 0 ? 'up' : 'flat' },
        linkLabel: t('Tasks'),
        onLinkClick: () => navigate('/tasks'),
      };

    case 'ai-score':
      return {
        headline: aiScore != null ? `${aiScore}/100` : `${completionPct}%`,
        headlineLabel: t('productivity score'),
        trend: { label: doneTrend.label, direction: doneTrend.direction, positiveIsGood: true },
        breakdown: [
          { label: t('Done'), value: done.length, tone: 'ok' },
          { label: t('Overdue'), value: overdue.length, tone: overdue.length > 0 ? 'bad' : 'default' },
        ],
        linkLabel: t('Open tasks'),
        onLinkClick: () => navigate('/tasks'),
      };

    case 'ai-bottlenecks':
      return {
        headline: bottleneckCount != null ? bottleneckCount : overdue.length,
        headlineLabel: t('flagged stalls'),
        trend: { label: `${overdue.length} ${t('overdue')}`, direction: overdue.length > 0 ? 'down' : 'flat', positiveIsGood: overdue.length === 0 },
        linkLabel: t('Unblock tasks'),
        onLinkClick: () => navigate('/tasks'),
      };

    case 'ai-prioritize':
    case 'ai-weekly':
      return {
        headline: active.length,
        headlineLabel: t('prioritized active'),
        trend: { label: doneTrend.label, direction: doneTrend.direction, positiveIsGood: true },
        breakdown: [
          { label: t('Done 7d'), value: doneTrend.current, tone: 'ok' },
          { label: t('Overdue'), value: overdue.length, tone: overdue.length > 0 ? 'bad' : 'default' },
        ],
        linkLabel: t('Open tasks'),
        onLinkClick: () => navigate('/tasks'),
      };

    default:
      return null;
  }
}


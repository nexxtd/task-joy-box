import React from 'react';
import {
  Check,
  CheckCircle2,
  Clock3,
  EyeOff,
  Lock,
  SquarePen,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { Column, Task } from '@/types/board';
import type { ProjectHomeWidgetType } from './projectHomeWidgets';
import type { MilestoneItem as ProjectMilestone } from './ProjectMilestonesTab';
import { getTaskAssignees } from '@/components/shared/AssignedBadge';
import { WidgetMetricHeader } from '@/components/shared/WidgetMetricHeader';
import { CircleToggle } from '@/components/ToggleComponents';
import { comparePeriodCounts } from '@/lib/widgetTrends';
import { cn } from '@/lib/utils';
import { dateLocale } from '@/i18n/format';

/** Compact inline empty-state block rendered inside Project Home widget cards. */
const EmptyState: React.FC<{ title: string; description?: string }> = ({ title, description }) => (
  <div className="rounded-xl border border-dashed border-border/70 bg-muted/20 px-3 py-4 text-center">
    <p className="text-xs font-semibold text-foreground">{title}</p>
    {description && <p className="text-[11px] text-muted-foreground mt-0.5">{description}</p>}
  </div>
);

export interface ProjectWidgetMember {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface ProjectWidgetMeta {
  id: number;
  name: string;
  color: string;
  description: string;
  archived: boolean;
  completed: boolean;
  members: ProjectWidgetMember[];
  memberCount: number;
}

export interface ProjectJoinRequestItem {
  id: number;
  name: string;
  email: string;
}

export interface ProjectHomeWidgetBodyProps {
  type: ProjectHomeWidgetType;
  width: number;
  height: number;
  project: ProjectWidgetMeta | null;
  projectTasks: Task[];
  projectNotes: Task[];
  columns: Column[];
  milestones: ProjectMilestone[];
  recentActivity: Array<{ id: string; text: string; actor?: string; time: string }>;
  joinRequests: ProjectJoinRequestItem[];
  canEdit: boolean;
  canManage: boolean;
  currentUserRole: string;
  joinDecisionId: number | null;
  onNavigateTab: (tab: 'home' | 'board' | 'list' | 'users' | 'milestones' | 'chat') => void;
  onOpenNotesPage: () => void;
  onUpdateDescription: (description: string) => void;
  onOpenTask: (task: Task) => void;
  onOpenNote: (note: Task) => void;
  onSelectMember: (member: ProjectWidgetMember) => void;
  onAddMilestone: () => void;
  onToggleMilestone: (m: ProjectMilestone) => void;
  onEditMilestone: (m: ProjectMilestone) => void;
  onDeleteMilestone: (id: number) => void;
  onJoinDecision: (requestId: number, action: 'approve' | 'deny') => void;
}

/**
 * Renders each Project Home widget with a standardized headline, period-over-period
 * trend, short breakdown, clickable link to underlying items, and size-adaptive
 * compact/expanded layout so nothing clips or scales awkwardly.
 */
export const ProjectHomeWidgetBody: React.FC<ProjectHomeWidgetBodyProps> = ({
  type,
  width,
  height,
  project,
  projectTasks,
  projectNotes,
  columns,
  milestones,
  recentActivity,
  joinRequests,
  canEdit,
  canManage,
  currentUserRole,
  joinDecisionId,
  onNavigateTab,
  onOpenNotesPage,
  onUpdateDescription,
  onOpenTask,
  onOpenNote,
  onSelectMember,
  onAddMilestone,
  onToggleMilestone,
  onEditMilestone,
  onDeleteMilestone,
  onJoinDecision,
}) => {
  const isCompactHeight = height <= 2;
  const isCompactWidth = width <= 4;
  const isCompact = isCompactHeight || isCompactWidth;
  const isLarge = width >= 8 || height >= 5;

  const totalTasks = projectTasks.length;
  const completedTasks = projectTasks.filter(
    t => t.completed || t.columnId.toLowerCase().includes('completed'),
  ).length;
  const openTasks = Math.max(0, totalTasks - completedTasks);
  const now = new Date();
  const overdueList = projectTasks.filter(t => t.dueDate && new Date(t.dueDate) < now && !t.completed);
  const overdueCount = overdueList.length;
  const progressPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const completedTrend = comparePeriodCounts(
    projectTasks,
    t => t.completedAt || t.updatedAt,
    7,
    '',
    'done vs prev 7d',
    t => Boolean(t.completed),
  );
  const createdTrend = comparePeriodCounts(
    projectTasks,
    t => t.createdAt,
    7,
    '',
    'new vs prev 7d',
  );
  const notesTrend = comparePeriodCounts(
    projectNotes,
    n => n.updatedAt || n.createdAt,
    7,
    '',
    'vs prev 7d',
  );

  const renderTaskRows = (
    list: Task[],
    emptyTitle: string,
    emptyDesc: string,
    tone: 'muted' | 'danger' = 'muted',
  ) => {
    const visible = list.slice(0, isCompactHeight ? 2 : isLarge ? 12 : 5);
    if (visible.length === 0) return <EmptyState title={emptyTitle} description={emptyDesc} />;
    return (
      <div className="space-y-1.5">
        {visible.map(task => (
          <button
            key={task.id}
            onClick={() => onOpenTask(task)}
            className={cn(
              'w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition-colors',
              tone === 'danger'
                ? 'border-destructive/20 bg-destructive/5 hover:bg-destructive/10'
                : 'border-border bg-muted/20 hover:bg-muted/40',
            )}
          >
            <span className="text-xs font-medium text-foreground truncate">{task.title || 'Untitled task'}</span>
            {task.dueDate && (
              <span className={cn('text-[10px] font-semibold flex-shrink-0', tone === 'danger' ? 'text-destructive' : 'text-muted-foreground')}>
                {new Date(task.dueDate + (task.dueDate.length <= 10 ? 'T12:00:00' : '')).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })}
              </span>
            )}
          </button>
        ))}
        {list.length > visible.length && (
          <button
            type="button"
            onClick={() => onNavigateTab('list')}
            className="text-[11px] font-semibold text-primary hover:underline pl-1"
          >
            +{list.length - visible.length} more on list
          </button>
        )}
      </div>
    );
  };

  const renderBarList = (
    rows: Array<{ key: string; label: string; value: number; color?: string }>,
    emptyTitle: string,
  ) => {
    const visible = rows.slice(0, isCompactHeight ? 3 : isLarge ? 10 : 5);
    const max = Math.max(1, ...visible.map(r => r.value));
    if (visible.length === 0 || visible.every(r => r.value === 0)) {
      return <EmptyState title={emptyTitle} description="Add tasks to this project to see the breakdown." />;
    }
    return (
      <div className={isCompactHeight ? 'space-y-1.5' : 'space-y-2'}>
        {visible.map(row => (
          <div key={row.key} className="space-y-0.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-foreground truncate">{row.label}</span>
              <span className="font-semibold text-muted-foreground tabular-nums">{row.value}</span>
            </div>
            <div className="h-1.5 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full transition-[width] duration-500 ease-out"
                style={{ width: `${(row.value / max) * 100}%`, backgroundColor: row.color || 'hsl(var(--primary))' }}
              />
            </div>
          </div>
        ))}
      </div>
    );
  };

  switch (type) {
    case 'project-details': {
      const doneMilestones = milestones.filter(m => m.completed).length;
      return (
        <div className={isCompactHeight ? 'space-y-2' : 'space-y-3'}>
          <WidgetMetricHeader
            compact={isCompact}
            headline={`${progressPct}%`}
            headlineLabel="complete"
            trend={{ label: completedTrend.label, direction: completedTrend.direction, positiveIsGood: true }}
            breakdown={[
              { label: 'Role', value: currentUserRole },
              { label: 'Milestones', value: `${doneMilestones}/${milestones.length}` },
              { label: 'Open', value: openTasks },
            ]}
            linkLabel="Open Board"
            onLinkClick={() => onNavigateTab('board')}
          />
          {!isCompactHeight && (
            <div className="flex flex-wrap items-center gap-1.5">
              {project?.completed && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-600">
                  <CheckCircle2 className="h-3 w-3" />Completed
                </span>
              )}
              {project?.archived && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-600">
                  <Lock className="h-3 w-3" />Archived
                </span>
              )}
              {!canEdit && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-600">
                  <EyeOff className="h-3 w-3" />View only
                </span>
              )}
            </div>
          )}
          <textarea
            value={project?.description || ''}
            onChange={e => { if (canEdit) onUpdateDescription(e.target.value); }}
            readOnly={!canEdit || Boolean(project?.archived || project?.completed)}
            rows={isCompactHeight ? 2 : isLarge ? 4 : 3}
            className="w-full rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-primary/20 read-only:cursor-not-allowed read-only:opacity-75 resize-none"
            placeholder={canEdit ? 'What is this project about?' : 'No description'}
          />
        </div>
      );
    }

    case 'summary-stats': {
      const membersCount = project?.memberCount || project?.members.length || 0;
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={totalTasks}
            headlineLabel="total tasks"
            trend={{ label: createdTrend.label, direction: createdTrend.direction }}
            breakdown={[
              { label: 'Done', value: completedTasks, tone: 'ok' },
              { label: 'Overdue', value: overdueCount, tone: overdueCount > 0 ? 'bad' : 'default' },
              { label: 'Team', value: membersCount },
            ]}
            linkLabel="List view"
            onLinkClick={() => onNavigateTab('list')}
          />
          {!isCompactHeight && (
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-muted/40 border border-border/60 px-2.5 py-2">
                <div className="text-base font-bold text-foreground tabular-nums">{openTasks}</div>
                <div className="text-[10px] text-muted-foreground">Open tasks</div>
              </div>
              <div className="rounded-xl bg-muted/40 border border-border/60 px-2.5 py-2">
                <div className="text-base font-bold text-emerald-600 tabular-nums">{completedTasks}</div>
                <div className="text-[10px] text-muted-foreground">Completed</div>
              </div>
              {isLarge && (
                <>
                  <div className="rounded-xl bg-muted/40 border border-border/60 px-2.5 py-2">
                    <div className="text-base font-bold text-destructive tabular-nums">{overdueCount}</div>
                    <div className="text-[10px] text-muted-foreground">Overdue</div>
                  </div>
                  <div className="rounded-xl bg-muted/40 border border-border/60 px-2.5 py-2">
                    <div className="text-base font-bold text-foreground tabular-nums">{projectNotes.length}</div>
                    <div className="text-[10px] text-muted-foreground">Notes</div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      );
    }

    case 'progress-overview':
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={`${progressPct}%`}
            headlineLabel={`${completedTasks}/${totalTasks}`}
            trend={{ label: completedTrend.label, direction: completedTrend.direction, positiveIsGood: true }}
            breakdown={[
              { label: 'Open', value: openTasks },
              { label: 'Overdue', value: overdueCount, tone: overdueCount > 0 ? 'bad' : 'default' },
            ]}
            linkLabel="Board"
            onLinkClick={() => onNavigateTab('board')}
          />
          <div className="h-2.5 rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] duration-500 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {!isCompactHeight && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              {completedTasks} completed, {openTasks} remaining
            </p>
          )}
        </div>
      );

    case 'members': {
      const members = project?.members || [];
      const activeAssignedCount = projectTasks.filter(t => !t.completed && getTaskAssignees(t).length > 0).length;
      const shown = members.slice(0, isCompactHeight ? 2 : isLarge ? 12 : 4);
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={members.length}
            headlineLabel="members"
            trend={{ label: `${activeAssignedCount} assigned active`, direction: activeAssignedCount > 0 ? 'up' : 'flat' }}
            breakdown={[
              { label: 'Editors', value: members.filter(m => m.role !== 'view').length },
              { label: 'Viewers', value: members.filter(m => m.role === 'view').length },
            ]}
            linkLabel="Team tab"
            onLinkClick={() => onNavigateTab('users')}
          />
          {shown.length > 0 ? (
            <div className="space-y-1.5">
              {shown.map(member => (
                <button
                  key={member.id}
                  onClick={() => { if (canManage) onSelectMember(member); }}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-full border border-border bg-muted/20 px-2.5 py-1.5 text-xs text-left transition-colors',
                    canManage ? 'hover:border-primary/40 hover:bg-muted/50 cursor-pointer' : 'cursor-default',
                  )}
                >
                  <div className="flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-[9px] font-semibold text-background flex-shrink-0">
                    {member.name.slice(0, 1).toUpperCase()}
                  </div>
                  <span className="text-foreground font-medium truncate">{member.name}</span>
                  <span className="text-muted-foreground capitalize ml-auto flex-shrink-0 text-[10px]">{member.role}</span>
                </button>
              ))}
            </div>
          ) : (
            <EmptyState title="No members yet" description="Invite teammates to collaborate." />
          )}
        </div>
      );
    }

    case 'milestones': {
      const doneMs = milestones.filter(m => m.completed).length;
      const openMs = milestones.length - doneMs;
      const visibleMs = milestones.slice(0, isCompactHeight ? 2 : isLarge ? 12 : 4);
      return (
        <div className="space-y-2">
          <WidgetMetricHeader
            compact={isCompact}
            headline={`${doneMs}/${milestones.length}`}
            headlineLabel="achieved"
            trend={{ label: `${openMs} upcoming`, direction: doneMs > 0 ? 'up' : 'flat' }}
            linkLabel="Milestones"
            onLinkClick={() => onNavigateTab('milestones')}
          />
          {canEdit && !isCompactHeight && (
            <button
              onClick={onAddMilestone}
              className="w-full rounded-xl border border-dashed border-border bg-muted/20 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-muted/40 transition-colors"
            >
              + Add milestone
            </button>
          )}
          {visibleMs.length > 0 ? (
            <div className="space-y-1.5">
              {visibleMs.map(milestone => (
                <div
                  key={milestone.id}
                  className={`flex items-start justify-between rounded-xl border p-2 transition-colors ${milestone.completed ? 'border-label-green/20 bg-label-green/5' : 'border-border bg-muted/20 hover:bg-muted/30'}`}
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <div onClick={e => e.stopPropagation()} className="mt-0.5">
                      <CircleToggle
                        completed={!!milestone.completed}
                        onClick={() => onToggleMilestone(milestone)}
                        disabled={!canEdit}
                        size="sm"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs font-medium truncate ${milestone.completed ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                        {milestone.name}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {new Date(milestone.date + 'T12:00:00').toLocaleDateString(dateLocale())}
                      </div>
                    </div>
                  </div>
                  {canEdit && !isCompactHeight && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => onEditMilestone(milestone)}
                        className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
                        title="Edit milestone"
                      >
                        <SquarePen className="h-3 w-3" />
                      </button>
                      <button
                        onClick={() => onDeleteMilestone(milestone.id)}
                        className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        title="Delete milestone"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No milestones yet"
              description={canEdit ? 'Add checkpoints to track project progress.' : 'No milestones have been set.'}
            />
          )}
        </div>
      );
    }

    case 'next-milestone': {
      const openList = [...milestones]
        .filter(m => !m.completed)
        .sort((a, b) => a.date.localeCompare(b.date));
      const next = openList[0];
      const doneMs = milestones.filter(m => m.completed).length;
      if (!next) {
        return (
          <div>
            <WidgetMetricHeader
              compact={isCompact}
              headline={milestones.length > 0 ? 'All done' : 'None'}
              trend={{ label: `${doneMs}/${milestones.length} complete`, direction: doneMs > 0 ? 'up' : 'flat' }}
              linkLabel="Milestones"
              onLinkClick={() => onNavigateTab('milestones')}
            />
            {!isCompactHeight && <EmptyState title="No open milestones" description="Every milestone is done, or none set." />}
          </div>
        );
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const days = Math.round((new Date(next.date + 'T00:00:00').getTime() - today.getTime()) / 86400000);
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={days < 0 ? `${Math.abs(days)}d late` : days === 0 ? 'Today' : `${days}d`}
            headlineLabel={next.name}
            trend={{
              label: days < 0 ? 'Past target' : `${openList.length} open`,
              direction: days < 0 ? 'down' : 'up',
              positiveIsGood: days >= 0,
            }}
            breakdown={[
              { label: 'Date', value: new Date(next.date + 'T12:00:00').toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' }) },
              { label: 'Done', value: `${doneMs}/${milestones.length}` },
            ]}
            linkLabel="Milestones"
            onLinkClick={() => onNavigateTab('milestones')}
          />
        </div>
      );
    }

    case 'recent-activity': {
      const trend7 = comparePeriodCounts(projectTasks, t => t.updatedAt || t.createdAt, 7, '', 'updates vs prev 7d');
      const visible = recentActivity.slice(0, isCompactHeight ? 2 : isLarge ? 10 : 4);
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={recentActivity.length}
            headlineLabel="updates"
            trend={{ label: trend7.label, direction: trend7.direction }}
            linkLabel="List"
            onLinkClick={() => onNavigateTab('list')}
          />
          {visible.length > 0 ? (
            <div className="space-y-1.5">
              {visible.map(activity => (
                <div key={activity.id} className="flex items-start gap-2 rounded-xl border border-border/60 bg-muted/20 p-2">
                  <Clock3 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-foreground truncate">{activity.text}</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                      <span className="font-semibold">{activity.actor || 'Someone'}</span> · {new Date(activity.time).toLocaleDateString(dateLocale())}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="No recent activity" description="Changes and updates will appear here." />
          )}
        </div>
      );
    }

    case 'task-status': {
      const counts = new Map<string, number>();
      projectTasks.forEach(task => counts.set(task.columnId, (counts.get(task.columnId) || 0) + 1));
      const rows = columns
        .filter(col => counts.has(col.id))
        .map(col => ({ key: col.id, label: col.title, value: counts.get(col.id) || 0 }));
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={openTasks}
            headlineLabel={`active / ${totalTasks}`}
            trend={{ label: completedTrend.label, direction: completedTrend.direction, positiveIsGood: true }}
            breakdown={rows.slice(0, 2).map(r => ({ label: r.label, value: r.value }))}
            linkLabel="Board"
            onLinkClick={() => onNavigateTab('board')}
          />
          {!isCompactHeight && renderBarList(rows, 'No tasks yet')}
        </div>
      );
    }

    case 'priority-breakdown': {
      const open = projectTasks.filter(task => !task.completed);
      const urgentHigh = open.filter(t => t.priority === 'urgent' || t.priority === 'high').length;
      const rows = ([
        ['urgent', 'Urgent', '#ef4444'],
        ['high', 'High', '#f97316'],
        ['medium', 'Medium', '#eab308'],
        ['low', 'Low', '#3b82f6'],
        ['none', 'None', '#9ca3af'],
      ] as const).map(([key, label, color]) => ({
        key,
        label,
        color,
        value: open.filter(task => (task.priority || 'none') === key).length,
      }));
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={urgentHigh}
            headlineLabel="urgent / high"
            trend={{ label: `${open.length} open total`, direction: urgentHigh > 0 ? 'down' : 'flat', positiveIsGood: urgentHigh === 0 }}
            breakdown={rows.filter(r => r.value > 0).slice(0, 2).map(r => ({ label: r.label, value: r.value }))}
            linkLabel="Tasks"
            onLinkClick={() => onNavigateTab('list')}
          />
          {!isCompactHeight && renderBarList(rows, 'No open tasks')}
        </div>
      );
    }

    case 'upcoming-deadlines': {
      const dayStart = new Date();
      dayStart.setHours(0, 0, 0, 0);
      const horizon = dayStart.getTime() + 14 * 86400000;
      const nextWeek = dayStart.getTime() + 7 * 86400000;
      const list = projectTasks
        .filter(task => !task.completed && task.dueDate)
        .filter(task => {
          const due = new Date(task.dueDate as string).getTime();
          return due >= dayStart.getTime() && due <= horizon;
        })
        .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
      const due7 = list.filter(t => new Date(t.dueDate as string).getTime() <= nextWeek).length;
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={list.length}
            headlineLabel="due in 14d"
            trend={{ label: `${due7} due within 7d`, direction: due7 > 0 ? 'down' : 'flat', positiveIsGood: due7 === 0 }}
            breakdown={[{ label: 'Overdue', value: overdueCount, tone: overdueCount > 0 ? 'bad' : 'ok' }]}
            linkLabel="Board"
            onLinkClick={() => onNavigateTab('board')}
          />
          {renderTaskRows(list, 'Nothing due soon', 'No open tasks due in the next 14 days.')}
        </div>
      );
    }

    case 'overdue-tasks': {
      const sorted = [...overdueList].sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
      const urgentOverdue = sorted.filter(t => t.priority === 'urgent' || t.priority === 'high').length;
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={sorted.length}
            headlineLabel="overdue"
            trend={{ label: sorted.length === 0 ? 'All on track' : `${urgentOverdue} high/urgent`, direction: sorted.length === 0 ? 'up' : 'down', positiveIsGood: sorted.length === 0 }}
            breakdown={[{ label: 'Open', value: openTasks }]}
            linkLabel="Resolve"
            onLinkClick={() => onNavigateTab('list')}
          />
          {renderTaskRows(sorted, 'Nothing overdue', 'Every open task is on schedule.', 'danger')}
        </div>
      );
    }

    case 'project-notes': {
      const list = [...projectNotes]
        .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
      const visible = list.slice(0, isCompactHeight ? 2 : isLarge ? 10 : 4);
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={list.length}
            headlineLabel="notes"
            trend={{ label: notesTrend.label, direction: notesTrend.direction }}
            breakdown={[{ label: 'Active', value: list.filter(n => !n.completed).length }]}
            linkLabel="All notes"
            onLinkClick={onOpenNotesPage}
          />
          {visible.length === 0 ? (
            <EmptyState title="No notes yet" description="Notes added to this project appear here." />
          ) : (
            <div className="space-y-1.5">
              {visible.map(note => (
                <button
                  key={note.id}
                  onClick={() => onOpenNote(note)}
                  className="w-full flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-2.5 py-1.5 text-left hover:bg-muted/40 transition-colors"
                >
                  <StickyNote className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />
                  <span className="text-xs font-medium text-foreground truncate flex-1">{note.title || 'Untitled note'}</span>
                  <span className="text-[10px] text-muted-foreground flex-shrink-0">
                    {new Date(note.updatedAt || note.createdAt).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' })}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    case 'team-workload': {
      const members = project?.members || [];
      const rows = members.map(member => {
        const mine = projectTasks.filter(task => getTaskAssignees(task).some(a => a.id === member.id));
        return { member, open: mine.filter(t => !t.completed).length, done: mine.filter(t => t.completed).length };
      });
      const unassigned = projectTasks.filter(t => !t.completed && getTaskAssignees(t).length === 0).length;
      const visible = rows.slice(0, isCompactHeight ? 2 : isLarge ? 10 : 4);
      const max = Math.max(1, ...visible.map(r => r.open + r.done));
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={`${rows.reduce((s, r) => s + r.open, 0)}`}
            headlineLabel="assigned open"
            trend={{ label: `${unassigned} unassigned`, direction: unassigned > 0 ? 'down' : 'flat', positiveIsGood: unassigned === 0 }}
            linkLabel="Team tab"
            onLinkClick={() => onNavigateTab('users')}
          />
          {visible.length === 0 ? (
            <EmptyState title="No members yet" description="Invite teammates to share the work." />
          ) : (
            <div className="space-y-2">
              {visible.map(({ member, open, done }) => (
                <div key={member.id} className="space-y-0.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-foreground truncate">{member.name}</span>
                    <span className="text-muted-foreground tabular-nums">{open} open · {done} done</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden flex">
                    <div className="h-full bg-emerald-500 transition-[width] duration-500" style={{ width: `${(done / max) * 100}%` }} />
                    <div className="h-full bg-primary transition-[width] duration-500" style={{ width: `${(open / max) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    case 'join-requests':
      if (!canManage) {
        return <EmptyState title="Owner only" description="Only the project owner can review join requests." />;
      }
      return (
        <div>
          <WidgetMetricHeader
            compact={isCompact}
            headline={joinRequests.length}
            headlineLabel="pending"
            trend={{ label: joinRequests.length > 0 ? 'Needs review' : 'Queue clear', direction: joinRequests.length > 0 ? 'down' : 'up', positiveIsGood: joinRequests.length === 0 }}
            linkLabel="Users"
            onLinkClick={() => onNavigateTab('users')}
          />
          {joinRequests.length === 0 ? (
            !isCompactHeight && <EmptyState title="No pending requests" description="New requests to join show up here." />
          ) : (
            <div className="space-y-2">
              {joinRequests.slice(0, isCompactHeight ? 1 : 4).map(request => (
                <div key={request.id} className="rounded-xl border border-border bg-muted/20 px-3 py-2">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground truncate">{request.name}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{request.email}</p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        onClick={() => onJoinDecision(request.id, 'approve')}
                        disabled={joinDecisionId !== null}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2 py-1 text-[10px] font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" />
                        Approve
                      </button>
                      <button
                        onClick={() => onJoinDecision(request.id, 'deny')}
                        disabled={joinDecisionId !== null}
                        className="inline-flex items-center gap-1 rounded-lg border border-destructive/30 px-2 py-1 text-[10px] font-bold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                      >
                        <X className="h-3 w-3" />
                        Deny
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      );

    default:
      return null;
  }
};

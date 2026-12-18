import { format } from 'date-fns';
import type { AssignedMemberRef, Column, Task } from '@/types/board';
import { PLAN_LIMITS, type PlanTier } from '@/lib/planLimits';

type ItemKind = 'task' | 'note';
type ItemScope = {
  kind: ItemKind;
  item: Task;
  canEdit?: boolean;
  columns?: Column[];
  members?: AssignedMemberRef[];
  update: (id: string, patch: Partial<Task>) => void;
};
type ProjectFields = { name: string; description: string };
type ProjectScope = {
  kind: 'project';
  project: ProjectFields & { id: number; members: AssignedMemberRef[] };
  canEdit: boolean;
  tasks: Task[];
  notes: Task[];
  columns: Column[];
  milestones: Array<{ name: string; date: string; completed?: boolean }>;
  activeCounts: Record<ItemKind, number>;
  changeProject: (fields: Partial<ProjectFields>) => Promise<void>;
  update: (kind: ItemKind, id: string, patch: Partial<Task>) => void;
  create: (kind: ItemKind, column: string, title: string, patch: Partial<Task>) => void;
};
export type AssistantScope = ItemScope | ProjectScope;

function scopedItems(scope: AssistantScope) {
  if (scope.kind !== 'project') return [{ kind: scope.kind, target: 'item', item: scope.item }];
  const items = (kind: ItemKind, source: Task[]) => source
    .filter(t => t.projectId === scope.project.id && !t.archived)
    .map(item => ({ kind, target: kind + ':' + item.id, item }));
  return [...items('task', scope.tasks), ...items('note', scope.notes)];
}

function projectColumns(scope: AssistantScope) {
  const id = scope.kind === 'project' ? scope.project.id : scope.item.projectId;
  return id ? (scope.columns || []).filter(c => c.projectId === id).sort((a, b) => a.order - b.order) : [];
}

function projectMembers(scope: AssistantScope) {
  if (scope.kind === 'project') return scope.project.members;
  return scope.item.projectId ? scope.members ?? [] : [];
}

export function assistantContext(scope: AssistantScope) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const all = scopedItems(scope);
  const project = scope.kind === 'project' ? scope : null;
  const columns = projectColumns(scope);
  const options = { columns: columns.map(c => c.title), members: projectMembers(scope).map(m => m.name) };
  // Keep private file URLs, email addresses, invite codes and unrelated board data out of prompts.
  const items = all.slice(0, 60).map(({ target, item, kind }) => {
    const limit = project ? 400 : 20000;
    const description = item.description || '';
    return {
      target, kind, title: (item.title || '').slice(0, 300), priority: item.priority,
      status: item.completed ? 'completed' : item.status || 'to_do',
      description: item._bodyDeferred ? undefined : description.slice(0, limit),
      incomplete: Boolean(item._bodyDeferred || description.length > limit),
      startDate: item.startDate, startTime: item.startTime, dueDate: item.dueDate, dueTime: item.dueTime,
      duration: item.duration, column: columns.find(c => c.id === item.columnId)?.title,
      assignees: item.assignedToUsers?.map(m => m.name) ?? (item.assignedToUserName ? [item.assignedToUserName] : []),
      tags: item.labels?.map(l => l.name),
      ...(!project && {
        subtasks: item.subtasks?.map(s => ({ text: s.text, completed: s.completed })),
        checklists: item.checklists?.map(c => ({ title: c.title, items: c.items.map(i => ({ text: i.text, completed: i.completed })) })),
        comments: item.comments?.slice(-8).map(c => c.text.slice(0, 500)),
      }),
    };
  });
  if (scope.kind !== 'project') return { today, kind: scope.kind, projectId: scope.item.projectId, items, ...options };
  return {
    today, kind: scope.kind, projectId: scope.project.id, name: scope.project.name,
    description: (scope.project.description || '').slice(0, 4000), totalItems: all.length, items,
    ...options,
    milestones: scope.milestones.slice(0, 30).map(({ name, date, completed }) => ({ name, date, completed })),
  };
}

type Review = { title: string; details: string[]; apply: () => void | Promise<void> };
function check(ok: unknown, message = 'AI proposed an unsupported change. Try a more specific request.'): asserts ok {
  if (!ok) throw new Error(message);
}
function text(value: unknown, max = 300) {
  check(typeof value === 'string' && value.trim() && value.length <= max);
  return value.trim();
}
function lines(value: unknown) {
  check(Array.isArray(value) && value.length > 0 && value.length <= 60);
  return value.map(v => text(v, 1000));
}

function planItem(scope: AssistantScope, fields: Record<string, unknown>, kind: ItemKind, tier: PlanTier, item?: Task) {
  const patch: Partial<Task> = {};
  const details: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    switch (key) {
      case 'title':
        patch.title = text(value);
        details.push('Title → ' + patch.title);
        break;
      case 'description':
        check(!item?._bodyDeferred && (item?.description?.length ?? 0) <= (scope.kind === 'project' ? 400 : 20000),
          'Open the full item to rewrite its description. The preview only included part of it.');
        patch.description = text(value, 20000);
        details.push('Description → ' + patch.description);
        break;
      case 'priority':
        check(value === 'none' || value === 'low' || value === 'medium' || value === 'high' || value === 'urgent');
        patch.priority = value;
        details.push('Priority → ' + value);
        break;
      case 'status':
        check(value === 'to_do' || value === 'in_progress' || value === 'review' || value === 'completed');
        patch.status = value;
        patch.completed = value === 'completed';
        patch.completedAt = patch.completed ? item?.completedAt || new Date().toISOString() : undefined;
        details.push('Status → ' + value.replace('_', ' '));
        break;
      case 'duration':
        check(kind === 'task' && typeof value === 'number' && Number.isSafeInteger(value) && value > 0);
        patch.duration = value;
        details.push('Duration → ' + value + ' min');
        break;
      case 'startDate': case 'dueDate': case 'startTime': case 'dueTime': {
        check(kind === 'task' && (value === null || typeof value === 'string'));
        if (typeof value === 'string') {
          if (key.endsWith('Time')) check(/^([01]\d|2[0-3]):[0-5]\d$/.test(value));
          else check(/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
            new Date(value).toISOString().slice(0, 10) === value);
        }
        patch[key] = typeof value === 'string' ? value : undefined;
        const label = { startDate: 'Start date', dueDate: 'Due date', startTime: 'Start time', dueTime: 'Due time' }[key];
        details.push(label + ' → ' + (value ?? 'Clear'));
        break;
      }
      case 'addSubtasks': case 'addChecklist': {
        const additions = lines(value).map(text => ({ id: crypto.randomUUID(), text, completed: false }));
        if (key === 'addSubtasks') {
          check(kind === 'task');
          patch.subtasks = [...(item?.subtasks || []), ...additions];
          check(patch.subtasks.length <= PLAN_LIMITS.subtasksPerTask[tier], 'Too many subtasks for your plan.');
        } else {
          check(!item?._bodyDeferred, 'Open the note first to load its checklist.');
          patch.checklists = [...(item?.checklists || []), { id: crypto.randomUUID(), title: 'Checklist', items: additions }];
          check(patch.checklists.reduce((n, c) => n + c.items.length, 0) <= PLAN_LIMITS.checklistItemsPerTask[tier],
            'Too many checklist items for your plan.');
        }
        details.push(key === 'addSubtasks' ? 'Add subtasks' : 'Add checklist', ...additions.map(i => '• ' + i.text));
        break;
      }
      case 'column': {
        const matches = projectColumns(scope).filter(c => c.title === value);
        check(matches.length === 1, 'Choose a unique column in this project.');
        patch.columnId = matches[0].id;
        details.push('Column → ' + matches[0].title);
        break;
      }
      case 'assignees': {
        const candidates = projectMembers(scope);
        check(candidates.length && Array.isArray(value));
        const members = [...new Set(value)].map(name => {
          const matches = candidates.filter(m => m.name === name);
          check(matches.length === 1, 'The assignee could not be identified in this project.');
          return { id: matches[0].id, name: matches[0].name };
        });
        patch.assignedToUsers = members;
        patch.assignedToUserIds = members.map(m => m.id);
        patch.assignedToUserId = members[0]?.id ?? null;
        patch.assignedToUserName = members[0]?.name ?? null;
        details.push('Assignees → ' + (members.map(m => m.name).join(', ') || 'Unassigned'));
        break;
      }
      default: check(false);
    }
  }
  return { patch, details };
}

// Validate the entire proposal before exposing any write. Resolve every destination
// from the live scope; the model supplies no project IDs or board callbacks.
export function reviewChanges(scope: AssistantScope, changes: unknown, tier: PlanTier): Review[] {
  check(Array.isArray(changes) && changes.length <= 10);
  const project = scope.kind === 'project' ? scope : undefined;
  if (!changes.length || !PLAN_LIMITS.aiAssistant.canMutateTasksNotes[tier] || scope.canEdit === false) return [];
  const items = scopedItems(scope).slice(0, 60);
  const seen = new Set<string>();
  const counts = { ...project?.activeCounts };
  // Save any project metadata first. If that request fails the remaining
  // local board writes have not run, so retrying cannot create duplicates.
  const ordered = [...changes].sort((a, b) => Number(b?.target === 'project') - Number(a?.target === 'project'));
  return ordered.map(change => {
    const { target, fields } = change ?? {};
    check(typeof target === 'string' && fields && typeof fields === 'object' && Object.keys(fields).length);
    check(!seen.has(target));
    if (target !== 'new_task' && target !== 'new_note') seen.add(target);
    if (target === 'project') {
      check(project && Object.keys(fields).every(k => k === 'name' || k === 'description'));
      const patch: Partial<ProjectFields> = {};
      const details: string[] = [];
      if ('name' in fields) {
        patch.name = text(fields.name);
        check(patch.name.length >= 2);
        details.push('Name → ' + patch.name);
      }
      if ('description' in fields) {
        check((project.project.description?.length || 0) <= 4000);
        patch.description = text(fields.description, 4000);
        details.push('Description → ' + patch.description);
      }
      return { title: project.project.name, details, apply: () => project.changeProject(patch) };
    }
    if (target === 'new_task' || target === 'new_note') {
      check(project);
      const kind = target === 'new_task' ? 'task' : 'note';
      const { patch, details } = planItem(scope, fields, kind, tier);
      const column = patch.columnId || projectColumns(project)[0]?.id;
      check(column, 'Add a column to this project first.');
      const title = text(patch.title);
      const limit = kind === 'task' ? PLAN_LIMITS.activeTasks[tier] : PLAN_LIMITS.activeNotes[tier];
      check(++counts[kind] <= limit, 'This would exceed your plan’s active ' + kind + ' limit.');
      return { title: 'New ' + kind, details, apply: () => project.create(kind, column, title, {
        ...patch, projectId: project.project.id, projectName: project.project.name,
      }) };
    }
    const existing = items.find(entry => entry.target === target);
    check(existing, 'AI proposed a change outside this selection. No changes were made.');
    const { item, kind } = existing;
    const { patch, details } = planItem(scope, fields, kind, tier, item);
    return { title: item.title, details, apply: () => scope.kind === 'project'
      ? scope.update(kind, item.id, patch) : scope.update(item.id, patch) };
  });
}

import React, { useMemo, useState } from 'react';
import { Search, Calendar, FolderKanban, Inbox, Columns3, CheckSquare, StickyNote } from 'lucide-react';
import { LABEL_COLORS, type Task, type Column } from '@/types/board';
import { cn } from '@/lib/utils';

/**
 * "Add existing" list for the project Add popup. Each row explains where the
 * item lives right now (project + section), its status, priority, due date and
 * tags, so you can tell similarly named items apart before moving them.
 */
interface ProjectRef { id: number; name: string; color?: string }

interface Props {
  kind: 'task' | 'note';
  items: Task[];
  columns: Column[];
  projects: ProjectRef[];
  selected: Set<string>;
  onToggle: (id: string, checked: boolean) => void;
  onSelectAll: (ids: string[]) => void;
}

const STATUS_LABEL: Record<string, string> = {
  to_do: 'To do',
  in_progress: 'In progress',
  review: 'In review',
  completed: 'Completed',
};

const PRIORITY_STYLE: Record<string, string> = {
  urgent: 'bg-destructive/10 text-destructive',
  high: 'bg-orange-500/10 text-orange-600 dark:text-orange-400',
  medium: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  low: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
};

const formatDue = (date?: string, time?: string) => {
  if (!date) return '';
  const d = new Date(`${date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  const label = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return time ? `${label} ${time}` : label;
};

/** "Updated 3d ago" style stamp so similar items can be told apart by recency. */
const formatUpdated = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** Plain-text first line of a note/task body (bodies are stored as HTML). */
const snippetOf = (html?: string) => {
  if (!html) return '';
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
};

const isOverdue = (t: Task) => {
  if (!t.dueDate || t.completed || t.status === 'completed') return false;
  const due = new Date(`${t.dueDate}T${t.dueTime || '23:59'}`);
  return due.getTime() < Date.now();
};

export const AddExistingItemsPicker: React.FC<Props> = ({ kind, items, columns, projects, selected, onToggle, onSelectAll }) => {
  const [query, setQuery] = useState('');
  const [hideCompleted, setHideCompleted] = useState(true);

  const columnById = useMemo(() => new Map(columns.map(c => [c.id, c] as const)), [columns]);
  const projectById = useMemo(() => new Map(projects.map(p => [p.id, p] as const)), [projects]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter(t => !(hideCompleted && (t.completed || t.status === 'completed')))
      .filter(t => {
        if (!q) return true;
        const where = t.projectId != null ? (projectById.get(t.projectId)?.name || t.projectName || '') : '';
        return (
          (t.title || '').toLowerCase().includes(q) ||
          where.toLowerCase().includes(q) ||
          t.labels.some(l => l.name.toLowerCase().includes(q)) ||
          (kind === 'note' && snippetOf(t.description).toLowerCase().includes(q))
        );
      });
  }, [items, query, hideCompleted, projectById, kind]);

  const allVisibleSelected = visible.length > 0 && visible.every(t => selected.has(t.id));
  const noun = kind === 'note' ? 'notes' : 'tasks';

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={kind === 'note' ? 'Search notes by title, text, project or tag' : 'Search tasks by title, project or tag'}
            className="w-full h-8 pl-8 pr-2 text-xs rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary/40"
          />
        </div>
        {kind === 'task' && (
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground whitespace-nowrap cursor-pointer select-none">
            <input type="checkbox" checked={hideCompleted} onChange={e => setHideCompleted(e.target.checked)} className="accent-primary w-3.5 h-3.5" />
            Hide completed
          </label>
        )}
      </div>

      <div className="flex items-center justify-between h-5 text-[11px] text-muted-foreground">
        <span>{visible.length} {visible.length === 1 ? noun.slice(0, -1) : noun} available</span>
        {visible.length > 0 && (
          <button
            type="button"
            onClick={() => onSelectAll(allVisibleSelected ? [] : visible.map(t => t.id))}
            className="text-primary hover:underline"
          >
            {allVisibleSelected ? 'Clear selection' : 'Select all shown'}
          </button>
        )}
      </div>

      {/* Fixed height so searching / filtering never resizes the popup. */}
      <div className="h-80 overflow-y-auto overscroll-contain space-y-1.5 border border-border/60 rounded-xl p-1.5">
        {visible.length === 0 && (
          <p className="text-xs text-muted-foreground p-3 text-center">
            {items.length === 0 ? `Nothing to add — every ${kind} is already in this project.` : `No ${noun} match your search.`}
          </p>
        )}
        {visible.map(item => {
          const col = item.columnId ? columnById.get(item.columnId) : undefined;
          const proj = item.projectId != null ? projectById.get(item.projectId) : undefined;
          const projectName = proj?.name || item.projectName;
          const inProject = item.projectId != null;
          const done = !!item.completed || item.status === 'completed';
          const status = done ? 'completed' : (item.status || 'to_do');
          const tags = item.labels.slice(0, 3);
          const checklistTotal = item.checklists?.reduce((s, l) => s + l.items.length, 0) ?? 0;
          const checklistDone = item.checklists?.reduce((s, l) => s + l.items.filter(i => i.completed).length, 0) ?? 0;
          const subtaskTotal = item.subtasks?.length ?? 0;
          const subtaskDone = item.subtasks?.filter(s => s.completed).length ?? 0;
          const updated = formatUpdated(item.updatedAt || item.createdAt);
          const snippet = kind === 'note' ? snippetOf(item.description) : '';
          const isSelected = selected.has(item.id);
          return (
            <label
              key={item.id}
              className={cn(
                'flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors',
                isSelected ? 'border-primary/40 bg-primary/5' : 'border-transparent hover:bg-muted/60',
              )}
            >
              <input
                type="checkbox"
                checked={isSelected}
                onChange={e => onToggle(item.id, e.target.checked)}
                className="accent-primary w-4 h-4 mt-0.5 flex-shrink-0"
              />
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  {kind === 'note'
                    ? <StickyNote className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                    : <CheckSquare className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />}
                  <span className={cn('text-sm text-foreground truncate', done && 'line-through text-muted-foreground')}>
                    {item.title || (kind === 'note' ? 'Untitled note' : 'Untitled task')}
                  </span>
                </div>
                {snippet && (
                  <p className="text-[11px] text-muted-foreground/80 truncate">{snippet}</p>
                )}
                {/* Where it lives now */}
                <div className="flex items-center gap-1 text-[11px] text-muted-foreground min-w-0">
                  {inProject ? (
                    <>
                      <FolderKanban className="w-3 h-3 flex-shrink-0" />
                      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: proj?.color || 'currentColor' }} />
                      <span className="truncate">{projectName || 'Another project'}</span>
                    </>
                  ) : (
                    <>
                      <Inbox className="w-3 h-3 flex-shrink-0" />
                      <span className="truncate">{kind === 'note' ? 'My Notes' : 'My Tasks'}</span>
                    </>
                  )}
                  {col && (
                    <>
                      <span className="text-muted-foreground/50">/</span>
                      <Columns3 className="w-3 h-3 flex-shrink-0" />
                      <span className="truncate">{col.title}</span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  {kind === 'task' && (
                    <span className={cn(
                      'text-[10px] px-1.5 py-0.5 rounded-full',
                      done ? 'bg-label-green/10 text-label-green' : status === 'in_progress' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground',
                    )}>
                      {STATUS_LABEL[status] || status}
                    </span>
                  )}
                  {item.priority && item.priority !== 'none' && (
                    <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full capitalize', PRIORITY_STYLE[item.priority])}>
                      {item.priority}
                    </span>
                  )}
                  {item.dueDate && (
                    <span className={cn(
                      'text-[10px] px-1.5 py-0.5 rounded-full inline-flex items-center gap-1',
                      isOverdue(item) ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground',
                    )}>
                      <Calendar className="w-2.5 h-2.5" />
                      {formatDue(item.dueDate, item.dueTime)}
                    </span>
                  )}
                  {subtaskTotal > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                      {subtaskDone}/{subtaskTotal} subtasks
                    </span>
                  )}
                  {checklistTotal > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                      {checklistDone}/{checklistTotal} checklist
                    </span>
                  )}
                  {tags.map(l => (
                    <span key={l.id} className={cn('text-[10px] px-1.5 py-0.5 rounded-full text-primary-foreground', LABEL_COLORS[l.color])}>
                      {l.name}
                    </span>
                  ))}
                  {item.labels.length > tags.length && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">+{item.labels.length - tags.length}</span>
                  )}
                  {updated && (
                    <span className="text-[10px] text-muted-foreground/70 ml-auto pl-1">Updated {updated}</span>
                  )}
                </div>
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
};

export default AddExistingItemsPicker;

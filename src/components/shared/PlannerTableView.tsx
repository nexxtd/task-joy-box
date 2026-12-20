import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Columns3,
  GripVertical,
  LayoutList,
  Pin,
  Table2,
  Tag as TagIcon,
  X,
  EyeOff,
} from 'lucide-react';
import { Draggable, Droppable, type DraggableProvidedDragHandleProps } from '@hello-pangea/dnd';
import { LABEL_COLORS, Label, LabelColor, Priority, PRIORITY_CONFIG, Task } from '@/types/board';
import { CircleToggle } from '@/components/ToggleComponents';
import { AssignedBadge, getTaskAssignees } from '@/components/shared/AssignedBadge';
import TagsModal from '@/components/shared/TagsModal';
import { startPlannerItemDrag, endPlannerItemDrag } from '@/lib/plannerDrag';
import { useRowRenderCache } from '@/hooks/useRowRenderCache';
import { dateLocale } from '@/i18n/format';
import { QuickEditDateTime, QuickEditDuration, QuickEditPriority } from '@/components/shared/QuickEditControls';

export type PlannerViewMode = 'list' | 'table';

/** Shared List / Table segmented toggle rendered in Tasks and Notes toolbars. */
export const PlannerViewToggle: React.FC<{
  value: PlannerViewMode;
  onChange: (mode: PlannerViewMode) => void;
}> = ({ value, onChange }) => (
  <div className="inline-flex items-center rounded-xl bg-muted/50 border border-border p-0.5" role="group" aria-label="View mode">
    <button
      type="button"
      onClick={() => onChange('list')}
      aria-label="List"
      aria-pressed={value === 'list'}
      className={`flex items-center gap-1.5 px-2.5 py-2 min-h-[40px] text-xs rounded-lg font-semibold transition-all ${
        value === 'list' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      <LayoutList className="w-3.5 h-3.5" />
      <span className="hidden sm:inline">List</span>
    </button>
    <button
      type="button"
      onClick={() => onChange('table')}
      aria-label="Table"
      aria-pressed={value === 'table'}
      className={`flex items-center gap-1.5 px-2.5 py-2 min-h-[40px] text-xs rounded-lg font-semibold transition-all ${
        value === 'table' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      <Table2 className="w-3.5 h-3.5" />
      <span className="hidden sm:inline">Table</span>
    </button>
  </div>
);

export type TableColumnKey =
  | 'subtasks'
  | 'checklists'
  | 'priority'
  | 'startDate'
  | 'startTime'
  | 'dueDate'
  | 'dueTime'
  | 'duration'
  | 'tags'
  | 'assigned'
  | 'project'
  | 'column';

export type TableSortKey = 'manual' | 'title' | 'priority' | 'startDate' | 'dueDate' | 'assigned';
export type TableQuickFilter = 'all' | 'assigned' | 'unassigned' | 'overdue';

const QUICK_FILTER_OPTIONS: Array<{ id: TableQuickFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'assigned', label: 'Assigned' },
  { id: 'unassigned', label: 'Unassigned' },
  { id: 'overdue', label: 'Overdue' },
];

export function matchesPlannerQuickFilter(
  item: Task,
  quickFilter: TableQuickFilter,
  isCompleted: boolean,
): boolean {
  if (quickFilter === 'assigned') return getTaskAssignees(item).length > 0;
  if (quickFilter === 'unassigned') return getTaskAssignees(item).length === 0;
  if (quickFilter === 'overdue') {
    const todayIso = new Date().toISOString().slice(0, 10);
    return Boolean(item.dueDate && item.dueDate < todayIso && !isCompleted);
  }
  return true;
}

export const PlannerQuickFilterBar: React.FC<{
  value: TableQuickFilter;
  onChange: (filter: TableQuickFilter) => void;
  className?: string;
}> = ({ value, onChange, className = '' }) => (
  <div className={`flex items-center gap-1 p-1 bg-muted/50 rounded-xl border border-border overflow-x-auto max-w-full flex-shrink-0 ${className}`}>
    {QUICK_FILTER_OPTIONS.map(option => (
      <button
        key={option.id}
        type="button"
        onClick={() => onChange(option.id)}
        aria-pressed={value === option.id}
        className={`px-3 py-1.5 text-xs rounded-lg font-medium whitespace-nowrap transition-all ${
          value === option.id
            ? 'bg-card text-foreground shadow-sm font-semibold'
            : 'text-muted-foreground hover:text-foreground'
        }`}
      >
        {option.label}
      </button>
    ))}
  </div>
);

interface ColumnDef {
  key: TableColumnKey;
  label: string;
  width: string;
  sortKey?: TableSortKey;
}

const ALL_COLUMNS: ColumnDef[] = [
  { key: 'subtasks', label: 'Sub-tasks', width: 'w-24' },
  { key: 'checklists', label: 'Checklists', width: 'w-24' },
  { key: 'priority', label: 'Priority', width: 'w-24', sortKey: 'priority' },
  { key: 'startDate', label: 'Start Date', width: 'w-28', sortKey: 'startDate' },
  { key: 'startTime', label: 'Start Time', width: 'w-24' },
  { key: 'dueDate', label: 'Due Date', width: 'w-28', sortKey: 'dueDate' },
  { key: 'dueTime', label: 'Due Time', width: 'w-24' },
  { key: 'duration', label: 'Duration', width: 'w-24' },
  { key: 'tags', label: 'Tags', width: 'w-36' },
  { key: 'assigned', label: 'Assigned', width: 'w-32', sortKey: 'assigned' },
  { key: 'project', label: 'Project', width: 'w-32' },
  { key: 'column', label: 'Column', width: 'w-28' },
];

const DEFAULT_COLUMNS: Record<'tasks' | 'notes', TableColumnKey[]> = {
  tasks: ['subtasks', 'priority', 'startDate', 'startTime', 'dueDate', 'dueTime', 'duration', 'tags', 'assigned', 'project', 'column'],
  notes: ['subtasks', 'checklists', 'priority', 'startDate', 'dueDate', 'tags', 'assigned', 'project', 'column'],
};

const PRIORITY_RANK: Record<Priority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
  none: 0,
};

export interface TableColumnGroup {
  column: { id: string; title: string; color?: string; icon?: string };
  tasks: Task[];
  completed: Task[];
}

export interface TableProjectGroup {
  project: { id: number; name: string; color: string };
  tasks: Task[];
  columnGroups: TableColumnGroup[];
  uncategorized: Task[];
  uncategorizedCompleted: Task[];
}

export interface PlannerTableViewProps {
  mode: 'tasks' | 'notes';
  currentUserId?: number | null;
  allColumns: Array<{ id: string; title: string; color?: string }>;
  allTags: Label[];
  personalDroppableId: string;
  personalLabel: string;
  personalItems: Task[];
  personalCompleted: Task[];
  personalCollapsed: boolean;
  onTogglePersonalCollapse: () => void;
  projectGroups: TableProjectGroup[];
  collapsedProjects: number[];
  onToggleProjectCollapse: (projectId: number) => void;
  /** Hide a project section from the page (persisted by the parent). */
  onHideProject?: (projectId: number) => void;
  collapsedColumns: string[];
  onToggleColumnCollapse: (colId: string) => void;
  isTaskDragging: boolean;
  isDeleteMode: boolean;
  selectedDeleteIds: string[];
  onToggleDeleteSelect: (id: string) => void;
  renderTaskClone: any;
  renderCompletedSection: (sectionKey: string, items: Task[]) => React.ReactNode;
  onOpenItem: (id: string) => void;
  onToggleComplete: (item: Task) => void;
  onUpdateItem: (id: string, updates: Partial<Task>) => void;
  onToggleTag: (itemId: string, label: Label) => void;
  /** May resolve the created label so the table can attach it to the row being edited. */
  onCreateTag?: (name: string, color: LabelColor) => Promise<Label | void> | Label | void;
  onDeleteTag?: (tagId: string) => void;
  onRenameTag?: (tagId: string, newName: string) => void;
  onColorChangeTag?: (tagId: string, color: LabelColor) => void;
  isCompletedFn: (item: Task) => boolean;
  quickFilter?: TableQuickFilter;
  onQuickFilterChange?: (filter: TableQuickFilter) => void;
  hideQuickFilterBar?: boolean;
  hidePersonalSection?: boolean;
}

type InlineEditorState =
  | {
      kind: 'date';
      field: 'startDate' | 'dueDate';
      itemId: string;
      value: string;
      anchor: { top: number; left: number };
    }
  | {
      kind: 'time';
      field: 'startTime' | 'dueTime';
      itemId: string;
      value: string;
      anchor: { top: number; left: number };
    }
  | {
      kind: 'duration';
      itemId: string;
      value: number;
      anchor: { top: number; left: number };
    }
  | {
      kind: 'priority';
      itemId: string;
      value: Priority;
      anchor: { top: number; left: number };
    };

type InlineEditorInput = InlineEditorState extends infer U
  ? (U extends InlineEditorState ? Omit<U, 'anchor'> : never)
  : never;

function formatDateCell(date?: string): string {
  if (!date) return '—';
  try {
    return new Date(`${date}T12:00:00`).toLocaleDateString(dateLocale(), {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return date;
  }
}

function formatDurationCell(minutes?: number): string {
  if (!minutes || minutes <= 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

/**
 * Shared Table View for both Tasks and Notes pages: keeps Projects and Columns
 * cleanly separated as @hello-pangea/dnd drop zones (with Completed sections
 * preserved below each section), pins the Title column, shows dashes for missing
 * fields, supports inline quick editing, column picking, sorting, and filtering.
 */
export const PlannerTableView: React.FC<PlannerTableViewProps> = ({
  mode,
  currentUserId,
  allColumns,
  allTags,
  personalDroppableId,
  personalLabel,
  personalItems,
  personalCompleted,
  personalCollapsed,
  onTogglePersonalCollapse,
  projectGroups,
  collapsedProjects,
  onToggleProjectCollapse,
  onHideProject,
  collapsedColumns,
  onToggleColumnCollapse,
  isTaskDragging,
  isDeleteMode,
  selectedDeleteIds,
  onToggleDeleteSelect,
  renderTaskClone,
  renderCompletedSection,
  onOpenItem,
  onToggleComplete,
  onUpdateItem,
  onToggleTag,
  onCreateTag,
  onDeleteTag,
  onRenameTag,
  onColorChangeTag,
  isCompletedFn,
  quickFilter: controlledQuickFilter,
  onQuickFilterChange,
  hideQuickFilterBar = false,
  hidePersonalSection = false,
}) => {
  const storageColsKey = `planner_table_cols_v1_${mode}`;
  const [visibleColumns, setVisibleColumns] = useState<TableColumnKey[]>(() => {
    try {
      const raw = localStorage.getItem(storageColsKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { /* ignore */ }
    return DEFAULT_COLUMNS[mode];
  });
  useEffect(() => {
    try {
      localStorage.setItem(storageColsKey, JSON.stringify(visibleColumns));
    } catch { /* ignore */ }
  }, [storageColsKey, visibleColumns]);

  const [colPickerOpen, setColPickerOpen] = useState(false);
  const colPickerRef = useRef<HTMLDivElement | null>(null);
  // Sort choice is remembered per page (tasks / notes) across refreshes.
  const storageSortKey = `planner_table_sort_v1_${mode}`;
  const [sortKey, setSortKey] = useState<TableSortKey>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(storageSortKey) || 'null');
      if (raw && typeof raw.key === 'string') return raw.key as TableSortKey;
    } catch { /* ignore */ }
    return 'manual';
  });
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(storageSortKey) || 'null');
      if (raw?.dir === 'desc') return 'desc';
    } catch { /* ignore */ }
    return 'asc';
  });
  useEffect(() => {
    try { localStorage.setItem(storageSortKey, JSON.stringify({ key: sortKey, dir: sortDir })); } catch { /* ignore */ }
  }, [storageSortKey, sortKey, sortDir]);
  const [internalQuickFilter, setInternalQuickFilter] = useState<TableQuickFilter>('all');
  const quickFilter = controlledQuickFilter ?? internalQuickFilter;
  const setQuickFilter = onQuickFilterChange ?? setInternalQuickFilter;
  const [inlineEditor, setInlineEditor] = useState<InlineEditorState | null>(null);
  const [tagModalItemId, setTagModalItemId] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!colPickerOpen && !inlineEditor) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (colPickerOpen && colPickerRef.current && !colPickerRef.current.contains(t)) {
        setColPickerOpen(false);
      }
      // Picker panels (date/time/select) are portalled to <body>; a click
      // inside one must not close the popover, or the pick is never saved.
      const inPickerPanel = Boolean((t as Element)?.closest?.('[data-custom-picker-panel]'));
      if (inlineEditor && !inPickerPanel && popoverRef.current && !popoverRef.current.contains(t)) {
        setInlineEditor(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [colPickerOpen, inlineEditor]);

  const activeColDefs = useMemo(
    () => ALL_COLUMNS.filter(c => visibleColumns.includes(c.key)),
    [visibleColumns],
  );

  const toggleColumn = (key: TableColumnKey) => {
    setVisibleColumns(prev => {
      if (prev.includes(key)) {
        if (prev.length <= 1) return prev;
        return prev.filter(k => k !== key);
      }
      return ALL_COLUMNS.map(c => c.key).filter(k => prev.includes(k) || k === key);
    });
  };

  const applyFilterAndSort = (items: Task[]): Task[] => {
    const filtered = items.filter(item =>
      matchesPlannerQuickFilter(item, quickFilter, isCompletedFn(item)),
    );

    if (sortKey === 'manual') return filtered;
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'title':
          return mult * (a.title || '').localeCompare(b.title || '');
        case 'priority':
          return mult * (PRIORITY_RANK[a.priority || 'none'] - PRIORITY_RANK[b.priority || 'none']);
        case 'startDate': {
          const sa = mode === 'notes' ? '' : (a.startDate || '9999-99-99');
          const sb = mode === 'notes' ? '' : (b.startDate || '9999-99-99');
          return mult * sa.localeCompare(sb);
        }
        case 'dueDate': {
          const da = mode === 'notes' ? '' : (a.dueDate || '9999-99-99');
          const db = mode === 'notes' ? '' : (b.dueDate || '9999-99-99');
          return mult * da.localeCompare(db);
        }
        case 'assigned': {
          const aa = getTaskAssignees(a)[0]?.name || 'zzz';
          const ab = getTaskAssignees(b)[0]?.name || 'zzz';
          return mult * aa.localeCompare(ab);
        }
        default:
          return 0;
      }
    });
  };

  const handleSortHeaderClick = (key?: TableSortKey) => {
    if (!key) return;
    if (sortKey === key) {
      if (sortDir === 'asc') setSortDir('desc');
      else {
        setSortKey('manual');
        setSortDir('asc');
      }
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  // Rows call the parent's handlers through this ref so a cached row never
  // holds a stale callback; the parent passes new inline functions each render.
  const latest = useRef({ onOpenItem, onToggleComplete, onUpdateItem, onToggleDeleteSelect, isCompletedFn, allColumns });
  latest.current = { onOpenItem, onToggleComplete, onUpdateItem, onToggleDeleteSelect, isCompletedFn, allColumns };

  // Project names keyed by id, rebuilt only when a name/id actually changes —
  // not when a project is collapsed or hidden (projectGroups changes then).
  const projectNamesKey = projectGroups.map(pg => `${pg.project.id}:${pg.project.name}`).join('|');
  const projectNameById = useMemo(
    () => new Map(projectGroups.map(pg => [pg.project.id, pg.project.name] as const)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectNamesKey],
  );

  // Reuse each row's rendered JSX until something it reads changes, so
  // collapsing / hiding a project in Table view doesn't rebuild every row.
  const cachedRow = useRowRenderCache([
    mode, currentUserId, activeColDefs, sortKey, isDeleteMode, selectedDeleteIds, isTaskDragging,
    allColumns, projectNameById, personalLabel, dateLocale(),
  ]);

  const openCellEditor = (e: React.MouseEvent, next: InlineEditorInput) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const left = Math.min(rect.left, window.innerWidth - 240);
    const top = Math.min(rect.bottom + 6, window.innerHeight - 160);
    setInlineEditor({ ...next, anchor: { top, left } } as InlineEditorState);
  };

  const renderCell = (item: Task, colKey: TableColumnKey) => {
    const isNote = mode === 'notes';
    switch (colKey) {
      case 'subtasks': {
        if (isNote || !item.subtasks || item.subtasks.length === 0) {
          return <span className="text-muted-foreground/60">—</span>;
        }
        const done = item.subtasks.filter(s => s.completed).length;
        return (
          <span className="text-xs font-medium text-foreground tabular-nums">
            {done}/{item.subtasks.length}
          </span>
        );
      }

      case 'checklists': {
        const lists = (item.checklists || []).filter(l => !isNote || l.title.toLowerCase().trim() !== 'subtasks');
        const total = lists.reduce((s, l) => s + l.items.length, 0);
        if (total === 0) return <span className="text-muted-foreground/60">—</span>;
        const done = lists.reduce((s, l) => s + l.items.filter(i => i.completed).length, 0);
        return <span className="text-xs font-medium text-foreground tabular-nums">{done}/{total}</span>;
      }

      case 'priority': {
        const cfg = item.priority && item.priority !== 'none' ? PRIORITY_CONFIG[item.priority] : null;
        return (
          <button
            type="button"
            onClick={e => openCellEditor(e, { kind: 'priority', itemId: item.id, value: item.priority || 'none' })}
            className="inline-flex items-center rounded-md px-1.5 py-0.5 hover:bg-muted transition-colors text-left"
          >
            {cfg ? (
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full text-primary-foreground ${cfg.className}`}>
                {cfg.label}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground/60">—</span>
            )}
          </button>
        );
      }

      case 'startDate':
        if (isNote) return <span className="text-muted-foreground/60">—</span>;
        return (
          <button
            type="button"
            onClick={e => openCellEditor(e, { kind: 'date', field: 'startDate', itemId: item.id, value: item.startDate || '' })}
            className="text-xs px-1.5 py-0.5 rounded-md hover:bg-muted transition-colors text-foreground tabular-nums"
          >
            {formatDateCell(item.startDate)}
          </button>
        );

      case 'startTime':
        if (isNote) return <span className="text-muted-foreground/60">—</span>;
        return (
          <button
            type="button"
            onClick={e => openCellEditor(e, { kind: 'time', field: 'startTime', itemId: item.id, value: item.startTime || '' })}
            className="text-xs px-1.5 py-0.5 rounded-md hover:bg-muted transition-colors text-foreground tabular-nums"
          >
            {item.startTime || <span className="text-muted-foreground/60">—</span>}
          </button>
        );

      case 'dueDate':
        if (isNote) return <span className="text-muted-foreground/60">—</span>;
        return (
          <button
            type="button"
            onClick={e => openCellEditor(e, { kind: 'date', field: 'dueDate', itemId: item.id, value: item.dueDate || '' })}
            className={`text-xs px-1.5 py-0.5 rounded-md hover:bg-muted transition-colors tabular-nums ${
              item.dueDate && item.dueDate < new Date().toISOString().slice(0, 10) && !latest.current.isCompletedFn(item)
                ? 'text-destructive font-semibold'
                : 'text-foreground'
            }`}
          >
            {formatDateCell(item.dueDate)}
          </button>
        );

      case 'dueTime':
        if (isNote) return <span className="text-muted-foreground/60">—</span>;
        return (
          <button
            type="button"
            onClick={e => openCellEditor(e, { kind: 'time', field: 'dueTime', itemId: item.id, value: item.dueTime || '' })}
            className="text-xs px-1.5 py-0.5 rounded-md hover:bg-muted transition-colors text-foreground tabular-nums"
          >
            {item.dueTime || <span className="text-muted-foreground/60">—</span>}
          </button>
        );

      case 'duration':
        if (isNote) return <span className="text-muted-foreground/60">—</span>;
        return (
          <button
            type="button"
            onClick={e => openCellEditor(e, { kind: 'duration', itemId: item.id, value: item.duration || 0 })}
            className="text-xs px-1.5 py-0.5 rounded-md hover:bg-muted transition-colors text-foreground tabular-nums"
          >
            {formatDurationCell(item.duration)}
          </button>
        );

      case 'tags':
        return (
          <button
            type="button"
            onClick={e => {
              e.stopPropagation();
              setTagModalItemId(item.id);
            }}
            className="flex items-center gap-1 flex-wrap max-w-full rounded-md px-1 py-0.5 hover:bg-muted transition-colors text-left"
          >
            {item.labels.length === 0 ? (
              <span className="text-xs text-muted-foreground/60 inline-flex items-center gap-1">
                <span>—</span>
                <TagIcon className="w-3 h-3 opacity-0 group-hover:opacity-60" />
              </span>
            ) : (
              <>
                {item.labels.slice(0, 2).map(label => (
                  <span
                    key={label.id}
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full text-primary-foreground truncate max-w-[70px] ${LABEL_COLORS[label.color] || 'bg-primary'}`}
                  >
                    {label.name}
                  </span>
                ))}
                {item.labels.length > 2 && (
                  <span className="text-[10px] text-muted-foreground">+{item.labels.length - 2}</span>
                )}
              </>
            )}
          </button>
        );

      case 'project': {
        const name = item.projectId != null
          ? (projectNameById.get(item.projectId) || item.projectName)
          : personalLabel;
        return name
          ? <span className="text-xs text-foreground truncate">{name}</span>
          : <span className="text-muted-foreground/60">—</span>;
      }

      case 'column': {
        const title = allColumns.find(c => c.id === item.columnId)?.title || (item as any).columnName;
        return title
          ? <span className="text-xs text-foreground truncate">{title}</span>
          : <span className="text-muted-foreground/60">—</span>;
      }

      case 'assigned':
        return (
          <div onClick={e => e.stopPropagation()} className="flex items-center">
            <AssignedBadge
              task={item}
              currentUserId={currentUserId}
              projectId={item.projectId ?? null}
              onUpdateTask={updates => latest.current.onUpdateItem(item.id, updates)}
              showEmptyWithoutProject={true}
            />
          </div>
        );
    }
  };

  const renderSectionTable = (
    droppableId: string,
    rawItems: Task[],
    collapsed: boolean,
    emptyHint: string,
    hasCompleted = false,
  ) => {
    const items = applyFilterAndSort(rawItems);
    const colTitle = allColumns.find(c => droppableId === `col-${c.id}` && c.title)?.title;
    const minTableWidthPx = 260 + activeColDefs.length * 108;

    // Collapsed sections leave zero gap when idle; during a drag onBeforeCapture
    // has already flipped isTaskDragging=true so drop previews mount synchronously.
    if (collapsed && !isTaskDragging) return null;

    // If a column has completed items and zero uncompleted items when idle,
    // omit the empty active space so the Completed section moves straight up.
    if (!collapsed && items.length === 0 && hasCompleted && !isTaskDragging) return null;

    if ((collapsed || items.length === 0) && isTaskDragging) {
      return (
        <Droppable droppableId={droppableId} renderClone={renderTaskClone}>
          {(dropProvided, snapshot) => (
            <div
              ref={dropProvided.innerRef}
              {...dropProvided.droppableProps}
              className={`min-h-[48px] rounded-xl border-2 border-dashed px-3 py-2.5 text-center text-[11px] font-semibold transition-colors ${
                snapshot.isDraggingOver
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-primary/30 bg-primary/5 text-primary/75'
              }`}
            >
              Drop here to keep uncompleted
              {dropProvided.placeholder}
            </div>
          )}
        </Droppable>
      );
    }

    return (
      <div className="rounded-xl border border-border bg-card overflow-x-auto">
        <div role="table" style={{ minWidth: minTableWidthPx }}>
          {/* Sticky Header Row with Pinned Title Column */}
          <div
            role="row"
            className="flex items-center border-b border-border bg-muted/40 text-[10px] font-bold uppercase tracking-wider text-muted-foreground select-none"
          >
            <button
              type="button"
              onClick={() => handleSortHeaderClick('title')}
              className="sticky left-0 z-10 bg-muted/95 backdrop-blur-sm w-[260px] flex-shrink-0 px-3 py-2 text-left flex items-center gap-1.5 border-r border-border hover:text-foreground"
            >
              <span>Title</span>
              {sortKey === 'title' ? (
                sortDir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />
              ) : (
                <ArrowUpDown className="w-3 h-3 opacity-40" />
              )}
            </button>
            {activeColDefs.map(col => (
              <div
                key={col.key}
                role="columnheader"
                onClick={() => handleSortHeaderClick(col.sortKey)}
                className={`${col.width} flex-1 min-w-[96px] px-2.5 py-2 flex items-center gap-1 ${
                  col.sortKey ? 'cursor-pointer hover:text-foreground' : ''
                }`}
              >
                <span className="truncate">{col.label}</span>
                {col.sortKey && (
                  sortKey === col.sortKey ? (
                    sortDir === 'asc' ? <ArrowUp className="w-3 h-3 shrink-0" /> : <ArrowDown className="w-3 h-3 shrink-0" />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 opacity-35 shrink-0" />
                  )
                )}
              </div>
            ))}
          </div>

          <Droppable droppableId={droppableId} renderClone={renderTaskClone}>
            {(dropProvided, snapshot) => (
              <div
                ref={dropProvided.innerRef}
                {...dropProvided.droppableProps}
                className={`divide-y divide-border/60 ${items.length > 0 ? 'min-h-[48px]' : 'min-h-[36px]'} transition-colors ${
                  snapshot.isDraggingOver ? 'bg-primary/5 ring-1 ring-inset ring-primary/30' : ''
                }`}
              >
                {!collapsed && items.map((item, index) => {
                  const selected = selectedDeleteIds.includes(item.id);
                  const completed = latest.current.isCompletedFn(item);
                  const renderRowInner = (dragHandleProps?: DraggableProvidedDragHandleProps | null, isDragging?: boolean) => (
                    <div
                      role="row"
                      draggable={!isDeleteMode}
                      onDragStart={(e) => {
                        startPlannerItemDrag(e, {
                          type: mode === 'notes' ? 'note' : 'task',
                          id: item.id,
                          title: item.title,
                          column: latest.current.allColumns.find(c => c.id === item.columnId)?.title ?? colTitle,
                          projectId: item.projectId ?? null,
                          projectName: item.projectName,
                        });
                      }}
                      onDragEnd={endPlannerItemDrag}
                      onClick={() => {
                        if (isDeleteMode) latest.current.onToggleDeleteSelect(item.id);
                        else latest.current.onOpenItem(item.id);
                      }}
                      className={`group flex items-center text-sm cursor-pointer transition-colors ${
                        selected
                          ? 'bg-destructive/5'
                          : isDragging
                            ? 'bg-card shadow-lg ring-1 ring-primary/40'
                            : 'hover:bg-muted/30'
                      }`}
                    >
                      {/* Pinned Title Cell */}
                      <div className="sticky left-0 z-10 bg-card group-hover:bg-muted/30 w-[260px] flex-shrink-0 px-2.5 py-2 flex items-center gap-2 border-r border-border">
                        {dragHandleProps && sortKey === 'manual' && (
                          <div
                            {...dragHandleProps}
                            onClick={e => e.stopPropagation()}
                            className="cursor-grab active:cursor-grabbing p-0.5 text-muted-foreground/40 hover:text-muted-foreground shrink-0"
                            title="Drag row to reorder or move between columns"
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </div>
                        )}
                        {isDeleteMode ? (
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => latest.current.onToggleDeleteSelect(item.id)}
                            onClick={e => e.stopPropagation()}
                            className="w-4 h-4 rounded border-border accent-destructive shrink-0"
                          />
                        ) : (
                          <div onClick={e => { e.stopPropagation(); latest.current.onToggleComplete(item); }} className="shrink-0">
                            <CircleToggle
                              completed={completed}
                              onClick={e => { e.stopPropagation(); latest.current.onToggleComplete(item); }}
                              size="sm"
                            />
                          </div>
                        )}
                        {(item as any).pinned && <Pin className="w-3 h-3 text-amber-500 shrink-0" />}
                        <span className={`truncate text-xs font-medium flex-1 ${completed ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                          {item.title || (mode === 'notes' ? 'Untitled note' : 'Untitled task')}
                        </span>
                      </div>

                      {activeColDefs.map(col => (
                        <div key={col.key} role="cell" className={`${col.width} flex-1 min-w-[96px] px-2.5 py-2 truncate`}>
                          {renderCell(item, col.key)}
                        </div>
                      ))}
                    </div>
                  );

                  return (
                    <Draggable key={item.id} draggableId={item.id} index={index} isDragDisabled={sortKey !== 'manual'}>
                      {(dragProvided, dragSnapshot) => (
                        <div ref={dragProvided.innerRef} {...dragProvided.draggableProps}>
                          {cachedRow(item, dragProvided.dragHandleProps, dragSnapshot.isDragging, () => renderRowInner(dragProvided.dragHandleProps, dragSnapshot.isDragging))}
                        </div>
                      )}
                    </Draggable>
                  );
                })}
                {!collapsed && items.length === 0 && (
                  <div className="px-4 py-3 text-[11px] text-muted-foreground/60 italic">
                    {isTaskDragging ? 'Drop item here' : emptyHint}
                  </div>
                )}
                {dropProvided.placeholder}
              </div>
            )}
          </Droppable>
        </div>
      </div>
    );
  };

  const allFlatItems = useMemo(() => {
    const list: Task[] = [...personalItems, ...personalCompleted];
    projectGroups.forEach(pg => {
      list.push(...pg.tasks, ...pg.uncategorized, ...pg.uncategorizedCompleted);
      pg.columnGroups.forEach(cg => list.push(...cg.tasks, ...cg.completed));
    });
    return list;
  }, [personalItems, personalCompleted, projectGroups]);

  const tagModalItem = tagModalItemId ? allFlatItems.find(x => x.id === tagModalItemId) ?? null : null;

  return (
    <div className="w-full space-y-3 pb-24">
      {/* Table Controls Toolbar: Quick Filter (when not hoisted) + Column Picker / Sort Reset */}
      <div className={`flex flex-wrap items-center gap-2 ${hideQuickFilterBar ? 'justify-end' : 'justify-between rounded-xl border border-border bg-card/70 px-3 py-2'}`}>
        {!hideQuickFilterBar && (
          <PlannerQuickFilterBar value={quickFilter} onChange={setQuickFilter} />
        )}

        <div className="flex items-center gap-2">
          {sortKey !== 'manual' && (
            <button
              type="button"
              onClick={() => { setSortKey('manual'); setSortDir('asc'); }}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <span>Sorted: {sortKey} ({sortDir})</span>
              <X className="w-3 h-3" />
            </button>
          )}
          <div className="relative" ref={colPickerRef}>
            <button
              type="button"
              onClick={() => setColPickerOpen(prev => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>Fields ({visibleColumns.length})</span>
            </button>
            {colPickerOpen && (
              <div className="absolute right-0 mt-1.5 z-40 w-48 rounded-xl border border-border bg-popover p-2 shadow-xl space-y-1">
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  Show / Hide Fields
                </p>
                {ALL_COLUMNS.map(col => (
                  <label
                    key={col.key}
                    className="flex items-center gap-2 px-2 py-1 rounded-lg text-xs text-foreground hover:bg-muted cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={visibleColumns.includes(col.key)}
                      onChange={() => toggleColumn(col.key)}
                      className="rounded border-border accent-primary"
                    />
                    <span>{col.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Personal Section (My Tasks / My Notes) */}
      {!hidePersonalSection && (
        <div className={personalCollapsed && !isTaskDragging ? 'space-y-0' : 'space-y-2'}>
          <button
            type="button"
            onClick={onTogglePersonalCollapse}
            className="flex items-center gap-2 w-full px-2 py-1.5 text-left hover:bg-muted/30 rounded-lg transition-all"
          >
            {personalCollapsed ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />}
            <span className="text-xs font-bold tracking-wider text-muted-foreground">{personalLabel}</span>
            <span className="text-[10px] text-muted-foreground/50">({personalItems.length})</span>
          </button>
          {renderSectionTable(
            personalDroppableId,
            personalItems,
            personalCollapsed,
            `No active items in ${personalLabel}`,
            personalCompleted.length > 0,
          )}
          {(!personalCollapsed || isTaskDragging) && renderCompletedSection(personalDroppableId, personalCompleted)}
        </div>
      )}

      {/* Project & Column Separated Sections */}
      {projectGroups.map(({ project, tasks, columnGroups, uncategorized, uncategorizedCompleted }) => {
        const isProjectCollapsed = collapsedProjects.includes(project.id);
        return (
          <div key={project.id} className={`${isProjectCollapsed && !isTaskDragging ? 'space-y-0' : 'space-y-2'} ${hidePersonalSection ? '' : 'pt-2 border-t border-border/50'}`}>
            {!hidePersonalSection && (
              <div className="group/project flex items-center gap-1 w-full">
                <button
                  type="button"
                  onClick={() => onToggleProjectCollapse(project.id)}
                  className="flex items-center gap-2 flex-1 min-w-0 px-2 py-1.5 text-left hover:bg-muted/30 rounded-lg transition-all"
                >
                  {isProjectCollapsed
                    ? <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: project.color }} />
                    : <ChevronUp className="w-3.5 h-3.5 shrink-0" style={{ color: project.color }} />}
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: project.color }} />
                  <span className="text-xs font-bold tracking-wider text-foreground truncate min-w-0">{project.name}</span>
                  <span className="text-[10px] text-muted-foreground/50 shrink-0">({tasks.length})</span>
                </button>
                {onHideProject && (
                  <button
                    type="button"
                    onClick={() => onHideProject(project.id)}
                    title="Hide project from this page"
                    aria-label={`Hide ${project.name}`}
                    className="shrink-0 p-1.5 rounded-lg text-muted-foreground/40 hover:text-foreground hover:bg-muted/50 group-hover/project:text-muted-foreground focus-visible:text-foreground transition-colors"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {isProjectCollapsed && !hidePersonalSection ? (
              isTaskDragging ? (
                <div className="pl-3 space-y-1.5">
                  {renderSectionTable(`uncat-${project.id}`, [], true, `Drop here to move into ${project.name}`)}
                  {renderCompletedSection(`uncat-${project.id}`, uncategorizedCompleted)}
                </div>
              ) : null
            ) : (
              <div className={`${hidePersonalSection ? '' : 'pl-3'} space-y-2.5`}>
                {columnGroups.map(({ column, tasks: colItems, completed: colCompleted }) => {
                  const isColCollapsed = collapsedColumns.includes(column.id);
                  return (
                    <div key={column.id} className={isColCollapsed && !isTaskDragging ? 'space-y-0' : 'space-y-1.5'}>
                      <button
                        type="button"
                        onClick={() => onToggleColumnCollapse(column.id)}
                        className="flex items-center gap-1.5 px-1.5 py-1 rounded-lg hover:bg-muted/30 transition-all text-left"
                      >
                        {isColCollapsed
                          ? <ChevronDown className="w-3 h-3 text-muted-foreground/60" />
                          : <ChevronUp className="w-3 h-3 text-muted-foreground/60" />}
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: column.color || project.color }} />
                        <span className="text-[11px] font-semibold tracking-widest text-muted-foreground">{column.title}</span>
                        <span className="text-[10px] text-muted-foreground/50">({colItems.length})</span>
                      </button>
                      {renderSectionTable(
                        `col-${column.id}`,
                        colItems,
                        isColCollapsed,
                        `Empty column — drag items here`,
                        colCompleted.length > 0,
                      )}
                      {(!isColCollapsed || isTaskDragging) && renderCompletedSection(`col-${column.id}`, colCompleted)}
                    </div>
                  );
                })}

                {(uncategorized.length > 0 || uncategorizedCompleted.length > 0) && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold tracking-widest text-muted-foreground px-1">Uncategorized</span>
                    {renderSectionTable(
                      `uncat-${project.id}`,
                      uncategorized,
                      false,
                      'Drop items here',
                      uncategorizedCompleted.length > 0,
                    )}
                    {(uncategorizedCompleted.length > 0 || isTaskDragging) && renderCompletedSection(`uncat-${project.id}`, uncategorizedCompleted)}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* Inline Quick Edit Popover */}
      {inlineEditor && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          onClick={e => e.stopPropagation()}
          style={{ position: 'fixed', top: inlineEditor.anchor.top, left: inlineEditor.anchor.left }}
          className="z-[95] w-72 rounded-2xl border border-border bg-popover p-3.5 shadow-2xl space-y-2.5 animate-in fade-in-0 zoom-in-95 duration-150"
        >
          {(inlineEditor.kind === 'date' || inlineEditor.kind === 'time') && (() => {
            const editedItem = allFlatItems.find(i => i.id === inlineEditor.itemId);
            const isStart = inlineEditor.field === 'startDate' || inlineEditor.field === 'startTime';
            const dKey = isStart ? 'startDate' : 'dueDate';
            const tKey = isStart ? 'startTime' : 'dueTime';
            return (
              <QuickEditDateTime
                layout="popover"
                label={isStart ? 'Start Date & Time' : 'Due Date & Time'}
                dateValue={editedItem?.[dKey] || (inlineEditor.kind === 'date' ? inlineEditor.value : '')}
                timeValue={editedItem?.[tKey] || (inlineEditor.kind === 'time' ? inlineEditor.value : '')}
                onDateChange={val => onUpdateItem(inlineEditor.itemId, { [dKey]: val })}
                onTimeChange={val => onUpdateItem(inlineEditor.itemId, { [tKey]: val })}
                onClear={() => {
                  onUpdateItem(inlineEditor.itemId, { [dKey]: undefined, [tKey]: undefined });
                  setInlineEditor(null);
                }}
                onDone={() => setInlineEditor(null)}
              />
            );
          })()}

          {inlineEditor.kind === 'duration' && (
            <QuickEditDuration
              layout="popover"
              value={Number(inlineEditor.value) || 0}
              onChange={m => setInlineEditor({ kind: 'duration', itemId: inlineEditor.itemId, anchor: inlineEditor.anchor, value: m })}
              onApply={(overrideMin) => {
                const finalMin = overrideMin !== undefined ? overrideMin : (Number(inlineEditor.value) || 0);
                onUpdateItem(inlineEditor.itemId, { duration: Math.max(0, finalMin) });
                setInlineEditor(null);
              }}
              onCancel={() => setInlineEditor(null)}
            />
          )}

          {inlineEditor.kind === 'priority' && (
            <QuickEditPriority
              value={(inlineEditor.value || 'none') as Priority}
              onSelect={(p) => {
                onUpdateItem(inlineEditor.itemId, { priority: p });
                setInlineEditor(null);
              }}
            />
          )}
        </div>,
        document.body,
      )}

      {/* Tags Quick-Edit Modal */}
      {tagModalItem && (
        <TagsModal
          open={true}
          onClose={() => setTagModalItemId(null)}
          title="Tags"
          tags={allTags}
          selectedIds={tagModalItem.labels.map(l => l.id)}
          onToggle={(tagId) => {
            const label = allTags.find(l => l.id === tagId) || tagModalItem.labels.find(l => l.id === tagId);
            if (label) onToggleTag(tagModalItem.id, label);
          }}
          onCreate={onCreateTag ? async (name, color) => {
            const itemId = tagModalItem.id;
            const created = await onCreateTag(name, color);
            // A tag created from a row's tag editor is added to that row too.
            if (created && typeof created === 'object' && 'id' in created) {
              const latest = allFlatItems.find(x => x.id === itemId);
              if (latest && !latest.labels.some(l => l.id === created.id)) onToggleTag(itemId, created);
            }
          } : undefined}
          onDelete={onDeleteTag}
          onRename={onRenameTag}
          onColorChange={onColorChangeTag}
        />
      )}
    </div>
  );
};

export default PlannerTableView;

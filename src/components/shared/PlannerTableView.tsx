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
} from 'lucide-react';
import { Draggable, Droppable, type DraggableProvidedDragHandleProps } from '@hello-pangea/dnd';
import { LABEL_COLORS, Label, LabelColor, Priority, PRIORITY_CONFIG, Task } from '@/types/board';
import { CircleToggle } from '@/components/ToggleComponents';
import { AssignedBadge, getTaskAssignees } from '@/components/shared/AssignedBadge';
import TagsModal from '@/components/shared/TagsModal';
import { startPlannerItemDrag, endPlannerItemDrag } from '@/lib/plannerDrag';
import { dateLocale } from '@/i18n/format';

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
  | 'assigned';

export type TableSortKey = 'manual' | 'title' | 'priority' | 'startDate' | 'dueDate' | 'assigned';
export type TableQuickFilter = 'all' | 'assigned' | 'unassigned' | 'due' | 'overdue';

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
];

const DEFAULT_COLUMNS: Record<'tasks' | 'notes', TableColumnKey[]> = {
  tasks: ['subtasks', 'priority', 'startDate', 'startTime', 'dueDate', 'dueTime', 'duration', 'tags', 'assigned'],
  notes: ['subtasks', 'checklists', 'priority', 'startDate', 'dueDate', 'tags', 'assigned'],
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
  onCreateTag?: (name: string, color: LabelColor) => Promise<void> | void;
  onDeleteTag?: (tagId: string) => void;
  onRenameTag?: (tagId: string, newName: string) => void;
  onColorChangeTag?: (tagId: string, color: LabelColor) => void;
  isCompletedFn: (item: Task) => boolean;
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
  const [sortKey, setSortKey] = useState<TableSortKey>('manual');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [quickFilter, setQuickFilter] = useState<TableQuickFilter>('all');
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
      if (inlineEditor && popoverRef.current && !popoverRef.current.contains(t)) {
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
    const todayIso = new Date().toISOString().slice(0, 10);
    const filtered = items.filter(item => {
      if (quickFilter === 'assigned') return getTaskAssignees(item).length > 0;
      if (quickFilter === 'unassigned') return getTaskAssignees(item).length === 0;
      if (quickFilter === 'due') return mode === 'tasks' && Boolean(item.dueDate);
      if (quickFilter === 'overdue') return mode === 'tasks' && Boolean(item.dueDate && item.dueDate < todayIso && !isCompletedFn(item));
      return true;
    });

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
              item.dueDate && item.dueDate < new Date().toISOString().slice(0, 10) && !isCompletedFn(item)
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

      case 'assigned':
        return (
          <div onClick={e => e.stopPropagation()} className="flex items-center">
            <AssignedBadge
              task={item}
              currentUserId={currentUserId}
              projectId={item.projectId ?? null}
              onUpdateTask={updates => onUpdateItem(item.id, updates)}
              showEmptyWithoutProject={true}
            />
          </div>
        );
    }
  };

  const renderSectionTable = (droppableId: string, rawItems: Task[], collapsed: boolean, emptyHint: string) => {
    const items = applyFilterAndSort(rawItems);
    const colTitle = allColumns.find(c => droppableId === `col-${c.id}` && c.title)?.title;
    const minTableWidthPx = 260 + activeColDefs.length * 108;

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

          {/* Active Droppable Body — always >= 48px high even when empty or completed-only */}
          <Droppable droppableId={droppableId} renderClone={renderTaskClone}>
            {(dropProvided, snapshot) => (
              <div
                ref={dropProvided.innerRef}
                {...dropProvided.droppableProps}
                className={`divide-y divide-border/60 min-h-[48px] transition-colors ${
                  snapshot.isDraggingOver ? 'bg-primary/5 ring-1 ring-inset ring-primary/30' : ''
                }`}
              >
                {!collapsed && items.map((item, index) => {
                  const selected = selectedDeleteIds.includes(item.id);
                  const completed = isCompletedFn(item);
                  const renderRowInner = (dragHandleProps?: DraggableProvidedDragHandleProps | null, isDragging?: boolean) => (
                    <div
                      role="row"
                      draggable={!isDeleteMode}
                      onDragStart={(e) => {
                        startPlannerItemDrag(e, {
                          type: mode === 'notes' ? 'note' : 'task',
                          id: item.id,
                          title: item.title,
                          column: colTitle,
                          projectId: item.projectId ?? null,
                          projectName: item.projectName,
                        });
                      }}
                      onDragEnd={endPlannerItemDrag}
                      onClick={() => {
                        if (isDeleteMode) onToggleDeleteSelect(item.id);
                        else onOpenItem(item.id);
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
                            onChange={() => onToggleDeleteSelect(item.id)}
                            onClick={e => e.stopPropagation()}
                            className="w-4 h-4 rounded border-border accent-destructive shrink-0"
                          />
                        ) : (
                          <div onClick={e => { e.stopPropagation(); onToggleComplete(item); }} className="shrink-0">
                            <CircleToggle
                              completed={completed}
                              onClick={e => { e.stopPropagation(); onToggleComplete(item); }}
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
                          {renderRowInner(dragProvided.dragHandleProps, dragSnapshot.isDragging)}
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
    <div className="w-full space-y-4 pb-24">
      {/* Table Controls Toolbar: Column Picker, Sorting, Quick Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/70 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', 'All'],
              ['assigned', 'Assigned'],
              ['unassigned', 'Unassigned'],
              ...(mode === 'tasks' ? [['due', 'Has Due Date'], ['overdue', 'Overdue']] : []),
            ] as Array<[TableQuickFilter, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setQuickFilter(id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                quickFilter === id
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/50 text-muted-foreground hover:text-foreground hover:bg-muted'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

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
              <span>Columns ({visibleColumns.length})</span>
            </button>
            {colPickerOpen && (
              <div className="absolute right-0 mt-1.5 z-40 w-48 rounded-xl border border-border bg-popover p-2 shadow-xl space-y-1">
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                  Show / Hide Columns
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
      <div className="space-y-2">
        <button
          type="button"
          onClick={onTogglePersonalCollapse}
          className="flex items-center gap-2 w-full px-2 py-1.5 text-left hover:bg-muted/30 rounded-lg transition-all"
        >
          {personalCollapsed ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" />}
          <span className="text-xs font-bold tracking-wider text-muted-foreground">{personalLabel}</span>
          <span className="text-[10px] text-muted-foreground/50">({personalItems.length})</span>
        </button>
        {renderSectionTable(personalDroppableId, personalItems, personalCollapsed, `No active items in ${personalLabel}`)}
        {!personalCollapsed && renderCompletedSection(personalDroppableId, personalCompleted)}
      </div>

      {/* Project & Column Separated Sections */}
      {projectGroups.map(({ project, tasks, columnGroups, uncategorized, uncategorizedCompleted }) => {
        const isProjectCollapsed = collapsedProjects.includes(project.id);
        return (
          <div key={project.id} className="space-y-2 pt-2 border-t border-border/50">
            <button
              type="button"
              onClick={() => onToggleProjectCollapse(project.id)}
              className="flex items-center gap-2 w-full px-2 py-1.5 text-left hover:bg-muted/30 rounded-lg transition-all"
            >
              {isProjectCollapsed
                ? <ChevronDown className="w-3.5 h-3.5" style={{ color: project.color }} />
                : <ChevronUp className="w-3.5 h-3.5" style={{ color: project.color }} />}
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: project.color }} />
              <span className="text-xs font-bold tracking-wider text-foreground">{project.name}</span>
              <span className="text-[10px] text-muted-foreground/50">({tasks.length})</span>
            </button>

            {isProjectCollapsed ? (
              isTaskDragging ? (
                <div className="pl-3">
                  {renderSectionTable(`uncat-${project.id}`, [], true, `Drop here to move into ${project.name}`)}
                </div>
              ) : null
            ) : (
              <div className="pl-3 space-y-3">
                {columnGroups.map(({ column, tasks: colItems, completed: colCompleted }) => {
                  const isColCollapsed = collapsedColumns.includes(column.id);
                  return (
                    <div key={column.id} className="space-y-1.5">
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
                      {renderSectionTable(`col-${column.id}`, colItems, isColCollapsed, `Empty column — drag items here`)}
                      {!isColCollapsed && renderCompletedSection(`col-${column.id}`, colCompleted)}
                    </div>
                  );
                })}

                {(uncategorized.length > 0 || uncategorizedCompleted.length > 0) && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-semibold tracking-widest text-muted-foreground px-1">Uncategorized</span>
                    {renderSectionTable(`uncat-${project.id}`, uncategorized, false, 'Drop items here')}
                    {uncategorizedCompleted.length > 0 && renderCompletedSection(`uncat-${project.id}`, uncategorizedCompleted)}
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
          className="z-[95] w-56 rounded-xl border border-border bg-popover p-3 shadow-2xl space-y-2"
        >
          {inlineEditor.kind === 'date' && (
            <>
              <label className="text-[10px] font-bold uppercase text-muted-foreground block">
                {inlineEditor.field === 'startDate' ? 'Start Date' : 'Due Date'}
              </label>
              <input
                type="date"
                autoFocus
                value={inlineEditor.value}
                onChange={e => {
                  const val = e.target.value;
                  onUpdateItem(inlineEditor.itemId, { [inlineEditor.field]: val || undefined });
                  setInlineEditor(null);
                }}
                className="w-full rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs"
              />
              {inlineEditor.value && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateItem(inlineEditor.itemId, { [inlineEditor.field]: undefined });
                    setInlineEditor(null);
                  }}
                  className="text-[11px] font-semibold text-destructive hover:underline"
                >
                  Clear date
                </button>
              )}
            </>
          )}

          {inlineEditor.kind === 'time' && (
            <>
              <label className="text-[10px] font-bold uppercase text-muted-foreground block">
                {inlineEditor.field === 'startTime' ? 'Start Time' : 'Due Time'}
              </label>
              <input
                type="time"
                autoFocus
                value={inlineEditor.value}
                onChange={e => {
                  const val = e.target.value;
                  onUpdateItem(inlineEditor.itemId, { [inlineEditor.field]: val || undefined });
                  setInlineEditor({ ...inlineEditor, value: val });
                }}
                className="w-full rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs"
              />
              <div className="flex justify-between pt-1">
                {inlineEditor.value ? (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateItem(inlineEditor.itemId, { [inlineEditor.field]: undefined });
                      setInlineEditor(null);
                    }}
                    className="text-[11px] font-semibold text-destructive hover:underline"
                  >
                    Clear
                  </button>
                ) : <span />}
                <button
                  type="button"
                  onClick={() => setInlineEditor(null)}
                  className="text-[11px] font-semibold text-primary hover:underline"
                >
                  Done
                </button>
              </div>
            </>
          )}

          {inlineEditor.kind === 'duration' && (
            <>
              <label className="text-[10px] font-bold uppercase text-muted-foreground block">Duration (mins)</label>
              <div className="flex flex-wrap gap-1">
                {[15, 30, 45, 60, 90, 120].map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      onUpdateItem(inlineEditor.itemId, { duration: m });
                      setInlineEditor(null);
                    }}
                    className="px-2 py-1 rounded-md border border-border bg-muted/40 text-[11px] hover:bg-muted"
                  >
                    {m}m
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  onUpdateItem(inlineEditor.itemId, { duration: 0 });
                  setInlineEditor(null);
                }}
                className="text-[11px] font-semibold text-destructive hover:underline"
              >
                Clear duration
              </button>
            </>
          )}

          {inlineEditor.kind === 'priority' && (
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-1">Priority</label>
              {(['urgent', 'high', 'medium', 'low', 'none'] as Priority[]).map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    onUpdateItem(inlineEditor.itemId, { priority: p });
                    setInlineEditor(null);
                  }}
                  className={`w-full text-left px-2.5 py-1 rounded-lg text-xs capitalize transition-colors ${
                    inlineEditor.value === p ? 'bg-primary/15 text-primary font-bold' : 'hover:bg-muted text-foreground'
                  }`}
                >
                  {p === 'none' ? 'None' : PRIORITY_CONFIG[p].label}
                </button>
              ))}
            </div>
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
          onCreate={onCreateTag}
          onDelete={onDeleteTag}
          onRename={onRenameTag}
          onColorChange={onColorChangeTag}
        />
      )}
    </div>
  );
};

export default PlannerTableView;

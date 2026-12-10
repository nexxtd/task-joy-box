import { dateLocale } from '@/i18n/format';
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Draggable, Droppable } from '@hello-pangea/dnd';
import { Column as ColumnType, Task, LABEL_COLORS, Label, LabelColor } from '@/types/board';
import { useBoardContext } from '@/context/BoardContext';
import { useNotesContext } from '@/context/NotesContext';
import { Plus, Trash2, Sparkles, Lock, X, ChevronDown, ChevronUp, Calendar, Brain, Clock3, GripVertical, Tag, CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useNavigate } from 'react-router-dom';
import { AssignedBadge } from '@/components/shared/AssignedBadge';
import { startPlannerItemDrag, endPlannerItemDrag } from '@/lib/plannerDrag';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CircleToggle } from '@/components/ToggleComponents';

import { useDeepFocus } from '@/hooks/useDeepFocus';
import { useAnchoredPopup } from '@/hooks/useAnchoredPopup';
import { TaskDropdownExpanded, PriorityBadge } from '@/pages/Tasks';
import { createTag, deleteTag, updateTag, fetchTags, type SharedTag } from '@/services/tagService';
import TagsModal from '@/components/shared/TagsModal';
import { NoteDropdownExpanded } from '@/components/notes/NoteDropdownExpanded';
import { CompletedTaskRow } from '@/components/shared/CompletedTasks';
import CenteredDragClone from '@/components/CenteredDragClone';
import AutoGrowTextarea from '@/components/shared/AutoGrowTextarea';
import { CustomDatePicker, CustomSelect, CustomTimePicker } from '@/components/shared/CustomPickers';
import { CustomColorPicker } from '@/components/shared/CustomColorPicker';
import { confirmDialog } from '@/components/shared/confirmDialog';
import { QuickEditDateTime, QuickEditDuration } from '@/components/shared/QuickEditControls';

const formatDuration = (minutes: number) => {
  if (!minutes || minutes <= 0) return null;
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
};

const formatDate = (value?: string) => {
  if (!value) return 'No due date';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
};

const SHARED_TAG_PREFIX = 'shared-tag-';
const SHARED_COLOR_MAP: Record<string, LabelColor> = {
  red: 'red', orange: 'orange', yellow: 'yellow', green: 'green', blue: 'blue', purple: 'purple', pink: 'pink',
};
const SHARED_COLOR_HEX_MAP: Array<{ hex: string; color: LabelColor }> = [
  { hex: '#ef4444', color: 'red' },
  { hex: '#f97316', color: 'orange' },
  { hex: '#eab308', color: 'yellow' },
  { hex: '#22c55e', color: 'green' },
  { hex: '#3b82f6', color: 'blue' },
  { hex: '#8b5cf6', color: 'purple' },
  { hex: '#ec4899', color: 'pink' },
];
const sharedTagLabelId = (id: number) => `${SHARED_TAG_PREFIX}${id}`;
const sharedTagToLabel = (tag: SharedTag): Label => ({
  id: sharedTagLabelId(tag.id),
  name: tag.name,
  color: SHARED_COLOR_MAP[tag.color.toLowerCase()]
    || SHARED_COLOR_HEX_MAP.find(item => item.hex.toLowerCase() === tag.color.toLowerCase())?.color
    || 'blue',
});

const getDueTimeWarning = (t: Task): 'overdue' | 'imminent' | 'soon' | 'normal' => {
  if (!t.dueDate) return 'normal';
  const now = new Date();
  const dueDate = new Date(t.dueDate);
  if (t.completed) return 'normal';
  const diffMs = dueDate.getTime() - now.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);
  if (diffMs < 0) return 'overdue';
  if (diffDays <= 0.5) return 'imminent';
  if (diffDays <= 2) return 'soon';
  return 'normal';
};

interface BoardColumnProps {
  column: ColumnType;
  tasks: Task[];
  notes?: Task[];
  index: number;
  onTaskClick: (task: Task) => void;
  onNoteClick?: (note: Task) => void;
  canCreateTasks?: boolean;
  onAddClick?: () => void;
  canEdit?: boolean;
  boardZoom?: number;
  isDragging?: boolean;
  isTaskDragging?: boolean;
}

const BoardColumn: React.FC<BoardColumnProps> = ({ column, tasks, notes = [], index, onTaskClick, onNoteClick, canCreateTasks = true, onAddClick, canEdit = true, boardZoom = 1, isDragging = false, isTaskDragging = false }) => {
  const { board, addTask, updateColumn, deleteColumn, updateTask, moveTask, deleteTask, toggleChecklistItem, addChecklistItem, deleteChecklistItem } = useBoardContext();
  const notesCtx = useNotesContext();
  const [isAdding, setIsAdding] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<'urgent' | 'high' | 'medium' | 'low' | 'none'>('none');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [subject, setSubject] = useState('');
  const [color, setColor] = useState('');
  const [icon, setIcon] = useState('');
  const [subtasks, setSubtasks] = useState<string[]>([]);
  const [newSubtask, setNewSubtask] = useState('');
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [duration, setDuration] = useState<number>(60);
  const [showRowUpgradePrompt, setShowRowUpgradePrompt] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();
  const isPremium = user?.subscriptionTier === 'pro' || user?.subscriptionTier === 'premium';
  const isPro = user?.subscriptionTier === 'pro';
  const isFree = !user?.subscriptionTier || user.subscriptionTier === 'free';
  const [columnEditOpen, setColumnEditOpen] = useState(false);
  const [columnEditName, setColumnEditName] = useState(column.title);
  const [columnEditColor, setColumnEditColor] = useState(column.color);
  const [columnEditIcon, setColumnEditIcon] = useState(column.icon || '');
  const [columnIcon, setColumnIcon] = useState(column.icon || '');
  // Column delete flow: when the column still holds tasks/notes the user picks
  // a destination column, everything is moved there, then the column is removed.
  const [columnDeleteOpen, setColumnDeleteOpen] = useState(false);
  const [columnDeleteTarget, setColumnDeleteTarget] = useState('');
  const siblingColumns = useMemo(
    () => board.columns
      .filter(c => c.id !== column.id && (c.projectId ?? null) === (column.projectId ?? null))
      .sort((a, b) => a.order - b.order),
    [board.columns, column.id, column.projectId],
  );
  const canDeleteColumn = canEdit && siblingColumns.length > 0;
  const columnTaskItems = board.tasks.filter(t => t.columnId === column.id);
  const columnNoteItems = notesCtx.board.tasks.filter(n => (n as any).columnId === column.id);
  const columnItemCount = columnTaskItems.length + columnNoteItems.length;
  const finishDeleteColumn = (targetId: string | null) => {
    if (!canDeleteColumn) return;
    if (targetId) {
      const target = board.columns.find(c => c.id === targetId);
      if (!target) return;
      const baseOrder = Math.max(
        -1,
        ...board.tasks.filter(t => t.columnId === targetId).map(t => t.order || 0),
        ...notesCtx.board.tasks.filter(n => (n as any).columnId === targetId).map(n => n.order || 0),
      ) + 1;
      columnTaskItems.forEach((t, i) => updateTask(t.id, { columnId: targetId, order: baseOrder + i }));
      columnNoteItems.forEach((n, i) => notesCtx.updateTask(n.id, { columnId: targetId, order: baseOrder + columnTaskItems.length + i } as Partial<Task>));
    }
    deleteColumn(column.id);
    setColumnDeleteOpen(false);
    setColumnEditOpen(false);
    closeColumnEdit();
  };
  const requestDeleteColumn = async () => {
    if (!canDeleteColumn) return;
    if (columnItemCount === 0) {
      const ok = await confirmDialog({
        title: `Delete "${column.title || 'Untitled column'}"?`,
        description: 'This column is empty. It will be removed from the board.',
        confirmLabel: 'Delete column',
      });
      if (ok) finishDeleteColumn(null);
      return;
    }
    setColumnDeleteTarget(siblingColumns[0]?.id || '');
    setColumnDeleteOpen(true);
  };

  const { open: openColumnEdit, close: closeColumnEdit, pos: columnEditPos } = useAnchoredPopup();

  const COL_COLLAPSED_KEY = 'tasks-column-collapsed';
  const readColCollapsed = (): Record<string, { tasks?: boolean; completed?: boolean }> => {
    try { const v = localStorage.getItem(COL_COLLAPSED_KEY); const o = v ? JSON.parse(v) : {}; return o && typeof o === 'object' ? o : {}; } catch { return {}; }
  };
  const [tasksCollapsed, setTasksCollapsed] = useState(() => !!readColCollapsed()[column.id]?.tasks);
  const [completedCollapsed, setCompletedCollapsed] = useState(() => !!readColCollapsed()[column.id]?.completed);
  React.useEffect(() => {
    try {
      const all = readColCollapsed();
      all[column.id] = { tasks: tasksCollapsed, completed: completedCollapsed };
      localStorage.setItem(COL_COLLAPSED_KEY, JSON.stringify(all));
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasksCollapsed, completedCollapsed, column.id]);
  React.useEffect(() => {
    const syncCollapsed = () => {
      try {
        const entry = readColCollapsed()[column.id];
        setTasksCollapsed(!!entry?.tasks);
        // A drop into this column's Completed section clears its collapsed
        // flag in storage — sync it here so the landed item stays visible.
        setCompletedCollapsed(!!entry?.completed);
      } catch {}
    };
    window.addEventListener('tasks-column-collapsed-change', syncCollapsed);
    return () => window.removeEventListener('tasks-column-collapsed-change', syncCollapsed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [column.id]);
  const EXPANDED_KEY = 'tasks-expanded-ids';
  const readExpandedIds = (): string[] => {
    try { const v = localStorage.getItem(EXPANDED_KEY); const arr = v ? JSON.parse(v) : []; return Array.isArray(arr) ? arr : []; } catch { return []; }
  };
  const [expandedTaskIds, setExpandedTaskIds] = useState<string[]>(() => readExpandedIds());
  React.useEffect(() => {
    const sync = () => setExpandedTaskIds(readExpandedIds());
    const onStorage = (e: StorageEvent) => {
      if (e.key === EXPANDED_KEY) sync();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('tasks-expanded-change', sync);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('tasks-expanded-change', sync);
    };
  }, []);
  const [priorityEditTaskId, setPriorityEditTaskId] = useState<string | null>(null);
  const [quickEditTaskId, setQuickEditTaskId] = useState<string | null>(null);
  const [quickEditField, setQuickEditField] = useState<'duration' | null>(null);
  const [quickEditDuration, setQuickEditDuration] = useState(0);
  const [dateEditTaskId, setDateEditTaskId] = useState<string | null>(null);
  const [dateEditField, setDateEditField] = useState<'start' | 'due' | null>(null);
  const [tagPopupTaskId, setTagPopupTaskId] = useState<string | null>(null);
  const [sharedTags, setSharedTags] = useState<SharedTag[]>([]);
  const { open: openDeepFocus } = useDeepFocus();

  React.useEffect(() => {
    fetchTags().then(setSharedTags).catch(() => setSharedTags([]));
  }, []);

  // Same as the Tasks page: expanded rows collapse BEFORE the lift is measured
  // (driven from the board's onBeforeCapture), so nothing here may mutate
  // layout mid-drag — that invalidates the drop measurement and leaves the
  // card frozen in its lift animation.

  const allTags = useMemo<Label[]>(() => {
    const map = new Map<string, Label>();
    const add = (label: Label) => {
      const key = label.name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, label);
    };
    board.tasks.forEach(task => task.labels.forEach(add));
    notesCtx.board.tasks.forEach(note => note.labels.forEach(add));
    sharedTags.forEach(tag => add(sharedTagToLabel(tag)));
    return Array.from(map.values());
  }, [board.tasks, notesCtx.board.tasks, sharedTags]);

  const openQuickEdit = (task: Task, field: 'duration') => {
    setQuickEditTaskId(task.id); setDateEditTaskId(null); setDateEditField(null); setTagPopupTaskId(null);
    setQuickEditField(field);
    setQuickEditDuration(Math.max(0, Number(task.duration) || 0));
  };

  const closeQuickEdit = () => {
    setQuickEditTaskId(null);
    setQuickEditField(null);
  };

  const applyQuickEdit = (task: Task) => {
    if (quickEditField === 'duration') {
      updateTask(task.id, { duration: Math.max(0, Number(quickEditDuration) || 0) });
    }
    closeQuickEdit();
  };

  const toggleTaskTag = (taskId: string, label: Label) => {
    // Tasks live in the board context, notes live in the notes context —
    // check both so tag toggles work on every row type.
    const task = board.tasks.find(item => item.id === taskId);
    if (task) {
      const has = task.labels.some(item => item.id === label.id);
      updateTask(taskId, { labels: has ? task.labels.filter(item => item.id !== label.id) : [...task.labels, label] });
      return;
    }
    const note = notesCtx.board.tasks.find(item => item.id === taskId);
    if (note) {
      const has = note.labels.some(item => item.id === label.id);
      notesCtx.updateTask(taskId, { labels: has ? note.labels.filter(item => item.id !== label.id) : [...note.labels, label] });
    }
  };

  const createSharedTaskLabel = async (name: string, color: LabelColor): Promise<Label> => {
    const tag = await createTag({ name, color });
    setSharedTags(prev => prev.some(t => t.id === tag.id) ? prev : [...prev, tag]);
    return sharedTagToLabel(tag);
  };

  const renameTagEverywhere = async (tagId: string, newName: string) => {
    const name = newName.trim();
    if (!name) return;
    if (tagId.startsWith(SHARED_TAG_PREFIX)) {
      const sharedTagId = Number(tagId.slice(SHARED_TAG_PREFIX.length));
      if (!Number.isNaN(sharedTagId)) {
        try {
          const updated = await updateTag(sharedTagId, { name });
          setSharedTags(prev => prev.map(tag => tag.id === sharedTagId ? { ...tag, name: updated.name } : tag));
        } catch (error) {
          console.error('Failed to rename shared tag:', error);
        }
      }
    }
    board.tasks.forEach(task => {
      if (task.labels.some(label => label.id === tagId)) {
        updateTask(task.id, { labels: task.labels.map(label => label.id === tagId ? { ...label, name } : label) });
      }
    });
    notesCtx.board.tasks.forEach(note => {
      if (note.labels.some(label => label.id === tagId)) {
        notesCtx.updateTask(note.id, { labels: note.labels.map(label => label.id === tagId ? { ...label, name } : label) });
      }
    });
  };

  const changeTagColorEverywhere = async (tagId: string, color: LabelColor) => {
    if (tagId.startsWith(SHARED_TAG_PREFIX)) {
      const sharedTagId = Number(tagId.slice(SHARED_TAG_PREFIX.length));
      if (!Number.isNaN(sharedTagId)) {
        try {
          const updated = await updateTag(sharedTagId, { color });
          setSharedTags(prev => prev.map(tag => tag.id === sharedTagId ? { ...tag, color: updated.color } : tag));
        } catch (error) {
          console.error('Failed to update tag color:', error);
        }
      }
    }
    board.tasks.forEach(task => {
      if (task.labels.some(label => label.id === tagId)) {
        updateTask(task.id, { labels: task.labels.map(label => label.id === tagId ? { ...label, color } : label) });
      }
    });
    notesCtx.board.tasks.forEach(note => {
      if (note.labels.some(label => label.id === tagId)) {
        notesCtx.updateTask(note.id, { labels: note.labels.map(label => label.id === tagId ? { ...label, color } : label) });
      }
    });
  };

  const deleteTagEverywhere = async (tagId: string) => {
    if (tagId.startsWith(SHARED_TAG_PREFIX)) {
      const sharedTagId = Number(tagId.slice(SHARED_TAG_PREFIX.length));
      if (!Number.isNaN(sharedTagId)) {
        try {
          await deleteTag(sharedTagId);
          setSharedTags(prev => prev.filter(tag => tag.id !== sharedTagId));
        } catch (error) {
          console.error('Failed to delete shared tag:', error);
        }
      }
    }
    board.tasks.forEach(task => {
      if (task.labels.some(label => label.id === tagId)) {
        updateTask(task.id, { labels: task.labels.filter(label => label.id !== tagId) });
      }
    });
    notesCtx.board.tasks.forEach(note => {
      if (note.labels.some(label => label.id === tagId)) {
        notesCtx.updateTask(note.id, { labels: note.labels.filter(label => label.id !== tagId) });
      }
    });
  };

  const renderTaskRow = (task: Task, dragHandleProps?: any, isDraggingRow?: boolean) => {
    const isExpanded = expandedTaskIds.includes(task.id);
    const subtaskCount = task.subtasks?.length || 0;
    const checklistTotal = task.checklists.reduce((s, l) => s + l.items.length, 0);
    const checklistDone = task.checklists.reduce((s, l) => s + l.items.filter(i => i.completed).length, 0);
    const taskDurFmt = formatDuration(task.duration || 0);
    const taskTags = task.labels.slice(0, 2);
    return (
      <div
        data-no-pan="true"
        draggable={true}
        onDragStart={(e) => {
          startPlannerItemDrag(e, {
            type: 'task',
            id: task.id,
            title: task.title,
            column: column.title,
            projectId: task.projectId ?? column.projectId ?? null,
            projectName: task.projectName,
          });
        }}
        onDragEnd={endPlannerItemDrag}
        onClick={() => onTaskClick(task)}
        className={`group border rounded-xl bg-card transition-[opacity,box-shadow,border-color] duration-200 cursor-pointer max-w-full ${
          isDraggingRow
            ? 'border-primary/40 shadow-lg ring-1 ring-primary/20'
            : 'border-border hover:border-border/80 hover:shadow-sm'
        }`}
      >
        <div className="flex items-center gap-2 px-3 sm:px-4 py-3 sm:py-4 min-w-0 overflow-hidden">
          <div {...dragHandleProps} className="kanban-grip cursor-grab active:cursor-grabbing p-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
            <GripVertical className="w-4 h-4" />
          </div>
          <div onClick={e => { e.stopPropagation(); handleToggleComplete(e, task); }}>
            <CircleToggle
              completed={task.completed || false}
              onClick={e => { e.stopPropagation(); handleToggleComplete(e, task); }}
              size="md"
              title="Mark complete"
            />
          </div>
          <div className="flex-1 min-w-0 overflow-hidden flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
            <div className="flex items-start gap-1.5 min-w-0 sm:min-w-[10rem] flex-1">
              <span className="text-sm font-medium text-left text-foreground break-words whitespace-normal leading-snug min-w-0 flex-1">{task.title}</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap min-w-0 sm:flex-shrink-0">
              {(task.priority !== 'none' || priorityEditTaskId === task.id) && (
                <PriorityBadge
                  task={task}
                  onUpdate={(priority) => updateTask(task.id, { priority })}
                  isOpen={priorityEditTaskId === task.id}
                  onToggle={() => setPriorityEditTaskId(priorityEditTaskId === task.id ? null : task.id)}
                />
              )}
              {taskDurFmt && (
                <button
                  onClick={e => { e.stopPropagation(); openQuickEdit(task, 'duration'); }}
                  title="Edit duration"
                  className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground flex-shrink-0 hover:bg-muted/80"
                >
                  {taskDurFmt}
                </button>
              )}
              <button
                onClick={e => {
                  e.stopPropagation();
                  setQuickEditTaskId(null); setQuickEditField(null); setTagPopupTaskId(null);
                  setDateEditTaskId(dateEditTaskId === task.id && dateEditField === 'start' ? null : task.id);
                  setDateEditField('start');
                }}
                title="Edit start date and time"
                className="text-[10px] px-2 py-0.5 rounded-full flex-shrink-0 flex items-center gap-1 bg-muted text-muted-foreground hover:bg-muted/80"
              >
                <Calendar className="w-2.5 h-2.5" />
                {task.startDate ? `${formatDate(task.startDate)}${task.startTime ? ` ${task.startTime}` : ''}` : 'Add start date'}
              </button>
              <button
                onClick={e => {
                  e.stopPropagation();
                  setQuickEditTaskId(null); setQuickEditField(null); setTagPopupTaskId(null);
                  setDateEditTaskId(dateEditTaskId === task.id && dateEditField === 'due' ? null : task.id);
                  setDateEditField('due');
                }}
                title="Edit due date and time"
                className={`text-[10px] px-2 py-0.5 rounded-full flex-shrink-0 flex items-center gap-1 ${
                  task.dueDate
                    ? (() => {
                        const warning = getDueTimeWarning(task);
                        return warning === 'overdue'
                          ? 'bg-destructive/10 text-destructive'
                          : warning === 'imminent' || warning === 'soon'
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            : 'bg-muted text-muted-foreground';
                      })()
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                <Calendar className="w-2.5 h-2.5" />
                {task.dueDate ? `${formatDate(task.dueDate)}${task.dueTime ? ` ${task.dueTime}` : ''}` : 'Add due date'}
              </button>
              {checklistTotal > 0 && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground flex-shrink-0">
                  {checklistDone}/{checklistTotal} checklist
                </span>
              )}
              {subtaskCount > 0 && (() => {
                const subtaskDone = (task.subtasks || []).filter(s => s.completed).length;
                return (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground flex-shrink-0">
                    {subtaskDone}/{subtaskCount} sub task
                  </span>
                );
              })()}
              {taskTags.map(label => (
                <span
                  key={label.id}
                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${LABEL_COLORS[label.color]} text-primary-foreground`}
                >
                  {label.name}
                </span>
              ))}
              {task.labels.length > taskTags.length && (
                <button
                  onClick={e => { e.stopPropagation(); setQuickEditTaskId(null); setQuickEditField(null); setDateEditTaskId(null); setDateEditField(null); setTagPopupTaskId(tagPopupTaskId === task.id ? null : task.id); }}
                  className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground flex-shrink-0"
                >
                  +{task.labels.length - taskTags.length}
                </button>
              )}
              <button
                onClick={e => { e.stopPropagation(); setQuickEditTaskId(null); setQuickEditField(null); setDateEditTaskId(null); setDateEditField(null); setTagPopupTaskId(tagPopupTaskId === task.id ? null : task.id); }}
                className={`text-[10px] px-2 py-0.5 rounded-full flex-shrink-0 flex items-center gap-1 ${
                  tagPopupTaskId === task.id ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                }`}
              >
                <Tag className="w-2.5 h-2.5" />
                {tagPopupTaskId === task.id ? 'Close' : 'Tags'}
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <AssignedBadge
              task={task}
              currentUserId={user?.id}
              projectId={task.projectId ?? column.projectId ?? null}
              canEdit={canEdit}
              onUpdateTask={updates => updateTask(task.id, updates)}
            />
            <button
              onClick={e => { e.stopPropagation(); toggleExpand(task.id); }}
              className="p-2.5 -m-1 rounded-md hover:bg-muted text-muted-foreground min-w-[40px] min-h-[40px] flex items-center justify-center"
              title={isExpanded ? 'Collapse' : 'Expand'}
            >
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            <button
              onClick={e => { e.stopPropagation(); openDeepFocus(task); }}
              className="p-2.5 -m-1 rounded-md hover:bg-primary/10 text-muted-foreground hover:text-primary min-w-[40px] min-h-[40px] flex items-center justify-center"
              title="Open Deep Focus"
            >
              <Brain className="w-4 h-4" />
            </button>
          </div>
        </div>
        {quickEditTaskId === task.id && quickEditField === 'duration' && !isDraggingRow && (
          <QuickEditDuration
            value={quickEditDuration}
            onChange={setQuickEditDuration}
            onApply={(overrideMin) => {
              const finalMin = overrideMin !== undefined ? overrideMin : quickEditDuration;
              updateTask(task.id, { duration: Math.max(0, finalMin) });
              closeQuickEdit();
            }}
            onCancel={closeQuickEdit}
          />
        )}
        {dateEditTaskId === task.id && dateEditField && !isDraggingRow && (
          <QuickEditDateTime
            label={dateEditField === 'start' ? 'Start Date & Time' : 'Due Date & Time'}
            dateValue={dateEditField === 'start' ? (task.startDate || '') : (task.dueDate || '')}
            timeValue={dateEditField === 'start' ? (task.startTime || '') : (task.dueTime || '')}
            onDateChange={val => updateTask(task.id, dateEditField === 'start' ? { startDate: val } : { dueDate: val })}
            onTimeChange={val => updateTask(task.id, dateEditField === 'start' ? { startTime: val } : { dueTime: val })}
            onClear={() => {
              updateTask(task.id, dateEditField === 'start' ? { startDate: undefined, startTime: undefined } : { dueDate: undefined, dueTime: undefined });
              setDateEditTaskId(null);
              setDateEditField(null);
            }}
            onDone={() => { setDateEditTaskId(null); setDateEditField(null); }}
          />
        )}
        {isExpanded && !isDraggingRow && !isDragging && (
          <div onClick={e => e.stopPropagation()} className="border-t border-border px-4 py-3 space-y-4 bg-muted/10 rounded-b-xl">
            <TaskDropdownExpanded
              key={task.id}
              task={task}
              onUpdateTask={updateTask}
              onToggleChecklistItem={toggleChecklistItem}
              onAddChecklistItem={addChecklistItem}
              onDeleteChecklistItem={deleteChecklistItem}
              isPremium={isPremium}
              isPro={isPro}
            />
          </div>
        )}
      </div>
    );
  };

  const toggleExpand = (taskId: string) => {
    const current = readExpandedIds();
    const next = current.includes(taskId) ? current.filter(id => id !== taskId) : [...current, taskId];
    try { localStorage.setItem(EXPANDED_KEY, JSON.stringify(next)); } catch {}
    setExpandedTaskIds(next);
    window.dispatchEvent(new Event('tasks-expanded-change'));
  };

  // Notes share the same row dimensions as tasks: same width/height/spacing/style,
  // top line title, bottom line Tags + attachment count, same drag handle left and
  // chevron right. No dates, checkbox, Deep Focus icon, or body preview.
  // Notes are completable just like tasks — the toggle lives in the notes
  // context, and completed notes land in the column's Completed section.
  const toggleNoteCompletion = (note: Task) => {
    if (!canEdit) return;
    const done = Boolean(note.completed || (note as any).status === 'completed');
    if (done) {
      notesCtx.updateTask(note.id, { completed: false, completedAt: undefined, status: 'to_do' as any });
    } else {
      notesCtx.updateTask(note.id, { completed: true, completedAt: new Date().toISOString(), status: 'completed' as any });
    }
  };

  const renderNoteRow = (note: Task, dragHandleProps?: any, isDraggingRow?: boolean) => {
    const isExpanded = expandedTaskIds.includes(note.id);
    const noteTags = note.labels.slice(0, 2);
    const extraTagCount = note.labels.length - noteTags.length;
    const checklistTotal = (note.checklists || []).reduce((s, l) => s + l.items.length, 0);
    const checklistDone = (note.checklists || []).reduce((s, l) => s + l.items.filter(i => i.completed).length, 0);
    return (
      <div
        data-no-pan="true"
        data-note-row="true"
        draggable={true}
        onDragStart={(e) => {
          startPlannerItemDrag(e, {
            type: 'note',
            id: note.id,
            title: note.title,
            column: column.title,
            projectId: note.projectId ?? column.projectId ?? null,
            projectName: note.projectName,
          });
        }}
        onDragEnd={endPlannerItemDrag}
        onClick={() => { if (onNoteClick) onNoteClick(note); else onTaskClick(note); }}
        className={`group border rounded-xl bg-card transition-[opacity,box-shadow,border-color] duration-200 cursor-pointer max-w-full ${
          isDraggingRow
            ? 'border-primary/40 shadow-lg ring-1 ring-primary/20'
            : 'border-border hover:border-border/80 hover:shadow-sm'
        }`}
      >
        <div className="flex items-center gap-1.5 px-3 py-3 min-w-0 overflow-hidden">
          <div {...dragHandleProps} className="kanban-grip cursor-grab active:cursor-grabbing p-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
            <GripVertical className="w-4 h-4" />
          </div>
          <div onClick={e => { e.stopPropagation(); toggleNoteCompletion(note); }} className="flex-shrink-0">
            <CircleToggle
              completed={false}
              onClick={e => { e.stopPropagation(); toggleNoteCompletion(note); }}
              size="md"
              title="Mark complete"
            />
          </div>
          <div className="flex-1 min-w-0 overflow-hidden flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
            <div className="flex items-start gap-1.5 min-w-0 sm:min-w-[10rem] flex-1">
              <span className="text-sm font-medium text-left text-foreground break-words whitespace-normal leading-snug min-w-0 flex-1">{note.title || 'Untitled note'}</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap min-w-0 sm:flex-shrink-0">
              {(note.priority !== 'none' || priorityEditTaskId === note.id) && (
                <PriorityBadge
                  task={note}
                  onUpdate={(priority) => notesCtx.updateTask(note.id, { priority })}
                  isOpen={priorityEditTaskId === note.id}
                  onToggle={() => setPriorityEditTaskId(priorityEditTaskId === note.id ? null : note.id)}
                />
              )}
              {checklistTotal > 0 && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground flex-shrink-0">
                  {checklistDone}/{checklistTotal} checklist
                </span>
              )}
              {noteTags.map(label => (
                <span
                  key={label.id}
                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${LABEL_COLORS[label.color]} text-primary-foreground`}
                >
                  {label.name}
                </span>
              ))}
              {extraTagCount > 0 && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground flex-shrink-0">
                  +{extraTagCount}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <AssignedBadge
              task={note}
              currentUserId={user?.id}
              projectId={note.projectId ?? column.projectId ?? null}
              canEdit={canEdit}
              onUpdateTask={updates => notesCtx.updateTask(note.id, updates)}
            />
            <button
              onClick={e => { e.stopPropagation(); toggleExpand(note.id); }}
              className="p-2.5 -m-1 rounded-md hover:bg-muted text-muted-foreground min-w-[40px] min-h-[40px] flex items-center justify-center"
              title={isExpanded ? 'Collapse' : 'Expand'}
            >
              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>
        {isExpanded && !isDraggingRow && !isDragging && (
          <div onClick={e => e.stopPropagation()} className="border-t border-border px-4 py-3 bg-muted/10 rounded-b-xl">
            <NoteDropdownExpanded
              key={note.id}
              note={note}
              onUpdateNote={notesCtx.updateTask}
              onToggleChecklistItem={notesCtx.toggleChecklistItem}
              onAddChecklistItem={notesCtx.addChecklistItem}
              onDeleteChecklistItem={notesCtx.deleteChecklistItem}
              onAddChecklist={notesCtx.addChecklist}
              allTags={allTags}
              onToggleTag={tagId => { const label = allTags.find(t => t.id === tagId); if (label) toggleTaskTag(note.id, label); }}
              onCreateTag={async (name, color) => {
                try {
                  const newLabel = await createSharedTaskLabel(name, color);
                  notesCtx.updateTask(note.id, { labels: [...note.labels, newLabel] });
                } catch (error) {
                  console.error('Failed to create note tag:', error);
                }
              }}
              onDeleteTag={tagId => deleteTagEverywhere(tagId)}
              onRenameTag={(tagId, newName) => renameTagEverywhere(tagId, newName)}
              onColorChangeTag={(tagId, color) => changeTagColorEverywhere(tagId, color)}
            />
          </div>
        )}
      </div>
    );
  };

  const COLUMN_COLORS = [
    '#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', 
    '#8b5cf6', '#ec4899', '#6b7280', '#14b8a6', '#f43f5e'
  ];

  // Separate completed and uncompleted tasks. Notes are completable too and
  // land in the same Completed section (as plain rows, not draggables, so
  // drag indices for tasks stay untouched).
  const uncompletedTasks = tasks.filter(t => !t.completed);
  const completedTasks = tasks.filter(t => t.completed);
  const uncompletedNotes = (notes || []).filter(n => !(n as any).completed);
  const completedNotes = (notes || []).filter(n => Boolean((n as any).completed));
  // Shared ordering: tasks and notes interleaved by `order` so a note dragged
  // above a task (or vice versa) stays put.
  const combinedItems: Array<{ kind: 'task' | 'note'; item: Task }> = [
    ...uncompletedTasks.map(t => ({ kind: 'task' as const, item: t })),
    ...uncompletedNotes.map(n => ({ kind: 'note' as const, item: n })),
  ].sort((a, b) => (a.item.order || 0) - (b.item.order || 0));

  const handleAddSubtask = () => {
    if (newSubtask.trim()) {
      setSubtasks([...subtasks, newSubtask.trim()]);
      setNewSubtask('');
    }
  };

  const removeSubtask = (index: number) => {
    setSubtasks(subtasks.filter((_, i) => i !== index));
  };

  const handleAdd = async () => {
    if (newTitle.trim()) {
      const taskId = crypto.randomUUID();
      const colProjectId = (column as any).projectId ?? null;
      addTask(column.id, newTitle.trim(), {
        id: taskId,
        description: description.trim(),
        priority,
        dueDate: dueDate || undefined,
        subject: subject.trim() || undefined,
        color: color || undefined,
        icon: icon || undefined,
        duration: duration || undefined,
        subtasks: subtasks.length > 0 ? subtasks.map(s => ({ id: crypto.randomUUID(), text: s, completed: false })) : [],
        dueTime: dueTime || undefined,
        projectId: colProjectId,
      });

      // Handle file uploads
      if (newFiles.length > 0) {
        for (const file of newFiles) {
          const formData = new FormData();
          formData.append('file', file);
          formData.append('taskId', taskId);
          try {
            await fetch('/api/attachments/upload', {
              method: 'POST',
              body: formData,
              credentials: 'include'
            });
          } catch (err) {
            console.error('Failed to upload file:', file.name, err);
          }
        }
      }
      
      setNewTitle('');
      setDescription('');
      setPriority('none');
      setDueDate('');
      setDueTime('');
      setSubject('');
      setColor('');
      setIcon('');
      setDuration(60);
      setSubtasks([]);
      setNewFiles([]);
      setIsAdding(false);
    }
  };

  const handleToggleComplete = (e: React.MouseEvent, task: Task) => {
    e.stopPropagation();
    if (!canEdit) return;
    
    const completedCol = column.title.toLowerCase().includes('completed');
    updateTask(task.id, { 
      completed: !task.completed,
      completedAt: !task.completed ? new Date().toISOString() : undefined
    });
  };

  const renderTaskClone = (cloneProvided: any, cloneSnapshot: any, rubric: any) => {
    const t = tasks.find(x => x.id === rubric.draggableId) ?? board.tasks.find(x => x.id === rubric.draggableId);
    if (t) {
      return (
        <CenteredDragClone
          draggableProps={cloneProvided.draggableProps}
          dragHandleProps={cloneProvided.dragHandleProps}
          innerRef={cloneProvided.innerRef}
          style={cloneProvided.draggableProps.style as any}
          zoom={boardZoom}
        >
          {renderTaskRow(t, cloneProvided.dragHandleProps, true)}
        </CenteredDragClone>
      );
    }
    const n = (notes || []).find(x => x.id === rubric.draggableId);
    if (n) {
      return (
        <CenteredDragClone
          draggableProps={cloneProvided.draggableProps}
          dragHandleProps={cloneProvided.dragHandleProps}
          innerRef={cloneProvided.innerRef}
          style={cloneProvided.draggableProps.style as any}
          zoom={boardZoom}
        >
          {renderNoteRow(n, cloneProvided.dragHandleProps, true)}
        </CenteredDragClone>
      );
    }
    return null;
  };

  return (
    <>
    <Draggable draggableId={column.id} index={index} isDragDisabled={!canEdit}>
      {(provided) => (
        <div ref={provided.innerRef} {...provided.draggableProps} className="flex-shrink-0 w-[85vw] sm:w-[1280px] max-w-[calc(100vw-2rem)] sm:max-w-none select-none">
          <div {...provided.dragHandleProps} data-no-pan="true" className={`column-header-row flex items-center gap-1.5 px-2 py-1.5 ${tasksCollapsed && !isTaskDragging ? 'mb-0' : 'mb-1.5'} group`}>
            <button
              onClick={() => setTasksCollapsed(!tasksCollapsed)}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-muted/30 transition-all"
              title={tasksCollapsed ? 'Show tasks' : 'Hide tasks'}
            >
              {tasksCollapsed
                ? <ChevronDown className="w-4 h-4 text-muted-foreground/70" />
                : <ChevronUp className="w-4 h-4 text-muted-foreground/70" />}
              <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: column.color }} />
              {column.icon && <span className="text-base leading-none">{column.icon}</span>}
            </button>
            <button
              onClick={(e) => { openColumnEdit(e.currentTarget.closest('.column-header-row') as HTMLElement); setColumnEditOpen(true); setColumnEditName(column.title); setColumnEditColor(column.color); setColumnEditIcon(column.icon || ''); }}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-muted/30 transition-all text-left min-w-0"
            >
              <span className="text-sm font-semibold tracking-wide text-muted-foreground/80 truncate">{column.title}</span>
              <span className="text-xs text-muted-foreground/50 flex-shrink-0">({uncompletedTasks.length + uncompletedNotes.length})</span>
            </button>
          </div>

          <Droppable
            droppableId={column.id}
            type="task"
            renderClone={renderTaskClone}
          >
            {(dropProvided, snapshot) => {
              const droppableSizeClass = tasksCollapsed
                ? (isTaskDragging ? 'min-h-[48px] p-2' : 'min-h-0 h-0 p-0 overflow-hidden')
                : combinedItems.length === 0
                  ? (isTaskDragging
                      ? 'min-h-[48px] p-2'
                      // Empty column (with or without completed items): no blank box
                      // left behind — the Add button directly follows the header.
                      : 'min-h-0 h-0 p-0 overflow-hidden')
                  : 'min-h-[84px] p-2';
              return (
              <div
                ref={dropProvided.innerRef}
                {...dropProvided.droppableProps}
                className={`${droppableSizeClass} space-y-3 rounded-xl transition-colors duration-150 ${snapshot.isDraggingOver ? 'bg-primary/5 ring-2 ring-primary/20 ring-inset' : ''}`}
              >
                {/* Uncompleted tasks + notes share one ordering — only Draggables + placeholder may live inside a Droppable */}
                {!tasksCollapsed && combinedItems.map((entry, taskIndex) => (
                  <Draggable key={entry.item.id} draggableId={entry.item.id} index={taskIndex} isDragDisabled={!canEdit}>
                    {(taskProvided, taskSnapshot) => (
                      <div ref={taskProvided.innerRef} {...taskProvided.draggableProps}>
                        {entry.kind === 'task'
                          ? renderTaskRow(entry.item, taskProvided.dragHandleProps, taskSnapshot.isDragging)
                          : renderNoteRow(entry.item, taskProvided.dragHandleProps, taskSnapshot.isDragging)}
                      </div>
                    )}
                  </Draggable>
                ))}
                {/* Same drop hints as the Tasks page: collapsed / empty columns stay
                    valid drop targets while a task is being dragged. These mount in
                    onBeforeCapture (pre-lift, see Projects.tsx) so the lift is
                    measured with them present — mounting them later would freeze
                    the card mid-animation. */}
                {isTaskDragging && (tasksCollapsed || combinedItems.length === 0) && (
                  <div className="rounded-xl border-2 border-dashed border-primary/30 bg-primary/5 px-3 py-2 text-center text-[11px] font-semibold text-primary/70">
                    Drop here to move into {column.title}
                  </div>
                )}

                {dropProvided.placeholder}
              </div>
              );
            }}
          </Droppable>

          {/* Completed tasks — its own task-type Droppable (like the Tasks page) so a
              dragged card can be dropped here to complete it. Kept OUTSIDE the
              active-task Droppable so plain rows can't corrupt drag measurements.
              It mounts (with the hint) in onBeforeCapture — i.e. before the lift
              is measured — so drops always register. */}
          {(!tasksCollapsed && (completedTasks.length > 0 || completedNotes.length > 0 || isTaskDragging)) || (tasksCollapsed && isTaskDragging) ? (
            <Droppable
              droppableId={'completed-' + column.id}
              type="task"
              renderClone={renderTaskClone}
            >
              {(completedProvided, completedSnapshot) => (
                <div
                  ref={completedProvided.innerRef}
                  {...completedProvided.droppableProps}
                  className={`${combinedItems.length === 0 && !isTaskDragging ? 'pt-0.5' : 'pt-2'} px-2`}
                  data-no-pan="true"
                >
                  {(completedTasks.length > 0 || completedNotes.length > 0) && (
                    <div className={`border rounded-xl overflow-hidden transition-colors duration-150 ${completedSnapshot.isDraggingOver ? 'border-label-green/50 ring-2 ring-label-green/30 bg-label-green/10' : 'border-label-green/20 bg-label-green/5'}`}>
                      <button
                        onClick={() => setCompletedCollapsed(prev => !prev)}
                        className="w-full flex items-center justify-between px-4 py-3"
                      >
                        <span className="text-sm font-semibold text-label-green flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4" />
                          Completed ({completedTasks.length + completedNotes.length})
                        </span>
                        {completedCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
                      </button>
                      {!completedCollapsed && (
                        <div className="border-t border-border/60 px-2 py-2 space-y-1.5">
                          {completedTasks.map((task, compIndex) => (
                            <Draggable key={task.id} draggableId={task.id} index={compIndex} isDragDisabled={!canEdit}>
                              {(compProvided) => (
                                <div
                                  ref={compProvided.innerRef}
                                  {...compProvided.draggableProps}
                                  {...compProvided.dragHandleProps}
                                >
                                  <CompletedTaskRow
                                    task={task}
                                    onToggleComplete={canEdit ? (t) => updateTask(t.id, { completed: false, completedAt: undefined }) : undefined}
                                    onOpenTask={onTaskClick}
                                    onDeleteTask={canEdit ? (t) => deleteTask(t.id) : undefined}
                                  />
                                </div>
                              )}
                            </Draggable>
                          ))}
                          {completedNotes.map(note => (
                            <CompletedTaskRow
                              key={note.id}
                              task={note}
                              onToggleComplete={canEdit ? () => toggleNoteCompletion(note) : undefined}
                              onOpenTask={onNoteClick ?? onTaskClick}
                              onDeleteTask={canEdit ? () => notesCtx.deleteTask(note.id) : undefined}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {isTaskDragging && (
                    <div className={`${(completedTasks.length > 0 || completedNotes.length > 0) ? 'mt-2' : ''} rounded-lg border-2 border-dashed border-label-green/30 bg-label-green/5 px-3 py-1.5 text-center text-[11px] font-semibold text-label-green/70`}>
                      Drop here to complete
                    </div>
                  )}
                  {completedProvided.placeholder}
                </div>
              )}
            </Droppable>
          ) : null}

          {isAdding ? (
            <div data-no-pan="true" className={`${tasksCollapsed ? 'mt-0' : 'mt-3'} p-4 bg-card border-2 border-primary/20 rounded-2xl shadow-xl animate-in slide-in-from-top-2 duration-300 overflow-hidden`}>

              <div className="flex items-center gap-2 mb-3">
                <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                  <Plus className="w-4 h-4 text-primary" />
                </div>
                <h4 className="text-xs font-bold text-foreground uppercase tracking-wider">New Task</h4>
              </div>

              <textarea
                autoFocus
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleAdd(); }
                  if (e.key === 'Escape') setIsAdding(false);
                }}
                placeholder="What needs to be done?"
                className="w-full bg-muted/30 border border-border rounded-xl p-3 text-sm text-foreground placeholder:text-muted-foreground resize-none focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/30 transition-all mb-3 font-medium"
                rows={2}
              />
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase ml-1">Priority</label>
                  <CustomSelect
                    ariaLabel="Priority"
                    size="sm"
                    className="w-full"
                    value={priority}
                    onChange={(v) => setPriority(v as any)}
                    options={[
                      { value: 'none', label: 'None' },
                      { value: 'low', label: 'Low' },
                      { value: 'medium', label: 'Medium' },
                      { value: 'high', label: 'High' },
                      { value: 'urgent', label: 'Urgent' },
                    ]}
                  />
                </div>
                
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase ml-1">Due Date</label>
                  <CustomDatePicker
                    value={dueDate}
                    onChange={setDueDate}
                    compact
                    className="w-full"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase ml-1">Due Time</label>
                  <CustomTimePicker
                    value={dueTime}
                    onChange={setDueTime}
                    compact
                    className="w-full"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase ml-1">Subject</label>
                  <input
                    type="text"
                    value={subject}
                    onChange={e => setSubject(e.target.value)}
                    placeholder="e.g. Maths"
                    className="w-full bg-muted/30 border border-border rounded-lg p-2 text-xs text-foreground focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase ml-1">Duration (min)</label>
                  <input
                    type="number"
                    min={5}
                    max={480}
                    step={5}
                    value={duration}
                    onChange={e => setDuration(Number(e.target.value))}
                    className="w-full bg-muted/30 border border-border rounded-lg p-2 text-xs text-foreground focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-muted-foreground uppercase ml-1">Color & Icon</label>
                  <div className="flex gap-1">
                    <CustomColorPicker
                      variant="swatch"
                      label="Task colour"
                      className="w-8 h-8 rounded-lg"
                      value={color}
                      onChange={setColor}
                    />
                    <input
                      type="text"
                      value={icon}
                      onChange={e => setIcon(e.target.value)}
                      placeholder="Icon name"
                      className="flex-1 bg-muted/30 border border-border rounded-lg p-2 text-xs text-foreground focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* Subtasks Section */}
              <div className="mb-4 space-y-2">
                <label className="text-[10px] font-bold text-muted-foreground uppercase ml-1">Subtasks</label>
                <div className="space-y-1 mb-2">
                  {subtasks.map((st, i) => (
                    <div key={i} className="flex items-center gap-2 bg-muted/20 px-2 py-1 rounded-lg border border-border/50 group">
                      <span className="flex-1 text-[11px] text-foreground/80">{st}</span>
                      <button onClick={() => removeSubtask(i)} className="text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-all">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-1">
                  <AutoGrowTextarea
                    value={newSubtask}
                    onChange={e => setNewSubtask(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleAddSubtask();
                      }
                    }}
                    placeholder="Add subtask..."
                    className="flex-1 bg-muted/30 border border-border rounded-lg p-2 text-xs text-foreground focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                  />
                  <button 
                    onClick={handleAddSubtask}
                    className="p-2 bg-primary/10 text-primary rounded-lg hover:bg-primary/20 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              
              <textarea
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Add more details..."
                className="w-full bg-muted/30 border border-border rounded-xl p-3 text-xs text-foreground placeholder:text-muted-foreground resize-none mb-4 focus:ring-2 focus:ring-primary/20 outline-none transition-all"
                rows={2}
              />

              {/* Attachments Section */}
              <div className="mb-4 space-y-2">
                <label className="text-[10px] font-bold text-muted-foreground uppercase ml-1">Attachments</label>
                <div className="flex flex-wrap gap-1 mb-2">
                  {newFiles.map((f, i) => (
                    <div key={i} className="flex items-center gap-2 bg-primary/5 px-2 py-1 rounded-lg border border-primary/20 text-[9px] font-medium text-primary uppercase group">
                      {f.name}
                      <button onClick={() => setNewFiles(newFiles.filter((_, idx) => idx !== i))} className="hover:text-destructive opacity-0 group-hover:opacity-100 transition-all">
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <label 
                  className={`flex items-center gap-2 w-max px-3 py-1.5 border rounded-lg text-[10px] font-bold transition-all ${
                    isPremium 
                      ? 'bg-muted/30 border-border text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer'
                      : 'bg-primary/5 border-primary/20 text-primary opacity-80 cursor-pointer'
                  }`}
                  onClick={() => !isPremium && (window.location.href = '/pricing')}
                >
                  {isPremium ? <Plus className="w-3 h-3" /> : <Sparkles className="w-3 h-3 fill-current" />}
                  {isPremium ? 'Add File' : 'Post Files (Premium)'}
                  {isPremium && (
                    <input
                      type="file"
                      multiple
                      className="hidden"
                      onChange={e => {
                        if (e.target.files) {
                          setNewFiles([...newFiles, ...Array.from(e.target.files)]);
                        }
                      }}
                    />
                  )}
                </label>
              </div>
              
              <div className="flex gap-2">
                <button 
                  onClick={handleAdd} 
                  className="flex-1 bg-primary text-primary-foreground text-sm font-bold px-4 py-2.5 rounded-xl hover:bg-primary/90 transition-all active:scale-95 disabled:opacity-50 disabled:active:scale-100 shadow-md shadow-primary/20"
                  disabled={!newTitle.trim()}
                >
                  Create Task
                </button>
                <button 
                  onClick={() => setIsAdding(false)} 
                  className="px-4 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl transition-all"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
          {canEdit && !tasksCollapsed && (
            <button
              data-no-pan="true"
              onClick={() => {
                if (onAddClick) { onAddClick(); return; }
                if (!canCreateTasks) return;
                setIsAdding(true);
              }}
              disabled={!onAddClick && !canCreateTasks}
              className={`${combinedItems.length === 0 && completedTasks.length === 0 && completedNotes.length === 0 ? 'mt-0' : 'mt-3'} w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-muted-foreground hover:text-primary hover:bg-primary/5 border-2 border-dashed border-border hover:border-primary/20 rounded-2xl transition-all duration-300 hover:scale-[1.02] active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          )}
        </div>
      )}
    </Draggable>

    {tagPopupTaskId && (() => {
      const popupTask = board.tasks.find(t => t.id === tagPopupTaskId)
        ?? notesCtx.board.tasks.find(t => t.id === tagPopupTaskId);
      if (!popupTask) return null;
      const isNote = !board.tasks.some(t => t.id === tagPopupTaskId);
      return (
        <TagsModal
          open={!!tagPopupTaskId}
          onClose={() => setTagPopupTaskId(null)}
          tags={allTags}
          selectedIds={popupTask.labels.map(label => label.id)}
          onToggle={tagId => { const label = allTags.find(t => t.id === tagId); if (label) toggleTaskTag(popupTask.id, label); }}
          onCreate={async (name, color) => {
            try {
              const newLabel = await createSharedTaskLabel(name, color);
              if (isNote) notesCtx.updateTask(popupTask.id, { labels: [...popupTask.labels, newLabel] });
              else updateTask(popupTask.id, { labels: [...popupTask.labels, newLabel] });
            } catch (error) {
              console.error('Failed to create task tag:', error);
            }
          }}
          onDelete={tagId => deleteTagEverywhere(tagId)}
          onRename={(tagId, newName) => renameTagEverywhere(tagId, newName)}
          onColorChange={(tagId, color) => changeTagColorEverywhere(tagId, color)}
        />
      );
    })()}

    {showRowUpgradePrompt && (
      <div className="fixed inset-0 z-50 flex items-center justify-center px-4" onClick={() => setShowRowUpgradePrompt(false)}>
        <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" />
        <div
          className="relative bg-card border border-border rounded-2xl shadow-2xl w-full max-w-sm p-8 animate-fade-in text-center"
          onClick={e => e.stopPropagation()}
        >
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-7 h-7 text-amber-500" />
          </div>
          <h2 className="text-xl font-bold text-foreground mb-2">Premium Feature</h2>
          <p className="text-sm text-muted-foreground mb-6">
            Adding tasks (rows) to your board is a <strong>Pro feature</strong>. Upgrade to unlock unlimited tasks across all your projects.
          </p>
          <div className="flex flex-col gap-2">
            <button
              onClick={() => { setShowRowUpgradePrompt(false); navigate('/pricing'); }}
              className="w-full py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold text-sm hover:bg-primary/90 transition-colors"
            >
              View Plans
            </button>
            <button
              onClick={() => setShowRowUpgradePrompt(false)}
              className="w-full py-2.5 text-muted-foreground text-sm hover:text-foreground transition-colors"
            >
              Stay on Free
            </button>
          </div>
        </div>
      </div>
    )}
    {columnEditOpen && columnEditPos && createPortal(
      <div className="fixed inset-0 z-50" onClick={() => { setColumnEditOpen(false); closeColumnEdit(); }}>
        <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" />
        <div className="w-full max-w-[calc(100vw-2rem)] sm:max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-border bg-card p-6 shadow-2xl animate-fade-in z-[60]" style={{ position: 'fixed', top: columnEditPos.top, left: columnEditPos.left }} onClick={e => e.stopPropagation()}>
          <div className="flex items-center justify-between mb-5">
            <span className="text-base font-bold text-foreground">Edit Column</span>
            <button onClick={() => { setColumnEditOpen(false); closeColumnEdit(); }} className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-4">
            <div>
              <label className="text-[10px] font-bold text-muted-foreground uppercase mb-1 block">Name</label>
              <input
                autoFocus
                value={columnEditName}
                onChange={e => setColumnEditName(e.target.value)}
                className="w-full bg-muted/30 border border-border rounded-xl p-2.5 text-sm text-foreground focus:ring-2 focus:ring-primary/20 outline-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-muted-foreground uppercase mb-1 block">Color</label>
              <div className="flex flex-wrap gap-2">
                {COLUMN_COLORS.map(c => (
                  <button
                    key={c}
                    onClick={() => setColumnEditColor(c)}
                    className={`w-7 h-7 rounded-full border-2 transition-all hover:scale-110 ${columnEditColor === c ? 'border-foreground ring-2 ring-primary/30' : 'border-transparent'}`}
                    style={{ backgroundColor: c }}
                    aria-label={`Use colour ${c}`}
                  />
                ))}
              </div>
              <CustomColorPicker
                className="mt-3"
                value={columnEditColor && columnEditColor.startsWith('#') ? columnEditColor : ''}
                onChange={hex => setColumnEditColor(hex)}
                presets={COLUMN_COLORS}
              />
            </div>
            <div>
              <label className="text-[10px] font-bold text-muted-foreground uppercase mb-1 block">Icon</label>
              <div className="flex gap-2">
                <input
                  value={columnEditIcon}
                  onChange={e => setColumnEditIcon(e.target.value)}
                  placeholder="e.g. 📁 or 🚀"
                  className="flex-1 bg-muted/30 border border-border rounded-xl p-2.5 text-sm text-foreground focus:ring-2 focus:ring-primary/20 outline-none"
                />
                <button
                  onClick={() => { updateColumn(column.id, { title: columnEditName.trim() || column.title, color: columnEditColor, icon: columnEditIcon || undefined }); setColumnEditOpen(false); closeColumnEdit(); }}
                  className="px-5 py-2.5 bg-foreground text-background text-sm font-bold rounded-xl hover:opacity-90 transition-opacity"
                >
                  Save
                </button>
              </div>
            </div>
            {canEdit && (
              <div className="pt-1">
                <div className="relative group/coldel">
                  <button
                    type="button"
                    onClick={requestDeleteColumn}
                    disabled={!canDeleteColumn}
                    aria-disabled={!canDeleteColumn}
                    className="w-full flex items-center justify-center gap-2 rounded-xl border border-destructive/30 px-4 py-2.5 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
                  >
                    <Trash2 className="w-4 h-4 flex-shrink-0" />
                    <span className="truncate">Delete column</span>
                  </button>
                  {!canDeleteColumn && (
                    <div
                      role="tooltip"
                      className="pointer-events-none absolute left-1/2 bottom-full mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-3 py-1.5 text-xs text-popover-foreground shadow-md opacity-0 transition-opacity duration-150 group-hover/coldel:opacity-100"
                    >
                      {column.projectId != null ? 'A project needs at least one column' : 'A board needs at least one column'}
                    </div>
                  )}
                </div>
                {!canDeleteColumn && canEdit && (
                  <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
                    {column.projectId != null ? 'A project needs at least one column, so the last one can’t be deleted.' : 'A board needs at least one column, so the last one can’t be deleted.'}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>,
      document.body
    )}
    {columnDeleteOpen && createPortal(
      <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" onClick={() => setColumnDeleteOpen(false)}>
        <div className="absolute inset-0 bg-background/80 backdrop-blur-sm animate-in fade-in-0 duration-150" />
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={`col-del-title-${column.id}`}
          className="relative w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl animate-in fade-in-0 zoom-in-95 duration-200"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-destructive/10 flex items-center justify-center flex-shrink-0">
              <Trash2 className="w-5 h-5 text-destructive" />
            </div>
            <div className="min-w-0">
              <h3 id={`col-del-title-${column.id}`} className="text-sm font-bold text-foreground truncate">Delete "{column.title}"?</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                This column has {columnItemCount} {columnItemCount === 1 ? 'item' : 'items'}. Choose where to move {columnItemCount === 1 ? 'it' : 'them'} before the column is deleted.
              </p>
            </div>
          </div>
          <label className="text-[10px] font-bold text-muted-foreground uppercase mb-1 block">Move items to</label>
          <CustomSelect
            ariaLabel="Destination column"
            value={columnDeleteTarget}
            onChange={setColumnDeleteTarget}
            options={siblingColumns.map(c => ({ value: c.id, label: c.title || 'Untitled column', dotColor: c.color }))}
            size="sm"
          />
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setColumnDeleteOpen(false)}
              className="px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-all"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!columnDeleteTarget}
              onClick={() => finishDeleteColumn(columnDeleteTarget)}
              className="px-4 py-2 text-sm font-bold bg-destructive text-destructive-foreground rounded-lg hover:bg-destructive/90 transition-all disabled:opacity-50"
            >
              Move & delete
            </button>
          </div>
        </div>
      </div>,
      document.body
    )}
    </>
  );
};

export default BoardColumn;
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import './CreateTaskModal.css';
import { notifyToast as appToast } from '@/components/shared/confirmDialog';
import { useNavigate } from 'react-router-dom';
import { useBoardContext } from '@/context/BoardContext';
import { useAuth } from '@/context/AuthContext';
import { PLAN_LIMITS, normalizePlanTier, getLimitButtonProps } from '@/lib/planLimits';
import {
  Attachment,
  Column,
  Label,
  LabelColor,
  LABEL_COLORS,
  Priority,
  PRIORITY_CONFIG,
  Task,
  TaskStatus,
  TaskTemplate,
  ChecklistItem,
} from '@/types/board';
import { CircleToggle, SquareToggle } from '@/components/ToggleComponents';
import { useDeepFocus } from '@/hooks/useDeepFocus';
import { Plus, Sparkles, Star, Trash2, X, Tag, Image, Paperclip, GripVertical, ChevronDown, ChevronUp, Save, FolderKanban, Brain, Lock, Globe, KeyRound, CheckCircle2, ShieldCheck, Loader2, Compass } from 'lucide-react';
import { DEFAULT_TEMPLATE_TAGS } from '../../shared/defaultTemplates';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CustomDatePicker, CustomTimePicker } from '@/components/shared/CustomPickers';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { createTag, deleteTag, updateTag, fetchTags, type SharedTag } from '@/services/tagService';
import { fetchTemplates as fetchTaskTemplates, fetchTemplateByCode as fetchTaskTemplateByCode, createTemplate as createTaskTemplate, updateTemplate as updateTaskTemplate, deleteTemplate as deleteTaskTemplateApi } from '@/services/taskTemplateService';
import { fetchNoteTemplates, fetchNoteTemplateByCode, createNoteTemplate } from '@/services/noteTemplateService';
import CopyShareCode from '@/components/CopyShareCode';
import TagsModal from '@/components/shared/TagsModal';
import { fileToDataUrl as fileToDataUrlShared } from '@/lib/fileDataUrl';
import { convertDraftImagesBatch } from '@/lib/attachmentUpload';
import DraggableImageGrid from '@/components/shared/DraggableImageGrid';
import DraftFileList from '@/components/shared/DraftFileList';
import { readDraftSections, writeDraftSections } from '@/lib/taskSectionState';
import AutoGrowTextarea from '@/components/shared/AutoGrowTextarea';
import ExpandableRowText from '@/components/shared/ExpandableRowText';
import { useDelayedUploading } from '@/hooks/useDelayedUploading';

type NewTaskSubtaskDraft = {
  id: string;
  text: string;
  durationMinutes: number;
};

export type CreateTaskInitialValues = {
  title?: string;
  description?: string;
  priority?: Priority;
  status?: TaskStatus;
  startDate?: string;
  startTime?: string;
  dueDate?: string;
  dueTime?: string;
  duration?: number;
  columnId?: string;
  subtasks?: Array<{ text: string; durationMinutes: number }>;
  checklistItems?: string[];
  labels?: Label[];
  files?: File[];
  images?: Attachment[];
};

export type CreateTaskModalProps = {
  open: boolean;
  onClose: () => void;
  defaultColumnId?: string;
  defaultProjectId?: number | null;
  initialValues?: CreateTaskInitialValues | null;
  initialAI?: boolean;
  columnsOverride?: Column[];
  onCreateItem?: (columnId: string, title: string, details: Partial<Task>) => void;
  tasksOverride?: Task[];
  onUpdateItem?: (taskId: string, updates: Partial<Task>) => void;
  templateMode?: boolean;
  onCreateTemplate?: (details: { name: string; title: string; description: string; priority: Priority; duration: number; startDate?: string; startTime?: string; dueDate?: string; dueTime?: string; projectId: number | null; columnId?: string; labels: Label[]; subtasks: Array<{ text: string; durationMinutes: number }>; checklists: any[]; images: Attachment[]; attachments: any[] }) => Promise<void> | void;
  hideSubtasks?: boolean;
  variant?: 'task' | 'note';
  /** Edit Template mode: same layout as Create Task, title "Edit Template", no AI Builder. */
  editTemplateMode?: boolean;
  editTemplateInitial?: {
    name?: string;
    title?: string;
    description?: string;
    priority?: Priority;
    duration?: number;
    startDate?: string;
    startTime?: string;
    dueDate?: string;
    dueTime?: string;
    projectId?: number | null;
    columnId?: string;
    labels?: Label[];
    subtasks?: Array<{ text: string; durationMinutes: number }>;
    checklistItems?: string[];
    checklists?: any[];
    images?: Attachment[];
    attachments?: any[];
    templateTags?: string[];
    isPublic?: boolean;
    shareCode?: string | null;
  } | null;
  onUpdateTemplate?: (details: { name: string; title: string; description: string; priority: Priority; duration: number; startDate?: string; startTime?: string; dueDate?: string; dueTime?: string; projectId: number | null; columnId?: string; labels: Label[]; subtasks: Array<{ text: string; durationMinutes: number }>; checklists: any[]; images: Attachment[]; attachments: any[]; templateTags?: string[]; isPublic?: boolean }) => Promise<void> | void;
  /** Persist a visibility change immediately from the Edit Template permissions panel. */
  onUpdateTemplateVisibility?: (isPublic: boolean) => Promise<TaskTemplate | void> | TaskTemplate | void;
  /** Persist default template category tags immediately from the Edit Template permissions panel. */
  onUpdateTemplateTags?: (templateTags: string[]) => Promise<TaskTemplate | void> | TaskTemplate | void;
};

type ProjectMeta = {
  id: number;
  name: string;
  color: string;
  description: string;
  archived?: boolean;
};

type AIGeneratedTask = {
  title: string;
  description: string;
  priority: Priority;
  startDate: string | null;
  startTime: string | null;
  dueDate: string | null;
  dueTime: string | null;
  duration: number | null;
  group: string | null;
  status: TaskStatus;
  subtasks: Array<{ text: string; durationMinutes: number }>;
  checklistItems: string[];
};

const TAG_COLOR_OPTIONS: LabelColor[] = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'];
const randomTagColor = (): LabelColor =>
  TAG_COLOR_OPTIONS[Math.floor(Math.random() * TAG_COLOR_OPTIONS.length)] || 'blue';

const normalizeTagName = (value: string) => value.trim().replace(/\s+/g, ' ');

const fileToDataUrl = (file: File): Promise<string> => fileToDataUrlShared(file);

const imageToDataUrl = (file: File): Promise<string> => fileToDataUrlShared(file);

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

const PremiumGate: React.FC<{
  title: string;
  description: string;
  icon?: React.ReactNode;
}> = ({ title, description, icon }) => (
  <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
    <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center mb-3">
      {icon || <Star className="w-6 h-6 text-primary" />}
    </div>
    <h4 className="text-sm font-semibold text-foreground mb-1">{title}</h4>
    <p className="text-xs text-muted-foreground mb-4 max-w-xs">{description}</p>
    <button
      onClick={() => window.location.href = '/pricing'}
      className="px-4 py-2 text-xs font-bold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-all"
    >
      Subscribe to Unlock
    </button>
  </div>
);

const CreateTaskModal: React.FC<CreateTaskModalProps> = ({
  open,
  onClose,
  defaultColumnId,
  defaultProjectId,
  initialValues,
  initialAI,
  columnsOverride,
  onCreateItem,
  tasksOverride,
  onUpdateItem,
  templateMode,
  onCreateTemplate,
  hideSubtasks,
  variant = 'task',
  editTemplateMode,
  editTemplateInitial,
  onUpdateTemplate,
  onUpdateTemplateVisibility,
  onUpdateTemplateTags,
}) => {
  const isNote = variant === 'note';
  const noun = isNote ? 'Note' : 'Task';
  const personalBoardValue = isNote ? 'my-notes' : 'my-tasks';
  const personalBoardLabel = isNote ? 'My Notes' : 'My Tasks';
  const aiBuilderTitle = isNote ? 'AI Note Builder' : 'AI Task Builder';
  const fetchTemplates = isNote ? fetchNoteTemplates : fetchTaskTemplates;
  const fetchTemplateByCode = isNote ? fetchNoteTemplateByCode : fetchTaskTemplateByCode;
  const createTemplate = isNote ? createNoteTemplate : createTaskTemplate;
  const { board, addTask, updateTask, ensureProjectColumns } = useBoardContext();
  const availableColumns = columnsOverride ?? board.columns;
  const createItem = onCreateItem ?? addTask;
  const existingTasks = tasksOverride ?? board.tasks;
  const updateExisting = onUpdateItem ?? updateTask;
  const { user } = useAuth();
  const navigate = useNavigate();
  const { open: openDeepFocus } = useDeepFocus();

  const planTier = normalizePlanTier(user?.subscriptionTier);
  const isPremium = planTier === 'pro' || planTier === 'premium';
  const isPro = planTier === 'pro';
  const maxSubtasks = PLAN_LIMITS.subtasksPerTask[planTier];
  const maxChecklist = PLAN_LIMITS.checklistItemsPerTask[planTier];
  const maxTemplates = isNote ? PLAN_LIMITS.noteTemplates[planTier] : PLAN_LIMITS.taskTemplates[planTier];
  const maxFileCount = isPro ? 25 : 15;
  const maxImageCount = isPro ? 25 : 15;
  const maxFileSizeBytes = isPro ? 25 * 1024 * 1024 : 10 * 1024 * 1024;

  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [sharedTags, setSharedTags] = useState<SharedTag[]>([]);

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDescription, setNewTaskDescription] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<Priority>('none');
  const [newTaskStatus, setNewTaskStatus] = useState<TaskStatus>('to_do');
  const [newTaskStartDate, setNewTaskStartDate] = useState('');
  const [newTaskStartTime, setNewTaskStartTime] = useState('');
  const [newTaskDueDate, setNewTaskDueDate] = useState('');
  const [newTaskDueTime, setNewTaskDueTime] = useState('');
  const [newTaskDuration, setNewTaskDuration] = useState<number>(60);
  const [newTaskColumnId, setNewTaskColumnId] = useState<string>('');
  const [newTaskProjectId, setNewTaskProjectId] = useState<number | ''>('');
  const currentProjectColumns = useMemo(() => {
    if (newTaskProjectId === '') return [];
    const pid = Number(newTaskProjectId);
    const existing = availableColumns
      .filter(col => col.projectId === pid)
      .sort((a, b) => a.order - b.order);
    if (existing.length > 0) return existing;
    return [
      { id: `col-proj-${pid}-to-do`, title: 'To Do', order: 0, color: 'hsl(var(--muted-foreground))', projectId: pid },
      { id: `col-proj-${pid}-in-progress`, title: 'In Progress', order: 1, color: 'hsl(var(--muted-foreground))', projectId: pid },
      { id: `col-proj-${pid}-done`, title: 'Done', order: 2, color: 'hsl(var(--muted-foreground))', projectId: pid },
    ];
  }, [availableColumns, newTaskProjectId]);

  const [newTaskSubtasks, setNewTaskSubtasks] = useState<NewTaskSubtaskDraft[]>([]);
  const [newSubtaskText, setNewSubtaskText] = useState('');
  const [newSubtaskDuration, setNewSubtaskDuration] = useState<number>(10);
  const [editingDraftSubtaskId, setEditingDraftSubtaskId] = useState<string | null>(null);
  const [editingDraftSubtaskText, setEditingDraftSubtaskText] = useState('');
  const [editingDraftSubtaskDuration, setEditingDraftSubtaskDuration] = useState<number>(0);

  const [newChecklistItems, setNewChecklistItems] = useState<{id: string; text: string}[]>([]);
  const [newChecklistText, setNewChecklistText] = useState('');
  const [newChecklistLists, setNewChecklistLists] = useState<{id: string; title: string; items: {id: string; text: string; completed: boolean}[]}[]>([]);
  const [newChecklistTitle, setNewChecklistTitle] = useState('');
  const [perChecklistInput, setPerChecklistInput] = useState<Record<string, string>>({});
  const totalChecklistCount = useMemo(
    () => newChecklistItems.length + newChecklistLists.reduce((acc, l) => acc + l.items.length, 0),
    [newChecklistItems, newChecklistLists]
  );
  const isChecklistLimitReached = totalChecklistCount >= maxChecklist;
  const [collapsedDraftChecklists, setCollapsedDraftChecklists] = useState<Set<string>>(new Set());
  const [editingDraftChecklistId, setEditingDraftChecklistId] = useState<string | null>(null);
  const [editingDraftChecklistTitle, setEditingDraftChecklistTitle] = useState('');
  const [editingDraftChecklistIndex, setEditingDraftChecklistIndex] = useState<number | null>(null);
  const [editingDraftChecklistText, setEditingDraftChecklistText] = useState('');
  const [editingDraftChecklistItemKey, setEditingDraftChecklistItemKey] = useState<{listId: string; itemId: string} | null>(null);

  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [newTaskImages, setNewTaskImages] = useState<Attachment[]>([]);
  const [newTaskLabels, setNewTaskLabels] = useState<Label[]>([]);
  const [newTagPickerOpen, setNewTagPickerOpen] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState<LabelColor>(randomTagColor());
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editingTagName, setEditingTagName] = useState('');

  // Section open/closed state is remembered across modal sessions — closing
  // Sub-tasks (or Checklist/Attachments/Images) keeps it closed next time.
  const [draftSubtasksCollapsed, setDraftSubtasksCollapsed] = useState(() => readDraftSections().subtasks ?? false);
  const [draftChecklistCollapsed, setDraftChecklistCollapsed] = useState(() => readDraftSections().checklists ?? false);
  const [draftAttachmentsCollapsed, setDraftAttachmentsCollapsed] = useState(() => readDraftSections().attachments ?? false);
  const [draftImagesCollapsed, setDraftImagesCollapsed] = useState(() => readDraftSections().images ?? false);

  useEffect(() => {
    writeDraftSections({
      subtasks: draftSubtasksCollapsed,
      checklists: draftChecklistCollapsed,
      attachments: draftAttachmentsCollapsed,
      images: draftImagesCollapsed,
    });
  }, [draftSubtasksCollapsed, draftChecklistCollapsed, draftAttachmentsCollapsed, draftImagesCollapsed]);
  const { uploading: uploadingFiles, showUploading: showUploadingFiles, setUploading: setUploadingFiles } = useDelayedUploading();
  const { uploading: uploadingImages, showUploading: showUploadingImages, setUploading: setUploadingImages } = useDelayedUploading();
  const [savingItem, setSavingItem] = useState(false);

  const [aiBuilderOpen, setAiBuilderOpen] = useState(false);
  const [aiBuilderInput, setAiBuilderInput] = useState('');
  const [aiBuilderLoading, setAiBuilderLoading] = useState(false);
  const [aiBuilderError, setAiBuilderError] = useState('');
  const [aiBuilderFilesCollapsed, setAiBuilderFilesCollapsed] = useState(false);
  const [aiBuilderImagesCollapsed, setAiBuilderImagesCollapsed] = useState(false);

  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [loadTemplateOpen, setLoadTemplateOpen] = useState(false);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  useEffect(() => {
    if (saveTemplateOpen || loadTemplateOpen) {
      fetchTemplates().then(setTemplates).catch(() => {});
    }
  }, [saveTemplateOpen, loadTemplateOpen]);
  const [templateListLoading, setTemplateListLoading] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateError, setTemplateError] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  // Save-as-template: Public templates get a redeemable share code; Private do not.
  const [templateVisibility, setTemplateVisibility] = useState<'public' | 'private'>('private');
  const [templateTags, setTemplateTags] = useState<string[]>([]);
  const [savedShareCode, setSavedShareCode] = useState<string | null>(null);
  // Load-template: redeem someone else's public share code.
  const [templateCode, setTemplateCode] = useState('');
  const [codeApplying, setCodeApplying] = useState(false);
  const [codeError, setCodeError] = useState('');

  // Edit Template → Permissions panel (separate from save-as-template above).
  const [editTemplateVisibility, setEditTemplateVisibility] = useState<'public' | 'private'>('private');
  const [editTemplateShareCode, setEditTemplateShareCode] = useState<string | null>(null);
  const [editTemplateTags, setEditTemplateTags] = useState<string[]>([]);
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [visibilityError, setVisibilityError] = useState('');
  const [dragOverDraftFiles, setDragOverDraftFiles] = useState(false);
  const [dragOverDraftImages, setDragOverDraftImages] = useState(false);

  const allTags = useMemo<Label[]>(() => {
    const byName = new Map<string, Label>();
    existingTasks.forEach(task => task.labels.forEach(label => {
      const key = normalizeTagName(label.name).toLowerCase();
      if (!byName.has(key)) byName.set(key, label);
    }));
    sharedTags.forEach(tag => {
      const label = sharedTagToLabel(tag);
      const key = normalizeTagName(label.name).toLowerCase();
      byName.set(key, label);
    });
    return Array.from(byName.values());
  }, [existingTasks, sharedTags]);

  const renameTagEverywhere = async (tagId: string, newName: string) => {
    const name = normalizeTagName(newName);
    if (!name) return;

    if (tagId.startsWith(SHARED_TAG_PREFIX)) {
      const sharedTagId = Number(tagId.slice(SHARED_TAG_PREFIX.length));
      if (!Number.isNaN(sharedTagId)) {
        try {
          const updated = await updateTag(sharedTagId, { name });
          setSharedTags(prev => prev.map(tag => tag.id === sharedTagId ? { ...tag, name: updated.name } : tag));
        } catch (error) {
          console.error('Failed to rename shared tag:', error);
          return;
        }
      }
    }

    existingTasks.forEach(task => {
      if (task.labels.some(label => label.id === tagId)) {
        updateExisting(task.id, { labels: task.labels.map(label => label.id === tagId ? { ...label, name } : label) });
      }
    });
    setNewTaskLabels(prev => prev.map(label => label.id === tagId ? { ...label, name } : label));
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
          return;
        }
      }
    }

    existingTasks.forEach(task => {
      if (task.labels.some(label => label.id === tagId)) {
        updateExisting(task.id, { labels: task.labels.map(label => label.id === tagId ? { ...label, color } : label) });
      }
    });
    setNewTaskLabels(prev => prev.map(label => label.id === tagId ? { ...label, color } : label));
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
          return;
        }
      }
    }

    existingTasks.forEach(task => {
      if (task.labels.some(label => label.id === tagId)) {
        updateExisting(task.id, { labels: task.labels.filter(label => label.id !== tagId) });
      }
    });
    setNewTaskLabels(prev => prev.filter(label => label.id !== tagId));
  };

  // Every project the user owns or is a member of (GET /api/projects returns
  // both). Archived ones are hidden unless already selected; the selected
  // project is always listed so the trigger never renders blank.
  const selectableProjects = useMemo<ProjectMeta[]>(() => {
    const list = projects.filter(p => !p.archived || p.id === newTaskProjectId);
    if (newTaskProjectId !== '' && !list.some(p => p.id === newTaskProjectId)) {
      list.unshift({ id: Number(newTaskProjectId), name: 'Current project', color: '', description: '' });
    }
    return list;
  }, [projects, newTaskProjectId]);

  // Keep the column valid for the chosen project: pick its first column when
  // none (or a column from another board) is selected.
  useEffect(() => {
    if (!open || newTaskProjectId === '') return;
    if (currentProjectColumns.some(c => c.id === newTaskColumnId)) return;
    const first = currentProjectColumns[0]?.id;
    if (first) setNewTaskColumnId(first);
  }, [open, newTaskProjectId, newTaskColumnId, currentProjectColumns]);

  const newSubtaskTotal = newTaskSubtasks.reduce((s, st) => s + st.durationMinutes, 0);
  const newSubtaskRemaining = newTaskDuration - newSubtaskTotal;

  useEffect(() => {
    if (!open) return;
    setNewTaskColumnId(defaultColumnId || '');
    setNewTaskProjectId(defaultProjectId === undefined ? '' : defaultProjectId ?? '');
    const loadProjects = async () => {
      try {
        const response = await fetch('/api/projects', { credentials: 'include' });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json().catch(() => ({}));
        setProjects(Array.isArray(data.projects) ? data.projects : []);
      } catch {
        setProjects([]);
      }
    };
    const loadSharedTags = async () => {
      try {
        setSharedTags(await fetchTags());
      } catch {
        setSharedTags([]);
      }
    };
    loadProjects();
    loadSharedTags();
  }, [open, defaultColumnId, defaultProjectId]);

  const resetTaskDraft = () => {
    setNewTaskTitle('');
    setNewTaskDescription('');
    setNewTaskPriority('none');
    setNewTaskStatus('to_do');
    setNewTaskStartDate('');
    setNewTaskStartTime('');
    setNewTaskDueDate('');
    setNewTaskDueTime('');
    setNewTaskDuration(60);
    setNewTaskColumnId(defaultColumnId || '');
    setNewTaskProjectId(defaultProjectId === undefined ? '' : defaultProjectId ?? '');
    setNewTaskSubtasks([]);
    setNewSubtaskText('');
    setNewSubtaskDuration(10);
    setNewChecklistItems([]);
    setNewChecklistText('');
    setNewChecklistLists([]);
    setNewChecklistTitle('');
    setPerChecklistInput({});
    setCollapsedDraftChecklists(new Set());
    setEditingDraftChecklistId(null);
    setEditingDraftChecklistTitle('');
    setEditingDraftChecklistIndex(null);
    setEditingDraftChecklistText('');
    setNewFiles([]);
    setNewTaskImages([]);
    setNewTaskLabels([]);
    setNewTagPickerOpen(false);
    setEditingDraftSubtaskId(null);
    setEditingDraftSubtaskText('');
    setEditingDraftSubtaskDuration(0);
    setAiBuilderOpen(false);
    setAiBuilderInput('');
    setAiBuilderLoading(false);
    setAiBuilderError('');
    setTemplateMenuOpen(false);
    setSaveTemplateOpen(false);
    setLoadTemplateOpen(false);
    setTemplateName('');
    setTemplateError('');
    setEditTemplateVisibility('private');
    setEditTemplateShareCode(null);
    setEditTemplateTags([]);
    setTemplateTags([]);
    setVisibilityError('');
  };

  useEffect(() => {
    if (!open) return;
    resetTaskDraft();
    if (initialValues) {
      if (initialValues.title != null) setNewTaskTitle(initialValues.title);
      if (initialValues.description != null) setNewTaskDescription(initialValues.description);
      if (initialValues.priority != null) setNewTaskPriority(initialValues.priority);
      if (initialValues.status != null) setNewTaskStatus(initialValues.status);
      if (initialValues.startDate != null) setNewTaskStartDate(initialValues.startDate);
      if (initialValues.startTime != null) setNewTaskStartTime(initialValues.startTime);
      if (initialValues.dueDate != null) setNewTaskDueDate(initialValues.dueDate);
      if (initialValues.dueTime != null) setNewTaskDueTime(initialValues.dueTime);
      if (initialValues.duration != null) setNewTaskDuration(initialValues.duration);
      if (initialValues.columnId != null) setNewTaskColumnId(initialValues.columnId);
      if (initialValues.subtasks) {
        setNewTaskSubtasks(initialValues.subtasks.map(st => ({ id: crypto.randomUUID(), text: st.text, durationMinutes: st.durationMinutes })));
      }
      if (initialValues.checklistItems) {
        setNewChecklistItems(initialValues.checklistItems.map(text => ({ id: crypto.randomUUID(), text })));
      }
      if (initialValues.labels) setNewTaskLabels(initialValues.labels);
      if (initialValues.files) setNewFiles(initialValues.files);
      if (initialValues.images) setNewTaskImages(initialValues.images);
    }
    // Edit Template: prefill the exact same creation layout with existing values.
    if (editTemplateMode && editTemplateInitial) {
      const t = editTemplateInitial;
      if (t.name != null) setTemplateName(t.name);
      if (t.title != null) setNewTaskTitle(t.title);
      if (t.description != null) setNewTaskDescription(t.description);
      if (t.priority != null) setNewTaskPriority(t.priority);
      if (t.duration != null) setNewTaskDuration(t.duration);
      if (t.startDate != null) setNewTaskStartDate(t.startDate);
      if (t.startTime != null) setNewTaskStartTime(t.startTime);
      if (t.dueDate != null) setNewTaskDueDate(t.dueDate);
      if (t.dueTime != null) setNewTaskDueTime(t.dueTime);
      if (t.projectId !== undefined) setNewTaskProjectId(t.projectId === null ? '' : t.projectId);
      if (t.columnId != null) setNewTaskColumnId(t.columnId);
      if (t.labels) setNewTaskLabels(t.labels);
      if (t.subtasks) setNewTaskSubtasks(t.subtasks.map(st => ({ id: crypto.randomUUID(), text: st.text, durationMinutes: st.durationMinutes })));
      if (t.checklistItems) setNewChecklistItems(t.checklistItems.map(text => ({ id: crypto.randomUUID(), text })));
      if (t.checklists && Array.isArray(t.checklists)) {
        const flatItems: { id: string; text: string }[] = [];
        const lists: { id: string; title: string; items: { id: string; text: string; completed: boolean }[] }[] = [];
        for (const cl of t.checklists) {
          if (!cl) continue;
          if (typeof cl === 'string') { flatItems.push({ id: crypto.randomUUID(), text: cl }); continue; }
          const items = Array.isArray((cl as any).items) ? (cl as any).items.map((it: any) => typeof it === 'string' ? { id: crypto.randomUUID(), text: it, completed: false } : { id: (it as any).id || crypto.randomUUID(), text: (it as any).text || '', completed: !!(it as any).completed }) : [];
          if ((cl as any).title === 'Checklist' && lists.length === 0 && flatItems.length === 0) {
            for (const it of items) flatItems.push({ id: it.id, text: it.text });
          } else {
            lists.push({ id: (cl as any).id || crypto.randomUUID(), title: (cl as any).title || 'Checklist', items });
          }
        }
        if (flatItems.length) setNewChecklistItems(flatItems);
        if (lists.length) setNewChecklistLists(lists);
      }
      if (t.images) setNewTaskImages(t.images);
      setEditTemplateTags(Array.isArray(t.templateTags) ? t.templateTags : []);
      setEditTemplateVisibility(t.isPublic ? 'public' : 'private');
      setEditTemplateShareCode(t.shareCode ?? null);
    }
    if (initialAI) setAiBuilderOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const addSubtaskDraft = () => {
    if (!newSubtaskText.trim()) return;
    setNewTaskSubtasks(prev => [
      ...prev,
      { id: crypto.randomUUID(), text: newSubtaskText.trim(), durationMinutes: Math.max(0, Number(newSubtaskDuration) || 0) },
    ]);
    setNewSubtaskText('');
    setNewSubtaskDuration(10);
  };

  const addChecklistDraft = () => {
    if (!newChecklistText.trim()) return;
    setNewChecklistItems(prev => [...prev, { id: crypto.randomUUID(), text: newChecklistText.trim() }]);
    setNewChecklistText('');
  };

  const removeNewFile = (file: File) => {
    setNewFiles(prev => {
      const index = prev.indexOf(file);
      if (index === -1) return prev;
      const next = [...prev];
      next.splice(index, 1);
      return next;
    });
  };

  const addDraftChecklist = () => {
    if (!newChecklistTitle.trim()) return;
    setNewChecklistLists(prev => [...prev, { id: crypto.randomUUID(), title: newChecklistTitle.trim(), items: [] }]);
    setNewChecklistTitle('');
  };

  const addDraftChecklistItem = (listId: string) => {
    const text = perChecklistInput[listId] ?? '';
    if (!text.trim()) return;
    setNewChecklistLists(prev => prev.map(l => l.id === listId ? { ...l, items: [...l.items, { id: crypto.randomUUID(), text: text.trim(), completed: false }] } : l));
    setPerChecklistInput(prev => ({ ...prev, [listId]: '' }));
  };

  const handleDraftReorder = useCallback((result: DropResult) => {
    if (!result.destination) return;
    if (result.source.droppableId === 'draft-subtasks') {
      setNewTaskSubtasks(prev => {
        const items = Array.from(prev);
        const [removed] = items.splice(result.source.index, 1);
        items.splice(result.destination.index, 0, removed);
        return items;
      });
    } else if (result.source.droppableId === 'draft-checklist') {
      setNewChecklistItems(prev => {
        const items = Array.from(prev);
        const [removed] = items.splice(result.source.index, 1);
        items.splice(result.destination.index, 0, removed);
        return items;
      });
    } else if (result.source.droppableId === 'draft-checklist-lists') {
      setNewChecklistLists(prev => {
        const items = Array.from(prev);
        const [removed] = items.splice(result.source.index, 1);
        items.splice(result.destination.index, 0, removed);
        return items;
      });
    } else {
      const srcListId = result.source.droppableId.replace('draft-checklist-items-', '');
      const dstListId = result.destination.droppableId.replace('draft-checklist-items-', '');
      if (srcListId === dstListId) {
        setNewChecklistLists(prev => prev.map(l => {
          if (l.id !== srcListId) return l;
          const items = Array.from(l.items);
          const [removed] = items.splice(result.source.index, 1);
          items.splice(result.destination.index, 0, removed);
          return { ...l, items };
        }));
      } else {
        let movedItem: { id: string; text: string; completed: boolean } | null = null;
        setNewChecklistLists(prev => {
          const next = prev.map(l => {
            if (l.id === srcListId) {
              const items = Array.from(l.items);
              movedItem = items.splice(result.source.index, 1)[0];
              return { ...l, items };
            }
            return l;
          });
          if (!movedItem) return prev;
          return next.map(l => {
            if (l.id === dstListId) {
              const items = Array.from(l.items);
              items.splice(result.destination.index, 0, movedItem!);
              return { ...l, items };
            }
            return l;
          });
        });
      }
    }
  }, []);

  const createSharedTaskLabel = async (name: string, color: LabelColor): Promise<Label> => {
    const tag = await createTag({ name, color });
    setSharedTags(prev => prev.some(t => t.id === tag.id) ? prev : [...prev, tag]);
    return sharedTagToLabel(tag);
  };

  // Apply a template to the current draft (used by both the list and share-code entry).
  const applyTemplate = (tmpl: TaskTemplate) => {
    setNewTaskTitle(tmpl.title || '');
    setNewTaskDescription(tmpl.description || '');
    setNewTaskPriority(tmpl.priority || 'none');
    setNewTaskDuration(tmpl.duration || 0);
    setNewTaskStartDate(tmpl.startDate || '');
    setNewTaskStartTime(tmpl.startTime || '');
    setNewTaskDueDate(tmpl.dueDate || '');
    setNewTaskDueTime(tmpl.dueTime || '');
    if (tmpl.projectId) {
      setNewTaskProjectId(Number(tmpl.projectId) || '');
      setNewTaskColumnId(tmpl.columnId || '');
    }
    if (tmpl.labels) setNewTaskLabels(tmpl.labels);
    if (tmpl.subtasks) setNewTaskSubtasks(tmpl.subtasks.map(st => ({ id: crypto.randomUUID(), text: st.text, durationMinutes: (st as any).durationMinutes || 0 })));
  };

  const applyTemplateByCode = async () => {
    const code = templateCode.trim();
    if (!code || codeApplying) return;
    setCodeApplying(true);
    setCodeError('');
    try {
      const tmpl = await fetchTemplateByCode(code);
      applyTemplate(tmpl);
      setTemplateCode('');
      setLoadTemplateOpen(false);
    } catch (err: any) {
      setCodeError(err?.message || 'No template found for that code.');
    } finally {
      setCodeApplying(false);
    }
  };

  const changeEditTemplateVisibility = async (next: 'public' | 'private') => {
    if (!editTemplateMode || visibilityBusy || next === editTemplateVisibility) return;
    setVisibilityError('');
    if (!onUpdateTemplateVisibility) {
      setEditTemplateVisibility(next);
      if (next === 'private') setEditTemplateShareCode(null);
      return;
    }
    setVisibilityBusy(true);
    try {
      const saved = await onUpdateTemplateVisibility(next === 'public');
      const savedTemplate = (saved && typeof saved === 'object') ? saved as TaskTemplate : null;
      const isPublic = savedTemplate ? !!savedTemplate.isPublic : next === 'public';
      setEditTemplateVisibility(isPublic ? 'public' : 'private');
      setEditTemplateShareCode(isPublic ? (savedTemplate?.shareCode ?? null) : null);
    } catch (err: any) {
      setVisibilityError(err?.message || 'Could not update visibility. Please try again.');
    } finally {
      setVisibilityBusy(false);
    }
  };

  const toggleEditTemplateTag = async (tag: string) => {
    if (!editTemplateMode || visibilityBusy) return;
    const next = editTemplateTags.includes(tag)
      ? editTemplateTags.filter(t => t !== tag)
      : [...editTemplateTags, tag];
    setEditTemplateTags(next);
    if (!onUpdateTemplateTags) return;
    setVisibilityError('');
    try {
      const saved = await onUpdateTemplateTags(next);
      if (saved && typeof saved === 'object' && Array.isArray((saved as TaskTemplate).templateTags)) {
        setEditTemplateTags((saved as TaskTemplate).templateTags || next);
      }
    } catch (err: any) {
      setVisibilityError(err?.message || 'Could not update template tags.');
    }
  };

  // Legacy/safety net: a public template that has no share code yet.
  const generateEditTemplateShareCode = async () => {
    if (!onUpdateTemplateVisibility || visibilityBusy) return;
    setVisibilityError('');
    setVisibilityBusy(true);
    try {
      const saved = await onUpdateTemplateVisibility(true);
      const savedTemplate = (saved && typeof saved === 'object') ? saved as TaskTemplate : null;
      if (savedTemplate?.shareCode) {
        setEditTemplateShareCode(savedTemplate.shareCode);
      } else {
        setVisibilityError('Could not generate a share code. Please try again.');
      }
    } catch (err: any) {
      setVisibilityError(err?.message || 'Could not generate a share code. Please try again.');
    } finally {
      setVisibilityBusy(false);
    }
  };

  const createTask = async () => {
    if (!newTaskTitle.trim()) return;
    if ((templateMode || editTemplateMode) && !templateName.trim()) return;
    // When a project is selected the task must live in one of that project's
    // columns, otherwise project boards (which filter by both projectId and
    // column.projectId) will never show it.
    let targetColumnId = newTaskColumnId;
    if (newTaskProjectId !== '') {
      const pid = Number(newTaskProjectId);
      // A project the user has never opened has no columns yet; the picker
      // offers default ones (col-proj-<id>-*), so create them now. Before,
      // the guard below rejected those ids and the Create button silently
      // did nothing for such projects (and for every project in the Notes
      // variant, whose columns come from the tasks board).
      if (!availableColumns.some(c => c.projectId === pid) && ensureProjectColumns) {
        const created = ensureProjectColumns(pid);
        if (!created.some(c => c.id === targetColumnId)) targetColumnId = created[0]?.id ?? '';
      }
      // Stale/foreign column (e.g. a personal column id): fall back to the
      // project's first column instead of dropping the item.
      if (!currentProjectColumns.some(c => c.id === targetColumnId)) {
        targetColumnId = currentProjectColumns[0]?.id ?? targetColumnId;
      }
    } else {
      const personalCols = availableColumns
        .filter(c => c.projectId == null)
        .sort((a, b) => a.order - b.order);
      if (!personalCols.some(c => c.id === targetColumnId)) targetColumnId = personalCols[0]?.id ?? '';
    }
    if (!targetColumnId) targetColumnId = availableColumns[0]?.id;
    if (!targetColumnId) return;

    if ((templateMode && onCreateTemplate) || (editTemplateMode && onUpdateTemplate)) {
      const payload = {
        name: templateName.trim(),
        title: newTaskTitle.trim(),
        description: newTaskDescription,
        priority: newTaskPriority,
        duration: Math.max(0, Number(newTaskDuration) || 0),
        startDate: newTaskStartDate || undefined,
        startTime: newTaskStartTime || undefined,
        dueDate: newTaskDueDate || undefined,
        dueTime: newTaskDueTime || undefined,
        projectId: newTaskProjectId === '' ? null : Number(newTaskProjectId),
        columnId: targetColumnId || undefined,
        labels: newTaskLabels,
        subtasks: newTaskSubtasks.map(st => ({ text: st.text, durationMinutes: st.durationMinutes })),
        checklists: [
          ...(newChecklistItems.length
            ? [{ id: crypto.randomUUID(), title: 'Checklist', items: newChecklistItems.map(it => ({ id: it.id, text: it.text, completed: false })) }]
            : []),
          ...newChecklistLists.map(l => ({
            id: l.id,
            title: l.title,
            items: l.items.map(it => ({ id: it.id, text: it.text, completed: it.completed })),
          })),
        ],
        images: newTaskImages,
        attachments: [],
        templateTags: editTemplateMode ? editTemplateTags : [],
        ...(editTemplateMode ? { isPublic: editTemplateVisibility === 'public' } : {}),
      };
      if (editTemplateMode && onUpdateTemplate) {
        setSavingTemplate(true);
        try {
          await onUpdateTemplate(payload);
          onClose();
        } catch (err) {
          console.error('Failed to save template:', err);
          setTemplateError('Failed to save template. Please try again.');
        } finally {
          setSavingTemplate(false);
        }
      } else if (templateMode && onCreateTemplate) {
        setSavingTemplate(true);
        try {
          await onCreateTemplate(payload);
          onClose();
        } catch (err) {
          console.error('Failed to create template:', err);
          setTemplateError('Failed to create template. Please try again.');
        } finally {
          setSavingTemplate(false);
        }
      }
      return;
    }

    const taskId = crypto.randomUUID();
    setSavingItem(true);
    try {
      const attachmentUrls = await Promise.all(newFiles.map(f => fileToDataUrl(f)));

      createItem(targetColumnId, newTaskTitle.trim(), {
        id: taskId,
        description: newTaskDescription,
        status: 'to_do',
        priority: newTaskPriority,
        duration: Math.max(0, Number(newTaskDuration) || 0),
        startDate: newTaskStartDate || undefined,
        startTime: newTaskStartTime || undefined,
        dueDate: newTaskDueDate || undefined,
        dueTime: newTaskDueTime || undefined,
        projectId: newTaskProjectId === '' ? null : Number(newTaskProjectId),
        projectName:
          newTaskProjectId === ''
            ? undefined
            : projects.find(project => project.id === Number(newTaskProjectId))?.name || undefined,
        subtasks: newTaskSubtasks.map(st => ({
          id: st.id,
          text: st.text,
          completed: false,
          durationMinutes: st.durationMinutes,
        })),
        checklists: [
          ...(newChecklistItems.length
            ? [{ id: crypto.randomUUID(), title: 'Checklist', items: newChecklistItems.map(it => ({ id: it.id, text: it.text, completed: false })) }]
            : []),
          ...newChecklistLists.map(l => ({
            id: l.id,
            title: l.title,
            items: l.items.map(it => ({ id: it.id, text: it.text, completed: it.completed })),
          })),
        ],
        attachments: newFiles.map((file, i) => ({
          id: crypto.randomUUID(),
          taskId,
          fileName: file.name,
          fileType: file.type || 'application/octet-stream',
          fileSize: file.size,
          fileUrl: attachmentUrls[i],
          createdAt: new Date().toISOString(),
        })),
        labels: newTaskLabels,
        images: newTaskImages.map(img => ({
          id: img.id,
          taskId,
          fileName: img.fileName,
          fileType: img.fileType || 'image/png',
          fileSize: img.fileSize,
          fileUrl: img.fileUrl,
          createdAt: img.createdAt || new Date().toISOString(),
        })),
        completed: false,
        completedAt: undefined,
      });

      onClose();
    } finally {
      setSavingItem(false);
    }
  };

  const generateAITask = async () => {
    if (!aiBuilderInput.trim()) return;
    setAiBuilderLoading(true);
    setAiBuilderError('');
    try {
      const res = await fetch('/api/ai/task-builder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          input: aiBuilderInput,
          columns: availableColumns.map(c => ({ id: c.id, title: c.title })),
          attachedFiles: newFiles.map(f => f.name),
          attachedImages: newTaskImages.map(img => img.fileName),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to generate task');
      }
      const data: AIGeneratedTask = await res.json();

      setNewTaskTitle(data.title || '');
      setNewTaskDescription(data.description || '');
      setNewTaskPriority((data.priority as Priority) || 'none');
      setNewTaskStatus((data.status as TaskStatus) || 'to_do');
      setNewTaskStartDate(data.startDate || '');
      setNewTaskStartTime(data.startTime || '');
      setNewTaskDueDate(data.dueDate || '');
      setNewTaskDueTime(data.dueTime || '');
      setNewTaskDuration(data.duration || 60);

      if (data.group) {
        const matchedCol = availableColumns.find(c =>
          c.title.toLowerCase() === data.group!.toLowerCase()
        );
        if (matchedCol) setNewTaskColumnId(matchedCol.id);
      }

      setNewTaskSubtasks(
        (data.subtasks || []).map(st => ({
          id: crypto.randomUUID(),
          text: st.text,
          durationMinutes: st.durationMinutes || 0,
        }))
      );
      setNewChecklistItems((data.checklistItems || []).map(text => ({ id: crypto.randomUUID(), text })));

      setAiBuilderOpen(false);
      setAiBuilderInput('');
    } catch (err: any) {
      setAiBuilderError(err.message || 'Something went wrong');
    } finally {
      setAiBuilderLoading(false);
    }
  };

  if (!open) return null;
  const editorTitle = editTemplateMode ? 'Edit Template' : templateMode ? 'Create Template' : `Create ${noun}`;

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editorTitle}
        className="planner-editor-overlay fixed inset-0 z-50 flex items-end sm:items-start justify-center sm:p-4 md:p-8"
        onClick={() => onClose()}
      >
        <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" />
        <div
          className={editTemplateMode
            ? 'relative w-full max-w-6xl flex flex-col lg:flex-row items-stretch gap-3 sm:gap-4 max-h-[92dvh] overflow-y-auto lg:overflow-visible'
            : 'contents'}
          onClick={e => e.stopPropagation()}
        >
        <div
          className={editTemplateMode
            ? 'relative flex-1 min-w-0 bg-card border border-border rounded-2xl shadow-2xl lg:max-h-[92dvh] lg:overflow-y-auto'
            : 'planner-editor-panel relative w-full max-w-5xl bg-card border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl max-h-[92dvh] overflow-y-auto'}
        >
          <div className="planner-editor-header px-4 sm:px-5 py-4 border-b border-border flex items-center justify-between sticky top-0 bg-card z-10">
            <h2 className="min-w-0 text-base font-semibold text-foreground">{editorTitle}</h2>
            <div className="flex items-center gap-2">
              {!templateMode && !editTemplateMode && (
                <button
                  onClick={() => {
                    if (!isPro) {
                      navigate('/pricing');
                      return;
                    }
                    setAiBuilderOpen(true);
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg hover:bg-muted transition-all"
                  aria-label={aiBuilderTitle}
                  title={isPro ? aiBuilderTitle : `${aiBuilderTitle} (Pro feature — click to upgrade)`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI Builder</span>
                  {!isPro && <span className="text-[10px] font-bold text-amber-500">PRO</span>}
                </button>
              )}
              <button onClick={() => onClose()} className="p-1.5 rounded-lg hover:bg-muted" aria-label="Close">
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
          </div>

          {(templateMode || editTemplateMode) && (
            <div className="px-5 pt-5">
              <label className="text-xs font-semibold text-muted-foreground mb-1 block">Template name</label>
              <input
                autoFocus
                placeholder="e.g. Daily Standup Template"
                value={templateName}
                onChange={e => setTemplateName(e.target.value)}
                className="mt-1 w-full bg-muted/40 border border-border rounded-xl px-3 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              />
            </div>
          )}

          <div className="p-5 space-y-5">
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1 block">{noun} title</label>
              <input
                autoFocus
                value={newTaskTitle}
                onChange={e => setNewTaskTitle(e.target.value)}
                className="mt-1 w-full bg-muted/40 border border-border rounded-xl px-3 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
              />
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Priority</label>
                <Select value={newTaskPriority} onValueChange={value => setNewTaskPriority(value as Priority)}>
                  <SelectTrigger className="mt-1 w-full bg-muted/40 border border-border rounded-xl px-3 py-2.5 text-sm h-10">
                    <SelectValue placeholder="Select priority" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="urgent">Urgent</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="none">None</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {!isNote && (
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Estimated duration (minutes)</label>
                <input
                  type="number"
                  min={0}
                  value={newTaskDuration}
                  onChange={e => setNewTaskDuration(Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 w-full bg-muted/40 border border-border rounded-xl px-3 py-2.5 text-sm"
                />
              </div>
              )}
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Project</label>
                <Select value={newTaskProjectId === '' ? personalBoardValue : String(newTaskProjectId)} onValueChange={v => {
                  if (v === personalBoardValue) {
                    setNewTaskProjectId('');
                    setNewTaskColumnId('');
                  } else {
                    // Column is picked by the effect below once the project's
                    // columns are known (no board mutation on mere selection).
                    setNewTaskProjectId(Number(v));
                    setNewTaskColumnId('');
                  }
                }}>
                  <SelectTrigger className="mt-1 w-full min-w-0 bg-muted/40 border border-border rounded-lg px-2.5 py-1.5 text-sm h-9 [&>span]:truncate">
                    <SelectValue placeholder="Select project" />
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    <SelectItem value={personalBoardValue}>{personalBoardLabel}</SelectItem>
                    {selectableProjects.map(project => (
                      <SelectItem key={project.id} value={String(project.id)}>
                        <span className="block max-w-[16rem] truncate">{project.name}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {newTaskProjectId !== '' && (
                <div>
                  <label className="text-xs font-semibold text-muted-foreground mb-1 block">Column</label>
                  <Select value={newTaskColumnId} onValueChange={v => setNewTaskColumnId(v)}>
                    <SelectTrigger className="mt-1 w-full min-w-0 bg-muted/40 border border-border rounded-lg px-2.5 py-1.5 text-sm h-9 [&>span]:truncate">
                      <SelectValue placeholder="Select column" />
                    </SelectTrigger>
                    <SelectContent>
                      {currentProjectColumns
                        .map(col => (
                          <SelectItem key={col.id} value={col.id}>{col.title}</SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {newTaskColumnId === '' && (
                    <p className="text-[10px] text-destructive mt-1">Column is required when a project is selected</p>
                  )}
                </div>
              )}
            </div>

            {!isNote && (
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Start Date</label>
                <CustomDatePicker
                  value={newTaskStartDate}
                  onChange={setNewTaskStartDate}
                  placeholder="Start date…"
                  className="mt-1 w-full"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Start Time</label>
                <CustomTimePicker
                  value={newTaskStartTime}
                  onChange={setNewTaskStartTime}
                  placeholder="Start time…"
                  className="mt-1 w-full"
                />
              </div>
            </div>
            )}

            {!isNote && (
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Due Date</label>
                <CustomDatePicker
                  value={newTaskDueDate}
                  onChange={setNewTaskDueDate}
                  placeholder="Due date…"
                  className="mt-1 w-full"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Due Time</label>
                <CustomTimePicker
                  value={newTaskDueTime}
                  onChange={setNewTaskDueTime}
                  placeholder="Due time…"
                  className="mt-1 w-full"
                />
              </div>
            </div>
            )}

            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1 block">Description</label>
              <textarea
                value={newTaskDescription}
                onChange={e => setNewTaskDescription(e.target.value)}
                rows={3}
                className="mt-1 w-full bg-muted/40 border border-border rounded-xl px-3 py-2.5 text-sm resize-y min-h-[80px]"
              />
            </div>

            {/* Tags */}
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1 block">Tags</label>
              {newTaskLabels.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {newTaskLabels.map(label => (
                    <span key={label.id} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${LABEL_COLORS[label.color]} text-primary-foreground flex-shrink-0`}>
                      {label.name}
                      <button onClick={() => setNewTaskLabels(prev => prev.filter(l => l.id !== label.id))} className="hover:opacity-70">
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <button
                onClick={() => setNewTagPickerOpen(true)}
                className="mt-2 flex items-center gap-1.5 rounded-xl border border-border bg-muted/50 px-3.5 py-2 text-xs text-muted-foreground transition-all hover:bg-muted hover:text-foreground"
              >
                <Tag className="w-3.5 h-3.5" />
                {newTaskLabels.length > 0 ? 'Add more tags' : 'Add tags'}
              </button>
            </div>
      <TagsModal
        open={newTagPickerOpen}
        onClose={() => setNewTagPickerOpen(false)}
        tags={allTags}
        selectedIds={newTaskLabels.map(label => label.id)}
        onToggle={labelId =>
          setNewTaskLabels(prev =>
            prev.some(label => label.id === labelId)
              ? prev.filter(label => label.id !== labelId)
              : [...prev, allTags.find(label => label.id === labelId)!]
          )
        }
        onCreate={async (name, color) => {
          // Optimistic: show the tag immediately, then swap in the saved one.
          const tempLabel: Label = { id: `temp-tag-${crypto.randomUUID()}`, name, color };
          setNewTaskLabels(prev => [...prev, tempLabel]);
          try {
            const newLabel = await createSharedTaskLabel(name, color);
            // Server returns the existing tag for a duplicate name — avoid a double chip.
            setNewTaskLabels(prev => {
              const replaced = prev.map(label => label.id === tempLabel.id ? newLabel : label);
              return replaced.filter((label, idx) => replaced.findIndex(l => l.id === label.id) === idx);
            });
          } catch (error) {
            setNewTaskLabels(prev => prev.filter(label => label.id !== tempLabel.id));
            console.error('Failed to create task tag:', error);
            // Re-throw so TagsModal shows the reason (e.g. plan tag limit)
            // instead of the tag silently vanishing.
            throw error;
          }
        }}
        onDelete={tagId => deleteTagEverywhere(tagId)}
        onRename={(tagId, newName) => renameTagEverywhere(tagId, newName)}
        onColorChange={(tagId, color) => changeTagColorEverywhere(tagId, color)}
      />

            {/* Sub-tasks */}
            {!hideSubtasks && (
            <div className="rounded-2xl border border-border bg-muted/20">
              <button
                onClick={() => setDraftSubtasksCollapsed(prev => !prev)}
                className="w-full flex items-center justify-between px-4 py-3"
              >
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground">Sub-tasks</h3>
                  {newTaskSubtasks.length > 0 && (
                    <span className="text-xs text-muted-foreground">({newTaskSubtasks.length})</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {newTaskDuration > 0 && (
                    <span className={`text-xs font-medium ${
                      newSubtaskRemaining > 0 ? 'text-muted-foreground' :
                      newSubtaskRemaining < 0 ? 'text-orange-500' : 'text-label-green'
                    }`}>
                      {newSubtaskRemaining > 0
                        ? `${newSubtaskRemaining} mins left`
                        : newSubtaskRemaining < 0
                        ? `Over by ${Math.abs(newSubtaskRemaining)} mins`
                        : '0 mins left ✓'}
                    </span>
                  )}
                  {draftSubtasksCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
                </div>
              </button>
              {!draftSubtasksCollapsed && (
                <div className="border-t border-border/60 px-4 py-3 space-y-3">
                  <DragDropContext onDragEnd={handleDraftReorder}>
                    <Droppable droppableId="draft-subtasks">
                      {(provided) => (
                        <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-1">
                          {newTaskSubtasks.map((subtask, index) => (
                            <Draggable key={subtask.id} draggableId={subtask.id} index={index}>
                              {(provided) => (
                                <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row grid grid-cols-[auto_minmax(0,1fr)_auto] gap-2.5 items-start rounded-lg border border-border px-3 py-2.5 group/subtask">
                                  <div {...provided.dragHandleProps} className="self-start cursor-grab active:cursor-grabbing py-0 px-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
                                    <GripVertical className="w-4 h-4" />
                                  </div>
                                  {editingDraftSubtaskId === subtask.id ? (
                                      <AutoGrowTextarea
                                        autoFocus
                                        maxHeight={240}
                                        className="min-w-0 w-full text-sm bg-muted/40 border border-primary/30 rounded px-2 py-0.5"
                                        value={editingDraftSubtaskText}
                                        onChange={e => setEditingDraftSubtaskText(e.target.value)}
                                        onBlur={() => { setNewTaskSubtasks(prev => prev.map(st => st.id === subtask.id ? { ...st, text: editingDraftSubtaskText, durationMinutes: editingDraftSubtaskDuration } : st)); setEditingDraftSubtaskId(null); }}
                                        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); setNewTaskSubtasks(prev => prev.map(st => st.id === subtask.id ? { ...st, text: editingDraftSubtaskText, durationMinutes: editingDraftSubtaskDuration } : st)); setEditingDraftSubtaskId(null); } }}
                                      />
                                  ) : (
                                      <ExpandableRowText
                                        text={subtask.text}
                                        onClick={() => { setEditingDraftSubtaskId(subtask.id); setEditingDraftSubtaskText(subtask.text); setEditingDraftSubtaskDuration(subtask.durationMinutes); }}
                                        textClassName="text-sm text-foreground font-medium cursor-text"
                                      />
                                  )}
                                      <div className="self-start flex h-6 shrink-0 items-center gap-2 whitespace-nowrap">
                                        <input
                                          type="number"
                                          min={0}
                                          className="w-16 shrink-0 text-xs bg-muted/40 border border-border rounded px-1.5 py-0.5 text-right focus:outline-none focus:ring-1 focus:ring-primary/30"
                                          value={subtask.durationMinutes || 0}
                                          onChange={e => {
                                            const val = Math.max(0, Number(e.target.value) || 0);
                                            if (editingDraftSubtaskId === subtask.id) setEditingDraftSubtaskDuration(val);
                                            setNewTaskSubtasks(prev => prev.map(st => st.id === subtask.id ? { ...st, durationMinutes: val } : st));
                                          }}
                                        />
                                        <span className="text-[10px] text-muted-foreground">min</span>
                                        <button
                                          type="button"
                                          onClick={() => setNewTaskSubtasks(prev => prev.filter(st => st.id !== subtask.id))}
                                          className="p-1 text-muted-foreground hover:text-destructive opacity-0 group-hover/subtask:opacity-100 transition-opacity duration-200"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                </div>
                              )}
                            </Draggable>
                          ))}
                          {provided.placeholder}
                        </div>
                      )}
                    </Droppable>
                  </DragDropContext>
                  <div className="detail-item-row grid grid-cols-[minmax(0,1fr)_minmax(4rem,7.5rem)_auto] gap-2">
                    <AutoGrowTextarea
                      value={newSubtaskText}
                      onChange={e => setNewSubtaskText(e.target.value)}
                      disabled={newTaskSubtasks.length >= maxSubtasks}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if (newTaskSubtasks.length < maxSubtasks) addSubtaskDraft();
                        }
                      }}
                      placeholder={newTaskSubtasks.length >= maxSubtasks ? `Limit reached (${maxSubtasks} max)` : "New sub-task"}
                      className="bg-muted/40 border border-border rounded-lg px-3 py-2 text-sm disabled:opacity-50"
                    />
                    <input
                      type="number"
                      min={0}
                      value={newSubtaskDuration}
                      disabled={newTaskSubtasks.length >= maxSubtasks}
                      onChange={e => setNewSubtaskDuration(Math.max(0, Number(e.target.value) || 0))}
                      placeholder="min"
                      className="bg-muted/40 border border-border rounded-lg px-2 py-2 text-sm disabled:opacity-50"
                    />
                    <button
                      onClick={getLimitButtonProps({
                        isLimitReached: newTaskSubtasks.length >= maxSubtasks,
                        tier: planTier,
                        defaultLabel: 'Add',
                        onAction: addSubtaskDraft,
                        navigate,
                      }).onClick}
                      disabled={newTaskSubtasks.length >= maxSubtasks ? isPro : !newSubtaskText.trim()}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg shrink-0 transition-colors ${
                        newTaskSubtasks.length >= maxSubtasks
                          ? isPro
                            ? 'bg-muted text-muted-foreground border border-border opacity-70 cursor-not-allowed'
                            : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer shadow-xs'
                          : 'bg-primary text-primary-foreground hover:bg-primary/90'
                      }`}
                    >
                      {newTaskSubtasks.length >= maxSubtasks ? 'Limit reached' : 'Add'}
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Checklist */}
            <div className="rounded-2xl border border-border bg-muted/20">
              <button
                onClick={() => setDraftChecklistCollapsed(prev => !prev)}
                className="w-full flex items-center justify-between px-4 py-3"
              >
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground">Checklist</h3>
                  {newChecklistLists.length > 0 && (
                    <span className="text-xs text-muted-foreground">({newChecklistLists.length})</span>
                  )}
                </div>
                {draftChecklistCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
              </button>
              {!draftChecklistCollapsed && (
                <div className="border-t border-border/60 px-4 py-3 space-y-3">
                  {newChecklistItems.length === 0 && newChecklistLists.length === 0 && <p className="text-xs text-muted-foreground">No checklist yet. Add a checklist to get started.</p>}
                  <DragDropContext onDragEnd={handleDraftReorder}>
                    {newChecklistItems.length > 0 && (
                      <div className="rounded-xl border border-border/60 bg-muted/20 overflow-hidden">
                        <div className="flex items-center px-3 py-2">
                          <span className="text-xs font-semibold text-foreground">Checklist</span>
                        </div>
                        <div className="px-3 pb-2 space-y-1.5">
                          <Droppable droppableId="draft-checklist">
                            {(provided) => (
                              <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-1.5">
                                {newChecklistItems.map((item, index) => (
                                  <Draggable key={item.id} draggableId={item.id} index={index}>
                                    {(provided) => (
                                      <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row px-3 py-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2.5 text-sm group/item rounded-lg border border-border/60 bg-card/50">
                                        <div {...provided.dragHandleProps} className="self-start cursor-grab active:cursor-grabbing py-0 px-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
                                          <GripVertical className="w-4 h-4" />
                                        </div>
                                        {editingDraftChecklistIndex === index ? (
                                          <AutoGrowTextarea
                                            autoFocus
                                            className="min-w-0 w-full text-sm bg-muted/40 border border-primary/30 rounded px-2 py-0.5"
                                            value={editingDraftChecklistText}
                                            onChange={e => setEditingDraftChecklistText(e.target.value)}
                                            onBlur={() => {
                                              if (editingDraftChecklistText.trim()) {
                                                setNewChecklistItems(prev => prev.map((it, i) => i === index ? { ...it, text: editingDraftChecklistText.trim() } : it));
                                              }
                                              setEditingDraftChecklistIndex(null);
                                            }}
                                            onKeyDown={e => {
                                              if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault();
                                                if (editingDraftChecklistText.trim()) {
                                                  setNewChecklistItems(prev => prev.map((it, i) => i === index ? { ...it, text: editingDraftChecklistText.trim() } : it));
                                                }
                                                setEditingDraftChecklistIndex(null);
                                              }
                                            }}
                                          />
                                        ) : (
                                          <ExpandableRowText
                                            text={item.text}
                                            onClick={() => { setEditingDraftChecklistIndex(index); setEditingDraftChecklistText(item.text); }}
                                            textClassName="cursor-text"
                                          />
                                        )}
                                        <button onClick={() => setNewChecklistItems(prev => prev.filter(it => it.id !== item.id))} className="p-1 text-muted-foreground hover:text-destructive opacity-0 group-hover/item:opacity-100 transition-opacity duration-200">
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </Draggable>
                                ))}
                                {provided.placeholder}
                              </div>
                            )}
                          </Droppable>
                          <div className="flex gap-2 pt-1">
                            <AutoGrowTextarea
                              value={newChecklistText}
                              onChange={e => setNewChecklistText(e.target.value)}
                              disabled={isChecklistLimitReached}
                              onKeyDown={e => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  if (!isChecklistLimitReached) addChecklistDraft();
                                }
                              }}
                              placeholder={isChecklistLimitReached ? `Limit reached (${maxChecklist} max)` : "Add checklist item"}
                              className="flex-1 bg-muted/40 border border-border rounded-lg px-3 py-2 text-xs disabled:opacity-50"
                            />
                            <button
                              onClick={getLimitButtonProps({
                                isLimitReached: isChecklistLimitReached,
                                tier: planTier,
                                defaultLabel: 'Add',
                                onAction: addChecklistDraft,
                                navigate,
                              }).onClick}
                              disabled={isChecklistLimitReached ? isPro : !newChecklistText.trim()}
                              className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors ${
                                isChecklistLimitReached
                                  ? isPro
                                    ? 'bg-muted text-muted-foreground border border-border opacity-70 cursor-not-allowed'
                                    : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer shadow-xs'
                                  : 'bg-primary text-primary-foreground'
                              }`}
                            >
                              {isChecklistLimitReached ? 'Limit reached' : 'Add'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    <Droppable droppableId="draft-checklist-lists" type="checklistList">
                      {(provided) => (
                        <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-2">
                          {newChecklistLists.map((list, listIndex) => {
                            const isCollapsed = collapsedDraftChecklists.has(list.id);
                            return (
                              <Draggable key={list.id} draggableId={list.id} index={listIndex}>
                                {(provided) => (
                                  <div ref={provided.innerRef} {...provided.draggableProps} className="rounded-xl border border-border/60 bg-muted/20 overflow-hidden">
                                    <div className="flex items-center gap-2.5 px-3 py-2 hover:bg-muted/30 transition-all min-w-0 group/header">
                                      <div {...provided.dragHandleProps} className="cursor-grab active:cursor-grabbing p-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
                                        <GripVertical className="w-4 h-4" />
                                      </div>
                                      <button
                                        onClick={() => setCollapsedDraftChecklists(prev => { const next = new Set(prev); isCollapsed ? next.delete(list.id) : next.add(list.id); return next; })}
                                        className="flex-1 flex items-center gap-2 text-left">
                                      <span className="text-xs text-muted-foreground shrink-0">({list.items.length})</span>
                                      {editingDraftChecklistId === list.id ? (
                                          <AutoGrowTextarea
                                            autoFocus
                                            className="min-w-0 w-full text-xs font-semibold text-foreground bg-muted/40 border border-primary/30 rounded px-1.5 py-0.5"
                                            value={editingDraftChecklistTitle}
                                            onChange={e => setEditingDraftChecklistTitle(e.target.value)}
                                            onClick={e => e.stopPropagation()}
                                            onBlur={() => {
                                              if (editingDraftChecklistTitle.trim()) {
                                                setNewChecklistLists(prev => prev.map(l => l.id === list.id ? { ...l, title: editingDraftChecklistTitle.trim() } : l));
                                              }
                                              setEditingDraftChecklistId(null);
                                            }}
                                            onKeyDown={e => {
                                              if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault();
                                                if (editingDraftChecklistTitle.trim()) {
                                                  setNewChecklistLists(prev => prev.map(l => l.id === list.id ? { ...l, title: editingDraftChecklistTitle.trim() } : l));
                                                }
                                                setEditingDraftChecklistId(null);
                                              }
                                            }}
                                          />
                                        ) : (
                                          <span onClick={(e) => { e.stopPropagation(); setEditingDraftChecklistId(list.id); setEditingDraftChecklistTitle(list.title); }} className="min-w-0 text-sm font-semibold text-foreground cursor-text whitespace-pre-wrap break-words">
                                            {list.title}
                                          </span>
                                        )}
                                      </button>
                                      <div className="flex items-center gap-1">
                                        <button onClick={() => setNewChecklistLists(prev => prev.filter(l => l.id !== list.id))} className="p-1 text-muted-foreground hover:text-destructive opacity-0 group-hover/header:opacity-100 transition-opacity duration-200">
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                        <button onClick={() => setCollapsedDraftChecklists(prev => { const next = new Set(prev); isCollapsed ? next.delete(list.id) : next.add(list.id); return next; })} className="p-1 text-muted-foreground hover:text-foreground">
                                          {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                                        </button>
                                      </div>
                                    </div>
                                    {!isCollapsed && (
                                      <div className="border-t border-border/60 px-3 py-2 space-y-1.5">
                                        <Droppable droppableId={`draft-checklist-items-${list.id}`} type="checklistItem">
                                          {(provided) => (
                                            <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-1.5">
                                              {list.items.map((item, itemIndex) => (
                                                <Draggable key={item.id} draggableId={item.id} index={itemIndex}>
                                                  {(provided) => (
                                                    <div ref={provided.innerRef} {...provided.draggableProps} className="detail-item-row px-3 py-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2.5 text-sm group/item rounded-lg border border-border/60 bg-card/50">
                                                      <div {...provided.dragHandleProps} className="self-start cursor-grab active:cursor-grabbing py-0 px-0.5 text-muted-foreground/30 hover:text-muted-foreground transition-colors flex-shrink-0">
                                                        <GripVertical className="w-4 h-4" />
                                                      </div>
                                                      {editingDraftChecklistItemKey?.listId === list.id && editingDraftChecklistItemKey?.itemId === item.id ? (
                                                        <AutoGrowTextarea
                                                          autoFocus
                                                          className="min-w-0 w-full text-sm bg-muted/40 border border-primary/30 rounded px-2 py-0.5"
                                                          value={editingDraftChecklistText}
                                                          onChange={e => setEditingDraftChecklistText(e.target.value)}
                                                          onBlur={() => {
                                                            if (editingDraftChecklistText.trim()) {
                                                              setNewChecklistLists(prev => prev.map(l => l.id === list.id ? { ...l, items: l.items.map(it => it.id === item.id ? { ...it, text: editingDraftChecklistText.trim() } : it) } : l));
                                                            }
                                                            setEditingDraftChecklistItemKey(null);
                                                          }}
                                                          onKeyDown={e => {
                                                            if (e.key === 'Enter' && !e.shiftKey) {
                                                              e.preventDefault();
                                                              if (editingDraftChecklistText.trim()) {
                                                                setNewChecklistLists(prev => prev.map(l => l.id === list.id ? { ...l, items: l.items.map(it => it.id === item.id ? { ...it, text: editingDraftChecklistText.trim() } : it) } : l));
                                                              }
                                                              setEditingDraftChecklistItemKey(null);
                                                            }
                                                          }}
                                                        />
                                                      ) : (
                                                        <ExpandableRowText
                                                          text={item.text}
                                                          onClick={() => { setEditingDraftChecklistItemKey({ listId: list.id, itemId: item.id }); setEditingDraftChecklistText(item.text); }}
                                                          textClassName="cursor-text text-foreground"
                                                        />
                                                      )}
                                                      <button onClick={() => setNewChecklistLists(prev => prev.map(l => l.id === list.id ? { ...l, items: l.items.filter(it => it.id !== item.id) } : l))} className="p-1 text-muted-foreground hover:text-destructive opacity-0 group-hover/item:opacity-100 transition-opacity duration-200">
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                      </button>
                                                    </div>
                                                  )}
                                                </Draggable>
                                              ))}
                                              {provided.placeholder}
                                            </div>
                                          )}
                                        </Droppable>
                                        <div className="flex gap-2 pt-1">
                                          <AutoGrowTextarea
                                            value={perChecklistInput[list.id] ?? ''}
                                            onChange={e => setPerChecklistInput(prev => ({ ...prev, [list.id]: e.target.value }))}
                                            disabled={isChecklistLimitReached}
                                            onKeyDown={e => {
                                              if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault();
                                                if (!isChecklistLimitReached) addDraftChecklistItem(list.id);
                                              }
                                            }}
                                            placeholder={isChecklistLimitReached ? `Limit reached (${maxChecklist} max)` : "Add checklist item"}
                                            className="flex-1 bg-muted/40 border border-border rounded-lg px-3 py-2 text-xs disabled:opacity-50"
                                          />
                                          <button
                                            onClick={getLimitButtonProps({
                                              isLimitReached: isChecklistLimitReached,
                                              tier: planTier,
                                              defaultLabel: 'Add',
                                              onAction: () => addDraftChecklistItem(list.id),
                                              navigate,
                                            }).onClick}
                                            disabled={isChecklistLimitReached ? isPro : !(perChecklistInput[list.id] ?? '').trim()}
                                            className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors ${
                                              isChecklistLimitReached
                                                ? isPro
                                                  ? 'bg-muted text-muted-foreground border border-border opacity-70 cursor-not-allowed'
                                                  : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer shadow-xs'
                                                : 'bg-primary text-primary-foreground'
                                            }`}
                                          >
                                            {isChecklistLimitReached ? 'Limit reached' : 'Add'}
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </Draggable>
                            );
                          })}
                          {provided.placeholder}
                        </div>
                      )}
                    </Droppable>
                  </DragDropContext>
                  <div className="flex gap-2">
                    <AutoGrowTextarea
                      value={newChecklistTitle}
                      onChange={e => setNewChecklistTitle(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if (newChecklistTitle.trim()) addDraftChecklist();
                        }
                      }}
                      placeholder="New checklist name"
                      className="flex-1 bg-muted/40 border border-border rounded-lg px-3 py-2 text-sm"
                    />
                    <button onClick={addDraftChecklist} disabled={!newChecklistTitle.trim()} className="px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-lg">Add checklist</button>
                  </div>
                </div>
              )}
            </div>

            {/* Attachments */}
            <div className="rounded-2xl border border-border bg-muted/20">
              <button
                onClick={() => setDraftAttachmentsCollapsed(prev => !prev)}
                className="w-full flex items-center justify-between px-4 py-3"
              >
                <div className="flex items-center gap-2">
                  <Paperclip className="w-4 h-4 text-muted-foreground" />
                  <h3 className="text-sm font-semibold text-foreground">Attachments</h3>
                  {newFiles.length > 0 && (
                    <span className="text-xs text-muted-foreground">({newFiles.length})</span>
                  )}
                  {(showUploadingFiles || uploadingFiles || savingItem) && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading…
                    </span>
                  )}
                </div>
                {draftAttachmentsCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
              </button>
              {!draftAttachmentsCollapsed && (
                <div className="border-t border-border/60 px-4 py-3 space-y-3">
                  {!isPremium ? (
                    <div className="border border-dashed border-border rounded-xl">
                      <PremiumGate
                        title="File Attachments"
                        description="Attach files, images, and documents directly to your tasks."
                        icon={<Paperclip className="w-6 h-6 text-primary" />}
                      />
                    </div>
                  ) : (
                    <>
                      <label
                        onDragOver={e => { e.preventDefault(); if (newFiles.length < maxFileCount && !uploadingFiles) setDragOverDraftFiles(true); }}
                        onDragLeave={() => setDragOverDraftFiles(false)}
                        onDrop={e => {
                          e.preventDefault();
                          setDragOverDraftFiles(false);
                          if (newFiles.length >= maxFileCount || uploadingFiles) return;
                          const picked = Array.from(e.dataTransfer.files || []);
                          const valid = picked.filter(f => {
                            if (f.size > maxFileSizeBytes) {
                              appToast(`"${f.name}" exceeds max file size of ${isPro ? '25MB' : '10MB'}.`);
                              return false;
                            }
                            return true;
                          });
                          if (valid.length > 0) {
                            setNewFiles(prev => {
                              const slots = Math.max(0, maxFileCount - prev.length);
                              if (slots < valid.length) appToast(`Limit of ${maxFileCount} files reached.`);
                              return [...prev, ...valid.slice(0, slots)];
                            });
                          }
                        }}
                        className={`flex flex-col items-center justify-center w-full min-h-[100px] border-2 border-dashed rounded-xl transition-all ${dragOverDraftFiles ? 'border-primary bg-primary/10' : 'border-border bg-muted/20 hover:bg-muted/40 hover:border-primary/50'} ${newFiles.length >= maxFileCount || uploadingFiles ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <div className="flex flex-col items-center justify-center py-4">
                          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center mb-2">
                            {showUploadingFiles || uploadingFiles || savingItem ? <Loader2 className="w-5 h-5 text-primary animate-spin" /> : <Paperclip className="w-5 h-5 text-primary" />}
                          </div>
                          <p className="text-sm font-medium text-foreground">
                            {showUploadingFiles || uploadingFiles || savingItem
                              ? 'Uploading files...'
                              : newFiles.length >= maxFileCount
                                ? `File limit reached (${maxFileCount} max)`
                                : 'Click to upload or drag and drop'}
                          </p>
                          <p className="text-xs text-muted-foreground mt-1">PDF, Documents (max {isPro ? '25MB' : '10MB'} each, up to {maxFileCount} files)</p>
                        </div>
                        <input
                          type="file"
                          multiple
                          disabled={newFiles.length >= maxFileCount || uploadingFiles}
                          onChange={async e => {
                            if (!e.target.files) return;
                            const incoming = Array.from(e.target.files);
                            e.currentTarget.value = '';
                            if (incoming.length === 0) return;
                            setUploadingFiles(true);
                            try {
                              await Promise.resolve();
                              const valid = incoming.filter(f => {
                                if (f.size > maxFileSizeBytes) {
                                  appToast(`"${f.name}" exceeds max file size of ${isPro ? '25MB' : '10MB'}.`);
                                  return false;
                                }
                                return true;
                              });
                              setNewFiles(prev => {
                                const slots = Math.max(0, maxFileCount - prev.length);
                                if (slots < valid.length) {
                                  appToast(`Limit of ${maxFileCount} files reached.`);
                                }
                                return [...prev, ...valid.slice(0, slots)];
                              });
                            } finally {
                              setUploadingFiles(false);
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                      {newFiles.length > 0 && (
                        <DraftFileList
                          files={newFiles}
                          onChange={setNewFiles}
                          onRemove={removeNewFile}
                        />
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Images */}
            <div className="rounded-2xl border border-border bg-muted/20">
              <button
                onClick={() => setDraftImagesCollapsed(prev => !prev)}
                className="w-full flex items-center justify-between px-4 py-3"
              >
                <div className="flex items-center gap-2">
                  <Image className="w-4 h-4 text-muted-foreground" />
                  <h3 className="text-sm font-semibold text-foreground">Images</h3>
                  {newTaskImages.length > 0 && (
                    <span className="text-xs text-muted-foreground">({newTaskImages.length})</span>
                  )}
                </div>
                {draftImagesCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
              </button>
              {!draftImagesCollapsed && (
                <div className="border-t border-border/60 px-4 py-3 space-y-3">
                  {!isPremium ? (
                    <div className="border border-dashed border-border rounded-xl">
                      <PremiumGate
                        title="Image Attachments"
                        description="Upload images directly to your tasks."
                        icon={<Image className="w-6 h-6 text-primary" />}
                      />
                    </div>
                  ) : (
                    <>
                      <label
                        onDragOver={e => { e.preventDefault(); if (newTaskImages.length < maxImageCount) setDragOverDraftImages(true); }}
                        onDragLeave={() => setDragOverDraftImages(false)}
                        onDrop={async e => {
                          e.preventDefault();
                          setDragOverDraftImages(false);
                          if (newTaskImages.length >= maxImageCount) return;
                          const picked = Array.from(e.dataTransfer.files || []).filter(f => f.type.startsWith('image/') || /\.(heic|heif|png|jpe?g|gif|webp)$/i.test(f.name));
                          if (picked.length === 0) return;
                          const slots = Math.max(0, maxImageCount - newTaskImages.length);
                          if (picked.length > slots) appToast(`Limit of ${maxImageCount} images reached.`);
                          setUploadingImages(true);
                          try {
                            const newImgs = await convertDraftImagesBatch(picked.slice(0, slots), {
                              maxFileSizeBytes,
                              onOversize: (file) => appToast(`"${file.name}" exceeds max image size of ${isPro ? '25MB' : '10MB'}.`),
                            });
                            if (newImgs.length > 0) setNewTaskImages(prev => [...prev, ...newImgs]);
                          } finally {
                            setUploadingImages(false);
                          }
                        }}
                        className={`flex flex-col items-center justify-center w-full min-h-[100px] border-2 border-dashed rounded-xl transition-all ${dragOverDraftImages ? 'border-primary bg-primary/10' : 'border-border bg-muted/20 hover:bg-muted/40 hover:border-primary/50'} ${newTaskImages.length >= maxImageCount ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <div className="flex flex-col items-center justify-center py-4">
                          <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center mb-2">
                            {showUploadingImages || uploadingImages ? <Loader2 className="w-5 h-5 text-primary animate-spin" /> : <Image className="w-5 h-5 text-primary" />}
                          </div>
                          <p className="text-sm font-medium text-foreground">
                            {showUploadingImages || uploadingImages
                              ? 'Uploading images...'
                              : newTaskImages.length >= maxImageCount
                                ? `Image limit reached (${maxImageCount} max)`
                                : 'Click to upload'}
                          </p>
                          <p className="text-xs text-muted-foreground mt-1">PNG, JPG, GIF (max {isPro ? '25MB' : '10MB'} each, up to {maxImageCount} images)</p>
                        </div>
                        <input
                          type="file"
                          multiple
                          accept="image/*,.heic,.heif"
                          disabled={newTaskImages.length >= maxImageCount}
                          onChange={async e => {
                            if (!e.target.files) return;
                            const picked = Array.from(e.target.files);
                            e.currentTarget.value = '';
                            const slots = Math.max(0, maxImageCount - newTaskImages.length);
                            if (slots <= 0) {
                              appToast(`Limit of ${maxImageCount} images reached.`);
                              return;
                            }
                            if (picked.length > slots) {
                              appToast(`Limit of ${maxImageCount} images reached.`);
                            }
                            setUploadingImages(true);
                            try {
                              const newImgs = await convertDraftImagesBatch(picked.slice(0, slots), {
                                maxFileSizeBytes,
                                onOversize: (file) => appToast(`"${file.name}" exceeds max image size of ${isPro ? '25MB' : '10MB'}.`),
                              });
                              if (newImgs.length > 0) {
                                setNewTaskImages(prev => [...prev, ...newImgs]);
                              }
                            } finally {
                              setUploadingImages(false);
                            }
                          }}
                          className="hidden"
                        />
                      </label>
<DraggableImageGrid
                        images={newTaskImages}
                        onReorder={setNewTaskImages}
                        onRemove={(id) => setNewTaskImages(prev => prev.filter(img => img.id !== id))}
                        disabledInBuilder
                      />
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="planner-editor-footer px-5 py-4 border-t border-border flex justify-between items-center gap-2">
            <div className="relative">
              {!templateMode && !editTemplateMode && (
                <button
                  onClick={() => setTemplateMenuOpen(!templateMenuOpen)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg hover:bg-muted transition-all"
                >
                  <Star className="w-3.5 h-3.5" />
                  Templates
                </button>
              )}
              {templateMenuOpen && !templateMode && !editTemplateMode && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setTemplateMenuOpen(false)} />
                  <div className="absolute bottom-full left-0 mb-2 w-max min-w-[13rem] bg-card border border-border rounded-xl shadow-xl z-30 p-1.5 whitespace-nowrap">
                    <button
                      onClick={(e) => { e.stopPropagation(); setTemplateMenuOpen(false); setSaveTemplateOpen(true); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-foreground rounded-lg hover:bg-muted transition-all"
                    >
                      <div className="w-6 h-6 rounded-md bg-primary/5 flex items-center justify-center">
                        <Plus className="w-3.5 h-3.5 text-primary" />
                      </div>
                      Save as template
                    </button>
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        setTemplateMenuOpen(false);
                        setTemplateError('');
                        setLoadTemplateOpen(true);
                        setTemplateListLoading(true);
                        try {
                          const t = await fetchTemplates();
                          setTemplates(t);
                        } catch (err) {
                          setTemplateError('Failed to load templates. Check your connection and try again.');
                          setTimeout(() => setTemplateError(''), 4000);
                        } finally {
                          setTemplateListLoading(false);
                        }
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-foreground rounded-lg hover:bg-muted transition-all"
                    >
                      <div className="w-6 h-6 rounded-md bg-muted/50 flex items-center justify-center">
                        <FolderKanban className="w-3.5 h-3.5 text-muted-foreground" />
                      </div>
                      Load template
                    </button>
                    <div className="my-1 border-t border-border" />
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setTemplateMenuOpen(false);
                        onClose();
                        navigate(`/templates?type=${isNote ? 'note' : 'task'}`);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-primary font-semibold rounded-lg hover:bg-primary/10 transition-all"
                    >
                      <div className="w-6 h-6 rounded-md bg-primary/10 flex items-center justify-center">
                        <Compass className="w-3.5 h-3.5 text-primary" />
                      </div>
                      Browse templates
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => { resetTaskDraft(); onClose(); }} className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
              <button
                onClick={createTask}
                disabled={savingTemplate || savingItem || !newTaskTitle.trim() || ((templateMode || editTemplateMode) && !templateName.trim()) || (newTaskProjectId !== '' && newTaskColumnId === '')}
                className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg disabled:opacity-50 hover:bg-primary/90 transition-all flex items-center gap-2"
              >
                {(savingTemplate || savingItem) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {savingTemplate || savingItem ? 'Saving…' : editTemplateMode ? 'Save Template' : templateMode ? 'Template' : 'Save'}
              </button>
            </div>
          </div>
        </div>

        {editTemplateMode && (
          <aside className="relative w-full lg:w-80 flex-shrink-0 bg-card border border-border rounded-2xl shadow-2xl lg:max-h-[92dvh] lg:overflow-y-auto">
            <div className="px-5 py-4 border-b border-border sticky top-0 bg-card z-10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <ShieldCheck className="w-4 h-4 text-primary" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-foreground">Permissions</h3>
                  <p className="text-[11px] text-muted-foreground">Who can use this template</p>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-5">
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-2 block">Visibility</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void changeEditTemplateVisibility('private')}
                    disabled={visibilityBusy}
                    aria-pressed={editTemplateVisibility === 'private'}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all disabled:opacity-60 ${editTemplateVisibility === 'private' ? 'border-primary bg-primary/5 text-foreground ring-1 ring-primary/40' : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                  >
                    <Lock className="w-4 h-4" /> Private
                  </button>
                  <button
                    type="button"
                    onClick={() => void changeEditTemplateVisibility('public')}
                    disabled={visibilityBusy}
                    aria-pressed={editTemplateVisibility === 'public'}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all disabled:opacity-60 ${editTemplateVisibility === 'public' ? 'border-primary bg-primary/5 text-foreground ring-1 ring-primary/40' : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                  >
                    <Globe className="w-4 h-4" /> Public
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground mt-2">
                  {editTemplateVisibility === 'public'
                    ? 'Anyone with the share code can load a copy, and it appears in the public Templates page.'
                    : 'Only you can see and use this template.'}
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">
                  Category Tags (Default tags)
                </label>
                <p className="text-[11px] text-muted-foreground mb-2">
                  Tag this template so others can find and filter it on the Templates page.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {DEFAULT_TEMPLATE_TAGS.map(tag => {
                    const active = editTemplateTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => void toggleEditTemplateTag(tag)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                          active
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              {editTemplateVisibility === 'public' && (
                <div>
                  <label className="text-xs font-semibold text-muted-foreground mb-2 block">Share code</label>
                  {editTemplateShareCode ? (
                    <div className="rounded-xl border border-dashed border-primary/40 bg-primary/5 px-4 py-3 space-y-2">
                      <CopyShareCode code={editTemplateShareCode} size="lg" />
                      <p className="text-[11px] text-muted-foreground">Click the code to copy it. Public templates also appear in the Templates gallery for everyone to browse.</p>
                    </div>
                  ) : visibilityBusy ? (
                    <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />
                      Generating share code…
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 space-y-2">
                      <p className="text-xs text-muted-foreground">This template is public but doesn't have a share code yet.</p>
                      <button
                        type="button"
                        onClick={() => void generateEditTemplateShareCode()}
                        disabled={visibilityBusy}
                        className="w-full py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50"
                      >
                        Generate share code
                      </button>
                    </div>
                  )}
                </div>
              )}

              {visibilityError && (
                <div className="flex items-start gap-2 px-3 py-2 text-[11px] text-destructive bg-destructive/10 rounded-lg">
                  <span>⚠</span>
                  <span>{visibilityError}</span>
                </div>
              )}

              <div className="rounded-xl border border-border bg-muted/30 px-4 py-3">
                <p className="text-[11px] text-muted-foreground">
                  Visibility saves immediately. Use <span className="font-semibold text-foreground">Save Template</span> to save the rest of your changes.
                </p>
              </div>
            </div>
          </aside>
        )}
        </div>
      </div>

      {saveTemplateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => { setSaveTemplateOpen(false); setTemplateName(''); setTemplateVisibility('private'); setSavedShareCode(null); }}>
          <div className="absolute inset-0 bg-background/60 backdrop-blur-sm" />
          <div className="relative bg-card border border-border rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
                  <Star className="w-4 h-4 text-primary" />
                </div>
                <h2 className="text-sm font-semibold text-foreground">{savedShareCode ? 'Template is public!' : 'Save as template'}</h2>
              </div>
              <button onClick={() => { setSaveTemplateOpen(false); setTemplateName(''); setTemplateVisibility('private'); setSavedShareCode(null); }} className="p-1.5 rounded-lg hover:bg-muted">
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
            {savedShareCode ? (
              <>
                <div className="px-6 py-6 flex flex-col items-center text-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 flex items-center justify-center">
                    <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                  </div>
                  <p className="text-xs text-muted-foreground max-w-[280px]">Anyone who enters this code in <span className="font-medium text-foreground">Load template</span> can load a copy of your template.</p>
                  <CopyShareCode code={savedShareCode} size="lg" />
                </div>
                <div className="flex justify-end gap-2 px-5 py-4 border-t border-border">
                  <button onClick={() => { setSaveTemplateOpen(false); setTemplateName(''); setTemplateVisibility('private'); setSavedShareCode(null); }} className="px-5 py-2 text-sm font-bold bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-all">Done</button>
                </div>
              </>
            ) : (
              <>
                <div className="px-5 py-5 space-y-4">
                  {templateError && (
                    <div className="flex items-center gap-2 px-3 py-2 text-xs text-destructive bg-destructive/10 rounded-lg">
                      <span>⚠</span>
                      <span>{templateError}</span>
                    </div>
                  )}
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Template name</label>
                    <input
                      autoFocus
                      placeholder={`e.g. Daily Standup ${noun}`}
                      value={templateName}
                      onChange={e => setTemplateName(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && templateName.trim() && document.getElementById('save-template-btn')?.click()}
                      className="w-full bg-muted/40 border border-border rounded-xl px-3 py-2.5 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Visibility</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setTemplateVisibility('private')}
                        aria-pressed={templateVisibility === 'private'}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all ${templateVisibility === 'private' ? 'border-primary bg-primary/5 text-foreground ring-1 ring-primary/40' : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                      >
                        <Lock className="w-4 h-4" /> Private
                      </button>
                      <button
                        type="button"
                        onClick={() => setTemplateVisibility('public')}
                        aria-pressed={templateVisibility === 'public'}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all ${templateVisibility === 'public' ? 'border-primary bg-primary/5 text-foreground ring-1 ring-primary/40' : 'border-border text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                      >
                        <Globe className="w-4 h-4" /> Public
                      </button>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1.5">
                      {templateVisibility === 'public'
                        ? 'Gets a share code and publishes to the Templates gallery page.'
                        : 'Only you can see this template. No code needed.'}
                    </p>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground mb-1.5 block">Category Tags</label>
                    <div className="flex flex-wrap gap-1.5">
                      {DEFAULT_TEMPLATE_TAGS.map(tag => {
                        const active = templateTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setTemplateTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag])}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                              active
                                ? 'border-primary bg-primary text-primary-foreground'
                                : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="flex justify-end gap-2 px-5 py-4 border-t border-border">
                  <button onClick={() => { setSaveTemplateOpen(false); setTemplateName(''); setTemplateVisibility('private'); setTemplateTags([]); }} className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground transition-all">Cancel</button>
                  {(() => {
                    const isTemplateLimitReached = templates.length >= maxTemplates;
                    const saveProps = getLimitButtonProps({
                      isLimitReached: isTemplateLimitReached,
                      tier: planTier,
                      defaultLabel: 'Save',
                      navigate,
                      onAction: async () => {
                        if (!templateName.trim()) return;
                        setTemplateError('');
                        try {
                          const created = await createTemplate({
                            name: templateName.trim(),
                            title: newTaskTitle || '',
                            description: newTaskDescription || '',
                            priority: newTaskPriority || 'none',
                            duration: newTaskDuration || 0,
                            startDate: newTaskStartDate || undefined,
                            startTime: newTaskStartTime || undefined,
                            dueDate: newTaskDueDate || undefined,
                            dueTime: newTaskDueTime || undefined,
                            projectId: newTaskProjectId ? Number(newTaskProjectId) : null,
                            columnId: newTaskColumnId || undefined,
                            labels: newTaskLabels || [],
                            subtasks: (newTaskSubtasks || []).map(st => ({ text: st.text, durationMinutes: st.durationMinutes })),
                            checklists: [
                              ...newChecklistItems.map(item => ({ id: crypto.randomUUID(), title: 'Checklist', items: [{ id: crypto.randomUUID(), text: item.text, checked: false }] })),
                              ...newChecklistLists.map(l => ({ id: l.id, title: l.title, items: l.items.map(it => ({ id: crypto.randomUUID(), text: it.text, checked: false })) })),
                            ],
                            templateTags,
                            isPublic: templateVisibility === 'public',
                          });
                          if (templateVisibility === 'public' && created?.shareCode) {
                            setSavedShareCode(created.shareCode);
                          } else {
                            setSaveTemplateOpen(false);
                            setTemplateName('');
                            setTemplateVisibility('private');
                          }
                        } catch (err: any) {
                          setTemplateError(err?.message || 'Failed to save template. Check your connection and try again.');
                          setTimeout(() => setTemplateError(''), 4000);
                        }
                      },
                    });
                    return (
                      <button
                        id="save-template-btn"
                        onClick={saveProps.onClick}
                        disabled={saveProps.disabled || (!isTemplateLimitReached && !templateName.trim())}
                        title={saveProps.title}
                        className={`px-4 py-2 text-sm font-bold rounded-lg transition-all ${
                          isTemplateLimitReached
                            ? 'bg-amber-500/15 border border-amber-500/30 text-amber-500 hover:bg-amber-500/25'
                            : 'bg-primary text-primary-foreground disabled:opacity-50 hover:bg-primary/90'
                        }`}
                      >
                        {saveProps.label}
                      </button>
                    );
                  })()}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {loadTemplateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setLoadTemplateOpen(false)}>
          <div className="absolute inset-0 bg-background/60 backdrop-blur-sm" />
          <div className="relative bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-primary/10 flex items-center justify-center">
                  <FolderKanban className="w-4 h-4 text-primary" />
                </div>
                <h2 className="text-sm font-semibold text-foreground">Load template</h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setLoadTemplateOpen(false);
                    onClose();
                    navigate(`/templates?type=${isNote ? 'note' : 'task'}`);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-bold hover:bg-primary/20 transition-colors"
                >
                  <Compass className="w-3.5 h-3.5" />
                  Browse
                </button>
                <button onClick={() => setLoadTemplateOpen(false)} className="p-1.5 rounded-lg hover:bg-muted">
                  <X className="w-4 h-4 text-muted-foreground" />
                </button>
              </div>
            </div>
            {templateError && (
              <div className="flex items-center gap-2 px-5 py-2 text-xs text-destructive bg-destructive/10">
                <span>⚠</span>
                <span>{templateError}</span>
              </div>
            )}
            <div className="max-h-80 overflow-y-auto p-2">
              {templateListLoading ? (
                <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
                  <Loader2 className="w-6 h-6 text-primary animate-spin mb-3" />
                  <p className="text-sm font-medium text-foreground">Loading templates…</p>
                </div>
              ) : templates.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
                  <div className="w-12 h-12 rounded-xl bg-muted/50 flex items-center justify-center mb-3">
                    <FolderKanban className="w-6 h-6 text-muted-foreground" />
                  </div>
                  <p className="text-sm font-medium text-foreground">No templates yet</p>
                  <p className="text-xs text-muted-foreground mt-1">Save a {noun.toLowerCase()} as a template first.</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {templates.map(tmpl => (
                    <div key={tmpl.id} className="group flex items-center gap-2 px-3 py-2 hover:bg-muted/50 rounded-xl border border-transparent hover:border-border transition-all">
                      <button
                        onClick={() => {
                          applyTemplate(tmpl);
                          setLoadTemplateOpen(false);
                        }}
                        className="flex-1 flex items-center gap-3 text-left"
                      >
                        <div className="w-2 h-2 rounded-full bg-primary/50 flex-shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{tmpl.name}</p>
                          <p className="text-xs text-muted-foreground truncate">{tmpl.title || 'No title'}</p>
                          {tmpl.shareCode && <CopyShareCode code={tmpl.shareCode} className="mt-1.5" />}
                        </div>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="border-t border-border px-4 py-3 space-y-1.5">
              <label htmlFor="modal-load-template-code" className="text-[11px] font-semibold text-muted-foreground block">Have a share code?</label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                  <input
                    id="modal-load-template-code"
                    value={templateCode}
                    onChange={e => { setTemplateCode(e.target.value); setCodeError(''); }}
                    onKeyDown={e => e.key === 'Enter' && void applyTemplateByCode()}
                    placeholder={isNote ? 'e.g. NOTE-AB12CD' : 'e.g. TASK-AB12CD'}
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full bg-muted/40 border border-border rounded-xl pl-9 pr-3 py-2 text-xs font-mono uppercase placeholder:normal-case placeholder:font-sans placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                  />
                </div>
                <button
                  onClick={() => void applyTemplateByCode()}
                  disabled={!templateCode.trim() || codeApplying}
                  className="px-3.5 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-xl disabled:opacity-50 hover:bg-primary/90 transition-all whitespace-nowrap"
                >
                  {codeApplying ? 'Applying…' : 'Apply'}
                </button>
              </div>
              {codeError && <p className="text-[11px] text-destructive px-0.5">{codeError}</p>}
            </div>
          </div>
        </div>
      )}

      {aiBuilderOpen && !templateMode && !editTemplateMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setAiBuilderOpen(false)}>
          <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" />
          <div
            className="relative w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                  <Sparkles className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-foreground">{aiBuilderTitle}</h2>
                  <p className="text-xs text-muted-foreground">Describe your {noun.toLowerCase()} and AI will structure it for you</p>
                </div>
              </div>
              <button onClick={() => setAiBuilderOpen(false)} className="p-1.5 rounded-lg hover:bg-muted">
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>

            {!isPro ? (
              <div className="p-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6 text-primary" />
                </div>
                <h3 className="text-base font-semibold text-foreground">Pro Feature</h3>
                <p className="text-sm text-muted-foreground max-w-sm mx-auto">{aiBuilderTitle} is available exclusively for Pro users. Upgrade to unlock AI-powered {noun.toLowerCase()} creation.</p>
                <button
                  onClick={() => window.location.href = '/pricing'}
                  className="px-6 py-2.5 text-sm font-bold bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 transition-all"
                >
                  Upgrade to Pro
                </button>
              </div>
            ) : (
              <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
                <textarea
                  autoFocus
                  value={aiBuilderInput}
                  onChange={e => setAiBuilderInput(e.target.value)}
                  placeholder={`Describe your ${noun.toLowerCase()}, project, or goal in detail...\n\ne.g. 'I need to launch a new website by next Friday based on image 1 and using attached specs.pdf. It requires designing 3 pages, writing copy, setting up hosting, and testing on mobile.'`}
                  rows={5}
                  className="w-full bg-muted/40 border border-border rounded-xl px-4 py-3 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary/20"
                />

                <div className="rounded-2xl border border-border bg-muted/20">
                  <button onClick={() => setAiBuilderFilesCollapsed(v => !v)} className="w-full flex items-center justify-between px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Paperclip className="w-4 h-4 text-muted-foreground" />
                      <h3 className="text-sm font-semibold text-foreground">Files</h3>
                      {newFiles.length > 0 && <span className="text-xs text-muted-foreground">({newFiles.length})</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <label onClick={e => e.stopPropagation()} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-muted/50 border border-border hover:bg-muted rounded-lg cursor-pointer transition-all">
                        {showUploadingFiles || uploadingFiles || savingItem ? <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" /> : <Paperclip className="w-3.5 h-3.5 text-primary" />}
                        <span>{showUploadingFiles || uploadingFiles || savingItem ? 'Uploading...' : 'Add File'}</span>
                        <input
                          type="file"
                          multiple
                          disabled={uploadingFiles}
                          onChange={async e => {
                            if (!e.target.files) return;
                            const picked = Array.from(e.target.files || []);
                            e.target.value = '';
                            if (picked.length === 0) return;
                            setUploadingFiles(true);
                            try {
                              await Promise.resolve();
                              setNewFiles(prev => [...prev, ...picked]);
                            } finally {
                              setUploadingFiles(false);
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                      {aiBuilderFilesCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
                    </div>
                  </button>
                  {!aiBuilderFilesCollapsed && (
                    <div className="border-t border-border/60 px-4 py-3 space-y-3">
                      {newFiles.length === 0 ? <p className="text-xs text-muted-foreground">No files yet. Add a file to get started.</p> : (
                        <DraftFileList
                          files={newFiles}
                          onChange={setNewFiles}
                          onRemove={removeNewFile}
                        />
                      )}
                    </div>
                  )}
                </div>
                <div className="rounded-2xl border border-border bg-muted/20">
                  <button onClick={() => setAiBuilderImagesCollapsed(v => !v)} className="w-full flex items-center justify-between px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Image className="w-4 h-4 text-muted-foreground" />
                      <h3 className="text-sm font-semibold text-foreground">Images</h3>
                      {newTaskImages.length > 0 && <span className="text-xs text-muted-foreground">({newTaskImages.length})</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <label onClick={e => e.stopPropagation()} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-muted/50 border border-border hover:bg-muted rounded-lg cursor-pointer transition-all">
                        {showUploadingImages || uploadingImages ? <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" /> : <Image className="w-3.5 h-3.5 text-primary" />}
                        <span>{showUploadingImages || uploadingImages ? 'Uploading...' : 'Add Image'}</span>
                        <input type="file" multiple accept="image/*,.heic,.heif" onChange={async e => { if (!e.target.files) return; const files = Array.from(e.target.files); e.currentTarget.value=''; setUploadingImages(true); try { const newImgs = await convertDraftImagesBatch(files); if (newImgs.length > 0) setNewTaskImages(prev=>[...prev,...newImgs]); } finally { setUploadingImages(false); } }} className="hidden" />
                      </label>
                      {aiBuilderImagesCollapsed ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronUp className="w-4 h-4 text-muted-foreground" />}
                    </div>
                  </button>
                  {!aiBuilderImagesCollapsed && (
                    <div className="border-t border-border/60 px-4 py-3 space-y-3">
                      {newTaskImages.length === 0 ? <p className="text-xs text-muted-foreground">No images yet. Add an image to get started.</p> : (
                        <DraggableImageGrid images={newTaskImages} onReorder={setNewTaskImages} onRemove={id => setNewTaskImages(prev=>prev.filter(img=>img.id!==id))} disabledInBuilder />
                      )}
                    </div>
                  )}
                </div>

                {aiBuilderError && (
                  <p className="text-xs text-destructive bg-destructive/10 px-3 py-2 rounded-lg">{aiBuilderError}</p>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    onClick={() => setAiBuilderOpen(false)}
                    className="px-4 py-2 text-sm text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={generateAITask}
                    disabled={!aiBuilderInput.trim() || aiBuilderLoading}
                    className="flex items-center gap-2 px-5 py-2 text-sm font-bold bg-primary text-primary-foreground rounded-lg disabled:opacity-50 hover:bg-primary/90 transition-all"
                  >
                    {aiBuilderLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        Generating...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        Generate
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default CreateTaskModal;





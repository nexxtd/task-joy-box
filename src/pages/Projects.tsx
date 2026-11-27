import { useLanguage } from '@/context/LanguageContext';
import { dateLocale } from '@/i18n/format';
import React, { useEffect, useMemo, useRef, useState, useCallback, lazy, Suspense } from 'react';
import { flushSync, createPortal } from 'react-dom';
import { DragDropContext, Droppable, DropResult, Draggable, DragStart, BeforeCapture } from '@hello-pangea/dnd';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDotDashed,
  Clock3,
  EyeOff,
  FolderKanban,
  GripVertical,
  LayoutDashboard,
  List,
  Table2,
  Loader2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  Settings2,
  Share2,
  SquarePen,
  Sparkles,
  Trash2,
  Users,
  X,
  ZoomIn,
  ZoomOut,
  CheckSquare,
  StickyNote,
  ArrowLeft,
  Check,
  Link2,
  Flag,
} from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from '@/hooks/use-toast';
import BoardColumn from '@/components/BoardColumn';
import ProjectUsersTab from '@/components/projects/ProjectUsersTab';
import ProjectMilestonesTab from '@/components/projects/ProjectMilestonesTab';
import CenteredDragClone from '@/components/CenteredDragClone';
import ListView from '@/components/ListView';
import ProjectConversation, { ConversationMode } from '@/components/ProjectConversation';
const TaskFullView = lazy(() => import('@/pages/Tasks').then(m => ({ default: m.TaskFullView })));
const NoteFullView = lazy(() => import('@/pages/Notes').then(m => ({ default: m.TaskFullView })));
import CreateTaskModal from '@/components/CreateTaskModal';
import { useBoardContext } from '@/context/BoardContext';
import { useNotesContext } from '@/context/NotesContext';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';
import { useWidgetGrid, cellStyle, type GridWidgetDef } from '@/hooks/useWidgetGrid';
import { WidgetCatalog } from '@/components/shared/WidgetCatalog';
import { getTaskAssignees, stripMemberFromTask } from '@/components/shared/AssignedBadge';
import { invalidateProjectsCache } from '@/lib/projectsCache';
import { PROJECT_HOME_WIDGETS, PROJECT_HOME_STORAGE_KEY, defaultProjectHomeLayout, legacyDefaultProjectHomeLayout, previousDefaultProjectHomeLayout, type ProjectHomeWidgetType } from '@/components/projects/projectHomeWidgets';
import { ProjectHomeWidgetBody } from '@/components/projects/ProjectHomeCardBody';
import { Label, LabelColor, DEFAULT_LABELS, Task } from '@/types/board';
import { fetchTags, createTag, deleteTag, updateTag } from '@/services/tagService';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CircleToggle } from '@/components/ToggleComponents';
import { trackUsage, trackPageVisit } from '@/lib/usage';
import { useIsMobile } from '@/hooks/use-mobile';
import { useResizablePanelWidth } from '@/hooks/useResizablePanelWidth';
import { beginPointerPlannerDrag, finishPointerPlannerDrag } from '@/lib/plannerDrag';
import { ROLE_OPTIONS, RolePermissionSelect } from '@/components/projects/RolePermissionSelect';
import { CustomDatePicker } from '@/components/shared/CustomPickers';
import { writeCachedProjects } from '@/lib/projectsCache';
import { PLAN_LIMITS as CENTRAL_PLAN_LIMITS, normalizePlanTier, getLimitButtonProps } from '@/lib/planLimits';
import { PlannerTableView, PlannerQuickFilterBar, matchesPlannerQuickFilter, type TableQuickFilter, type TableProjectGroup } from '@/components/shared/PlannerTableView';

type ProjectTab = 'home' | 'board' | 'list' | 'table' | 'users' | 'milestones' | 'chat';

interface ProjectMember {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'member' | 'view' | 'edit' | 'full edit' | 'admin';
}

interface ProjectMeta {
  id: number;
  name: string;
  color: string;
  description: string;
  archived: boolean;
  completed: boolean;
  inviteCode: string;
  ownerId: number;
  members: ProjectMember[];
  memberCount: number;
}

const STORAGE_COLORS = ['#3b82f6', '#22c55e', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899'];
const PROJECT_COLOR_OPTIONS = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899', '#6b7280', '#14b8a6', '#f43f5e'];
const PLAN_LIMITS: Record<'free' | 'premium' | 'pro', number> = { free: 5, premium: 15, pro: 20 };
const COLUMN_LIMITS: Record<'free' | 'premium' | 'pro', number> = { free: 10, premium: 15, pro: 20 };
const MEMBER_LIMITS: Record<'free' | 'premium' | 'pro', number> = { free: 10, premium: 15, pro: 20 };

const Projects: React.FC = () => {
  // Subscribe to language changes so dates/numbers and auto-translated JSX update straight away with no refresh.
  useLanguage();
  const { board, moveTask, reorderColumns, addColumn, updateColumn, deleteColumn, ensureProjectColumns, updateTask, toggleChecklistItem, addChecklistItem, deleteChecklistItem, deleteTask } = useBoardContext();
  const notesCtx = useNotesContext();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => { trackPageVisit('projects'); }, []);

  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [selectedNote, setSelectedNote] = useState<Task | null>(null);
  const [currentTab, setCurrentTab] = useState<ProjectTab>('home');
  const [showProjectMenuId, setShowProjectMenuId] = useState<number | null>(null);
  const [editingProjectId, setEditingProjectId] = useState<number | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [showProjectColorPicker, setShowProjectColorPicker] = useState(false);
  const [editingName, setEditingName] = useState('');
  const [addingProject, setAddingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectColor, setNewProjectColor] = useState(STORAGE_COLORS[0]);
  const [newProjectDescription, setNewProjectDescription] = useState('');
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [limitHint, setLimitHint] = useState(false);
  const [joinState, setJoinState] = useState<'idle' | 'joining' | 'failed'>('idle');

  const [addingColumn, setAddingColumn] = useState(false);
  const [newColTitle, setNewColTitle] = useState('');

  const [milestones, setMilestones] = useState<{ id: number; name: string; date: string; description?: string; completed?: boolean }[]>([]);
  const [showMilestonePopup, setShowMilestonePopup] = useState(false);
  const [editingMilestoneId, setEditingMilestoneId] = useState<number | null>(null);
  const [newMilestoneName, setNewMilestoneName] = useState('');
  const [newMilestoneDate, setNewMilestoneDate] = useState('');
  const [newMilestoneDesc, setNewMilestoneDesc] = useState('');
  const [milestonesLoading, setMilestonesLoading] = useState(false);

  const [selectedMember, setSelectedMember] = useState<ProjectMember | null>(null);
  const [memberToRemove, setMemberToRemove] = useState<ProjectMember | null>(null);

  interface JoinRequest {
    id: number;
    userId: number;
    name: string;
    email: string;
    createdAt: string;
  }
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([]);
  const [joinRequestsLoading, setJoinRequestsLoading] = useState(false);
  const [joinDecisionId, setJoinDecisionId] = useState<number | null>(null);

  const loadJoinRequests = async (projectId: number) => {
    setJoinRequestsLoading(true);
    try {
      const response = await fetch(`/api/projects/${projectId}/join-requests`, { credentials: 'include' });
      const data = await response.json().catch(() => ({}));
      if (response.ok && Array.isArray(data.requests)) setJoinRequests(data.requests);
      else setJoinRequests([]);
    } catch {
      setJoinRequests([]);
    } finally {
      setJoinRequestsLoading(false);
    }
  };

  const handleJoinDecision = async (requestId: number, decision: 'approve' | 'deny') => {
    if (!selectedProject || joinDecisionId !== null) return;
    setJoinDecisionId(requestId);
    try {
      const response = await fetch(`/api/projects/${selectedProject.id}/join-requests/${requestId}/${decision}`, {
        method: 'POST',
        credentials: 'include',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || `Could not ${decision} request`);
      if (decision === 'approve' && data.project) {
        setProjects(prev => prev.map(project => (project.id === data.project.id ? data.project : project)));
        toast({ title: 'Request approved', description: 'The new member has joined the project.' });
      } else {
        toast({ title: 'Request denied', description: 'The join request was declined.' });
      }
      setJoinRequests(prev => prev.filter(r => r.id !== requestId));
    } catch (error: any) {
      toast({ title: 'Action failed', description: error?.message || 'Could not update the join request.' });
    } finally {
      setJoinDecisionId(null);
    }
  };

  const [projectToDelete, setProjectToDelete] = useState<number | null>(null);
  const [projectToLeave, setProjectToLeave] = useState<number | null>(null);

  const [projectOrder, setProjectOrder] = useState<number[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (!user?.id) return false;
    try { return localStorage.getItem(`sidebar_collapsed_${user.id}`) === 'true'; } catch { return false; }
  });

  // Board "Add Task" popup state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createModalColumnId, setCreateModalColumnId] = useState<string | undefined>(undefined);
  const [createModalVariant, setCreateModalVariant] = useState<'task' | 'note'>('task');

  // Unified "Add" popup (Task / Note)
  const [addPopupOpen, setAddPopupOpen] = useState(false);
  const [addPopupType, setAddPopupType] = useState<'task' | 'note' | null>(null);
  const [addExistingStep, setAddExistingStep] = useState(false);
  const [addExistingSelected, setAddExistingSelected] = useState<Set<string>>(() => new Set());

  const ADD_TYPES = [
    { id: 'task', label: 'Task', description: 'To-dos, projects and checklists', icon: CheckSquare, path: '/tasks' },
    { id: 'note', label: 'Note', description: 'Free-form ideas and docs', icon: StickyNote, path: '/notes' },
  ] as const;

  const existingItemsFor = (type: 'task' | 'note' | null) => {
    if (!type) return [];
    const all = type === 'note'
      ? notesCtx.board.tasks
      : board.tasks;
    // Include items outside this project plus items already in the project
    // but not in any of its columns (e.g. legacy notes with only projectId)
    // so their column can be (re)assigned the same way as a new item.
    const projectColumnIds = new Set(
      [...board.columns].filter(c => c.projectId === selectedProject?.id).map(c => c.id),
    );
    return all.filter(t => {
      if (t.projectId !== selectedProject?.id) return true;
      return !projectColumnIds.has((t as any).columnId);
    });
  };

  const openAddPopup = () => {
    setAddPopupOpen(true);
    setAddPopupType(null);
    setAddExistingStep(false);
    setAddExistingSelected(new Set());
  };

  const handleAddExisting = () => {
    if (!selectedProject) return;
    if (addExistingSelected.size === 0) return;
    const isNote = addPopupType === 'note';
    const isTask = !isNote;
    const sourceBoard = isTask ? board : notesCtx.board;
    const update = isTask
      ? updateTask
      : notesCtx.updateTask;
    // Tasks must live in a column that belongs to the target project,
    // otherwise the project board (which filters by both projectId AND
    // column.projectId) will never show them — the old code only set
    // projectId, so the toast said "Item added" but nothing appeared.
    if (isTask) {
      const projectColumns = [...sourceBoard.columns]
        .filter(c => c.projectId === selectedProject.id)
        .sort((a, b) => a.order - b.order);
      const preferred = createModalColumnId
        ? projectColumns.find(c => c.id === createModalColumnId)
        : undefined;
      const targetColumnId = preferred?.id ?? projectColumns[0]?.id;
      if (!targetColumnId) {
        toast({ title: 'No columns yet', description: `Add a column to "${selectedProject.name}" first, then add tasks.` });
        return;
      }
      const baseOrder = sourceBoard.tasks.filter(t => t.columnId === targetColumnId).length;
      let applied = 0;
      addExistingSelected.forEach(id => {
        const task = sourceBoard.tasks.find(t => t.id === id);
        if (!task) return;
        // Skip tasks already correctly placed
        if (task.projectId === selectedProject.id && task.columnId === targetColumnId) return;
        const updates: Partial<Task> = { projectId: selectedProject.id, projectName: selectedProject.name };
        if (task.columnId !== targetColumnId) {
          updates.columnId = targetColumnId;
          updates.order = baseOrder + applied;
        }
        update(id, updates);
        applied += 1;
      });
      if (applied === 0) {
        toast({ title: 'Already in project', description: 'Selected items are already in this project.' });
        return;
      }
      toast({ title: applied > 1 ? `${applied} items added` : 'Item added', description: `Added to "${selectedProject.name}"` });
    } else {
      // Notes share the project board columns (which live in the tasks
      // board) the same way tasks do: a note must carry both projectId AND
      // a columnId of that project, otherwise the Board/List tabs (which
      // filter by column) will never show it.
      const projectColumns = [...board.columns]
        .filter(c => c.projectId === selectedProject.id)
        .sort((a, b) => a.order - b.order);
      const preferred = createModalColumnId
        ? projectColumns.find(c => c.id === createModalColumnId)
        : undefined;
      const targetColumnId = preferred?.id ?? projectColumns[0]?.id;
      if (!targetColumnId) {
        toast({ title: 'No columns yet', description: `Add a column to "${selectedProject.name}" first, then add notes.` });
        return;
      }
      const baseOrder = notesCtx.board.tasks.filter(t => (t as any).columnId === targetColumnId).length;
      let applied = 0;
      addExistingSelected.forEach(id => {
        const note = notesCtx.board.tasks.find(t => t.id === id);
        if (!note) return;
        if (note.projectId === selectedProject.id && (note as any).columnId === targetColumnId) return;
        const updates: Partial<Task> = { projectId: selectedProject.id, projectName: selectedProject.name };
        if ((note as any).columnId !== targetColumnId) {
          (updates as any).columnId = targetColumnId;
          updates.order = baseOrder + applied;
        }
        notesCtx.updateTask(id, updates);
        applied += 1;
      });
      if (applied === 0) {
        toast({ title: 'Already in project', description: 'Selected notes are already in this project.' });
        return;
      }
      toast({ title: applied > 1 ? `${applied} notes added` : 'Note added', description: `Added to "${selectedProject.name}"` });
    }
    setAddPopupOpen(false);
    setAddPopupType(null);
    setAddExistingStep(false);
    setAddExistingSelected(new Set());
  };

  // Project chat state. The conversation UI lives in <ProjectConversation /> so
  // the same panel can render inline (Chat tab), docked beside the board, or as
  // a floating draggable/resizable window.
  const [chatSideOpen, setChatSideOpen] = useState(false);
  const [chatMode, setChatMode] = useState<ConversationMode>('floating');
  const lastNonChatTabRef = useRef<ProjectTab>('board');
  useEffect(() => {
    if (currentTab !== 'chat') lastNonChatTabRef.current = currentTab;
  }, [currentTab]);
  const [chatMoveDockHint, setChatMoveDockHint] = useState<{ active: boolean; overDock: boolean }>({ active: false, overDock: false });
  // Narrow viewports have no room for a docked panel, so the conversation
  // always floats there instead.
  const isMobile = useIsMobile();
  const projectWorkspaceRef = useRef<HTMLDivElement>(null);
  const [workspaceWidth, setWorkspaceWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  useEffect(() => {
    const el = projectWorkspaceRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (typeof w === 'number' && w > 0) setWorkspaceWidth(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [selectedProjectId]);
  const chatSurfaceOpen = chatSideOpen && Boolean(selectedProjectId);
  // Also treat narrow split panes as compact: float the chat when the project workspace is narrow.
  const paneNarrow = Boolean(selectedProjectId) && !isMobile && workspaceWidth < 820;
  const showDockedChat = chatSurfaceOpen && chatMode === 'docked' && !paneNarrow;
  const showFloatingChat = chatSurfaceOpen && (chatMode === 'floating' || paneNarrow || isMobile);
  const dockMaxWidth = Math.min(680, Math.max(320, workspaceWidth - 360));
  const { width: dockedChatWidth, startResize: startDockChatResize, resetWidth: resetDockChatWidth } = useResizablePanelWidth({
    storageKey: 'projects_docked_chat_width_v1',
    defaultWidth: 380,
    minWidth: 280,
    maxWidth: dockMaxWidth,
    side: 'right',
  });

  const handleChatMoveStateChange = useCallback((moving: boolean, point?: { x: number; y: number }) => {
    if (!moving || paneNarrow || isMobile) {
      setChatMoveDockHint(prev => (prev.active ? { active: false, overDock: false } : prev));
      return;
    }
    const dockZone = document.querySelector<HTMLElement>('[data-chat-dock-dropzone="true"]');
    const rect = dockZone?.getBoundingClientRect();
    const overDock = Boolean(
      point && rect && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom,
    );
    // Called on every pointermove: skip the page re-render when nothing changed.
    setChatMoveDockHint(prev => (prev.active && prev.overDock === overDock ? prev : { active: true, overDock }));
  }, [paneNarrow, isMobile]);

  const handlePopOutChatToSide = useCallback((targetMode: 'docked' | 'floating') => {
    const effectiveMode = (paneNarrow || isMobile) ? 'floating' : targetMode;
    setChatMoveDockHint({ active: false, overDock: false });
    setChatMode(effectiveMode);
    setChatSideOpen(true);
    if (currentTab === 'chat') {
      setCurrentTab(lastNonChatTabRef.current === 'chat' ? 'board' : lastNonChatTabRef.current);
    }
  }, [paneNarrow, isMobile, currentTab]);

  // Board pan/zoom state
  const [boardZoom, setBoardZoom] = useState(1);
  const [boardOffset, setBoardOffset] = useState({ x: 48, y: 32 });
  const [isBoardPanning, setIsBoardPanning] = useState(false);
  const boardPanStart = useRef({ x: 0, y: 0 });
  const boardCanvasRef = useRef<HTMLDivElement>(null);
  const projectMenuRef = useRef<HTMLDivElement>(null);
  const MIN_ZOOM = 0.25;
  const MAX_ZOOM = 2;
  const ZOOM_STEP = 0.1;

  const TAG_COLOR_OPTIONS: LabelColor[] = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'];
  const randomTagColor = (): LabelColor => TAG_COLOR_OPTIONS[Math.floor(Math.random() * TAG_COLOR_OPTIONS.length)] || 'blue';
  const normalizeTagName = (value: string) => value.trim().replace(/\s+/g, ' ');
  const SHARED_TAG_PREFIX = 'shared-tag-';
  const SHARED_COLOR_MAP: Record<string, LabelColor> = { red: 'red', orange: 'orange', yellow: 'yellow', green: 'green', blue: 'blue', purple: 'purple', pink: 'pink' };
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
  const sharedTagToLabel = (tag: { id: number; name: string; color: string }): Label => ({
    id: sharedTagLabelId(tag.id),
    name: tag.name,
    color: SHARED_COLOR_MAP[tag.color.toLowerCase()]
      || SHARED_COLOR_HEX_MAP.find(item => item.hex.toLowerCase() === tag.color.toLowerCase())?.color
      || 'blue',
  });

  const [sharedTags, setSharedTags] = useState<{ id: number; name: string; color: string }[]>([]);

  useEffect(() => {
    const loadSharedTags = async () => {
      try {
        setSharedTags(await fetchTags());
      } catch {
        setSharedTags([]);
      }
    };
    loadSharedTags();
  }, []);
  useEffect(() => {
    if (showProjectMenuId === null) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (projectMenuRef.current && projectMenuRef.current.contains(target)) return;
      if (target && target.closest('[data-project-menu-toggle]')) return;
      setShowProjectMenuId(null);
    };

    const handleScroll = () => setShowProjectMenuId(null);

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('scroll', handleScroll, true);
    };
  }, [showProjectMenuId]);

  useEffect(() => {
    if (user?.id) {
      try {
        const saved = localStorage.getItem(`project_order_${user.id}`);
        if (saved) setProjectOrder(JSON.parse(saved));
      } catch {}
    }
  }, [user?.id]);

  useEffect(() => {
    if (!selectedProjectId) { setMilestones([]); return; }
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 8000);
    setMilestonesLoading(true);
    fetch(`/api/milestones/${selectedProjectId}`, { credentials: 'include', signal: ctrl.signal })
      .then(r => r.ok ? r.json() : { milestones: [] })
      .then(d => setMilestones(d.milestones || []))
      .catch(() => setMilestones([]))
      .finally(() => { clearTimeout(tid); setMilestonesLoading(false); });
    return () => { ctrl.abort(); clearTimeout(tid); };
  }, [selectedProjectId]);
  const mainScrollRef = useRef<HTMLElement>(null);
  const scrollMemoryRef = useRef<Record<string, number>>({});
  const prevProjectIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (mainScrollRef.current && prevProjectIdRef.current !== null) {
      scrollMemoryRef.current[String(prevProjectIdRef.current)] = mainScrollRef.current.scrollTop;
    }
    prevProjectIdRef.current = selectedProjectId;
    const saved = selectedProjectId !== null ? scrollMemoryRef.current[String(selectedProjectId)] : 0;
    requestAnimationFrame(() => {
      if (mainScrollRef.current) {
        mainScrollRef.current.scrollTop = saved ?? 0;
      }
    });
  }, [selectedProjectId]);
  // Board zoom with wheel
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setBoardZoom(z => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +(z - e.deltaY * 0.001).toFixed(3))));
      }
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, []);

  const handleBoardPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (document.body.classList.contains('is-dragging')) return;
    // Never start a board pan from a draggable card/column: the pointer is
    // about to start a dnd drag, and panning underneath it shifts every drop
    // target so the card can never settle (looks "stuck" mid-animation).
    if ((e.target as HTMLElement).closest('[data-rbd-drag-handle-context-id], [data-rbd-draggable-context-id]')) return;
    if ((e.target as HTMLElement).closest('[data-pan-enabled="true"]')) {
      // Allow panning on expanded content
    } else if ((e.target as HTMLElement).closest('[data-no-pan="true"]')) {
      return;
    }
    setIsBoardPanning(true);
    boardPanStart.current = { x: e.clientX - boardOffset.x, y: e.clientY - boardOffset.y };
  };

  const handleBoardPointerMove = (e: PointerEvent) => {
    if (isBoardPanning) {
      setBoardOffset({ x: e.clientX - boardPanStart.current.x, y: e.clientY - boardPanStart.current.y });
    }
  };

  const handleBoardPointerUp = () => {
    setIsBoardPanning(false);
  };

  // Use window-level pointer events so panning works even when expanded content captures React events
  useEffect(() => {
    if (!isBoardPanning) return;
    const onMove = (e: PointerEvent) => {
      setBoardOffset({ x: e.clientX - boardPanStart.current.x, y: e.clientY - boardPanStart.current.y });
    };
    const onUp = () => setIsBoardPanning(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isBoardPanning]);

  const handleAddColumn = () => {
    if (newColTitle.trim() && selectedProjectId) {
      addColumn(newColTitle.trim(), selectedProjectId);
      setNewColTitle('');
      setAddingColumn(false);
    }
  };

  const openProjectMenu = (e: React.MouseEvent<HTMLButtonElement>, projectId: number) => {
    e.stopPropagation();
    if (showProjectMenuId !== projectId) {
      const rowEl = (e.currentTarget as HTMLElement).closest('[data-project-row]') as HTMLElement | null;
      const rect = (rowEl || e.currentTarget).getBoundingClientRect();
      const asideEl = rowEl?.closest('aside') as HTMLElement | null;
      const asideRect = asideEl?.getBoundingClientRect();
      const mainRect = mainScrollRef.current?.getBoundingClientRect();
      let left = rect.right + 12;
      if (asideRect && mainRect) {
        // Roughly the middle of the gap between the project list panel and the board content.
        const boardContentLeft = mainRect.left + 24; // matches the p-6 padding of the main area
        left = (asideRect.right + boardContentLeft) / 2;
        // Keep a clear minimum gap from the project list edge.
        left = Math.max(left, rect.right + 20);
      }
      // Keep the menu on screen.
      left = Math.min(left, window.innerWidth - 280);
      setMenuPos({
        top: Math.max(8, Math.min(rect.top, window.innerHeight - 300)),
        left,
      });
      setShowProjectColorPicker(false);
    }
    setShowProjectMenuId(prev => prev === projectId ? null : projectId);
  };

  const handleAddMilestone = async (name: string, date: string, description?: string) => {
    if (!selectedProjectId) return;
    try {
      const res = await fetch(`/api/milestones/${selectedProjectId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name, date, description }),
      });
      const data = await res.json();
      if (data.milestone) setMilestones(prev => [...prev, data.milestone]);
    } catch {
      toast({ title: 'Error', description: 'Failed to create milestone' });
    }
  };

  const handleToggleMilestone = async (milestone: { id: number; completed?: boolean }) => {
    if (!selectedProjectId) return;
    const next = !milestone.completed;
    setMilestones(prev => prev.map(m => m.id === milestone.id ? { ...m, completed: next } : m));
    try {
      const res = await fetch(`/api/milestones/${selectedProjectId}/${milestone.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ completed: next }),
      });
      if (!res.ok) throw new Error('Update failed');
    } catch {
      setMilestones(prev => prev.map(m => m.id === milestone.id ? { ...m, completed: !next } : m));
      toast({ title: 'Error', description: 'Failed to update milestone' });
    }
  };

  const handleUpdateMilestone = async (id: number, name: string, date: string, description?: string) => {
    if (!selectedProjectId) return;
    setMilestones(prev => prev.map(m => m.id === id ? { ...m, name, date, description } : m));
    try {
      const res = await fetch(`/api/milestones/${selectedProjectId}/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name, date, description: description || null }),
      });
      if (!res.ok) throw new Error('Update failed');
    } catch {
      toast({ title: 'Error', description: 'Failed to update milestone' });
    }
  };

  // Optimistic: the milestone shows immediately with a temporary id, then is
  // swapped for the saved row once the server answers.
  const handleCreateMilestoneFromTab = async (payload: { name: string; date: string; description: string }) => {
    if (!selectedProjectId) return;
    const tempId = -Date.now();
    const sortByDate = (list: any[]) => [...list].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    setMilestones(prev => sortByDate([...prev, { id: tempId, projectId: selectedProjectId, completed: false, ...payload } as any]));
    try {
      const res = await fetch(`/api/milestones/${selectedProjectId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.milestone) throw new Error(data.error || 'Failed to create milestone');
      setMilestones(prev => sortByDate(prev.map(m => (m.id === tempId ? data.milestone : m))));
    } catch (err) {
      setMilestones(prev => prev.filter(m => m.id !== tempId));
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to create milestone', variant: 'destructive' });
    }
  };

  const handleDeleteMilestoneFromTab = async (milestoneId: number) => {
    if (!selectedProjectId) return;
    const prev = milestones;
    setMilestones(curr => curr.filter(m => m.id !== milestoneId));
    try {
      const res = await fetch(`/api/milestones/${selectedProjectId}/${milestoneId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Delete failed');
    } catch {
      setMilestones(prev);
      toast({ title: 'Error', description: 'Failed to delete milestone', variant: 'destructive' });
    }
  };

  const applyMemberRoleLocally = (projectId: number, memberId: number, role: string) => {
    setProjects(prev => prev.map(p => (p.id === projectId
      ? { ...p, members: p.members.map(m => (m.id === memberId ? { ...m, role: role as ProjectMember['role'] } : m)) }
      : p)));
  };

  // Optimistic: the UI updates instantly, the server call runs in the background.
  const handleChangeProjectMemberRole = async (memberId: number, role: string) => {
    if (!selectedProject) return;
    const projectId = selectedProject.id;
    const previousRole = selectedProject.members.find(m => m.id === memberId)?.role;
    applyMemberRoleLocally(projectId, memberId, role);
    setSelectedMember(prev => (prev && prev.id === memberId ? { ...prev, role: role as ProjectMember['role'] } : prev));
    try {
      const response = await fetch(`/api/projects/${projectId}/members/${memberId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ role }),
      });
      if (!response.ok) throw new Error('failed');
      const data = await response.json();
      if (data?.project) setProjects(prev => prev.map(p => (p.id === projectId ? data.project : p)));
    } catch {
      if (previousRole) {
        applyMemberRoleLocally(projectId, memberId, previousRole);
        setSelectedMember(prev => (prev && prev.id === memberId ? { ...prev, role: previousRole } : prev));
      }
      toast({ title: 'Error', description: 'Failed to update member role', variant: 'destructive' });
    }
  };

  const planTier = (user?.subscriptionTier === 'pro'
    ? 'pro'
    : user?.subscriptionTier === 'premium'
      ? 'premium'
      : 'free') as 'free' | 'premium' | 'pro';
  const normalizedTier = normalizePlanTier(user?.subscriptionTier);
  const projectLimit = PLAN_LIMITS[planTier];
  const activeCount = projects.filter(project => !project.archived).length;
  const canAddProject = activeCount < projectLimit;
  const isPremium = user?.subscriptionTier === 'premium' || user?.subscriptionTier === 'pro';
  const isPro = user?.subscriptionTier === 'pro';

  const allTags = useMemo(() => {
    const byName = new Map<string, Label>();
    DEFAULT_LABELS.forEach(label => byName.set(normalizeTagName(label.name).toLowerCase(), label));
    board.tasks.forEach(task => task.labels.forEach(label => {
      const key = normalizeTagName(label.name).toLowerCase();
      if (!byName.has(key)) byName.set(key, label);
    }));
    notesCtx.board.tasks.forEach(note => note.labels.forEach(label => {
      const key = normalizeTagName(label.name).toLowerCase();
      if (!byName.has(key)) byName.set(key, label);
    }));
    sharedTags.forEach(tag => {
      const label = sharedTagToLabel(tag);
      const key = normalizeTagName(label.name).toLowerCase();
      byName.set(key, label);
    });
    return Array.from(byName.values());
  }, [board.tasks, notesCtx.board.tasks, sharedTags]);

  const toggleNoteTag = (taskId: string, label: Label) => {
    const note = notesCtx.board.tasks.find(item => item.id === taskId);
    if (!note) return;
    const has = note.labels.some(item => item.id === label.id);
    notesCtx.updateTask(taskId, { labels: has ? note.labels.filter(item => item.id !== label.id) : [...note.labels, label] });
  };

  const toggleTaskTag = (taskId: string, label: Label) => {
    const task = board.tasks.find(item => item.id === taskId);
    if (!task) return;
    const has = task.labels.some(item => item.id === label.id);
    const nextLabels = has ? task.labels.filter(item => item.id !== label.id) : [...task.labels, label];
    updateTask(taskId, { labels: nextLabels });
  };

  const createSharedTaskLabel = async (name: string, color: LabelColor): Promise<Label> => {
    const tag = await createTag({ name, color });
    setSharedTags(prev => prev.some(t => t.id === tag.id) ? prev : [...prev, tag]);
    return sharedTagToLabel(tag);
  };

  const deleteTagEverywhere = async (tagId: string) => {
    if (tagId.startsWith(SHARED_TAG_PREFIX)) {
      const sharedTagId = Number(tagId.slice(SHARED_TAG_PREFIX.length));
      if (!Number.isNaN(sharedTagId)) {
        try { await deleteTag(sharedTagId); } catch { return; }
      }
    }
    board.tasks.forEach(task => {
      if (task.labels.some(label => label.id === tagId)) {
        updateTask(task.id, { labels: task.labels.filter(label => label.id !== tagId) });
      }
    });
  };

  const renameTagEverywhere = async (tagId: string, newName: string) => {
    const name = normalizeTagName(newName);
    if (!name) return;

    if (tagId.startsWith(SHARED_TAG_PREFIX)) {
      const sharedTagId = Number(tagId.slice(SHARED_TAG_PREFIX.length));
      if (!Number.isNaN(sharedTagId)) {
        try {
          const updated = await updateTag(sharedTagId, { name });
          setSharedTags(prev => prev.map(tag => tag.id === sharedTagId ? { ...tag, name: updated.name } : tag));
        } catch { return; }
      }
    }

    board.tasks.forEach(task => {
      if (task.labels.some(label => label.id === tagId)) {
        updateTask(task.id, { labels: task.labels.map(label => label.id === tagId ? { ...label, name } : label) });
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
        } catch { return; }
      }
    }

    board.tasks.forEach(task => {
      if (task.labels.some(label => label.id === tagId)) {
        updateTask(task.id, { labels: task.labels.map(label => label.id === tagId ? { ...label, color } : label) });
      }
    });
  };

  const selectedProject = useMemo(
    () => projects.find(project => project.id === selectedProjectId) || projects[0] || null,
    [projects, selectedProjectId],
  );

  const currentProjectColumns = useMemo(
    () => board.columns.filter(c => c.projectId === selectedProject?.id),
    [board.columns, selectedProject?.id]
  );
  const columnLimit = COLUMN_LIMITS[planTier] || 10;
  const isColumnLimitReached = currentProjectColumns.length >= columnLimit;
  const memberLimit = MEMBER_LIMITS[planTier] || 10;
  const isMemberLimitReached = (selectedProject?.members?.length || 0) >= memberLimit;

  // Derive current user's role and edit permissions
  const currentUserMember = selectedProject?.members.find(m => m.id === user?.id);
  const currentUserRole: string = selectedProject?.ownerId === user?.id
    ? 'owner'
    : currentUserMember?.role || 'view';
  // Only owner, edit, full edit, and admin can edit - 'view' and 'member' are read-only
  const canEdit = ['owner', 'edit', 'full edit', 'admin'].includes(currentUserRole);
  const canManage = currentUserRole === 'owner';
  const canCreateTasks = canEdit;

  // Owners review pending join requests for the selected project.
  useEffect(() => {
    if (!selectedProject?.id || !canManage) {
      setJoinRequests([]);
      return;
    }
    loadJoinRequests(selectedProject.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProject?.id, canManage]);

  const currentTask = selectedTask ? board.tasks.find(t => t.id === selectedTask.id) : null;
  const currentNote = selectedNote ? notesCtx.board.tasks.find(t => t.id === selectedNote.id) ?? selectedNote : null;
  useEffect(() => {
    if (selectedNote?.id) {
      void notesCtx.loadNoteBody?.(selectedNote.id);
    }
  }, [selectedNote?.id, notesCtx.loadNoteBody]);
  const projectTasks = useMemo(
    () => board.tasks.filter(task => task.projectId === selectedProject?.id),
    [board.tasks, selectedProject?.id]
  );
  const projectNotes = useMemo(
    () => notesCtx.board.tasks.filter(task => task.projectId === selectedProject?.id),
    [notesCtx.board.tasks, selectedProject?.id]
  );

  // Message loading/polling and sending live inside <ProjectConversation />,
  // which fetches for itself and mounts only while the chat is visible. Here we
  // just build the task/note lists it offers for linking to a message.
  const boardColumnById = useMemo(() => {
    const map = new Map<string, string>();
    board.columns.forEach(col => map.set(col.id, col.title));
    return map;
  }, [board.columns]);

  const linkableTasks = useMemo(
    () => projectTasks.slice(0, 200).map(task => ({
      id: task.id,
      title: task.title,
      columnName: boardColumnById.get(task.columnId),
      done: Boolean(task.completed),
    })),
    [projectTasks, boardColumnById]
  );
  const linkableNotes = useMemo(
    () => projectNotes.slice(0, 200).map(note => ({
      id: note.id,
      title: note.title,
      columnName: boardColumnById.get((note as any).columnId),
    })),
    [projectNotes, boardColumnById]
  );

  const recentActivity = useMemo(
    () => [...projectTasks]
      .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime())
      .slice(0, 10)
      .map(task => {
        const lastEntry = (task.activityLog || []).slice(-1)[0];
        return {
          id: task.id,
          text: lastEntry
            ? `${task.title}: ${lastEntry.text}`
            : `${task.title}${task.completed ? ' was completed' : ' was updated'}`,
          time: lastEntry?.createdAt || task.updatedAt || task.createdAt,
          actor: lastEntry?.actor,
        };
      }),
    [projectTasks],
  );

  // Customizable project home, same widget engine as Dashboard and Insights.
  const projectHomeGrid = useWidgetGrid<ProjectHomeWidgetType>({
    defs: PROJECT_HOME_WIDGETS,
    storageKey: PROJECT_HOME_STORAGE_KEY,
    defaultLayout: defaultProjectHomeLayout,
    legacyDefaults: [legacyDefaultProjectHomeLayout, previousDefaultProjectHomeLayout],
    tier: 'pro',
  });
  useEffect(() => {
    // Let drag-to-edge auto-scroll use the page's real scroll container.
    (projectHomeGrid.scrollElRef as React.MutableRefObject<HTMLElement | null>).current = mainScrollRef.current;
  });

  useEffect(() => {
    if (!user?.id) { setProjectsLoading(false); return; }
    const cacheKey = `projects_cache_${user.id}`;
    let cancelled = false;
    let hadCache = false;

    const applyLoaded = (loaded: ProjectMeta[]) => {
      setProjects(loaded);
      // Keep the current selection when still valid, else pick the first.
      setSelectedProjectId(prev => {
        if (prev !== null && loaded.some(p => p.id === prev)) return prev;
        return loaded[0]?.id ?? null;
      });
    };

    // Instant paint from cache (stale-while-revalidate, same pattern as boards).
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const cached = JSON.parse(raw);
        if (Array.isArray(cached) && cached.length > 0) {
          hadCache = true;
          applyLoaded(cached);
          setProjectsLoading(false);
        }
      }
    } catch {}

    const fetchWithTimeout = async (): Promise<ProjectMeta[]> => {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 8000);
      try {
        const response = await fetch('/api/projects', { credentials: 'include', signal: ctrl.signal });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        return data.projects || [];
      } finally {
        clearTimeout(tid);
      }
    };

    const load = async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const loaded = await fetchWithTimeout();
          if (cancelled) return;
          applyLoaded(loaded);
          try { localStorage.setItem(cacheKey, JSON.stringify(loaded)); } catch {}
          setProjectsLoading(false);
          return;
        } catch (error) {
          if (cancelled) return;
          if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 800));
        }
      }
      if (cancelled) return;
      console.error('Failed to load projects');
      setProjectsLoading(false);
      // Only complain when there is nothing to show (no cache).
      if (!hadCache) toast({ title: 'Projects unavailable', description: 'Could not load your projects.' });
    };
    load();
    return () => { cancelled = true; };
  }, [user?.id]);

  // Keep the cache fresh after local mutations (create/rename/delete/...).
  useEffect(() => {
    if (!user?.id || projectsLoading) return;
    writeCachedProjects(user.id, projects);
    if (projects.length === 0) return;
    try { localStorage.setItem(`projects_cache_${user.id}`, JSON.stringify(projects)); } catch {}
  }, [projects, projectsLoading, user?.id]);

  useEffect(() => {
    const projParam = searchParams.get('project');
    const tabParam = searchParams.get('tab') as ProjectTab | null;
    if (projParam) {
      const pid = parseInt(projParam, 10);
      if (Number.isFinite(pid) && projects.some(p => p.id === pid)) {
        setSelectedProjectId(pid);
      }
    }
    if (tabParam && ['home', 'board', 'list', 'table', 'users', 'milestones', 'chat'].includes(tabParam)) {
      setCurrentTab(tabParam);
    }
  }, [searchParams, projects]);

  useEffect(() => {
    const joinCode = searchParams.get('join');
    if (!joinCode || joinState !== 'idle') return;

    const join = async () => {
      setJoinState('joining');
      try {
        const response = await fetch(`/api/projects/join/${joinCode}`, {
          method: 'POST',
          credentials: 'include',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Join failed');
        if (data.pending) {
          toast({ title: 'Join request sent', description: data.message || 'The project owner will review your request before you join.' });
          searchParams.delete('join');
          setSearchParams(searchParams, { replace: true });
          return;
        }
        const nextProject: ProjectMeta | undefined = data.project;
        if (nextProject) {
          setProjects(prev => {
            const without = prev.filter(project => project.id !== nextProject.id);
            return [...without, nextProject];
          });
          setSelectedProjectId(nextProject.id);
        }
        toast({ title: 'Joined project', description: 'You have been added to the project.' });
        searchParams.delete('join');
        setSearchParams(searchParams, { replace: true });
      } catch (error: any) {
        setJoinState('failed');
        toast({ title: 'Could not join project', description: error?.message || 'Invite link is invalid or you reached your limit.' });
      }
    };

    join();
  }, [joinState, searchParams, setSearchParams]);

  useEffect(() => {
    if (!selectedProjectId && projects[0]) setSelectedProjectId(projects[0].id);
  }, [projects, selectedProjectId]);

  useEffect(() => {
    if (selectedProjectId && !board.columns.some(c => c.projectId === selectedProjectId)) {
      ensureProjectColumns(selectedProjectId);
    }
  }, [selectedProjectId, board.columns, ensureProjectColumns]);

  const sortProjects = (items: ProjectMeta[]) => {
    return [...items].sort((a, b) => {
      const idxA = projectOrder.indexOf(a.id);
      const idxB = projectOrder.indexOf(b.id);
      if (idxA === -1 && idxB === -1) return 0;
      if (idxA === -1) return 1;
      if (idxB === -1) return -1;
      return idxA - idxB;
    });
  };

  // Active = not archived AND not completed; they appear in Completed section once marked complete
  const activeProjects = sortProjects(projects.filter(project => !project.archived && !project.completed));
  const completedProjects = sortProjects(projects.filter(project => project.completed && !project.archived));
  const archivedProjects = sortProjects(projects.filter(project => project.archived));

  const persistProject = async (projectId: number, updates: Partial<ProjectMeta>) => {
    const previous = projects.find(p => p.id === projectId);
    if (previous) {
      setProjects(prev => prev.map(project => (project.id === projectId ? { ...project, ...updates } : project)));
    }
    const response = await fetch(`/api/projects/${projectId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify(updates),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (previous) {
        setProjects(prev => prev.map(project => (project.id === projectId ? previous : project)));
      }
      throw new Error(data.error || 'Failed to update project');
    }
    if (data.project) {
      setProjects(prev => prev.map(project => (project.id === data.project.id ? data.project : project)));
      return data.project as ProjectMeta;
    }
    return null;
  };

  const handleAddProject = async () => {
    trackUsage('projects', 'create-project');
    if (!newProjectName.trim()) return;
    if (!canAddProject) {
      setLimitHint(true);
      return;
    }

    const name = newProjectName.trim();
    const description = newProjectDescription.trim();
    const color = newProjectColor;
    const tempId = -Date.now();
    const optimisticProject: ProjectMeta = {
      id: tempId,
      name,
      description,
      color,
      archived: false,
      completed: false,
      inviteCode: '',
      members: user
        ? [{ id: user.id, name: user.name || user.email?.split('@')[0] || 'You', email: user.email || '', role: 'owner' }]
        : [],
      memberCount: user ? 1 : 0,
      ownerId: user?.id || 0,
    };
    setProjects(prev => [...prev, optimisticProject]);
    setSelectedProjectId(tempId);
    ensureProjectColumns(tempId);
    setNewProjectName('');
    setNewProjectDescription('');
    setNewProjectColor(STORAGE_COLORS[0]);
    setAddingProject(false);

    const response = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name, description, color }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setProjects(prev => prev.filter(p => p.id !== tempId));
      toast({ title: 'Could not create project', description: data.message || data.error || 'Try again.' });
      if (response.status === 402) setLimitHint(true);
      return;
    }

    if (data.project) {
      setProjects(prev => prev.map(p => (p.id === tempId ? data.project : p)));
      setSelectedProjectId(prev => (prev === tempId ? data.project.id : prev));
      // Re-key the placeholder columns created for the optimistic (negative) id
      // so they belong to the real project instead of lingering as orphans in
      // the saved board snapshot.
      const realId = data.project.id as number;
      ['to-do', 'in-progress', 'done'].forEach(slug => {
        updateColumn(`col-proj-${tempId}-${slug}`, { id: `col-proj-${realId}-${slug}`, projectId: realId });
      });
      ensureProjectColumns(realId);
    }
  };

  const handleInvite = async () => {
    if (!selectedProject || !inviteEmail.trim()) return;
    setInviteBusy(true);
    try {
      const response = await fetch(`/api/projects/${selectedProject.id}/invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: inviteEmail.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Invite failed');
      if (data.project) {
        setProjects(prev => prev.map(project => (project.id === data.project.id ? data.project : project)));
      }
      if (data.pending && selectedProject) {
        loadJoinRequests(selectedProject.id);
      }
      toast({ title: 'Invite sent', description: data.message || 'The member has been added.' });
      setInviteEmail('');
      setShowInviteModal(false);
    } catch (error: any) {
      toast({ title: 'Invite failed', description: error?.message || 'Could not invite member.' });
    } finally {
      setInviteBusy(false);
    }
  };

  const [deletingProject, setDeletingProject] = useState(false);
  // What happens to the project's tasks/notes: moved to the personal board
  // (default, nothing is lost) or deleted together with the project.
  const [deleteProjectItemsMode, setDeleteProjectItemsMode] = useState<'move' | 'delete'>('move');
  const projectItemsFor = (projectId: number) => {
    const colIds = new Set(board.columns.filter(c => c.projectId === projectId).map(c => c.id));
    return {
      colIds,
      tasks: board.tasks.filter(t => t.projectId === projectId || colIds.has(t.columnId)),
      notes: notesCtx.board.tasks.filter(n => n.projectId === projectId || colIds.has((n as any).columnId)),
    };
  };
  const handleDeleteConfirm = async () => {
    if (projectToDelete === null || deletingProject) return;
    const deletingId = projectToDelete;
    const itemsMode = deleteProjectItemsMode;
    setDeletingProject(true);
    try {
      const response = await fetch(`/api/projects/${deletingId}?items=${itemsMode}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        const remaining = projects.filter(project => project.id !== deletingId);
        setProjects(remaining);
        if (user?.id) {
          invalidateProjectsCache(user.id);
          writeCachedProjects(user.id, remaining);
        }
        // Tasks and notes live in the user's board/notes snapshots: move them to
        // the personal board or delete them, then drop the project's columns.
        const { colIds, tasks: doomedTasks, notes: doomedNotes } = projectItemsFor(deletingId);
        if (itemsMode === 'move') {
          const personalTaskCol = board.columns.filter(c => c.projectId == null).sort((a, b) => a.order - b.order)[0];
          const personalNoteCol = notesCtx.board.columns.filter(c => c.projectId == null).sort((a, b) => a.order - b.order)[0];
          doomedTasks.forEach(t => updateTask(t.id, {
            projectId: null,
            projectName: undefined,
            ...(colIds.has(t.columnId) && personalTaskCol ? { columnId: personalTaskCol.id } : {}),
          }));
          doomedNotes.forEach(n => notesCtx.updateTask(n.id, {
            projectId: null,
            projectName: undefined,
            ...(colIds.has((n as any).columnId) ? { columnId: personalNoteCol?.id ?? '' } : {}),
          } as Partial<Task>));
        } else {
          doomedTasks.forEach(t => deleteTask(t.id));
          doomedNotes.forEach(n => notesCtx.deleteTask(n.id));
        }
        board.columns.filter(c => c.projectId === deletingId).forEach(c => deleteColumn(c.id));
        if (selectedProjectId === deletingId) {
          setSelectedProjectId(remaining.find(p => !p.archived && !p.completed)?.id ?? remaining[0]?.id ?? null);
        }
        toast({
          title: 'Project deleted',
          description: itemsMode === 'move'
            ? 'Its tasks and notes were moved to your personal board.'
            : 'The project and its tasks and notes were deleted.',
        });
        setProjectToDelete(null);
        setDeleteProjectItemsMode('move');
      } else {
        toast({ title: 'Delete failed', description: data.message || data.error || 'Could not delete the project.' });
      }
    } catch {
      toast({ title: 'Delete failed', description: 'Network error — the project was not deleted.' });
    } finally {
      setDeletingProject(false);
    }
  };

  const clearMemberAssignmentsInProject = useCallback((projectId: number, memberId: number) => {
    board.tasks.forEach(t => {
      if (t.projectId !== projectId) return;
      const patch = stripMemberFromTask(t, memberId);
      if (patch) updateTask(t.id, patch);
    });
    notesCtx.board.tasks.forEach(n => {
      if (n.projectId !== projectId) return;
      const patch = stripMemberFromTask(n, memberId);
      if (patch) notesCtx.updateTask(n.id, patch);
    });
    invalidateProjectsCache(user?.id);
  }, [board.tasks, notesCtx, updateTask, user?.id]);

  const handleLeaveConfirm = async () => {
    if (projectToLeave === null) return;
    const response = await fetch(`/api/projects/${projectToLeave}/leave`, {
      method: 'POST',
      credentials: 'include',
    });
    if (response.ok) {
      if (user?.id) clearMemberAssignmentsInProject(projectToLeave, user.id);
      setProjects(prev => prev.filter(project => project.id !== projectToLeave));
      if (selectedProjectId === projectToLeave) {
        const remaining = projects.filter(project => project.id !== projectToLeave);
        setSelectedProjectId(remaining[0]?.id || null);
      }
      toast({ title: 'Left project', description: 'You have left the project.' });
    } else {
      toast({ title: 'Failed to leave', description: 'Could not leave the project.' });
    }
    setProjectToLeave(null);
  };

  const [isBoardDragging, setIsBoardDragging] = useState(false);
  const [isTaskDragging, setIsTaskDragging] = useState(false);
  const [projectTableQuickFilter, setProjectTableQuickFilter] = useState<TableQuickFilter>('all');
  const [tableCollapsedColumns, setTableCollapsedColumns] = useState<string[]>([]);
  const [tableCollapsedCompleted, setTableCollapsedCompleted] = useState<Record<string, boolean>>({});
  const projectSidebarResize = useResizablePanelWidth({
    storageKey: `project_sidebar_width_${user?.id ?? 'guest'}`,
    defaultWidth: 320,
    minWidth: 210,
    maxWidth: 480,
    side: 'left',
  });

  // Same collapse-before-lift pattern as the Tasks page: expanded task rows
  // change card heights, so they must collapse BEFORE the drag is measured
  // (onBeforeCapture) and restore after the drop. BoardColumn rows read the
  // shared 'tasks-expanded-ids' key, so writing it + dispatching the event
  // collapses every column synchronously pre-lift.
  const preDragExpandedRef = useRef<string[] | null>(null);
  const collapseForDrag = (isTask: boolean) => {
    if (preDragExpandedRef.current !== null) return; // onDragStart after onBeforeCapture already collapsed
    let current: string[] = [];
    try {
      const raw = localStorage.getItem('tasks-expanded-ids');
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) current = parsed;
    } catch {}
    if (current.length > 0) {
      preDragExpandedRef.current = current;
      try { localStorage.setItem('tasks-expanded-ids', JSON.stringify([])); } catch {}
      window.dispatchEvent(new Event('tasks-expanded-change'));
    } else {
      preDragExpandedRef.current = null;
    }
    // Mount all drag-dependent DOM (drop hints, complete-target droppables)
    // pre-lift as well, so the lift is measured with them present.
    setIsBoardDragging(true);
    setIsTaskDragging(isTask);
  };
  const restoreAfterDrag = () => {
    const toRestore = preDragExpandedRef.current;
    preDragExpandedRef.current = null;
    if (toRestore && toRestore.length > 0) {
      try { localStorage.setItem('tasks-expanded-ids', JSON.stringify(toRestore)); } catch {}
      window.dispatchEvent(new Event('tasks-expanded-change'));
    }
  };

  // Safety net copied from the Tasks page: if a drag sensor never fires its
  // end event, a plain pointer release still clears the drag flags so drop
  // hints can't stick around and the next lift measures cleanly.
  useEffect(() => {
    const onWindowUp = () => {
      setIsBoardDragging(false);
      setIsTaskDragging(false);
      document.body.classList.remove('is-dragging');
    };
    window.addEventListener('mouseup', onWindowUp);
    window.addEventListener('touchend', onWindowUp);
    return () => { window.removeEventListener('mouseup', onWindowUp); window.removeEventListener('touchend', onWindowUp); };
  }, []);

  // Un-collapse a board column after a task is dropped into it (same as the
  // Tasks page expanding the destination group on drop). Completed drops also
  // un-collapse the target's Completed section so the item stays visible.
  const expandBoardColumn = (columnId: string, includeCompleted = false) => {
    try {
      const key = 'tasks-column-collapsed';
      const raw = localStorage.getItem(key);
      const map = raw ? JSON.parse(raw) : {};
      if (map && (map[columnId]?.tasks || (includeCompleted && map[columnId]?.completed))) {
        map[columnId] = {
          ...map[columnId],
          tasks: false,
          ...(includeCompleted ? { completed: false } : {}),
        };
        localStorage.setItem(key, JSON.stringify(map));
        window.dispatchEvent(new Event('tasks-column-collapsed-change'));
      }
    } catch {}
  };

  const handleDragEnd = (result: DropResult) => {
    document.body.classList.remove('is-dragging');
    setIsBoardDragging(false);
    setIsTaskDragging(false);
    restoreAfterDrag();
    if (finishPointerPlannerDrag()) return;
    if (!result.destination) return;
    if (result.type === 'column') {
      reorderColumns(result.source.index, result.destination.index, selectedProject?.id);
      return;
    }
    const dstId = result.destination.droppableId;
    const srcId = result.source.droppableId;
    const draggedId = result.draggableId;
    const isNoteDrag = notesCtx.board.tasks.some(t => t.id === draggedId);
    const srcIsCompleted = srcId.startsWith('completed-');
    const dstIsCompleted = dstId.startsWith('completed-');
    const dstColNormalized = dstIsCompleted ? dstId.slice('completed-'.length) : dstId;
    const srcColNormalized = srcIsCompleted ? srcId.slice('completed-'.length) : srcId;
    // Dropping into a Completed section completes the item AND moves it into
    // the target column. Notes are completable too, via the notes context.
    if (dstIsCompleted) {
      if (isNoteDrag) {
        const note = notesCtx.board.tasks.find(t => t.id === draggedId);
        if (!note) return;
        const colId = dstColNormalized;
        const noteUpdates: Partial<Task> = {};
        if ((note as any).columnId !== colId) (noteUpdates as any).columnId = colId;
        if (note.projectId !== selectedProject?.id) {
          noteUpdates.projectId = selectedProject?.id;
          (noteUpdates as any).projectName = selectedProject?.name;
        }
        if (!(note as any).completed) {
          noteUpdates.completed = true;
          noteUpdates.completedAt = (note as any).completedAt ?? new Date().toISOString();
          (noteUpdates as any).status = 'completed';
        }
        if (Object.keys(noteUpdates).length > 0) notesCtx.updateTask(draggedId, noteUpdates);
        expandBoardColumn(colId, true);
        return;
      }
      const colId = dstColNormalized;
      const existing = board.tasks.find(t => t.id === draggedId);
      if (!existing) { expandBoardColumn(colId, true); return; }
      const updates: Partial<Task> = {};
      if (existing.columnId !== colId) updates.columnId = colId;
      if (existing.projectId !== selectedProject?.id) {
        updates.projectId = selectedProject?.id;
        updates.projectName = selectedProject?.name;
      }
      if (!existing.completed) {
        updates.completed = true;
        updates.completedAt = existing.completedAt ?? new Date().toISOString();
        updates.status = 'completed';
      }
      // Completed -> Completed (same or different column): insert at the drop
      // index within the target column's Completed list so the item lands
      // exactly where it was dropped, then compact the source list.
      const srcColId = srcColNormalized;
      const dstCompletedIds = board.tasks
        .filter(t => t.columnId === colId && t.projectId === selectedProject?.id && t.completed && t.id !== draggedId)
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map(t => t.id);
      const insertAt = Math.max(0, Math.min(result.destination.index, dstCompletedIds.length));
      dstCompletedIds.splice(insertAt, 0, draggedId);
      dstCompletedIds.forEach((id, idx) => {
        const cur = board.tasks.find(t => t.id === id);
        if (!cur) return;
        if (id === draggedId) {
          updateTask(id, { ...updates, order: idx });
        } else if (cur.order !== idx) {
          updateTask(id, { order: idx });
        }
      });
      if (srcColId !== colId) {
        const srcCompletedIds = board.tasks
          .filter(t => t.columnId === srcColId && t.projectId === selectedProject?.id && t.completed && t.id !== draggedId)
          .sort((a, b) => (a.order || 0) - (b.order || 0))
          .map(t => t.id);
        srcCompletedIds.forEach((id, idx) => {
          const cur = board.tasks.find(t => t.id === id);
          if (cur && cur.order !== idx) updateTask(id, { order: idx });
        });
      }
      expandBoardColumn(colId, true);
      return;
    }
    // Shared column ordering for tasks + notes: the drop index is in the
    // combined (interleaved) list, so recompute orders in both boards to match.
    if (isNoteDrag) {
      const note = notesCtx.board.tasks.find(t => t.id === draggedId);
      if (!note) return;
      const srcColId = srcColNormalized;
      const dstColId = dstColNormalized;
      const destTasks = board.tasks
        .filter(t => t.columnId === dstColId && t.projectId === selectedProject?.id && !t.completed)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      const destNotes = notesCtx.board.tasks
        .filter(t => (t as any).columnId === dstColId && t.projectId === selectedProject?.id && t.id !== draggedId)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      const combined: Array<{ kind: 'task' | 'note'; id: string }> = [
        ...destTasks.map(t => ({ kind: 'task' as const, id: t.id })),
        ...destNotes.map(n => ({ kind: 'note' as const, id: n.id })),
      ].sort((a, b) => {
        const ao = a.kind === 'task'
          ? destTasks.find(t => t.id === a.id)?.order || 0
          : destNotes.find(n => n.id === a.id)?.order || 0;
        const bo = b.kind === 'task'
          ? destTasks.find(t => t.id === b.id)?.order || 0
          : destNotes.find(n => n.id === b.id)?.order || 0;
        return ao - bo;
      });
      const insertAt = Math.max(0, Math.min(result.destination.index, combined.length));
      combined.splice(insertAt, 0, { kind: 'note', id: draggedId });
      // Assign shared orders (combined index) so interleaving stays put.
      combined.forEach((entry, idx) => {
        if (entry.kind === 'task') {
          const cur = board.tasks.find(t => t.id === entry.id);
          if (cur && cur.order !== idx) updateTask(entry.id, { order: idx });
        } else {
          const cur = notesCtx.board.tasks.find(t => t.id === entry.id);
          if (!cur) return;
          const updates: Partial<Task> = {};
          if (cur.order !== idx) updates.order = idx;
          if (entry.id === draggedId) {
            if ((cur as any).columnId !== dstColId) (updates as any).columnId = dstColId;
            if (cur.projectId !== selectedProject?.id) {
              updates.projectId = selectedProject?.id;
              updates.projectName = selectedProject?.name;
            }
          }
          if (Object.keys(updates).length > 0) notesCtx.updateTask(entry.id, updates);
        }
      });
      // Compact source column if moved across columns.
      if (srcColId !== dstColId) {
        const srcTasks = board.tasks
          .filter(t => t.columnId === srcColId && t.projectId === selectedProject?.id && !t.completed)
          .sort((a, b) => (a.order || 0) - (b.order || 0));
        const srcNotes = notesCtx.board.tasks
          .filter(t => (t as any).columnId === srcColId && t.projectId === selectedProject?.id && t.id !== draggedId)
          .sort((a, b) => (a.order || 0) - (b.order || 0));
        const srcCombined = [
          ...srcTasks.map(t => ({ kind: 'task' as const, id: t.id, order: t.order || 0 })),
          ...srcNotes.map(n => ({ kind: 'note' as const, id: n.id, order: n.order || 0 })),
        ].sort((a, b) => a.order - b.order);
        srcCombined.forEach((entry, idx) => {
          if (entry.kind === 'task') {
            const cur = board.tasks.find(t => t.id === entry.id);
            if (cur && cur.order !== idx) updateTask(entry.id, { order: idx });
          } else {
            const cur = notesCtx.board.tasks.find(t => t.id === entry.id);
            if (cur && cur.order !== idx) notesCtx.updateTask(entry.id, { order: idx });
          }
        });
      }
      expandBoardColumn(dstColId);
      return;
    }
    // Task drag in a shared column: convert the combined drop index into a
    // tasks-aware update, then reassign shared orders so notes stay interleaved.
    // srcColNormalized/dstColNormalized strip any completed- prefix so a drag
    // starting in a Completed section still resolves to its real column.
    const srcColId = srcColNormalized;
    const dstColId = dstColNormalized;
    const destTasksExcl = board.tasks
      .filter(t => t.columnId === dstColId && t.projectId === selectedProject?.id && !t.completed && t.id !== draggedId)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    const destNotes = notesCtx.board.tasks
      .filter(t => (t as any).columnId === dstColId && t.projectId === selectedProject?.id)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
    // Build combined without dragged task to interpret the combined drop index.
    const destCombinedBase: Array<{ kind: 'task' | 'note'; id: string; order: number }> = [
      ...destTasksExcl.map(t => ({ kind: 'task' as const, id: t.id, order: t.order || 0 })),
      ...destNotes.map(n => ({ kind: 'note' as const, id: n.id, order: n.order || 0 })),
    ].sort((a, b) => a.order - b.order);
    const insertAt = Math.max(0, Math.min(result.destination.index, destCombinedBase.length));
    destCombinedBase.splice(insertAt, 0, { kind: 'task', id: draggedId, order: -1 });
    destCombinedBase.forEach((entry, idx) => {
      if (entry.kind === 'task') {
        const cur = board.tasks.find(t => t.id === entry.id);
        if (!cur) return;
        const updates: Partial<Task> = {};
        if (cur.order !== idx) updates.order = idx;
        if (entry.id === draggedId) {
          if (cur.columnId !== dstColId) {
            updates.columnId = dstColId;
            if (cur.projectId !== selectedProject?.id) {
              updates.projectId = selectedProject?.id;
              updates.projectName = selectedProject?.name;
            }
          }
          // Dragging out of a Completed section back into an active column
          // re-activates the task.
          if (srcIsCompleted && cur.completed) {
            updates.completed = false;
            (updates as any).completedAt = undefined;
            updates.status = 'to_do';
          }
        }
        if (Object.keys(updates).length > 0) updateTask(entry.id, updates);
      } else {
        const cur = notesCtx.board.tasks.find(t => t.id === entry.id);
        if (cur && cur.order !== idx) notesCtx.updateTask(entry.id, { order: idx });
      }
    });
    if (srcColId !== dstColId) {
      const srcTasks = board.tasks
        .filter(t => t.columnId === srcColId && t.projectId === selectedProject?.id && !t.completed && t.id !== draggedId)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      const srcNotes = notesCtx.board.tasks
        .filter(t => (t as any).columnId === srcColId && t.projectId === selectedProject?.id)
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      const srcCombined = [
        ...srcTasks.map(t => ({ kind: 'task' as const, id: t.id, order: t.order || 0 })),
        ...srcNotes.map(n => ({ kind: 'note' as const, id: n.id, order: n.order || 0 })),
      ].sort((a, b) => a.order - b.order);
      srcCombined.forEach((entry, idx) => {
        if (entry.kind === 'task') {
          const cur = board.tasks.find(t => t.id === entry.id);
          if (cur && cur.order !== idx) updateTask(entry.id, { order: idx });
        } else {
          const cur = notesCtx.board.tasks.find(t => t.id === entry.id);
          if (cur && cur.order !== idx) notesCtx.updateTask(entry.id, { order: idx });
        }
      });
    }
    expandBoardColumn(dstId);
  };

  const handleBoardDragStart = (start: DragStart) => {
    document.body.classList.add('is-dragging');
    // A drag and a board pan must never run together — kill any in-flight pan
    // so the board can't slide out from under the dragged card.
    setIsBoardPanning(false);
    // Same as the Tasks page onDragStart: collapse expanded rows (guarded, so
    // the onBeforeCapture pass already did it) and raise the drag flags with
    // identical values, which changes no DOM mid-lift.
    collapseForDrag(start?.type !== 'column');
    if (start?.type !== 'column' && start?.draggableId) {
      const taskItem = board.tasks.find(t => t.id === start.draggableId);
      if (taskItem) {
        beginPointerPlannerDrag({
          type: 'task',
          id: taskItem.id,
          title: taskItem.title,
          column: board.columns.find(c => c.id === taskItem.columnId)?.title,
          projectId: taskItem.projectId ?? selectedProject?.id ?? null,
          projectName: taskItem.projectName ?? selectedProject?.name,
        });
      } else {
        const noteItem = notesCtx.board.tasks.find(n => n.id === start.draggableId);
        if (noteItem) {
          beginPointerPlannerDrag({
            type: 'note',
            id: noteItem.id,
            title: noteItem.title || 'Untitled note',
            column: board.columns.find(c => c.id === (noteItem as any).columnId)?.title,
            projectId: noteItem.projectId ?? selectedProject?.id ?? null,
            projectName: noteItem.projectName ?? selectedProject?.name,
          });
        }
      }
    }
  };
  const handleBoardDragUpdate = () => undefined;

  const updateSelectedProject = async (updates: Partial<ProjectMeta>) => {
    if (!selectedProject) return;
    const next = await persistProject(selectedProject.id, updates);
    if (next) setSelectedProjectId(next.id);
  };

  const sidebarBlock = (title: string, items: ProjectMeta[]) => {
    const isDraggableList = title === 'Active Projects';
    const droppableId = `projects-${title.toLowerCase().replace(' ', '-')}`;

    return (
      <div className="space-y-2 min-w-0">
        <div className="mb-2 flex items-center justify-between gap-2 px-2 min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground truncate whitespace-nowrap min-w-0">{title}</h3>
          <span className="text-xs text-muted-foreground shrink-0">{items.length}</span>
        </div>
        {isDraggableList ? (
          <DragDropContext
            onDragStart={() => setShowProjectMenuId(null)}
            onDragEnd={(result) => {
              if (!result.destination) return;
              const reorderedItems = [...items];
              const [moved] = reorderedItems.splice(result.source.index, 1);
              reorderedItems.splice(result.destination.index, 0, moved);

              const activeIds = reorderedItems.map(p => p.id);
              const otherIds = projectOrder.filter(id => !activeIds.includes(id));
              const finalOrder = [...activeIds, ...otherIds];
              setProjectOrder(finalOrder);
              localStorage.setItem(`project_order_${user?.id}`, JSON.stringify(finalOrder));
            }}
          >
            <Droppable
              droppableId={droppableId}
              type="project"
              direction="vertical"
              renderClone={(cloneProvided, _cloneSnapshot, rubric) => {
                const project = items[rubric.source.index];
                if (!project) return null;
                return (
                  <CenteredDragClone
                    draggableProps={cloneProvided.draggableProps}
                    dragHandleProps={cloneProvided.dragHandleProps}
                    innerRef={cloneProvided.innerRef}
                    style={cloneProvided.draggableProps.style as any}
                  >
                    <div className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-card px-3 py-3 shadow-xl">
                      <div className="p-1 -ml-1 rounded flex items-center justify-center text-muted-foreground/60">
                        <GripVertical className="h-4 w-4" />
                      </div>
                      <div className="h-3 w-3 flex-shrink-0 rounded-full" style={{ backgroundColor: project.color }} />
                      <p className="truncate text-sm font-medium text-foreground flex-1">{project.name}</p>
                    </div>
                  </CenteredDragClone>
                );
              }}
            >
              {(provided) => (
                <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-2">
                  {items.map((project, idx) => (
                    <Draggable key={project.id} draggableId={`project-${project.id}`} index={idx} isDragDisabled={editingProjectId === project.id}>
                      {(dragProvided, dragSnapshot) => (
                        <div
                          ref={dragProvided.innerRef}
                          {...dragProvided.draggableProps}
                          {...dragProvided.dragHandleProps}
                          data-project-row
                          onClick={() => { if (editingProjectId !== project.id) setSelectedProjectId(project.id); }}
                          className={cn(
                            'group relative cursor-grab active:cursor-grabbing rounded-2xl border px-3 py-3 transition-[background-color,border-color,box-shadow] duration-150',
                            selectedProject?.id === project.id ? 'border-primary bg-primary/5 shadow-sm' : 'border-border bg-background hover:border-primary/30 hover:bg-muted/40',
                            dragSnapshot.isDragging ? 'opacity-60 border-primary/40 bg-card' : ''
                          )}
                        >
                          <div className="flex items-center gap-3">
                            <div className="p-1 -ml-1 rounded flex items-center justify-center text-muted-foreground/50">
                              <GripVertical className="h-4 w-4" />
                            </div>
                            <div className="h-3 w-3 flex-shrink-0 rounded-full" style={{ backgroundColor: project.color }} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                {editingProjectId === project.id ? (
                                  <input
                                    autoFocus
                                    value={editingName}
                                    onChange={e => setEditingName(e.target.value)}
                                    onClick={e => e.stopPropagation()}
                                    onBlur={() => {
                                      if (editingName.trim() && editingName.trim() !== project.name) {
                                        persistProject(project.id, { name: editingName.trim() });
                                      }
                                      setEditingProjectId(null);
                                    }}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') {
                                        if (editingName.trim() && editingName.trim() !== project.name) {
                                          persistProject(project.id, { name: editingName.trim() });
                                        }
                                        setEditingProjectId(null);
                                      }
                                      if (e.key === 'Escape') {
                                        setEditingName(project.name);
                                        setEditingProjectId(null);
                                      }
                                    }}
                                    className="min-w-0 flex-1 rounded-lg border border-border bg-muted/40 px-2 py-1 text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-primary/30"
                                  />
                                ) : (
                                  <p className="truncate whitespace-nowrap text-sm font-medium text-foreground min-w-0" title={project.name}>{project.name}</p>
                                )}
                                {project.completed && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 flex-shrink-0" />}
                                {project.archived && <Lock className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />}
                              </div>
                            </div>
                  <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                              <button
                                data-project-menu-toggle
                                onClick={(e) => openProjectMenu(e, project.id)}
                                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                            </div>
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
        ) : (
          <div className="space-y-2">
            {items.map(project => (
              <div
                key={project.id}
                data-project-row
                onClick={() => setSelectedProjectId(project.id)}
                className={cn(
                  'group relative cursor-pointer rounded-2xl border px-3 py-3 transition-all',
                  selectedProject?.id === project.id ? 'border-primary bg-primary/5 shadow-sm' : 'border-border bg-background hover:border-primary/30 hover:bg-muted/40',
                )}
              >
                <div className="flex items-center gap-3">
                  <div className="h-3 w-3 flex-shrink-0 rounded-full" style={{ backgroundColor: project.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {editingProjectId === project.id ? (
                        <input
                          autoFocus
                          value={editingName}
                          onChange={e => setEditingName(e.target.value)}
                          onClick={e => e.stopPropagation()}
                          onBlur={() => {
                            if (editingName.trim() && editingName.trim() !== project.name) {
                              persistProject(project.id, { name: editingName.trim() });
                            }
                            setEditingProjectId(null);
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              if (editingName.trim() && editingName.trim() !== project.name) {
                                persistProject(project.id, { name: editingName.trim() });
                              }
                              setEditingProjectId(null);
                            }
                            if (e.key === 'Escape') {
                              setEditingName(project.name);
                              setEditingProjectId(null);
                            }
                          }}
                          className="min-w-0 flex-1 rounded-lg border border-border bg-muted/40 px-2 py-1 text-sm font-medium text-foreground outline-none focus:ring-2 focus:ring-primary/30"
                        />
                      ) : (
                        <p className="truncate whitespace-nowrap text-sm font-medium text-foreground min-w-0" title={project.name}>{project.name}</p>
                      )}
                      {project.completed && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 flex-shrink-0" />}
                      {project.archived && <Lock className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-0 transition-all group-hover:opacity-100">
                              <button
                                data-project-menu-toggle
                                onClick={(e) => openProjectMenu(e, project.id)}
                                className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                            </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderProjectWidget = (widget: { type: ProjectHomeWidgetType; w: number; h: number }): React.ReactNode => (
    <ProjectHomeWidgetBody
      type={widget.type}
      width={widget.w}
      height={widget.h}
      project={selectedProject}
      projectTasks={projectTasks}
      projectNotes={projectNotes}
      columns={board.columns}
      milestones={milestones}
      recentActivity={recentActivity}
      joinRequests={joinRequests}
      canEdit={canEdit}
      canManage={canManage}
      currentUserRole={currentUserRole}
      joinDecisionId={joinDecisionId}
      onNavigateTab={(tab) => setCurrentTab(tab)}
      onOpenNotesPage={() => navigate(selectedProject?.id ? `/notes?project=${selectedProject.id}` : '/notes')}
      onUpdateDescription={(description) => updateSelectedProject({ description })}
      onOpenTask={(task) => setSelectedTask(task)}
      onOpenNote={(note) => {
        void notesCtx.loadNoteBody?.(note.id);
        setSelectedNote(note);
      }}
      onSelectMember={(member) => setSelectedMember(member as ProjectMember)}
      onAddMilestone={() => {
        setEditingMilestoneId(null);
        setNewMilestoneName('');
        setNewMilestoneDate('');
        setNewMilestoneDesc('');
        setShowMilestonePopup(true);
      }}
      onToggleMilestone={(m) => handleToggleMilestone(m)}
      onEditMilestone={(milestone) => {
        setEditingMilestoneId(milestone.id);
        setNewMilestoneName(milestone.name);
        setNewMilestoneDate(milestone.date);
        setNewMilestoneDesc(milestone.description || '');
        setShowMilestonePopup(true);
      }}
      onDeleteMilestone={(id) => { void handleDeleteMilestoneFromTab(id); }}
      onJoinDecision={(requestId, action) => { void handleJoinDecision(requestId, action); }}
    />
  );

  const renderHome = () => (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground truncate">Project Home</h2>
          <p className="text-xs text-muted-foreground">Drag, resize and add widgets to make this page yours.</p>
        </div>
      </div>

      {projectHomeGrid.layout.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-muted/20 p-10 text-center">
          <LayoutDashboard className="h-8 w-8 mx-auto text-muted-foreground/60" />
          <p className="mt-3 text-sm font-semibold text-foreground">Your project home is empty</p>
          <p className="text-xs text-muted-foreground mt-1 mb-4">Open Customize Home to add widgets.</p>
          <button
            onClick={() => projectHomeGrid.setShowCustomize(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <Plus className="h-4 w-4" /> Add widgets
          </button>
        </div>
      ) : (
        <>
          {/* Desktop 12-column grid, same engine as Dashboard and Insights */}
          <div ref={projectHomeGrid.gridRef} className="hidden md:block relative" style={{ height: projectHomeGrid.gridHeight }}>
            {(projectHomeGrid.previewLayout ?? projectHomeGrid.layout).map(widget => {
              const def = PROJECT_HOME_WIDGETS.find(d => d.type === widget.type);
              const accent = def?.accent || 'label-blue';
              const isDisplaced = projectHomeGrid.displacedIds.has(widget.id);
              const dragging = projectHomeGrid.activeDragId === widget.id;
              return (
                <div
                  key={widget.id}
                  className={`relative group/widget rounded-2xl overflow-hidden flex flex-col ${isDisplaced ? 'animate-widget-flash' : ''} ${dragging ? 'z-10' : ''}`}
                  style={{
                    position: 'absolute',
                    ...cellStyle(widget),
                    background: 'hsl(var(--card))',
                    border: dragging ? '2px dashed hsl(var(--primary) / 0.55)' : '1px solid hsl(var(--border))',
                    boxShadow: '0 12px 30px -30px hsl(228 25% 25% / 0.4)',
                    transition: projectHomeGrid.suppressMotion || dragging
                      ? 'none'
                      : 'left 180ms cubic-bezier(0.22, 1, 0.36, 1), top 180ms cubic-bezier(0.22, 1, 0.36, 1), width 180ms cubic-bezier(0.22, 1, 0.36, 1), height 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  <div className="flex items-center justify-between px-4 pt-3 pb-1 select-none shrink-0">
                    <div className={`flex items-center gap-0.5 min-w-0 transition-opacity ${projectHomeGrid.draft ? 'pointer-events-none opacity-0' : 'opacity-0 group-hover/widget:opacity-100'}`}>
                      <button
                        onPointerDown={e => projectHomeGrid.startGesture(e, widget, 'move')}
                        className="p-1.5 rounded-md hover:bg-black/5 cursor-grab active:cursor-grabbing touch-none"
                        title="Move"
                      >
                        <GripVertical className="w-3.5 h-3.5 text-muted-foreground" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-6 h-6 flex-shrink-0 rounded-md flex items-center justify-center" style={{ background: `hsl(var(--${accent}) / 0.15)` }}>
                        {def && <def.icon className="w-3.5 h-3.5" style={{ color: `hsl(var(--${accent}))` }} />}
                      </div>
                      <h3 className="text-[11px] font-bold text-foreground truncate uppercase tracking-wide">{widget.title}</h3>
                    </div>
                    <div className={`flex items-center gap-0.5 transition-opacity ${projectHomeGrid.draft ? 'pointer-events-none opacity-0' : 'opacity-0 group-hover/widget:opacity-100'}`}>
                      <button
                        onClick={() => projectHomeGrid.removeWidget(widget.id)}
                        className="p-1.5 rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-500"
                        title="Remove"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div
                    ref={(el) => { if (el) projectHomeGrid.bodyRefs.current.set(widget.id, el); else projectHomeGrid.bodyRefs.current.delete(widget.id); }}
                    className="px-4 pb-4 overflow-y-auto min-h-0 flex-1"
                    onWheel={(e) => {
                      // A non-scrollable body lets the wheel reach the page
                      // natively. A scrollable body that is already at its
                      // edge would otherwise swallow the rest of a trackpad
                      // gesture (scroll latching), so hand that to the page.
                      const body = e.currentTarget;
                      if (body.scrollHeight <= body.clientHeight + 1 || e.ctrlKey) return;
                      const atTop = body.scrollTop <= 0 && e.deltaY < 0;
                      const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 1 && e.deltaY > 0;
                      if ((atTop || atBottom) && mainScrollRef.current) {
                        mainScrollRef.current.scrollTop += e.deltaY;
                      }
                    }}
                  >
                    {renderProjectWidget(widget)}
                  </div>
                  <div
                    onPointerDown={e => projectHomeGrid.startGesture(e, widget, 'resize')}
                    className="absolute bottom-1 right-1 w-4 h-4 cursor-se-resize touch-none rounded-br-lg opacity-0 group-hover/widget:opacity-100"
                    style={{ background: 'linear-gradient(135deg, transparent 42%, hsl(0 0% 40% / 0.35))' }}
                    title="Resize"
                  />
                </div>
              );
            })}
          </div>

          {/* Mobile: stacked cards */}
          <div className="md:hidden space-y-4">
            {projectHomeGrid.layout.map(widget => {
              const def = PROJECT_HOME_WIDGETS.find(d => d.type === widget.type);
              const accent = def?.accent || 'label-blue';
              return (
                <section key={widget.id} aria-label={widget.title} className="rounded-2xl flex flex-col overflow-hidden bg-card border border-border shadow-sm">
                  <div className="flex items-center gap-2 px-4 pt-3 pb-1">
                    <div className="w-6 h-6 flex-shrink-0 rounded-md flex items-center justify-center" style={{ background: `hsl(var(--${accent}) / 0.15)` }}>
                      {def && <def.icon className="w-3.5 h-3.5" style={{ color: `hsl(var(--${accent}))` }} />}
                    </div>
                    <h3 className="text-[11px] font-bold text-foreground truncate uppercase tracking-wide flex-1">{widget.title}</h3>
                    <button
                      onClick={() => projectHomeGrid.removeWidget(widget.id)}
                      className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-md text-muted-foreground hover:bg-red-50 hover:text-red-500"
                      aria-label={`Remove ${widget.title}`}
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="px-4 pb-4 pt-1">{renderProjectWidget(widget)}</div>
                </section>
              );
            })}
          </div>
        </>
      )}

      {projectHomeGrid.showCustomize && (
        <WidgetCatalog<GridWidgetDef<ProjectHomeWidgetType>>
          definitions={PROJECT_HOME_WIDGETS}
          surface="project"
          closing={projectHomeGrid.panelClosing}
          hasWidget={projectHomeGrid.hasWidget}
          canAccessTier={projectHomeGrid.canAccessTier}
          widgetCount={projectHomeGrid.layout.length}
          onStartDrag={definition => event => {
            const grid = projectHomeGrid.gridRef.current;
            if (!grid || getComputedStyle(grid).display === 'none') return;
            projectHomeGrid.onPanelItemPointerDown(definition)(event);
          }}
          onAdd={projectHomeGrid.addWidget}
          onClose={() => projectHomeGrid.setShowCustomize(false)}
          onUpgrade={() => navigate('/pricing')}
          onReset={projectHomeGrid.resetToDefault}
        />
      )}
    </div>
  );

  // Board <-> Table switcher shown at the top of both views (the tab bar
  // still has both entries too).
  const renderBoardViewSwitcher = () => (
    <div role="group" aria-label="Project view" className="inline-flex items-center gap-0.5 rounded-xl border border-border bg-background p-0.5">
      {([
        { id: 'board' as const, label: 'Board', icon: FolderKanban },
        { id: 'table' as const, label: 'Table', icon: Table2 },
      ]).map(view => (
        <button
          key={view.id}
          type="button"
          onClick={() => setCurrentTab(view.id)}
          aria-pressed={currentTab === view.id}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors motion-reduce:transition-none',
            currentTab === view.id ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
        >
          <view.icon className="h-3.5 w-3.5" />
          {view.label}
        </button>
      ))}
    </div>
  );

  const renderBoard = () => {
    const projectColumns = [...board.columns]
      .filter(col => col.projectId === selectedProject?.id)
      .sort((a, b) => a.order - b.order);
    const boardZoomPercent = Math.round(boardZoom * 100);

    return (
      <div className="min-w-0 flex-1 rounded-3xl border border-border bg-background shadow-sm h-full flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 bg-card/60 px-5 py-4 backdrop-blur-sm">
          <div className="flex min-w-0 items-center gap-3">
            {renderBoardViewSwitcher()}
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-foreground truncate">Board View</h3>
              <p className="text-xs text-muted-foreground truncate">Drag tasks between columns to reorganize the project.</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-xs text-muted-foreground whitespace-nowrap">{projectTasks.length + projectNotes.length} items · {projectColumns.length} columns</div>
            <div className="flex items-center gap-1 bg-background border border-border rounded-xl px-1.5 py-1">
              <button onClick={() => setBoardZoom(z => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +(z - ZOOM_STEP).toFixed(2))))} disabled={boardZoom <= MIN_ZOOM} aria-label="Zoom out" title="Zoom out" className="p-1 rounded-lg hover:bg-muted disabled:opacity-30 transition-all">
                <ZoomOut className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              </button>
              <button onClick={() => { setBoardZoom(1); setBoardOffset({ x: 0, y: 0 }); }} aria-label="Reset zoom and position" title="Reset zoom and position" className="px-2 py-1 text-xs font-bold tabular-nums text-foreground hover:text-primary min-w-[44px] text-center">
                {boardZoomPercent}%
              </button>
              <button onClick={() => setBoardZoom(z => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +(z + ZOOM_STEP).toFixed(2))))} disabled={boardZoom >= MAX_ZOOM} aria-label="Zoom in" title="Zoom in" className="p-1 rounded-lg hover:bg-muted disabled:opacity-30 transition-all">
                <ZoomIn className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
        <DragDropContext
          onDragEnd={(result) => {
            document.body.classList.remove('is-dragging');
            handleDragEnd(result);
          }}
          onBeforeCapture={(before: BeforeCapture) => {
            // Same as the Tasks page handleBeforeCapture: collapse expanded
            // rows and mount all drag-dependent DOM (drop hints,
            // complete-target droppables) BEFORE the lift is measured.
            // flushSync forces the re-render to commit synchronously, so the
            // drag starts with consistent dimensions. Changing Droppable
            // children later (onDragStart) would invalidate the measurement
            // and leave the card frozen in its lift animation.
            flushSync(() => {
              collapseForDrag(!projectColumns.some(c => c.id === before.draggableId));
            });
          }}
          onDragStart={handleBoardDragStart}
          onDragUpdate={handleBoardDragUpdate}
        >
          <div
            ref={boardCanvasRef}
            className="flex-1 relative overflow-hidden select-none"
            onPointerDown={handleBoardPointerDown}
            style={{
              backgroundImage: 'radial-gradient(circle, hsl(var(--border)) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
              backgroundPosition: `${boardOffset.x}px ${boardOffset.y}px`,
              cursor: isBoardPanning ? 'grabbing' : 'grab',
            }}
          >
            <div
              style={boardZoom === 1 && boardOffset.x === 0 && boardOffset.y === 0 ? undefined : { transform: `translate(${boardOffset.x}px, ${boardOffset.y}px) scale(${boardZoom})`, transformOrigin: '0 0' }}
              className="min-w-max min-h-max select-none"
            >
              <Droppable
                droppableId="board"
                type="column"
                direction="horizontal"
                renderClone={(cloneProvided, _cloneSnapshot, rubric) => {
                  const col = projectColumns.find(c => c.id === rubric.draggableId);
                  if (!col) return null;
                  const count = projectTasks.filter(t => t.columnId === col.id && !t.completed).length;
                  return (
                    <CenteredDragClone
                      draggableProps={cloneProvided.draggableProps}
                      dragHandleProps={cloneProvided.dragHandleProps}
                      innerRef={cloneProvided.innerRef}
                      style={cloneProvided.draggableProps.style as any}
                      zoom={boardZoom}
                    >
                      <div className="w-80 flex items-center gap-2 px-3 py-2.5 rounded-xl border border-primary/40 bg-card shadow-lg">
                        <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: col.color }} />
                        {col.icon && <span className="text-base leading-none">{col.icon}</span>}
                        <span className="text-sm font-semibold tracking-wide text-muted-foreground/80 truncate">{col.title}</span>
                        <span className="text-xs text-muted-foreground/50 flex-shrink-0">({count})</span>
                      </div>
                    </CenteredDragClone>
                  );
                }}
              >
                {(provided) => (
                  <div ref={provided.innerRef} {...provided.droppableProps} className="flex gap-6 items-start select-none">
                    {projectColumns.map((column, index) => {
                      const tasks = projectTasks.filter(task => task.columnId === column.id).sort((a, b) => a.order - b.order);
                      const colNotes = projectNotes.filter(n => (n as any).columnId === column.id).sort((a, b) => (a.order || 0) - (b.order || 0));
                      return (
                        <BoardColumn
                          key={column.id}
                          column={column}
                          tasks={tasks}
                          notes={colNotes}
                          index={index}
                          onTaskClick={setSelectedTask}
                          onNoteClick={setSelectedNote}
                          canCreateTasks={canCreateTasks}
                          canEdit={canEdit}
                          boardZoom={boardZoom}
                          isDragging={isBoardDragging}
                          isTaskDragging={isTaskDragging}
                          onAddClick={canCreateTasks ? () => {
                            setCreateModalColumnId(column.id);
                            openAddPopup();
                          } : undefined}
                        />
                      );
                    })}
                    {provided.placeholder}

                    {addingColumn ? (
                      <div className="flex-shrink-0 w-[85vw] sm:w-[680px] max-w-[calc(100vw-2rem)] animate-fade-in bg-card border border-border rounded-2xl p-4" data-no-pan="true">
                        <input
                          autoFocus
                          value={newColTitle}
                          onChange={e => setNewColTitle(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleAddColumn();
                            if (e.key === 'Escape') setAddingColumn(false);
                          }}
                          placeholder="Column name..."
                          className="w-full bg-muted border border-border rounded-xl px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                        <div className="flex gap-2 mt-2">
                          <button onClick={handleAddColumn} className="bg-primary text-primary-foreground text-xs font-semibold px-3 py-1.5 rounded-lg">Add</button>
                          <button onClick={() => setAddingColumn(false)} className="text-xs text-muted-foreground px-3 py-1.5 hover:bg-muted rounded-lg">Cancel</button>
                        </div>
                      </div>
                    ) : (
                      <button
                        {...getLimitButtonProps({
                          isLimitReached: isColumnLimitReached,
                          tier: normalizedTier,
                          defaultLabel: 'Add Column',
                          onAction: () => setAddingColumn(true),
                          onNavigatePricing: () => navigate('/pricing'),
                        })}
                        data-no-pan="true"
                        className={cn(
                          "flex-shrink-0 w-[85vw] sm:w-[680px] max-w-[calc(100vw-2rem)] flex items-center justify-center gap-2 px-4 py-4 text-sm font-semibold border border-dashed rounded-2xl transition-colors",
                          isColumnLimitReached
                            ? "border-amber-400/50 text-amber-600 bg-amber-50/10 cursor-pointer"
                            : "text-muted-foreground hover:text-foreground border-border hover:border-foreground/30 bg-card/40"
                        )}
                      >
                        <Plus className="w-4 h-4" />
                        {isColumnLimitReached ? 'Limit reached' : 'Add Column'}
                      </button>
                    )}
                  </div>
                )}
              </Droppable>
            </div>
          </div>
        </DragDropContext>
      </div>
    );
  };

  const renderList = () => (
    <ListView
      onTaskClick={setSelectedTask}
      onNoteClick={setSelectedNote}
      projectId={selectedProject?.id}
      canEdit={canEdit}
      notes={projectNotes}
      onAddTask={canCreateTasks ? () => {
        setCreateModalColumnId(undefined);
        openAddPopup();
      } : undefined}
    />
  );

  const renderTable = () => {
    if (!selectedProject) return null;
    const projectColumns = [...board.columns]
      .filter(col => col.projectId === selectedProject.id)
      .sort((a, b) => a.order - b.order);
    const columnIds = new Set(projectColumns.map(c => c.id));
    const noteIdSet = new Set(projectNotes.map(n => n.id));
    const allItems = [...projectTasks, ...projectNotes];
    const isCompletedItem = (item: Task) => Boolean((item as any).completed);

    const activeItems = allItems
      .filter(item => !isCompletedItem(item))
      .filter(item => matchesPlannerQuickFilter(item, projectTableQuickFilter, false));
    const completedItems = allItems
      .filter(item => isCompletedItem(item))
      .filter(item => matchesPlannerQuickFilter(item, projectTableQuickFilter, true));

    const projectGroup: TableProjectGroup = {
      project: { id: selectedProject.id, name: selectedProject.name, color: selectedProject.color },
      tasks: activeItems,
      columnGroups: projectColumns.map(column => ({
        column,
        tasks: activeItems
          .filter(item => (item as any).columnId === column.id)
          .sort((a, b) => (a.order || 0) - (b.order || 0)),
        completed: completedItems
          .filter(item => (item as any).columnId === column.id)
          .sort((a, b) => (a.order || 0) - (b.order || 0)),
      })),
      uncategorized: activeItems
        .filter(item => !columnIds.has((item as any).columnId))
        .sort((a, b) => (a.order || 0) - (b.order || 0)),
      uncategorizedCompleted: completedItems
        .filter(item => !columnIds.has((item as any).columnId))
        .sort((a, b) => (a.order || 0) - (b.order || 0)),
    };

    const renderTableClone = (cloneProvided: any, _cloneSnapshot: any, rubric: any) => {
      const item = allItems.find(x => x.id === rubric.draggableId);
      if (!item) return null;
      return (
        <CenteredDragClone
          draggableProps={cloneProvided.draggableProps}
          dragHandleProps={cloneProvided.dragHandleProps}
          innerRef={cloneProvided.innerRef}
          style={cloneProvided.draggableProps.style as any}
        >
          <div className="flex items-center gap-2 rounded-xl border border-primary/40 bg-card px-3 py-2 shadow-xl max-w-[300px]">
            <span className="truncate text-xs font-semibold text-foreground">
              {item.title || (noteIdSet.has(item.id) ? 'Untitled note' : 'Untitled task')}
            </span>
          </div>
        </CenteredDragClone>
      );
    };

    const renderTableCompleted = (sectionKey: string, items: Task[]) => {
      if (items.length === 0 && !isTaskDragging) return null;
      const collapsed = tableCollapsedCompleted[sectionKey] ?? false;
      if (items.length === 0) {
        return (
          <Droppable droppableId={`completed-${sectionKey}`} renderClone={renderTableClone}>
            {(dropProvided) => (
              <div ref={dropProvided.innerRef} {...dropProvided.droppableProps} className="mt-1.5 rounded-xl border-2 border-dashed border-label-green/30 bg-label-green/5 px-3 py-1.5 text-center text-[11px] font-semibold text-label-green/70">
                Drop here to complete
                {dropProvided.placeholder}
              </div>
            )}
          </Droppable>
        );
      }
      return (
        <Droppable droppableId={`completed-${sectionKey}`} renderClone={renderTableClone}>
          {(dropProvided) => (
            <div ref={dropProvided.innerRef} {...dropProvided.droppableProps} className="mt-1.5 border border-label-green/20 rounded-xl bg-label-green/5 overflow-hidden">
              <button
                type="button"
                onClick={() => setTableCollapsedCompleted(prev => ({ ...prev, [sectionKey]: !collapsed }))}
                className="w-full flex items-center justify-between px-3 py-2"
              >
                <span className="text-[11px] font-semibold text-label-green flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Completed ({items.length})
                </span>
                {collapsed ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/60" /> : <ChevronUp className="w-3.5 h-3.5 text-muted-foreground/60" />}
              </button>
              {!collapsed && (
                <div className="border-t border-label-green/15 px-2 py-2 space-y-1.5">
                  {items.map((item, compIdx) => {
                    const isNote = noteIdSet.has(item.id);
                    return (
                      <Draggable key={item.id} draggableId={item.id} index={compIdx} isDragDisabled={!canEdit}>
                        {(compProvided) => (
                          <div
                            ref={compProvided.innerRef}
                            {...compProvided.draggableProps}
                            {...compProvided.dragHandleProps}
                            onClick={() => {
                              if (isNote) setSelectedNote(item);
                              else setSelectedTask(item);
                            }}
                            className="flex items-center gap-2.5 rounded-lg bg-card/80 px-2.5 py-2 border border-border/60 hover:bg-card cursor-pointer transition-colors"
                          >
                            <div
                              onClick={e => {
                                e.stopPropagation();
                                if (!canEdit) return;
                                if (isNote) {
                                  notesCtx.updateTask(item.id, { completed: false, completedAt: undefined, status: 'to_do' });
                                } else {
                                  updateTask(item.id, { completed: false, completedAt: undefined, status: 'to_do' });
                                }
                              }}
                              className="shrink-0"
                            >
                              <CircleToggle completed={true} size="sm" onClick={() => {}} />
                            </div>
                            <span className="text-xs text-muted-foreground line-through truncate flex-1">
                              {item.title || (isNote ? 'Untitled note' : 'Untitled task')}
                            </span>
                          </div>
                        )}
                      </Draggable>
                    );
                  })}
                </div>
              )}
              {isTaskDragging && (
                <div className="px-2 pb-2">
                  <div className="rounded-lg border-2 border-dashed border-label-green/30 px-3 py-1.5 text-center text-[11px] font-semibold text-label-green/70">
                    Drop here to complete
                  </div>
                </div>
              )}
              {dropProvided.placeholder}
            </div>
          )}
        </Droppable>
      );
    };

    const normalizeTableDroppable = (id: string) => {
      if (id.startsWith('completed-col-')) return `completed-${id.slice('completed-col-'.length)}`;
      if (id.startsWith('col-')) return id.slice('col-'.length);
      return id;
    };

    const handleTableDragEnd = (result: DropResult) => {
      document.body.classList.remove('is-dragging');
      setIsBoardDragging(false);
      setIsTaskDragging(false);
      restoreAfterDrag();
      if (finishPointerPlannerDrag()) return;
      if (!result.destination || !canEdit) return;
      const dstId = result.destination.droppableId;
      const dstIsCompleted = dstId.startsWith('completed-');
      const rawDst = dstIsCompleted ? dstId.slice('completed-'.length) : dstId;
      if (rawDst.startsWith('uncat-')) {
        const isNote = noteIdSet.has(result.draggableId);
        const updates: Partial<Task> = {
          columnId: '',
          completed: dstIsCompleted,
          completedAt: dstIsCompleted ? new Date().toISOString() : undefined,
          status: dstIsCompleted ? 'completed' : 'to_do',
        };
        if (isNote) notesCtx.updateTask(result.draggableId, updates);
        else updateTask(result.draggableId, updates);
        return;
      }
      if (rawDst.startsWith('col-')) {
        const targetColId = rawDst.slice('col-'.length);
        setTableCollapsedColumns(prev => prev.filter(id => id !== targetColId));
      }
      handleDragEnd({
        ...result,
        source: { ...result.source, droppableId: normalizeTableDroppable(result.source.droppableId) },
        destination: { ...result.destination, droppableId: normalizeTableDroppable(result.destination.droppableId) },
      });
    };

    return (
      <div className="min-w-0 flex-1 rounded-3xl border border-border bg-background shadow-sm flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 bg-card/60 px-5 py-4 backdrop-blur-sm">
          <div className="flex min-w-0 items-center gap-3">
            {renderBoardViewSwitcher()}
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-foreground truncate">Table View</h3>
              <p className="text-xs text-muted-foreground truncate">View and quick-edit every project task and note across columns.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <PlannerQuickFilterBar value={projectTableQuickFilter} onChange={setProjectTableQuickFilter} />
            <span className="text-xs text-muted-foreground tabular-nums">
              {allItems.length} items
            </span>
            {canCreateTasks && (
              <button
                type="button"
                onClick={() => {
                  setCreateModalColumnId(undefined);
                  openAddPopup();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Item
              </button>
            )}
          </div>
        </div>
        <div className="p-4 lg:p-5 overflow-y-auto flex-1 min-h-0">
          <DragDropContext
            onBeforeCapture={() => {
              flushSync(() => {
                collapseForDrag(true);
              });
            }}
            onDragStart={handleBoardDragStart}
            onDragEnd={handleTableDragEnd}
          >
            <PlannerTableView
              mode="tasks"
              currentUserId={user?.id}
              allColumns={projectColumns}
              allTags={allTags}
              personalDroppableId={`uncat-${selectedProject.id}`}
              personalLabel="Project"
              personalItems={[]}
              personalCompleted={[]}
              personalCollapsed={true}
              onTogglePersonalCollapse={() => {}}
              projectGroups={[projectGroup]}
              collapsedProjects={[]}
              onToggleProjectCollapse={() => {}}
              collapsedColumns={tableCollapsedColumns}
              onToggleColumnCollapse={(colId) => setTableCollapsedColumns(prev => prev.includes(colId) ? prev.filter(id => id !== colId) : [...prev, colId])}
              isTaskDragging={isTaskDragging}
              isDeleteMode={false}
              selectedDeleteIds={[]}
              onToggleDeleteSelect={() => {}}
              renderTaskClone={renderTableClone}
              renderCompletedSection={renderTableCompleted}
              onOpenItem={(id) => {
                if (noteIdSet.has(id)) {
                  const n = notesCtx.board.tasks.find(x => x.id === id);
                  if (n) setSelectedNote(n);
                } else {
                  const t = board.tasks.find(x => x.id === id);
                  if (t) setSelectedTask(t);
                }
              }}
              onToggleComplete={(item) => {
                if (!canEdit) return;
                const nextCompleted = !isCompletedItem(item);
                const patch: Partial<Task> = {
                  completed: nextCompleted,
                  completedAt: nextCompleted ? new Date().toISOString() : undefined,
                  status: nextCompleted ? 'completed' : 'to_do',
                };
                if (noteIdSet.has(item.id)) notesCtx.updateTask(item.id, patch);
                else updateTask(item.id, patch);
              }}
              onUpdateItem={(id, updates) => {
                if (!canEdit) return;
                if (noteIdSet.has(id)) notesCtx.updateTask(id, updates);
                else updateTask(id, updates);
              }}
              onToggleTag={(itemId, label) => {
                if (!canEdit) return;
                if (noteIdSet.has(itemId)) toggleNoteTag(itemId, label);
                else toggleTaskTag(itemId, label);
              }}
              onCreateTag={async (name, color) => { await createSharedTaskLabel(name, color); }}
              onDeleteTag={deleteTagEverywhere}
              onRenameTag={renameTagEverywhere}
              onColorChangeTag={changeTagColorEverywhere}
              isCompletedFn={isCompletedItem}
              quickFilter={projectTableQuickFilter}
              onQuickFilterChange={setProjectTableQuickFilter}
              hideQuickFilterBar
              hidePersonalSection
            />
          </DragDropContext>
        </div>
      </div>
    );
  };

const conversationProps = {
    projectId: selectedProject?.id ?? null,
    projectName: selectedProject?.name || '',
    currentUserId: user?.id,
    tasks: linkableTasks,
    notes: linkableNotes,
    onOpenTask: (taskId: string) => setSelectedTask(board.tasks.find(t => String(t.id) === taskId) ?? null),
    onOpenNote: (noteId: string) => {
      const n = notesCtx.board.tasks.find(note => String(note.id) === noteId) ?? null;
      if (n) void notesCtx.loadNoteBody?.(n.id);
      setSelectedNote(n);
    },
  };

  const renderChat = () => (
    <ProjectConversation
      {...conversationProps}
      mode="inline"
      onPopOutToSide={handlePopOutChatToSide}
      onChatMoveStateChange={handleChatMoveStateChange}
    />
  );

  return (
    <div className="flex h-full flex-1 min-h-0 flex-col overflow-hidden bg-muted/20 lg:flex-row">
      <aside
        style={{ ['--project-sidebar-width' as any]: `${projectSidebarResize.width}px` }}
        className={cn(
          // Below lg the sidebar stacks above the workspace: cap its height so the
          // workspace (and Project Home) always keeps room to show and scroll.
          'relative flex flex-col border-b border-border/70 bg-card lg:border-b-0 lg:border-r flex-shrink-0 overflow-hidden max-h-[40dvh] lg:max-h-none',
          projectSidebarResize.isResizing ? 'transition-none select-none' : 'transition-[width] duration-200 ease-out',
          sidebarCollapsed ? 'lg:w-16' : 'lg:w-[var(--project-sidebar-width)] w-full'
        )}
      >
        <div className="border-b border-border px-5 h-16 flex items-center justify-between gap-2 flex-shrink-0 min-w-0">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-3 min-w-0 overflow-hidden">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary flex-shrink-0">
                <FolderKanban className="h-4 w-4" />
              </div>
              <div className="flex items-baseline gap-2 min-w-0 overflow-hidden">
                <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-muted-foreground whitespace-nowrap shrink-0">Projects</p>
                <h2 className="text-sm font-semibold text-foreground truncate whitespace-nowrap min-w-0">Your workspace</h2>
              </div>
            </div>
          )}
          <button
            onClick={() => {
              const next = !sidebarCollapsed;
              setSidebarCollapsed(next);
              if (user?.id) localStorage.setItem(`sidebar_collapsed_${user.id}`, String(next));
            }}
            className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition-colors flex-shrink-0"
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {!sidebarCollapsed && (
          <>
            <div className="px-4 pt-3 pb-1 min-w-0">
              <div className="flex items-center gap-2 rounded-2xl border border-border bg-muted/20 px-3 py-2 min-w-0">
                <Search className="h-4 w-4 text-muted-foreground flex-shrink-0" />
                <input type="text" placeholder="Search projects" aria-label="Search projects" className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground min-w-0">
                <span className="truncate whitespace-nowrap min-w-0">{activeCount}/{projectLimit} projects in use</span>
                <button className="font-medium text-primary hover:underline whitespace-nowrap shrink-0" onClick={() => setLimitHint(v => !v)}>Plan limits</button>
              </div>
              {limitHint && (
                <div className="mt-3 rounded-2xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-700">
                  {user?.subscriptionTier ? `Your ${user.subscriptionTier} plan allows up to ${projectLimit} projects.` : `Free plans allow up to ${projectLimit} projects.`}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {projectsLoading && projects.length === 0 ? (
                <div className="space-y-2" aria-label="Loading projects">
                  {[0, 1, 2].map(i => (
                    <div key={i} className="rounded-2xl border border-border bg-muted/20 px-3 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-3 w-3 rounded-full bg-muted animate-pulse" />
                        <div className="flex-1 space-y-1.5">
                          <div className="h-3.5 w-2/3 rounded bg-muted animate-pulse" />
                          <div className="h-2.5 w-1/2 rounded bg-muted/70 animate-pulse" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-5">
                  {sidebarBlock('Active Projects', activeProjects)}
                  {sidebarBlock('Completed Projects', completedProjects)}
                  {sidebarBlock('Archived', archivedProjects)}
                </div>
              )}
            </div>

            <div className="border-t border-border/70 p-4">
              {addingProject ? (
                <div className="rounded-2xl border border-border bg-background p-4">
                  <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">New project</label>
                  <input value={newProjectName} onChange={e => setNewProjectName(e.target.value)} placeholder="Project name" className="mb-3 w-full rounded-xl border border-border bg-muted/20 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/20" />
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    {STORAGE_COLORS.map(color => (
                      <button
                        key={color}
                        onClick={() => setNewProjectColor(color)}
                        className={cn('h-7 w-7 rounded-full border-2 transition-all', newProjectColor === color ? 'border-foreground scale-110' : 'border-transparent')}
                        style={{ backgroundColor: color }}
                        aria-label={`Pick ${color}`}
                      />
                    ))}
                  </div>
                  <textarea value={newProjectDescription} onChange={e => setNewProjectDescription(e.target.value)} placeholder="Short description" rows={3} className="mb-3 w-full rounded-xl border border-border bg-muted/20 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/20" />
                  <div className="flex gap-2">
                    <button onClick={handleAddProject} className="flex-1 rounded-xl bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90">Create</button>
                    <button onClick={() => setAddingProject(false)} className="rounded-xl px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    {...getLimitButtonProps({
                      isLimitReached: !canAddProject,
                      tier: normalizedTier,
                      defaultLabel: 'Add Project',
                      onAction: () => setAddingProject(true),
                      onNavigatePricing: () => navigate('/pricing'),
                    })}
                    className={cn(
                      'flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-3 text-sm font-semibold transition-all whitespace-nowrap overflow-hidden',
                      canAddProject ? 'border-border text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-foreground' : 'border-amber-400/50 text-amber-600 bg-amber-50/10 cursor-pointer',
                    )}
                    title={!canAddProject ? 'Limit reached' : 'Add Project'}
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span className="truncate">{!canAddProject ? 'Limit reached' : 'Add Project'}</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}
        {!sidebarCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize project sidebar"
            title="Drag to resize project panel (double-click to reset)"
            onPointerDown={projectSidebarResize.startResize}
            onDoubleClick={projectSidebarResize.resetWidth}
            className="hidden lg:flex absolute top-0 bottom-0 right-0 w-2.5 cursor-col-resize z-30 items-center justify-end group/psb-resize touch-none select-none"
          >
            <div className={`h-full w-0.5 transition-colors ${projectSidebarResize.isResizing ? 'bg-primary' : 'bg-transparent group-hover/psb-resize:bg-primary/50'}`} />
          </div>
        )}

        {sidebarCollapsed && (
          <div className="flex-1 flex flex-col items-center gap-1 py-3 px-1">
            {projects.slice(0, 8).map(p => (
              <button
                key={p.id}
                onClick={() => setSelectedProjectId(p.id)}
                className={cn(
                  'w-10 h-10 rounded-xl flex items-center justify-center transition-all',
                  selectedProjectId === p.id ? 'bg-primary/20 ring-2 ring-primary/40' : 'hover:bg-muted'
                )}
                title={p.name}
              >
                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
              </button>
            ))}
          </div>
        )}
      </aside>

      <div ref={projectWorkspaceRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {!selectedProject ? (
          <div className="flex flex-1 flex-col bg-background">
            <div className="h-16 border-b border-border shrink-0" />
            {projectsLoading ? (
              <div className="flex flex-1 flex-col gap-4 p-8" aria-label="Loading project">
                <div className="h-8 w-1/3 rounded-xl bg-muted animate-pulse" />
                <div className="grid gap-4 lg:grid-cols-[1.35fr_0.65fr]">
                  <div className="h-48 rounded-3xl border border-border bg-card/60 animate-pulse" />
                  <div className="grid gap-4">
                    <div className="h-[86px] rounded-3xl border border-border bg-card/60 animate-pulse" />
                    <div className="h-[86px] rounded-3xl border border-border bg-card/60 animate-pulse" />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
                <FolderKanban className="h-12 w-12 text-muted-foreground/40 mb-3" />
                <h3 className="text-base font-semibold text-foreground">Join or create a project to get started.</h3>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm">Collaboration boards, tasks, and notes are available once you enter or create a project.</p>
              </div>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <header className="min-h-16 py-2 border-b border-border bg-background/80 px-4 backdrop-blur-xl lg:px-8 flex items-center flex-shrink-0">
              <div className="flex items-center justify-between gap-2 min-w-0 w-full">
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 overflow-x-auto">
                  <button
                    onClick={() => {
                      const next = !sidebarCollapsed;
                      setSidebarCollapsed(next);
                      if (user?.id) localStorage.setItem(`sidebar_collapsed_${user.id}`, String(next));
                    }}
                    aria-label="Toggle project sidebar"
                    className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors lg:hidden flex-shrink-0"
                  >
                    <FolderKanban className="h-4 w-4" />
                  </button>
                  {!canEdit && (
                    <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground flex-shrink-0">
                      <EyeOff className="h-3 w-3" />
                      View only
                    </span>
                  )}
                  {[
                    { id: 'home', label: 'Home', icon: LayoutDashboard },
                    { id: 'board', label: 'Board', icon: FolderKanban },
                    { id: 'list', label: 'List', icon: List },
                    { id: 'table', label: 'Table', icon: Table2 },
                    { id: 'users', label: 'Users', icon: Users },
                    { id: 'milestones', label: 'Milestones', icon: Flag },
                    { id: 'chat', label: 'Chat', icon: MessageCircle },
                  ].map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => {
                        if (tab.id === 'chat') setChatSideOpen(false);
                        setCurrentTab(tab.id as ProjectTab);
                      }}
                      aria-pressed={currentTab === tab.id}
                      className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-2.5 min-h-[44px] text-xs font-medium transition-all flex-shrink-0', currentTab === tab.id ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground')}
                    >
                      <tab.icon className="h-3.5 w-3.5" />
                      <span className="hidden min-[420px]:inline">{tab.label}</span>
                    </button>
                  ))}
                  {/* Pop the conversation out of the page so the board/list
                      stays usable next to it. */}
                  <button
                    onClick={() => {
                      if (chatSideOpen) {
                        setChatSideOpen(false);
                        return;
                      }
                      if (currentTab === 'chat') setCurrentTab('board');
                      setChatSideOpen(true);
                    }}
                    aria-pressed={chatSideOpen}
                    title={chatSideOpen ? 'Hide conversation' : 'Show conversation next to the board'}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-3 py-2.5 min-h-[44px] text-xs font-medium transition-all flex-shrink-0',
                      chatSideOpen ? 'bg-primary/15 text-primary ring-1 ring-primary/30' : 'bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground',
                    )}
                  >
                    {chatSideOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
                    <span className="hidden min-[420px]:inline">Side chat</span>
                  </button>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {currentTab === 'home' && (
                    <button
                      onClick={() => projectHomeGrid.setShowCustomize(true)}
                      aria-label="Customize project home"
                      className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition-colors"
                    >
                      <LayoutDashboard className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Customize Home</span>
                    </button>
                  )}
                  {canManage && (
                    <button onClick={() => setShowInviteModal(true)} className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition-colors">
                      <Share2 className="h-3.5 w-3.5" />
                      Share
                    </button>
                  )}
                </div>
              </div>
            </header>

            <main ref={mainScrollRef} className="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6 relative" style={{ scrollbarGutter: 'stable' }}>
              {currentTab === 'home' && renderHome()}
              {currentTab === 'board' && renderBoard()}
              {currentTab === 'list' && renderList()}
              {currentTab === 'table' && renderTable()}
              {currentTab === 'users' && selectedProject && (
                <ProjectUsersTab
                  projectId={selectedProject.id}
                  projectName={selectedProject.name}
                  isOwner={canManage}
                  canEdit={canEdit}
                  currentUserId={user?.id}
                  members={selectedProject.members}
                  tasks={projectTasks}
                  notes={projectNotes}
                  onUpdateTask={(taskId, updates) => updateTask(taskId, updates)}
                  onUpdateNote={(noteId, updates) => notesCtx.updateTask(noteId, updates)}
                  onOpenTask={(taskId) => {
                    const t = board.tasks.find(x => x.id === taskId);
                    if (t) setSelectedTask(t);
                  }}
                  onOpenNote={(noteId) => {
                    const n = notesCtx.board.tasks.find(x => x.id === noteId);
                    if (n) {
                      void notesCtx.loadNoteBody?.(n.id);
                      setSelectedNote(n);
                    }
                  }}
                  onInviteClick={() => setShowInviteModal(true)}
                  onChangeMemberRole={handleChangeProjectMemberRole}
                  onRemoveMember={(member) => setMemberToRemove(member as ProjectMember)}
                />
              )}
              {currentTab === 'milestones' && selectedProject && (
                <ProjectMilestonesTab
                  projectName={selectedProject.name}
                  canEdit={canEdit}
                  milestones={milestones}
                  onCreateMilestone={handleCreateMilestoneFromTab}
                  onUpdateMilestone={(id, payload) =>
                    handleUpdateMilestone(id, payload.name, payload.date, payload.description)
                  }
                  onToggleMilestone={handleToggleMilestone}
                  onDeleteMilestone={handleDeleteMilestoneFromTab}
                />
              )}
              {currentTab === 'chat' && renderChat()}
            </main>
            </div>

            {/* Docked conversation: board/list/home stays visible on the left. */}
            {showDockedChat && (
              <aside
                style={{ width: dockedChatWidth }}
                className="relative h-full min-h-0 flex-shrink-0 flex flex-col animate-side-panel-in"
              >
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize docked chat panel"
                  title="Drag to resize dock (double-click to reset)"
                  onPointerDown={startDockChatResize}
                  onDoubleClick={resetDockChatWidth}
                  className="group/dockresize absolute -left-1 top-0 bottom-0 z-30 w-2.5 cursor-col-resize touch-none flex items-center justify-center"
                >
                  <div className="h-12 w-1 rounded-full bg-border group-hover/dockresize:bg-primary group-active/dockresize:bg-primary transition-colors" />
                </div>
                <ProjectConversation
                  {...conversationProps}
                  mode="docked"
                  onClose={() => setChatSideOpen(false)}
                  onModeChange={setChatMode}
                  onChatMoveStateChange={handleChatMoveStateChange}
                />
              </aside>
            )}
            {chatMoveDockHint.active && !showDockedChat && !paneNarrow && !isMobile && (
              <div
                data-chat-dock-dropzone="true"
                className={cn(
                  'fixed right-3 top-20 bottom-4 z-[60] w-56 rounded-2xl border-2 border-dashed flex flex-col items-center justify-center p-4 text-center pointer-events-none transition-all duration-150',
                  chatMoveDockHint.overDock
                    ? 'border-primary bg-primary/15 text-primary shadow-xl scale-[1.01]'
                    : 'border-primary/45 bg-card/85 backdrop-blur-sm text-muted-foreground shadow-lg',
                )}
              >
                <PanelRightOpen className="w-6 h-6 mb-2 text-primary" />
                <p className="text-xs font-bold text-foreground">Dock chat here</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">Release to snap conversation to the right side</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating conversation window — draggable and resizable, sits on top of
          whatever project page is open. */}
      {showFloatingChat && (
        <ProjectConversation
          {...conversationProps}
          mode="floating"
          onClose={() => setChatSideOpen(false)}
          onModeChange={isMobile ? undefined : setChatMode}
          onChatMoveStateChange={handleChatMoveStateChange}
        />
      )}

      {/* Milestone popup - fixed overlay */}
      {showMilestonePopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" onClick={() => { setShowMilestonePopup(false); setEditingMilestoneId(null); }}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <div className="relative w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-2xl animate-fade-in" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <span className="text-base font-bold text-foreground">{editingMilestoneId ? 'Edit Milestone' : 'New Milestone'}</span>
              <button onClick={() => { setShowMilestonePopup(false); setEditingMilestoneId(null); }} className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-bold text-muted-foreground uppercase mb-1 block">Name</label>
                <input
                  autoFocus
                  type="text"
                  value={newMilestoneName}
                  onChange={e => setNewMilestoneName(e.target.value)}
                  placeholder="Milestone name"
                  className="w-full bg-muted/30 border border-border rounded-xl p-2.5 text-sm text-foreground focus:ring-2 focus:ring-primary/20 outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-muted-foreground uppercase mb-1 block">Date</label>
                <CustomDatePicker
                  value={newMilestoneDate}
                  onChange={setNewMilestoneDate}
                  placeholder="Pick milestone date…"
                  className="w-full"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-muted-foreground uppercase mb-1 block">Description (optional)</label>
                <textarea
                  value={newMilestoneDesc}
                  onChange={e => setNewMilestoneDesc(e.target.value)}
                  placeholder="Describe this milestone…"
                  rows={2}
                  className="w-full bg-muted/30 border border-border rounded-xl p-2.5 text-sm text-foreground focus:ring-2 focus:ring-primary/20 outline-none resize-none"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => {
                    if (newMilestoneName.trim() && newMilestoneDate) {
                      if (editingMilestoneId) {
                        handleUpdateMilestone(editingMilestoneId, newMilestoneName.trim(), newMilestoneDate, newMilestoneDesc.trim() || undefined);
                      } else {
                        handleAddMilestone(newMilestoneName.trim(), newMilestoneDate, newMilestoneDesc.trim() || undefined);
                      }
                      setShowMilestonePopup(false);
                      setEditingMilestoneId(null);
                    }
                  }}
                  disabled={!newMilestoneName.trim() || !newMilestoneDate}
                  className="flex-1 bg-foreground text-background text-sm font-bold py-2.5 rounded-xl disabled:opacity-50 hover:opacity-90 transition-colors"
                >
                  {editingMilestoneId ? 'Update Milestone' : 'Save Milestone'}
                </button>
                <button
                  onClick={() => { setShowMilestonePopup(false); setEditingMilestoneId(null); }}
                  className="px-4 py-2.5 text-sm border border-border text-muted-foreground rounded-xl hover:bg-muted transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {projectToDelete !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" onClick={() => setProjectToDelete(null)}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div className="relative w-full max-w-sm rounded-3xl border border-border bg-card p-6 shadow-2xl text-center animate-fade-in" onClick={e => e.stopPropagation()}>
            <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-7 h-7 text-destructive" />
            </div>
            <h3 className="text-lg font-bold text-foreground mb-2">Delete Project</h3>
            {(() => {
              const { tasks: delTasks, notes: delNotes } = projectItemsFor(projectToDelete);
              const total = delTasks.length + delNotes.length;
              const options = [
                { id: 'move' as const, title: 'Move them to my personal board', desc: 'Tasks and notes are kept and leave the project.' },
                { id: 'delete' as const, title: 'Delete them too', desc: 'Tasks and notes are removed permanently.' },
              ];
              return (
                <>
                  <p className="text-xs text-muted-foreground mb-4">
                    {total > 0
                      ? `This project has ${delTasks.length} ${delTasks.length === 1 ? 'task' : 'tasks'} and ${delNotes.length} ${delNotes.length === 1 ? 'note' : 'notes'}. What should happen to them?`
                      : 'This project has no tasks or notes. Members, milestones and chat are removed with it.'}
                  </p>
                  {total > 0 && (
                    <div role="radiogroup" aria-label="Project tasks and notes" className="mb-5 space-y-2 text-left">
                      {options.map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={deleteProjectItemsMode === opt.id}
                          onClick={() => setDeleteProjectItemsMode(opt.id)}
                          className={cn(
                            'flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors motion-reduce:transition-none',
                            deleteProjectItemsMode === opt.id
                              ? (opt.id === 'delete' ? 'border-destructive/60 bg-destructive/5' : 'border-primary/60 bg-primary/5')
                              : 'border-border hover:bg-muted/50',
                          )}
                        >
                          <span className={cn(
                            'mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2',
                            deleteProjectItemsMode === opt.id ? (opt.id === 'delete' ? 'border-destructive' : 'border-primary') : 'border-muted-foreground/40',
                          )}>
                            {deleteProjectItemsMode === opt.id && <span className={cn('h-1.5 w-1.5 rounded-full', opt.id === 'delete' ? 'bg-destructive' : 'bg-primary')} />}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-foreground">{opt.title}</span>
                            <span className="block text-[11px] text-muted-foreground">{opt.desc}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
            <div className="flex gap-3">
              <button onClick={() => { setProjectToDelete(null); setDeleteProjectItemsMode('move'); }} className="flex-1 py-2.5 text-xs font-medium border rounded-xl text-muted-foreground border-border hover:bg-muted">Cancel</button>
              <button onClick={handleDeleteConfirm} disabled={deletingProject} className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-bold bg-destructive text-destructive-foreground rounded-xl hover:bg-destructive/90 transition-colors disabled:opacity-60">
                {deletingProject && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {deletingProject ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {projectToLeave !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" onClick={() => setProjectToLeave(null)}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div className="relative w-full max-w-sm rounded-3xl border border-border bg-card p-6 shadow-2xl text-center animate-fade-in" onClick={e => e.stopPropagation()}>
            <div className="w-14 h-14 rounded-full bg-amber-500/10 flex items-center justify-center mx-auto mb-4">
              <X className="w-7 h-7 text-amber-600" />
            </div>
            <h3 className="text-lg font-bold text-foreground mb-2">Leave Project</h3>
            <p className="text-xs text-muted-foreground mb-6">
              Are you sure you want to leave this project? You will lose access to all project tasks and columns.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setProjectToLeave(null)} className="flex-1 py-2.5 text-xs font-medium border rounded-xl text-muted-foreground border-border hover:bg-muted">Cancel</button>
              <button onClick={handleLeaveConfirm} className="flex-1 py-2.5 text-xs font-bold bg-amber-600 text-white rounded-xl hover:bg-amber-700">Leave</button>
            </div>
          </div>
        </div>
      )}

      {selectedMember && selectedProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" onClick={() => setSelectedMember(null)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div className="relative w-full max-w-sm rounded-3xl border border-border bg-card p-6 shadow-2xl animate-fade-in" onClick={e => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between">
              <h3 className="text-lg font-bold text-foreground">Manage Member</h3>
              <button onClick={() => setSelectedMember(null)} className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col items-center text-center space-y-4 mb-6">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-primary text-xl font-bold">
                {selectedMember.name.slice(0, 1).toUpperCase()}
              </div>
              <div>
                <h4 className="font-semibold text-foreground text-base">{selectedMember.name}</h4>
                <p className="text-xs text-muted-foreground">{selectedMember.email}</p>
              </div>

              <div className="w-full text-left space-y-1.5">
                <label id="member-permission-label" htmlFor="member-permission-trigger" className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Permission Level</label>
                <RolePermissionSelect
                  id="member-permission-trigger"
                  value={selectedMember.role}
                  onChange={(newRole) => { void handleChangeProjectMemberRole(selectedMember.id, newRole); }}
                  disabled={selectedMember.id === selectedProject.ownerId}
                />
                {(() => {
                  const current = ROLE_OPTIONS.find(r => r.value === selectedMember.role);
                  return current ? (
                    <p className="text-[11px] leading-snug text-muted-foreground px-1 pt-0.5">{current.description}</p>
                  ) : null;
                })()}
                {selectedMember.id === selectedProject.ownerId && (
                  <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400 px-1">The project owner's role can't be changed.</p>
                )}
              </div>
            </div>

            {selectedMember.id !== selectedProject.ownerId && (
              <button
                onClick={() => {
                  setMemberToRemove(selectedMember);
                  setSelectedMember(null);
                }}
                className="w-full py-2.5 text-xs font-bold text-destructive hover:bg-destructive/10 rounded-xl border border-destructive/20 transition-all text-center flex items-center justify-center gap-1.5"
              >
                <Trash2 className="h-4 w-4" />
                Remove Member
              </button>
            )}
          </div>
        </div>
      )}

      {memberToRemove && selectedProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" onClick={() => setMemberToRemove(null)}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div className="relative w-full max-w-sm rounded-3xl border border-border bg-card p-6 shadow-2xl text-center animate-fade-in" onClick={e => e.stopPropagation()}>
            <div className="w-14 h-14 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-7 h-7 text-destructive" />
            </div>
            <h3 className="text-lg font-bold text-foreground mb-2">Remove Member</h3>
            <p className="text-xs text-muted-foreground mb-6">
              Are you sure you want to remove <strong className="text-foreground">{memberToRemove.name}</strong> from this project? They will lose access to all project tasks and updates.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setMemberToRemove(null)} className="flex-1 py-2.5 text-xs font-medium border rounded-xl text-muted-foreground border-border hover:bg-muted">Cancel</button>
              <button
                onClick={async () => {
                  try {
                    const response = await fetch(`/api/projects/${selectedProject.id}/members/${memberToRemove.id}`, {
                      method: 'DELETE',
                      credentials: 'include',
                    });
                    if (response.ok) {
                      const data = await response.json();
                      clearMemberAssignmentsInProject(selectedProject.id, memberToRemove.id);
                      setProjects(prev => prev.map(p => p.id === selectedProject.id ? data.project : p));
                      toast({ title: 'Member removed', description: 'The member has been removed successfully.' });
                    }
                  } catch {
                    toast({ title: 'Remove failed', description: 'Could not remove member.' });
                  }
                  setMemberToRemove(null);
                }}
                className="flex-1 py-2.5 text-xs font-bold bg-destructive text-destructive-foreground rounded-xl hover:bg-destructive/90"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {showInviteModal && selectedProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-4" onClick={() => setShowInviteModal(false)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div className="relative w-full max-w-lg rounded-3xl border border-border bg-card p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 className="text-lg font-semibold text-foreground">Share project</h3>
                <p className="text-sm text-muted-foreground">Invite by email or copy a join link. New members join after your approval.</p>
              </div>
              <button onClick={() => setShowInviteModal(false)} className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Invite by email</label>
                <div className="flex gap-2">
                  <input value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} placeholder="name@example.com" className="flex-1 rounded-2xl border border-border bg-muted/20 px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-primary/20" />
                  <button onClick={handleInvite} disabled={inviteBusy || !inviteEmail.trim()} className="rounded-2xl bg-foreground px-4 py-3 text-sm font-semibold text-background disabled:opacity-50">
                    Invite
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Join link</label>
                <button
                  type="button"
                  title="Click to copy"
                  onClick={async () => {
                    await navigator.clipboard.writeText(`${window.location.origin}/projects?join=${selectedProject.inviteCode}`);
                    toast({ title: 'Copied', description: 'Join link copied to clipboard.' });
                  }}
                  className="w-full text-left rounded-2xl border border-border bg-muted/20 px-4 py-3 text-sm text-muted-foreground font-mono truncate cursor-copy hover:border-primary/60 hover:bg-primary/5 active:scale-[0.99] transition-all"
                >
                  {`${window.location.origin}/projects?join=${selectedProject.inviteCode}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showCreateModal && (
        <CreateTaskModal
          open={showCreateModal}
          onClose={() => { setShowCreateModal(false); setCreateModalColumnId(undefined); }}
          defaultColumnId={createModalColumnId}
          defaultProjectId={selectedProject?.id}
          {...(createModalVariant === 'note' ? {
            variant: 'note' as const,
            hideSubtasks: true,
            // Project columns live in the tasks board; notes share them.
            columnsOverride: [
              ...notesCtx.board.columns,
              ...board.columns.filter(c => c.projectId != null && !notesCtx.board.columns.some(n => n.id === c.id)),
            ],
            onCreateItem: notesCtx.addTask,
            tasksOverride: notesCtx.board.tasks,
            onUpdateItem: notesCtx.updateTask,
          } : {})}
        />
      )}

      {addPopupOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 px-4" onClick={() => setAddPopupOpen(false)}>
          <div
            className="bg-card border border-border rounded-2xl shadow-2xl p-6 w-full max-w-md space-y-4"
            onClick={e => e.stopPropagation()}
          >
            {addPopupType === null ? (
              <>
                <div>
                  <h3 className="text-base font-bold text-foreground">Add to {selectedProject?.name}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">What do you want to add?</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {ADD_TYPES.map(t => (
                    <button
                      key={t.id}
                      onClick={() => { setAddPopupType(t.id); setAddExistingStep(false); setAddExistingSelected(new Set()); }}
                      className="flex flex-col items-start gap-2 p-3 rounded-xl border border-border bg-muted/30 hover:bg-muted hover:border-primary/50 transition-all text-left"
                    >
                      <t.icon className="w-5 h-5 text-primary" />
                      <div>
                        <p className="text-sm font-bold text-foreground">{t.label}</p>
                        <p className="text-[11px] text-muted-foreground leading-tight">{t.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <button onClick={() => { setAddPopupType(null); setAddExistingStep(false); setAddExistingSelected(new Set()); }} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground transition-all">
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div>
                    <h3 className="text-base font-bold text-foreground">Add {ADD_TYPES.find(t => t.id === addPopupType)?.label}</h3>
                    <p className="text-xs text-muted-foreground mt-0.5">{selectedProject?.name}</p>
                  </div>
                </div>

                {!addExistingStep ? (
                  <div className="space-y-2">
                    <button
                      onClick={() => {
                        // Both types use the same CreateTaskModal as the Tasks/Notes
                        // pages, in place, with project + column pre-filled.
                        trackUsage('projects', addPopupType === 'task' ? 'add-task' : 'add-note');
                        setCreateModalVariant(addPopupType === 'note' ? 'note' : 'task');
                        setShowCreateModal(true);
                        setAddPopupOpen(false);
                      }}
                      className="w-full flex items-center gap-3 p-3 rounded-xl border border-border bg-muted/30 hover:bg-muted hover:border-primary/50 transition-all text-left"
                    >
                      <Plus className="w-5 h-5 text-primary" />
                      <div>
                        <p className="text-sm font-bold text-foreground">Add New</p>
                        <p className="text-[11px] text-muted-foreground">Create a new item — it will be assigned to this project automatically.</p>
                      </div>
                    </button>
                    <button
                      onClick={() => setAddExistingStep(true)}
                      className="w-full flex items-center gap-3 p-3 rounded-xl border border-border bg-muted/30 hover:bg-muted hover:border-primary/50 transition-all text-left"
                    >
                      <Check className="w-5 h-5 text-primary" />
                      <div>
                        <p className="text-sm font-bold text-foreground">Add Existing</p>
                        <p className="text-[11px] text-muted-foreground">Pick from your existing items that aren't in this project yet.</p>
                      </div>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-muted-foreground">Select one or more items to add to this project:</p>
                    <div className="max-h-64 overflow-y-auto space-y-1.5 border border-border rounded-xl p-2">
                      {existingItemsFor(addPopupType).length === 0 && (
                        <p className="text-xs text-muted-foreground p-2">Nothing to add — every {addPopupType} is already in this project.</p>
                      )}
                      {existingItemsFor(addPopupType).map(item => (
                        <label key={item.id} className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-muted/60 cursor-pointer transition-all">
                          <input
                            type="checkbox"
                            checked={addExistingSelected.has(item.id)}
                            onChange={e => {
                              setAddExistingSelected(prev => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(item.id);
                                else next.delete(item.id);
                                return next;
                              });
                            }}
                            className="accent-primary w-4 h-4"
                          />
                          <span className="flex-1 min-w-0 text-sm text-foreground truncate">{item.title}</span>
                          <span className="text-[10px] text-muted-foreground flex-shrink-0">{item.columnId ? 'task' : ''}</span>
                        </label>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleAddExisting}
                        disabled={addExistingSelected.size === 0}
                        className="flex-1 px-4 py-2 bg-primary text-primary-foreground rounded-xl text-sm font-semibold disabled:opacity-40 transition-all"
                      >
                        Add {addExistingSelected.size > 0 ? `(${addExistingSelected.size})` : ''} to project
                      </button>
                      <button onClick={() => setAddExistingStep(false)} className="px-4 py-2 bg-muted text-foreground rounded-xl text-sm font-semibold">
                        Back
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      
      {currentTask && (
        <Suspense fallback={null}>
        <TaskFullView
          key={currentTask.id}
          task={currentTask}
          boardColumns={board.columns}
          projects={projects.map(p => ({ id: p.id, name: p.name, color: p.color, description: p.description, members: p.members }))}
          allTags={allTags}
          onClose={() => setSelectedTask(null)}
          onUpdateTask={(taskId, updates) => updateTask(taskId, updates)}
          onToggleChecklistItem={toggleChecklistItem}
          onAddChecklistItem={addChecklistItem}
          onDeleteChecklistItem={deleteChecklistItem}
          onDeleteTask={taskId => { deleteTask(taskId); setSelectedTask(null); }}
          onToggleTag={toggleTaskTag}
          onCreateTag={async (taskId, name, color) => {
            const label = await createSharedTaskLabel(name, color);
            const task = board.tasks.find(item => item.id === taskId);
            if (task) updateTask(taskId, { labels: [...task.labels, label] });
          }}
          onDeleteTagEverywhere={deleteTagEverywhere}
          onRenameTagEverywhere={renameTagEverywhere}
          onColorChangeTagEverywhere={changeTagColorEverywhere}
          isPremium={isPremium}
          isPro={isPro}
        />
        </Suspense>
      )}

      {currentNote && (
        <Suspense fallback={null}>
        <NoteFullView
          task={currentNote}
          boardColumns={board.columns}
          projects={projects.map(p => ({ id: p.id, name: p.name, color: p.color, description: p.description, members: p.members }))}
          allTags={allTags}
          onClose={() => setSelectedNote(null)}
          onUpdateTask={(taskId, updates) => notesCtx.updateTask(taskId, updates)}
          onToggleChecklistItem={notesCtx.toggleChecklistItem}
          onAddChecklistItem={notesCtx.addChecklistItem}
          onDeleteChecklistItem={notesCtx.deleteChecklistItem}
          onDeleteTask={taskId => { notesCtx.deleteTask(taskId); setSelectedNote(null); }}
          onToggleTag={toggleNoteTag}
          onCreateTag={async (taskId, name, color) => {
            const label = await createSharedTaskLabel(name, color);
            const note = notesCtx.board.tasks.find(item => item.id === taskId);
            if (note) notesCtx.updateTask(taskId, { labels: [...note.labels, label] });
          }}
          onDeleteTagEverywhere={deleteTagEverywhere}
          onRenameTagEverywhere={renameTagEverywhere}
          onColorChangeTagEverywhere={changeTagColorEverywhere}
          isPremium={isPremium}
          isPro={isPro}
        />
        </Suspense>
      )}

      {showProjectMenuId !== null && menuPos && (() => {
        const menuProject = projects.find(project => project.id === showProjectMenuId);
        if (!menuProject) return null;
        if (showProjectColorPicker) {
          return (
            <div
              ref={projectMenuRef}
              style={{ top: menuPos.top, left: menuPos.left }}
              className="fixed z-50 min-w-[180px] rounded-xl border border-border bg-popover p-3 shadow-2xl"
            >
              <p className="text-[10px] font-bold text-muted-foreground uppercase mb-2">Project Color</p>
              <div className="flex flex-wrap gap-2">
                {PROJECT_COLOR_OPTIONS.map(c => (
                  <button
                    key={c}
                    onClick={() => {
                      void persistProject(menuProject.id, { color: c }).catch(() => undefined);
                      setShowProjectColorPicker(false);
                      setShowProjectMenuId(null);
                    }}
                    className={`w-7 h-7 rounded-full border-2 transition-all hover:scale-110 ${menuProject.color === c ? 'border-foreground ring-2 ring-primary/30' : 'border-transparent'}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          );
        }
        return (
          <div
            ref={projectMenuRef}
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-50 min-w-[220px] overflow-hidden rounded-2xl border border-border bg-popover py-1 shadow-lg shadow-black/10"
          >
            <MenuItem icon={<SquarePen className="h-4 w-4" />} label="Rename" onClick={() => {
              setEditingProjectId(menuProject.id);
              setEditingName(menuProject.name);
              setShowProjectMenuId(null);
            }} />
            <MenuItem icon={<div className="w-4 h-4 rounded-full border border-border" style={{ backgroundColor: menuProject.color }} />} label="Recolour" onClick={() => {
              setShowProjectColorPicker(true);
            }} />
            <MenuItem icon={<Lock className="h-4 w-4" />} label={menuProject.archived ? 'Unarchive' : 'Archive'} onClick={async () => {
              await persistProject(menuProject.id, { archived: !menuProject.archived });
              setShowProjectMenuId(null);
            }} />
            <MenuItem icon={<CheckCircle2 className="h-4 w-4" />} label={menuProject.completed ? 'Reopen' : 'Mark complete'} onClick={async () => {
              await persistProject(menuProject.id, { completed: !menuProject.completed });
              setShowProjectMenuId(null);
            }} />
            <div className="my-1 border-t border-border" />
            {menuProject.ownerId === user?.id ? (
              <MenuItem icon={<Trash2 className="h-4 w-4" />} danger subtleDanger label="Delete Project" onClick={() => {
                setProjectToDelete(menuProject.id);
                setShowProjectMenuId(null);
              }} />
            ) : (
              <MenuItem icon={<X className="h-4 w-4" />} danger label="Leave Project" onClick={() => {
                setProjectToLeave(menuProject.id);
                setShowProjectMenuId(null);
              }} />
            )}
          </div>
        );
      })()}
    </div>
  );
};

const MenuItem = ({
  icon,
  label,
  onClick,
  danger,
  subtleDanger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
  subtleDanger?: boolean;
}) => (
  <button
    onClick={onClick}
    className={cn(
      'flex w-full items-center gap-2 px-4 py-2 text-sm transition-colors',
      danger
        ? subtleDanger
          ? 'text-destructive'
          : 'text-destructive hover:bg-destructive/5'
        : 'text-foreground hover:bg-muted',
    )}
  >
    {icon}
    {label}
  </button>
);

const EmptyState = ({ title, description }: { title: string; description: string }) => (
  <div className="rounded-2xl border border-dashed border-border bg-muted/20 p-4">
    <p className="text-sm font-medium text-foreground">{title}</p>
    <p className="mt-1 text-xs text-muted-foreground">{description}</p>
  </div>
);

export default Projects;


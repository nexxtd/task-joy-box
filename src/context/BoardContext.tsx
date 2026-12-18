import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { Board, Task, TaskActivity, Column, Checklist, ChecklistItem } from '@/types/board';
import { emptyBoard } from '@/data/initialBoard';
import { useAuth } from '@/context/AuthContext';
import { useVisibleBoard } from '@/hooks/useWorkspaceProjects';
import { PLAN_LIMITS, normalizePlanTier } from '@/lib/planLimits';
import { toast } from '@/hooks/use-toast';
import {
  appendActivityEntries,
  computeTaskUpdateActivityTexts,
  resolveActivityActor,
} from '@/lib/taskActivity';

interface BoardContextType {
  board: Board;
  loading: boolean;
  addTask: (columnId: string, title: string, details?: Partial<Task>) => void;
  updateTask: (taskId: string, updates: Partial<Task>) => void;
  appendTaskImages: (taskId: string, newImages: any[]) => void;
  appendTaskAttachments: (taskId: string, newAttachments: any[]) => void;
  deleteTask: (taskId: string) => void;
  moveTask: (taskId: string, toColumnId: string, newOrder: number) => void;
  addColumn: (title: string, projectId?: number | null) => void;
  ensureProjectColumns: (projectId: number) => Column[];
  updateColumn: (columnId: string, updates: Partial<Column>) => void;
  deleteColumn: (columnId: string) => void;
  reorderColumns: (startIndex: number, endIndex: number, projectId?: number | null) => void;
  addChecklist: (taskId: string, title: string) => void;
  toggleChecklistItem: (taskId: string, checklistId: string, itemId: string) => void;
  addChecklistItem: (taskId: string, checklistId: string, text: string) => void;
  deleteChecklistItem: (taskId: string, checklistId: string, itemId: string) => void;
  // AI helper methods
  findTasksByTitle: (title: string) => Task[];
  findDuplicates: () => Map<string, Task[]>;
  getColumnByName: (name: string) => Column | undefined;
  bulkDeleteTasks: (taskIds: string[]) => void;
  reorderTasks: (orderedIds: string[]) => void;
  reorderTasksInSection: (orderedIds: string[]) => void;
  moveCrossSection: (
    movingTaskId: string,
    updates: Partial<Task>,
    srcOrderedIds: string[],
    dstOrderedIds: string[]
  ) => void;
  // Sync status
  lastSyncTime: Date | null;
  syncStatus: 'synced' | 'syncing' | 'offline';
}

const BoardContext = createContext<BoardContextType | null>(null);

export const useBoardContext = () => {
  const ctx = useContext(BoardContext);
  if (!ctx) throw new Error('useBoardContext must be used within BoardProvider');
  return ctx;
};

const genId = () => crypto.randomUUID();

function getBoardKey(userId: number) {
  return `board_${userId}`;
}

// Set while local edits have not been confirmed by the server. Survives a
// reload so edits made just before closing the tab are pushed on next boot
// instead of being overwritten by the (older) server snapshot.
function getPendingKey(userId: number) {
  return `board_pending_${userId}`;
}
function markPending(userId: number) {
  try { localStorage.setItem(getPendingKey(userId), '1'); } catch {}
}
function clearPending(userId: number) {
  try { localStorage.removeItem(getPendingKey(userId)); } catch {}
}
function hasPending(userId: number) {
  try { return localStorage.getItem(getPendingKey(userId)) === '1'; } catch { return false; }
}

async function loadBoard(userId: number, cachedBoard: Board | null): Promise<Board> {
  // 1) Return the cached board IMMEDIATELY if present (instant load).
  //    The cache is parsed by the caller and handed in, so a board (which can
  //    be megabytes — images are inlined as data URLs) is only JSON.parsed
  //    ONCE per boot instead of twice.
  if (cachedBoard?.columns) return cachedBoard;

  // No usable cache — fetch the server snapshot and use it when it's real,
  // so a fresh device loads the actual board instead of empty defaults.
  // (Never POST defaults here: pushing an empty board before reading would
  // wipe the user's real server data on every new device/login.)
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 10000);
    const res = await fetch('/api/boards/snapshot', { credentials: 'include', signal: ctrl.signal });
    clearTimeout(tid);
    if (res.status === 403 || res.status === 400) return { ...emptyBoard };
    if (res.ok) {
      const data = await res.json();
      const board = data?.board ?? (data && typeof data === 'object' && 'columns' in data ? data : null);
      if (board?.columns) {
        try { localStorage.setItem(getBoardKey(userId), JSON.stringify(board)); } catch {}
        return board as Board;
      }
    }
  } catch {}
  return { ...emptyBoard };
}

type SaveResult = { ok: boolean; message?: string; warning?: string };

// Save problems must never be silent: a rejected/failed save keeps the dirty
// flag (the flush retries with backoff) and tells the user why. Toasts are
// throttled so a retry loop doesn't spam.
let lastSaveToastAt = 0;
let lastSaveToastMsg = '';
function notifySaveProblem(title: string, description: string, destructive = true) {
  const now = Date.now();
  if (description === lastSaveToastMsg && now - lastSaveToastAt < 120_000) return;
  lastSaveToastAt = now;
  lastSaveToastMsg = description;
  toast({ title, description, ...(destructive ? { variant: 'destructive' as const } : {}) });
}

async function readServerMessage(response: Response): Promise<string> {
  try {
    const data = await response.json();
    return String(data?.message || data?.error || '') || `Server error ${response.status}`;
  } catch {
    return `Server error ${response.status}`;
  }
}

async function saveBoard(userId: number, board: Board, retryCount = 0): Promise<SaveResult> {
  // localStorage is best-effort only (5MB quota; boards with image data URLs
  // can exceed it). A quota failure must never block the server save below.
  try {
    localStorage.setItem(getBoardKey(userId), JSON.stringify(board));
  } catch { /* server snapshot remains the source of truth */ }
  try {
    // Generous timeout: boards with inlined images can be several MB and a
    // 5s abort made every save of a large board fail.
    const ac = new AbortController();
    const at = setTimeout(() => ac.abort(), 30000);
    const response = await fetch('/api/boards/snapshot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      signal: ac.signal,
      body: JSON.stringify({ boardData: board }),
    });
    clearTimeout(at);
    if (!response.ok) {
      const message = await readServerMessage(response);
      // Client errors won't succeed on an immediate retry; the flush backoff retries later.
      if (response.status >= 400 && response.status < 500) return { ok: false, message };
      throw new Error(message);
    }
    const data = await response.json().catch(() => null);
    return { ok: true, warning: data?.limitReached ? String(data.message || '') : undefined };
  } catch (err: any) {
    console.error('Failed to save board to server:', err);
    if (retryCount < 1) {
      await new Promise(resolve => setTimeout(resolve, 500));
      return saveBoard(userId, board, retryCount + 1);
    }
    const message = err?.name === 'AbortError'
      ? 'The server took too long to respond.'
      : (err?.message && !/Failed to fetch|NetworkError/i.test(err.message) ? err.message : 'You appear to be offline.');
    return { ok: false, message };
  }
}

const calculateNextDate = (dateStr: string, pattern: string) => {
  const d = new Date(dateStr);
  if (pattern === 'daily') d.setDate(d.getDate() + 1);
  else if (pattern === 'weekly') d.setDate(d.getDate() + 7);
  else if (pattern === 'monthly') d.setMonth(d.getMonth() + 1);
  return d.toISOString().split('T')[0];
};

export const BoardProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, planConfirmed } = useAuth();
  const [snapshot, setBoard] = useState<Board>({ ...emptyBoard });
  const { board, projectsLoading } = useVisibleBoard(snapshot);
  const [loading, setLoading] = useState(true);

  // Track sync status for cross-device sync
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline'>('synced');

  // Latest board + dirty flag for debounced background saves (avoid uploading the full
  // board for every keystroke/mutation, and never upload anything while the user is idle)
  const boardRef = useRef<Board>({ ...emptyBoard });
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // revRef bumps on every local mutation; appliedRevRef is the revision that
  // boardRef reflects. A save only clears the dirty flag when no newer edit
  // arrived while it was in flight (previously an edit made during a save was
  // marked clean and silently never uploaded). savingRef serialises uploads so
  // an older snapshot can never land on the server after a newer one.
  const revRef = useRef(0);
  const appliedRevRef = useRef(0);
  const savingRef = useRef(false);
  const flushRef = useRef<() => void>(() => {});
  const failCountRef = useRef(0);

  const flushBoardSave = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!dirtyRef.current || !user) return;
    if (savingRef.current) return; // the in-flight save re-flushes when it ends
    const rev = appliedRevRef.current;
    const boardToSave = boardRef.current;
    const userId = user.id;
    savingRef.current = true;
    saveBoard(userId, boardToSave).then(res => {
      savingRef.current = false;
      if (!res.ok) {
        // Keep dirty + pending; retry with backoff and tell the user.
        failCountRef.current += 1;
        setSyncStatus('offline');
        notifySaveProblem("Tasks aren't saving", `${res.message || 'Save failed.'} Your changes are kept on this device and will retry automatically.`);
        const delay = Math.min(60_000, 5_000 * 2 ** Math.min(failCountRef.current - 1, 4));
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => flushRef.current(), delay);
        return;
      }
      if (failCountRef.current > 0) {
        failCountRef.current = 0;
        toast({ title: 'Tasks saved', description: 'Your pending changes are synced again.' });
      }
      setSyncStatus('synced');
      if (res.warning) notifySaveProblem('Plan limit reached', res.warning);
      setLastSyncTime(new Date());
      if (revRef.current === rev) {
        dirtyRef.current = false;
        clearPending(userId);
      } else {
        saveTimerRef.current = setTimeout(() => flushRef.current(), 0);
      }
    });
  }, [user]);
  flushRef.current = flushBoardSave;

  useEffect(() => {
    if (user) {
      // Parse the cache ONCE here and hand the parsed board to loadBoard.
      // The old flow re-read and re-parsed the same localStorage key inside
      // loadBoard, then stringified both boards to diff them — 2 parses and
      // 2 stringifies of a possibly multi-MB payload on every app boot.
      let cached: Board | null = null;
      let hadCache = false;
      try {
        const raw = localStorage.getItem(getBoardKey(user.id));
        hadCache = !!raw;
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.columns) cached = parsed as Board;
        }
      } catch { cached = null; hadCache = false; }

      if (cached) {
        setBoard(cached); boardRef.current = cached; setLoading(false); setLastSyncTime(new Date());
        // Unsaved edits from the previous session: push them instead of
        // letting a later server pull overwrite them.
        if (hasPending(user.id)) dirtyRef.current = true;
      } else {
        const def = { ...emptyBoard, columns: [{ id: 'col-to-do', title: 'To Do', order: 0, projectId: null, color: '' }, { id: 'col-in-progress', title: 'In Progress', order: 1, projectId: null, color: '' }, { id: 'col-done', title: 'Done', order: 2, projectId: null, color: '' }] };
        // No local cache — render defaults locally but NEVER push them to
        // the server yet; loadBoard below adopts the real server board when
        // one exists, so a fresh device can't wipe server tasks.
        setBoard(def); boardRef.current = def;
      }
      loadBoard(user.id, cached).then(loaded => {
        if (loaded.columns.length === 0) {
          loaded = { ...loaded, columns: [{ id: 'col-to-do', title: 'To Do', order: 0, projectId: null, color: '' }, { id: 'col-in-progress', title: 'In Progress', order: 1, projectId: null, color: '' }, { id: 'col-done', title: 'Done', order: 2, projectId: null, color: '' }] };
          // Don't POST here: if the fetch failed offline this would wipe the
          // server board with defaults. First real edit flushes via dirtyRef.
        }
        // Don't overwrite local pending changes (e.g. just-deleted image) with stale server snapshot.
        // If we have dirty pending saves, keep local and push it; server will be updated on next flush.
        if (dirtyRef.current) {
          // Ensure pending local delete is flushed promptly so refresh doesn't resurrect it
          flushBoardSave();
          setLoading(false);
          return;
        }
        // Same object reference => the board came from the cache we already
        // rendered, so there is nothing to diff (and nothing to stringify).
        if (loaded === boardRef.current) {
          setLoading(false);
          return;
        }
        const cur = JSON.stringify(boardRef.current);
        const nxt = JSON.stringify(loaded);
        // Only adopt server board if local is empty default or server is meaningfully newer.
        // If local came from cache, prefer it; server is fallback only when local is default empty.
        const isLocalDefaultEmpty = (() => {
          try {
            const b = boardRef.current;
            return b.tasks.length === 0 && b.columns.length <= 3;
          } catch { return false; }
        })();
        if (cur !== nxt && (isLocalDefaultEmpty || !hadCache)) {
          setBoard(loaded); boardRef.current = loaded; setLastSyncTime(new Date());
          try { localStorage.setItem(getBoardKey(user.id), JSON.stringify(loaded)); } catch {}
        } else if (cur !== nxt && !isLocalDefaultEmpty) {
          // Local is authoritative; push it to server instead of pulling stale server data
          // (through the flush so failures are reported and retried).
          dirtyRef.current = true;
          markPending(user.id);
          flushBoardSave();
        }
        setLoading(false);
      }).catch(() => setLoading(false));
    } else {
      setBoard({ ...emptyBoard });
      setLoading(false);
    }
  }, [user?.id]);

  // Periodic safety-net sync to server (every 30 seconds) — only uploads when the
  // board actually changed since the last save (dirty flag), so idle tabs upload nothing
  useEffect(() => {
    if (!user) return;

    const syncInterval = setInterval(() => {
      flushBoardSave();
    }, 30000);

    return () => clearInterval(syncInterval);
  }, [user?.id, flushBoardSave]);

  // Flush pending changes when the tab is hidden/closed so nothing is lost
  useEffect(() => {
    if (!user) return;

    const flushWithBeacon = () => {
      if (!dirtyRef.current) return;
      const boardToSave = boardRef.current;
      // Try beacon for reliability during unload/refresh, fallback to normal fetch
      try {
        if (navigator.sendBeacon) {
          const blob = new Blob([JSON.stringify({ boardData: boardToSave })], { type: 'application/json' });
          const ok = navigator.sendBeacon('/api/boards/snapshot', blob);
          if (ok) {
            // A queued beacon is not a confirmed save (the server may still
            // reject it), so keep the dirty flag: the next flush re-sends.
            return;
          }
        }
      } catch {}
      flushBoardSave();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushWithBeacon();
    };
    const handlePageHide = () => flushWithBeacon();
    const handleBeforeUnload = () => flushWithBeacon();

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushBoardSave();
    };
  }, [user?.id, flushBoardSave]);

  // Sync when window regains focus (user returns from another device/tab) - also fixes free-plan stale load
  useEffect(() => {
    if (!user) return;

    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible') {
        if (dirtyRef.current) {
          flushBoardSave();
          return;
        }
        const revAtStart = revRef.current;
        try {
          const vc = new AbortController();
          const tid = setTimeout(() => vc.abort(), 4000);
          const res = await fetch('/api/boards/snapshot', { credentials: 'include', signal: vc.signal });
          clearTimeout(tid);
          if (res.ok) {
            const data = await res.json();
            const serverBoard = data?.board ?? (data && typeof data === 'object' && 'columns' in data ? data : null);
            // Never replace edits made while the request was in flight.
            if (serverBoard?.columns && !dirtyRef.current && revRef.current === revAtStart) {
              const localBoardStr = JSON.stringify(boardRef.current);
              const serverBoardStr = JSON.stringify(serverBoard);
              if (serverBoardStr !== localBoardStr) {
                setBoard(serverBoard);
                boardRef.current = serverBoard;
                localStorage.setItem(getBoardKey(user.id), JSON.stringify(serverBoard));
                setLastSyncTime(new Date());
              }
            }
          }
        } catch (err: any) {
          if (err?.name !== 'AbortError') console.error('Failed to sync on visibility change:', err);
        }
        if (loading) setLoading(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleVisibilityChange);
    };
  }, [user?.id, loading]);

  const actorName = resolveActivityActor(user);

  const persist = useCallback((updater: (b: Board) => Board) => {
    // Mark dirty synchronously (not inside the updater, which React may run
    // later) so a flush/focus-sync can never treat this edit as saved.
    revRef.current += 1;
    const rev = revRef.current;
    dirtyRef.current = true;
    if (user) markPending(user.id);
    setBoard(prev => {
      const next = updater(prev);
      boardRef.current = next;
      appliedRevRef.current = Math.max(appliedRevRef.current, rev);
      try { if (user) localStorage.setItem(getBoardKey(user.id), JSON.stringify(next)); } catch {}
      return next;
    });
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => flushRef.current(), 0);
  }, [user]);

  const logActivity = useCallback((taskId: string, text: string) => {
    persist(prev => ({
      ...prev,
      tasks: prev.tasks.map(t =>
        t.id === taskId ? appendActivityEntries(t, [text], actorName, genId) : t
      ),
    }));
  }, [persist, actorName]);

  const handleRecurrence = useCallback((b: Board, task: Task, toColumnId: string) => {
    const isPro = user?.subscriptionTier === 'pro' || user?.subscriptionTier === 'premium';
    if (!isPro) return b;
    
    const toCol = b.columns.find(c => c.id === toColumnId);
    if (!toCol || toCol.title.toLowerCase().trim() !== 'completed') return b;
    if (!task.recurrencePattern) return b;

    const nextDate = calculateNextDate(task.dueDate || new Date().toISOString().split('T')[0], task.recurrencePattern);
    const firstCol = b.columns[0];
    if (!firstCol) return b;

    const newTask: Task = {
      ...task,
      id: genId(),
      status: 'to_do',
      columnId: firstCol.id,
      completed: false,
      completedAt: undefined,
      dueDate: nextDate,
      order: b.tasks.filter(t => t.columnId === firstCol.id).length,
      createdAt: new Date().toISOString().split('T')[0],
      checklists: task.checklists.map(cl => ({
        ...cl,
        id: genId(),
        items: cl.items.map(it => ({ ...it, id: genId(), completed: false }))
      })),
      subtasks: task.subtasks.map(st => ({ ...st, id: genId(), completed: false })),
      attachments: [],
      images: [],
      comments: [],
    };

    return { ...b, tasks: [...b.tasks, newTask] };
  }, []);

  const addTask = useCallback((columnId: string, title: string, details: Partial<Task> = {}) => {
    const taskId = details.id || genId();
    persist(b => {
      const tasksInCol = b.tasks.filter(t => t.columnId === columnId);
      const now = new Date().toISOString();
      const newTask: Task = {
        // Keep every field the caller passed (assignees, goal fields, etc.);
        // the explicit fields below only normalise defaults.
        ...details,
        id: taskId,
        title,
      description: details.description || '',
      status: details.status || 'to_do',
      priority: details.priority || 'none',
        labels: details.labels || [],
        checklists: details.checklists || [],
        subtasks: details.subtasks || [],
        createdAt: now,
        columnId,
        order: tasksInCol.length,
        dueDate: details.dueDate,
        dueTime: details.dueTime,
        startDate: details.startDate,
        startTime: details.startTime,
        duration: details.duration,
        sessionsNeeded: details.sessionsNeeded,
        subject: details.subject,
        color: details.color,
        icon: details.icon,
        completed: details.completed || false,
        completedAt: details.completedAt,
        recurrencePattern: details.recurrencePattern,
        attachments: details.attachments || [],
        images: details.images || [],
        comments: details.comments || [],
        projectId: details.projectId,
        projectName: details.projectName,
        activityLog: [{ id: genId(), text: 'Task created', createdAt: now, actor: actorName }],
      };
      return { ...b, tasks: [...b.tasks, newTask] };
    });
  }, [persist, actorName]);

  const updateTask = useCallback((taskId: string, updates: Partial<Task>) => {
    persist(b => {
      const task = b.tasks.find(t => t.id === taskId);
      if (!task) return b;
      const activityTexts = computeTaskUpdateActivityTexts(task, updates, b.columns);
      return {
        ...b,
        tasks: b.tasks.map(t => {
          if (t.id !== taskId) return t;
          const nextTask = { ...t, ...updates };
          return appendActivityEntries(nextTask, activityTexts, actorName, genId);
        }),
      };
    });
  }, [persist, actorName]);

  const appendTaskImages = useCallback((taskId: string, newImages: any[]) => {
    if (!newImages || newImages.length === 0) return;
    persist(b => {
      const task = b.tasks.find(t => t.id === taskId);
      if (!task) return b;
      return { ...b, tasks: b.tasks.map(t => t.id === taskId ? { ...t, images: [...(t.images || []), ...newImages] } : t) };
    });
    logActivity(taskId, newImages.length === 1 ? 'Image added' : `${newImages.length} images added`);
  }, [persist, logActivity]);

  const appendTaskAttachments = useCallback((taskId: string, newAttachments: any[]) => {
    if (!newAttachments || newAttachments.length === 0) return;
    persist(b => {
      const task = b.tasks.find(t => t.id === taskId);
      if (!task) return b;
      return { ...b, tasks: b.tasks.map(t => t.id === taskId ? { ...t, attachments: [...(t.attachments || []), ...newAttachments] } : t) };
    });
    logActivity(taskId, newAttachments.length === 1 ? 'Attachment added' : `${newAttachments.length} attachments added`);
  }, [persist, logActivity]);

  const deleteTask = useCallback((taskId: string) => {
    logActivity(taskId, 'Task deleted');
    persist(b => ({ ...b, tasks: b.tasks.filter(t => t.id !== taskId) }));
  }, [persist, logActivity]);

  const moveTask = useCallback((taskId: string, toColumnId: string, newOrder: number) => {
    // Pre-computed from boardRef: the updater may run after this function
    // returns, so a value assigned inside it can still be null below.
    const cur = boardRef.current;
    const curTask = cur.tasks.find(t => t.id === taskId);
    let moveText: string | null = curTask
      ? `Moved from "${cur.columns.find(c => c.id === curTask.columnId)?.title || 'unknown'}" to "${cur.columns.find(c => c.id === toColumnId)?.title || 'unknown'}"`
      : null;
    let movedSnapshot: Task | null = null;
    persist(b => {
      const task = b.tasks.find(t => t.id === taskId);
      if (!task) return b;

      const toCol = b.columns.find(c => c.id === toColumnId);
      const fromCol = b.columns.find(c => c.id === task.columnId);
      moveText = `Moved from "${fromCol?.title || 'unknown'}" to "${toCol?.title || 'unknown'}"`;
      const isCompletedCol = toCol?.title.toLowerCase().trim() === 'completed';

      const otherTasks = b.tasks.filter(t => t.id !== taskId);
      const movedTask = {
        ...task,
        columnId: toColumnId,
        completed: isCompletedCol ? true : task.completed,
        completedAt: isCompletedCol && !task.completedAt ? new Date().toISOString() : task.completedAt,
      };
      movedSnapshot = movedTask;
      const destTasks = otherTasks.filter(t => t.columnId === toColumnId).sort((a, c) => a.order - c.order);
      destTasks.splice(Math.max(0, Math.min(newOrder, destTasks.length)), 0, movedTask);
      const reorderedDest = destTasks.map((t, i) => ({ ...t, order: i }));

      const sourceTasks = otherTasks.filter(t => t.columnId === task.columnId && t.columnId !== toColumnId).sort((a, c) => a.order - c.order).map((t, i) => ({ ...t, order: i }));

      const untouched = otherTasks.filter(t => t.columnId !== toColumnId && !(t.columnId === task.columnId && t.columnId !== toColumnId));
      let nextBoard = {
        ...b,
        tasks: [...untouched, ...sourceTasks, ...reorderedDest]
      };

      const updatedTask = reorderedDest.find(t => t.id === taskId);
      if (updatedTask) {
        nextBoard = handleRecurrence(nextBoard, updatedTask, toColumnId);
      }

      return nextBoard;
    });
    if (moveText) logActivity(taskId, moveText);
  }, [persist, handleRecurrence, logActivity]);

  // Auto-delete completed tasks per plan (Free 5 days, Premium 30, Pro never),
  // matching the server rule. Previously this deleted after 5 days for every
  // plan and wrote outside persist(), so boardRef/dirty tracking went stale.
  const autoDeleteDays = PLAN_LIMITS.taskAutoDeleteDays[normalizePlanTier(user?.subscriptionTier)];
  useEffect(() => {
    const cleanup = () => {
      // Wait until /me has confirmed the plan: a stale cached "free" tier would
      // otherwise delete a Pro user's completed items after 5 days.
      if (!user || !planConfirmed || !Number.isFinite(autoDeleteDays)) return;
      const cutoff = Date.now() - Number(autoDeleteDays) * 24 * 60 * 60 * 1000;
      const isOld = (t: Task) => !!t.completed && !!t.completedAt && new Date(t.completedAt).getTime() < cutoff;
      if (!boardRef.current.tasks.some(isOld)) return;
      persist(prev => {
        if (!prev.tasks.some(isOld)) return prev;
        return { ...prev, tasks: prev.tasks.filter(t => !isOld(t)) };
      });
    };
    
    cleanup(); // Run on mount
    const timer = setInterval(cleanup, 60 * 60 * 1000); // Check every hour
    return () => clearInterval(timer);
  }, [user, planConfirmed, autoDeleteDays, persist]);

  const addColumn = useCallback((title: string, projectId?: number | null) => {
    persist(b => {
      const newCol: Column = { id: genId(), title, order: b.columns.length, color: 'hsl(var(--muted-foreground))', projectId };
      return { ...b, columns: [...b.columns, newCol] };
    });
  }, [persist]);

  const ensureProjectColumns = useCallback((projectId: number): Column[] => {
    // Resolved synchronously from boardRef: the old version returned a value
    // assigned inside the setState updater, which React may run later, so
    // callers often got [] and no column was selected.
    const existing = boardRef.current.columns
      .filter(c => c.projectId != null && Number(c.projectId) === projectId)
      .sort((a, b) => a.order - b.order);
    if (existing.length > 0) return existing;
    const defaultCols: Column[] = [
      { id: `col-proj-${projectId}-to-do`, title: 'To Do', order: 0, color: 'hsl(var(--muted-foreground))', projectId },
      { id: `col-proj-${projectId}-in-progress`, title: 'In Progress', order: 1, color: 'hsl(var(--muted-foreground))', projectId },
      { id: `col-proj-${projectId}-done`, title: 'Done', order: 2, color: 'hsl(var(--muted-foreground))', projectId },
    ];
    persist(b => {
      if (b.columns.some(c => c.projectId != null && Number(c.projectId) === projectId)) return b;
      return { ...b, columns: [...b.columns, ...defaultCols] };
    });
    return defaultCols;
  }, [persist]);

  const updateColumn = useCallback((columnId: string, updates: Partial<Column>) => {
    persist(b => ({
      ...b,
      columns: b.columns.map(c => c.id === columnId ? { ...c, ...updates } : c),
    }));
  }, [persist]);

  const deleteColumn = useCallback((columnId: string) => {
    persist(b => ({
      ...b,
      columns: b.columns.filter(c => c.id !== columnId),
      tasks: b.tasks.filter(t => t.columnId !== columnId),
    }));
  }, [persist]);

  const reorderColumns = useCallback((startIndex: number, endIndex: number, projectId?: number | null) => {
    persist(b => {
      const projectCols = b.columns.filter(c => projectId === undefined ? true : c.projectId === projectId).sort((a, c) => a.order - c.order);
      const otherCols = b.columns.filter(c => projectId === undefined ? false : c.projectId !== projectId);
      
      const [moved] = projectCols.splice(startIndex, 1);
      projectCols.splice(endIndex, 0, moved);
      
      const reorderedProjectCols = projectCols.map((c, i) => ({ ...c, order: i }));
      return { ...b, columns: [...otherCols, ...reorderedProjectCols] };
    });
  }, [persist]);

  const addChecklist = useCallback((taskId: string, title: string) => {
    const newChecklist: Checklist = { id: genId(), title, items: [] };
    logActivity(taskId, `Checklist "${title}" added`);
    persist(b => ({
      ...b,
      tasks: b.tasks.map(t => t.id === taskId ? { ...t, checklists: [...t.checklists, newChecklist] } : t),
    }));
  }, [persist, logActivity]);

  const toggleChecklistItem = useCallback((taskId: string, checklistId: string, itemId: string) => {
    let itemText = '';
    persist(b => {
      const task = b.tasks.find(t => t.id === taskId);
      const cl = task?.checklists.find(c => c.id === checklistId);
      const item = cl?.items.find(i => i.id === itemId);
      if (item) itemText = item.text;
      return {
        ...b,
        tasks: b.tasks.map(t => {
          if (t.id !== taskId) return t;
          return {
            ...t,
            checklists: t.checklists.map(cl => {
              if (cl.id !== checklistId) return cl;
              return { ...cl, items: cl.items.map(i => i.id === itemId ? { ...i, completed: !i.completed } : i) };
            }),
          };
        }),
      };
    });
    if (itemText) logActivity(taskId, `Checklist item "${itemText}" toggled`);
  }, [persist, logActivity]);

  const addChecklistItem = useCallback((taskId: string, checklistId: string, text: string) => {
    const newItem: ChecklistItem = { id: genId(), text, completed: false };
    logActivity(taskId, `Checklist item "${text}" added`);
    persist(b => ({
      ...b,
      tasks: b.tasks.map(t => {
        if (t.id !== taskId) return t;
        return {
          ...t,
          checklists: t.checklists.map(cl => {
            if (cl.id !== checklistId) return cl;
            return { ...cl, items: [...cl.items, newItem] };
          }),
        };
      }),
    }));
  }, [persist, logActivity]);

  const deleteChecklistItem = useCallback((taskId: string, checklistId: string, itemId: string) => {
    let itemText = '';
    persist(b => {
      const task = b.tasks.find(t => t.id === taskId);
      const cl = task?.checklists.find(c => c.id === checklistId);
      const item = cl?.items.find(i => i.id === itemId);
      if (item) itemText = item.text;
      return {
        ...b,
        tasks: b.tasks.map(t => {
          if (t.id !== taskId) return t;
          return {
            ...t,
            checklists: t.checklists.map(cl => {
              if (cl.id !== checklistId) return cl;
              return { ...cl, items: cl.items.filter(i => i.id !== itemId) };
            }),
          };
        }),
      };
    });
    if (itemText) logActivity(taskId, `Checklist item "${itemText}" deleted`);
  }, [persist, logActivity]);

  const findTasksByTitle = useCallback((title: string): Task[] => {
    const lower = title.toLowerCase().trim();
    return board.tasks.filter(t =>
      t.title.toLowerCase().includes(lower) || lower.includes(t.title.toLowerCase())
    );
  }, [board.tasks]);

  const findDuplicates = useCallback((): Map<string, Task[]> => {
    const groups = new Map<string, Task[]>();
    for (const task of board.tasks) {
      const key = task.title.toLowerCase().trim();
      const list = groups.get(key) || [];
      list.push(task);
      groups.set(key, list);
    }
    const duplicates = new Map<string, Task[]>();
    groups.forEach((tasks, key) => {
      if (tasks.length > 1) duplicates.set(key, tasks);
    });
    return duplicates;
  }, [board.tasks]);

  const getColumnByName = useCallback((name: string): Column | undefined => {
    const lower = name.toLowerCase().trim();
    return board.columns.find(c => c.title.toLowerCase().trim() === lower);
  }, [board.columns]);

  const bulkDeleteTasks = useCallback((taskIds: string[]) => {
    persist(b => ({ ...b, tasks: b.tasks.filter(t => !taskIds.includes(t.id)) }));
  }, [persist]);

  const moveCrossSection = useCallback((
    movingTaskId: string,
    updates: Partial<Task>,
    srcOrderedIds: string[],
    dstOrderedIds: string[]
  ) => {
    persist(b => {
      const taskMap = new Map(b.tasks.map(t => [t.id, t]));
      const srcSet = new Set(srcOrderedIds);
      const dstSet = new Set(dstOrderedIds);
      const untouched = b.tasks.filter(t => !srcSet.has(t.id) && !dstSet.has(t.id));
      const srcTasks = srcOrderedIds
        .filter(id => id !== movingTaskId)
        .map((id, idx) => {
          const t = taskMap.get(id);
          return t ? { ...t, order: idx } : null;
        })
        .filter(Boolean) as Task[];
      const dstTasks = dstOrderedIds
        .map((id, idx) => {
          const t = taskMap.get(id);
          if (!t) return null;
          return id === movingTaskId
            ? { ...t, ...updates, order: idx }
            : { ...t, order: idx };
        })
        .filter(Boolean) as Task[];
      return { ...b, tasks: [...untouched, ...srcTasks, ...dstTasks] };
    });
  }, [persist]);

  const reorderTasks = useCallback((orderedIds: string[]) => {
    persist(b => {
      const taskMap = new Map(b.tasks.map(t => [t.id, t]));
      const newTasks: Task[] = [];
      
      orderedIds.forEach((id, index) => {
        const task = taskMap.get(id);
        if (task) {
          newTasks.push({ ...task, order: index });
          taskMap.delete(id);
        }
      });
      
      const remainingTasks = Array.from(taskMap.values()).map((t, index) => ({
        ...t,
        order: orderedIds.length + index
      }));
      
      return { ...b, tasks: [...newTasks, ...remainingTasks] };
    });
  }, [persist]);

  const reorderTasksInSection = useCallback((orderedIds: string[]) => {
    persist(b => {
      const ids = new Set(orderedIds);
      return {
        ...b,
        tasks: b.tasks.map(t => {
          const idx = orderedIds.indexOf(t.id);
          return ids.has(t.id) && idx >= 0 ? { ...t, order: idx } : t;
        }),
      };
    });
  }, [persist]);

  return (
    <BoardContext.Provider value={{
      board, loading: loading || projectsLoading, addTask, updateTask, appendTaskImages, appendTaskAttachments, deleteTask, moveTask,
      addColumn, ensureProjectColumns, updateColumn, deleteColumn, reorderColumns,
      addChecklist, toggleChecklistItem, addChecklistItem, deleteChecklistItem,
      findTasksByTitle, findDuplicates, getColumnByName, bulkDeleteTasks, reorderTasks, reorderTasksInSection,
      moveCrossSection,
      lastSyncTime, syncStatus,
    }}>
      {children}
    </BoardContext.Provider>
  );
};

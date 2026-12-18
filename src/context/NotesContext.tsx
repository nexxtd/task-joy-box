import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';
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

interface NotesContextType {
  board: Board;
  addTask: (columnId: string, title: string, details?: Partial<Task>) => void;
  updateTask: (taskId: string, updates: Partial<Task>) => void;
  deleteTask: (taskId: string) => void;
  moveTask: (taskId: string, toColumnId: string, newOrder: number) => void;
  addColumn: (title: string, projectId?: number | null) => void;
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
  // True while the board is still being resolved (cold start, no cache).
  loading: boolean;
  /** Lazily fetches and merges full description/media/checklists for a deferred note on open. */
  loadNoteBody?: (noteId: string) => Promise<void>;
}

const NotesContext = createContext<NotesContextType | null>(null);

export const useNotesContext = () => {
  const ctx = useContext(NotesContext);
  if (!ctx) throw new Error('useNotesContext must be used within NotesProvider');
  return ctx;
};

export const useOptionalNotesContext = () => useContext(NotesContext);

const genId = () => crypto.randomUUID();

function getBoardKey(userId: number) {
  return `note_board_${userId}`;
}

// Set while local edits have not been confirmed by the server; survives a
// reload so unsaved edits are pushed on next boot instead of being lost.
function getPendingKey(userId: number) {
  return `note_board_pending_${userId}`;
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
  //    The cache is parsed by the caller and handed in, so a notes board
  //    (which can be megabytes — images are inlined as data URLs) is only
  //    JSON.parsed ONCE per boot instead of twice.
  if (cachedBoard?.columns) return cachedBoard;

  // No usable cache — fetch the server snapshot and use it when it's real,
  // so a fresh device loads the actual notes instead of empty defaults.
  try {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), 10000);
    // Load titles/metadata first so Notes & project notes appear quickly; full
    // note bodies hydrate lazily when opened or expanded.
    const res = await fetch('/api/note-boards/snapshot?summary=1', { credentials: 'include', signal: ctrl.signal });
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

// Images/attachments are inlined data URLs and can push a notes board past the
// ~5MB localStorage quota — then NOTHING was cached and every visit waited on
// the network. The local cache leaves media out (flagged _mediaDeferred); it is
// fetched on demand when a note is opened (loadNoteBody) and the server keeps
// the stored media when a deferred note is saved.
function boardForCache(board: Board): Board {
  let changed = false;
  const tasks = board.tasks.map(t => {
    const imgs = Array.isArray(t.images) ? t.images : [];
    const atts = Array.isArray(t.attachments) ? t.attachments : [];
    if (imgs.length === 0 && atts.length === 0) return t;
    changed = true;
    return { ...t, images: [], attachments: [], imageCount: imgs.length, attachmentCount: atts.length, _mediaDeferred: true } as Task;
  });
  return changed ? { ...board, tasks } : board;
}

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
    localStorage.setItem(getBoardKey(userId), JSON.stringify(boardForCache(board)));
  } catch { /* server snapshot remains the source of truth */ }
  try {
    // Generous timeout: boards with inlined images can be several MB and a
    // 5s abort made every save of a large board fail.
    const ac = new AbortController();
    const at = setTimeout(() => ac.abort(), 30000);
    const response = await fetch('/api/note-boards/snapshot', {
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
    console.error('Failed to save notes to server:', err);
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

export const NotesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, planConfirmed } = useAuth();
  // Keep edits and cache writes on the full snapshot while memberships load.
  const [snapshot, setBoard] = useState<Board>({ ...emptyBoard });
  const { board, projectsLoading } = useVisibleBoard(snapshot);
  const [loading, setLoading] = useState(true);
  const boardRef = useRef<Board>({ ...emptyBoard });
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Guards the cache mirror below: until the initial load has READ the cache,
  // writing would clobber real cached notes with the empty initial state and
  // every reload would show "No notes found" with no Completed sections.
  const hydratedRef = useRef(false);
  // The localStorage mirror used to JSON.stringify + setItem the whole board
  // on EVERY board change (i.e. on every keystroke). Debounced so a burst of
  // edits costs one serialization instead of one per edit.
  const mirrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    boardRef.current = snapshot;
    if (!hydratedRef.current) return;
    if (mirrorTimerRef.current) { clearTimeout(mirrorTimerRef.current); mirrorTimerRef.current = null; }
    mirrorTimerRef.current = setTimeout(() => {
      mirrorTimerRef.current = null;
      try { if (user) localStorage.setItem(getBoardKey(user.id), JSON.stringify(boardForCache(snapshot))); } catch {}
    }, 0);
    return () => { if (mirrorTimerRef.current) { clearTimeout(mirrorTimerRef.current); mirrorTimerRef.current = null; } };
  }, [snapshot, user?.id]);
  // See BoardContext: revision tracking so an edit made while a save is in
  // flight is never marked clean, and uploads are serialised.
  const revRef = useRef(0);
  const appliedRevRef = useRef(0);
  const savingRef = useRef(false);
  const flushRef = useRef<() => void>(() => {});
  const failCountRef = useRef(0);
  const flushBoardSave = useCallback(() => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    if (!dirtyRef.current || !user) return;
    if (savingRef.current) return;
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
        notifySaveProblem("Notes aren't saving", `${res.message || 'Save failed.'} Your changes are kept on this device and will retry automatically.`);
        const delay = Math.min(60_000, 5_000 * 2 ** Math.min(failCountRef.current - 1, 4));
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => flushRef.current(), delay);
        return;
      }
      if (failCountRef.current > 0) {
        failCountRef.current = 0;
        toast({ title: 'Notes saved', description: 'Your pending changes are synced again.' });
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

  // Track sync status for cross-device sync
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline'>('synced');

  useEffect(() => {
    hydratedRef.current = false;
    if (user) {
      // Parse the cache ONCE here and hand the parsed board to loadBoard.
      // The old flow re-read and re-parsed the same localStorage key inside
      // loadBoard, then stringified both boards to diff them — 2 parses and
      // 2 stringifies of a possibly multi-MB payload on every app boot.
      let cached: Board | null = null;
      try {
        const raw = localStorage.getItem(getBoardKey(user.id));
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.columns) cached = parsed as Board;
        }
      } catch { cached = null; }

      if (cached) {
        setBoard(cached); boardRef.current = cached; setLoading(false); setLastSyncTime(new Date());
        if (hasPending(user.id)) dirtyRef.current = true;
      } else {
        const def = { ...emptyBoard, columns: [{ id: 'col-to-do', title: 'To Do', order: 0, projectId: null, color: '' }, { id: 'col-in-progress', title: 'In Progress', order: 1, projectId: null, color: '' }, { id: 'col-done', title: 'Done', order: 2, projectId: null, color: '' }] };
        // No local cache — render defaults locally but NEVER push them to
        // the server yet; loadBoard below adopts the real server board when
        // one exists, so a fresh device can't wipe server notes. Loading stays
        // true until then so pages show skeleton rows, not a false "No notes".
        setBoard(def); boardRef.current = def;
      }
      loadBoard(user.id, cached).then(loaded => {
        if (loaded.columns.length === 0) {
          loaded = { ...loaded, columns: [{ id: 'col-to-do', title: 'To Do', order: 0, projectId: null, color: '' }, { id: 'col-in-progress', title: 'In Progress', order: 1, projectId: null, color: '' }, { id: 'col-done', title: 'Done', order: 2, projectId: null, color: '' }] };
        }
        // Don't overwrite local pending changes with a stale server snapshot.
        if (dirtyRef.current) {
          flushBoardSave();
          setLoading(false);
          hydratedRef.current = true;
          return;
        }
        // Same object reference => the board came from the cache we already
        // rendered, so there is nothing to diff (and nothing to stringify).
        if (loaded !== boardRef.current) {
          const cur = JSON.stringify(boardRef.current);
          const nxt = JSON.stringify(loaded);
          if (cur !== nxt) { setBoard(loaded); boardRef.current = loaded; setLastSyncTime(new Date()); }
        }
        setLoading(false);
        hydratedRef.current = true;
      }).catch(() => { setLoading(false); hydratedRef.current = true; });
    } else {
      setBoard({ ...emptyBoard });
      setLoading(false);
      hydratedRef.current = true;
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    const syncInterval = setInterval(() => { flushBoardSave(); }, 30000);
    return () => clearInterval(syncInterval);
  }, [user?.id, flushBoardSave]);
  useEffect(() => {
    if (!user) return;
    const handleHide = () => flushBoardSave();
    const handleVis = () => { if (document.visibilityState === 'hidden') flushBoardSave(); };
    document.addEventListener('visibilitychange', handleVis);
    window.addEventListener('pagehide', handleHide);
    return () => { document.removeEventListener('visibilitychange', handleVis); window.removeEventListener('pagehide', handleHide); flushBoardSave(); };
  }, [user?.id, flushBoardSave]);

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
          const res = await fetch('/api/note-boards/snapshot', { credentials: 'include', signal: vc.signal });
          clearTimeout(tid);
          if (res.ok) {
            const data = await res.json();
            const serverBoard = data?.board ?? (data && typeof data === 'object' && 'columns' in data ? data : null);
            if (serverBoard?.columns && !dirtyRef.current && revRef.current === revAtStart) {
              const localBoardStr = JSON.stringify(boardRef.current);
              const serverBoardStr = JSON.stringify(serverBoard);
              if (serverBoardStr !== localBoardStr) {
                setBoard(serverBoard);
                boardRef.current = serverBoard;
                try { localStorage.setItem(getBoardKey(user.id), JSON.stringify(boardForCache(serverBoard))); } catch {}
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
    revRef.current += 1;
    const rev = revRef.current;
    dirtyRef.current = true;
    if (user) markPending(user.id);
    setBoard(prev => {
      const next = updater(prev);
      boardRef.current = next;
      appliedRevRef.current = Math.max(appliedRevRef.current, rev);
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
        activityLog: [{ id: genId(), text: 'Note created', createdAt: now, actor: actorName }],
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
          const clearsDeferred =
            updates.description !== undefined ||
            updates.checklists !== undefined ||
            updates.attachments !== undefined ||
            updates.images !== undefined;
          const nextTask = {
            ...t,
            ...updates,
            ...(clearsDeferred ? { _bodyDeferred: false } : {}),
          };
          return appendActivityEntries(nextTask, activityTexts, actorName, genId);
        }),
      };
    });
  }, [persist, actorName]);

  const deleteTask = useCallback((taskId: string) => {
    logActivity(taskId, 'Note deleted');
    persist(b => ({ ...b, tasks: b.tasks.filter(t => t.id !== taskId) }));
  }, [persist, logActivity]);

  const moveTask = useCallback((taskId: string, toColumnId: string, newOrder: number) => {
    // Logged after persist(): calling setState from inside an updater is
    // unsafe (runs twice in StrictMode / may be dropped).
    const cur = boardRef.current;
    const curTask = cur.tasks.find(t => t.id === taskId);
    const moveText = curTask
      ? `Moved from "${cur.columns.find(c => c.id === curTask.columnId)?.title || 'unknown'}" to "${cur.columns.find(c => c.id === toColumnId)?.title || 'unknown'}"`
      : null;
    persist(b => {
      const task = b.tasks.find(t => t.id === taskId);
      if (!task) return b;
      
      const toCol = b.columns.find(c => c.id === toColumnId);
      const isCompletedCol = toCol?.title.toLowerCase().trim() === 'completed';
      
      const otherTasks = b.tasks.filter(t => t.id !== taskId);
      const movedTask = { 
        ...task, 
        columnId: toColumnId,
        completed: isCompletedCol ? true : task.completed,
        completedAt: isCompletedCol && !task.completedAt ? new Date().toISOString() : task.completedAt,
      };
      const colTasks = otherTasks.filter(t => t.columnId === toColumnId).sort((a, c) => a.order - c.order);
      colTasks.splice(newOrder, 0, movedTask);
      const reordered = colTasks.map((t, i) => ({ ...t, order: i }));
      
      let nextBoard = { 
        ...b, 
        tasks: otherTasks.filter(t => t.columnId !== toColumnId).concat(reordered) 
      };
      
      const updatedTask = reordered.find(t => t.id === taskId);
      if (updatedTask) {
        nextBoard = handleRecurrence(nextBoard, updatedTask, toColumnId);
      }
      
      return nextBoard;
    });
    if (moveText) logActivity(taskId, moveText);
  }, [persist, handleRecurrence, logActivity]);

  // Auto-delete completed notes per plan (Free 5 days, Premium 30, Pro never),
  // matching the server; previously 5 days for everyone, written outside persist().
  const autoDeleteDays = PLAN_LIMITS.noteAutoDeleteDays[normalizePlanTier(user?.subscriptionTier)];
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

  const bodyRequestsRef = useRef<Map<string, Promise<void>>>(new Map());

  const loadNoteBody = useCallback(async (noteId: string) => {
    const existing = boardRef.current.tasks.find(t => t.id === noteId);
    if (!existing || !(existing._bodyDeferred || (existing as any)._mediaDeferred)) return;
    const inflight = bodyRequestsRef.current.get(noteId);
    if (inflight) return inflight;
    const req = (async () => {
      try {
        const res = await fetch(`/api/note-boards/note/${encodeURIComponent(noteId)}`, { credentials: 'include' });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        const full = data?.note;
        if (!full) return;
        setBoard(prev => ({
          ...prev,
          tasks: prev.tasks.map(t => (t.id === noteId ? {
            ...t,
            description: t._bodyDeferred ? (full.description ?? t.description) : t.description,
            checklists: t._bodyDeferred ? (full.checklists ?? t.checklists) : t.checklists,
            attachments: t._bodyDeferred ? (full.attachments ?? t.attachments) : t.attachments,
            images: t._bodyDeferred ? (full.images ?? t.images) : t.images,
            ...((t as any)._mediaDeferred ? {
              images: full.images ?? t.images,
              attachments: full.attachments ?? t.attachments,
              _mediaDeferred: false,
            } : {}),
            comments: t.comments?.length ? t.comments : (full.comments ?? t.comments),
            _bodyDeferred: false,
          } : t)),
        }));
      } catch {
        // Ignore network errors — user can still view/edit local fields
      } finally {
        bodyRequestsRef.current.delete(noteId);
      }
    })();
    bodyRequestsRef.current.set(noteId, req);
    return req;
  }, []);

  // Keep the context object identity stable so consumers don't re-render
  // every time the provider re-renders for an unrelated reason.
  const contextValue = useMemo<NotesContextType>(() => ({
    board, addTask, updateTask, deleteTask, moveTask,
    addColumn, updateColumn, deleteColumn, reorderColumns,
    addChecklist, toggleChecklistItem, addChecklistItem, deleteChecklistItem,
    findTasksByTitle, findDuplicates, getColumnByName, bulkDeleteTasks, reorderTasks, reorderTasksInSection,
    moveCrossSection,
    lastSyncTime, syncStatus, loading: loading || projectsLoading, loadNoteBody,
  }), [
    board, addTask, updateTask, deleteTask, moveTask,
    addColumn, updateColumn, deleteColumn, reorderColumns,
    addChecklist, toggleChecklistItem, addChecklistItem, deleteChecklistItem,
    findTasksByTitle, findDuplicates, getColumnByName, bulkDeleteTasks, reorderTasks, reorderTasksInSection,
    moveCrossSection,
    lastSyncTime, syncStatus, loading, projectsLoading, loadNoteBody,
  ]);

  return (
    <NotesContext.Provider value={contextValue}>
      {children}
    </NotesContext.Provider>
  );
};

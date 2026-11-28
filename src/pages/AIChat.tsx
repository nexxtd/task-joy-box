import { useLanguage } from '@/context/LanguageContext';
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBoardContext } from '@/context/BoardContext';
import { useNotesContext } from '@/context/NotesContext';
import {
  Wand2, Send, Loader2, Plus, Trash2, Search, Copy,
  XCircle, AlertTriangle, ChevronRight,
  Calendar, Flag, Layers, Sparkles, ListChecks, X, PenSquare, MessageSquare, Paperclip, FileText,
  StickyNote, CheckSquare
} from 'lucide-react';
import { Task } from '@/types/board';
import { useAuth } from '@/context/AuthContext';
import { trackUsage, trackPageVisit } from '@/lib/usage';
import { PLAN_LIMITS, normalizePlanTier, getLimitButtonProps } from '@/lib/planLimits';
import {
  PLANNER_CHAT_DROP_EVENT,
  PLANNER_DRAG_HOVER_EVENT,
  PLANNER_DRAG_STATE_EVENT,
  endPlannerItemDrag,
  getActiveDraggedPlannerItem,
  type DraggedPlannerItem,
} from '@/lib/plannerDrag';
import '@/styles/pagePanels.css';

type EntryType = 'user' | 'result-success' | 'result-error' | 'result-info' | 'result-warning' | 'confirm' | 'ai-response';

interface FeedEntry {
  id: string;
  type: EntryType;
  title: string;
  body?: string;
  tasks?: Task[];
  timestamp: Date;
  confirmAction?: () => void;
  confirmLabel?: string;
  automated?: boolean;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  ts: string;
  automated?: boolean;
}

interface Chat {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

const REFERENCE_TOKEN = /\[Referenced (task|note): "([^"]*)"(?: \(id: ([^)]+)\))?\]\s*/g;

/** Splits a sent message into its referenced task/note cards and the plain text. */
function parseReferencedItems(text: string): { refs: Array<{ type: 'task' | 'note'; title: string; id?: string }>; body: string } {
  const refs: Array<{ type: 'task' | 'note'; title: string; id?: string }> = [];
  const body = text.replace(REFERENCE_TOKEN, (_m, type: string, title: string, id?: string) => {
    refs.push({ type: type as 'task' | 'note', title, ...(id ? { id } : {}) });
    return '';
  }).trim();
  return { refs, body };
}

const genId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

const getStorageKey = (userId?: number | string) => `ta_ai_chats${userId ? `_${userId}` : ''}`;
const getActiveKey = (userId?: number | string) => `ta_ai_active_chat${userId ? `_${userId}` : ''}`;

function loadChats(key: string): Chat[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as Chat[];
    }
  } catch { /* ignore corrupted storage */ }
  return [];
}

const AIChat: React.FC = () => {
  // Subscribe to language changes so dates/numbers and auto-translated JSX update straight away with no refresh.
  useLanguage();
  const navigate = useNavigate();
  const { user } = useAuth();
  const planTier = normalizePlanTier(user?.subscriptionTier);
  const isPremium = planTier === 'premium';
  const isPro = planTier === 'pro';
  const canAccessAi = isPremium || isPro;

  const maxChats = PLAN_LIMITS.aiChats[planTier];
  const maxDailyMsgs = PLAN_LIMITS.aiDailyMessages[planTier];

  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const dailyMsgKey = useMemo(() => `planora_ai_msg_count_${user?.id || 'anon'}_${todayStr}`, [user?.id, todayStr]);
  const [dailyMsgCount, setDailyMsgCount] = useState<number>(() => {
    try { return Number(localStorage.getItem(`planora_ai_msg_count_${user?.id || 'anon'}_${new Date().toISOString().slice(0, 10)}`)) || 0; } catch { return 0; }
  });
  const isMsgLimitReached = dailyMsgCount >= maxDailyMsgs;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [chatAttachments, setChatAttachments] = useState<File[]>([]);
  const [referencedItems, setReferencedItems] = useState<Array<{ type: 'task' | 'note'; id: string; title: string; column?: string }>>([]);
  const [isDragOver, setIsDragOver] = useState(false);

  const {
    board, addTask, updateTask, deleteTask, moveTask,
    findTasksByTitle, findDuplicates, getColumnByName, bulkDeleteTasks
  } = useBoardContext();
  const notesCtx = useNotesContext();

  const storageKey = getStorageKey(user?.id);

  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [ephemeral, setEphemeral] = useState<FeedEntry[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [expandedMessages, setExpandedMessages] = useState<Set<string>>(new Set());
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const feedEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const didLoad = useRef(false);

  // Load chats once. Reopen the last conversation (or the most recently
  // updated one) so nothing looks lost after switching pages.
  useEffect(() => { trackPageVisit('ai'); }, []);
  useEffect(() => {
    if (!canAccessAi || didLoad.current) return;
    didLoad.current = true;
    const loaded = loadChats(storageKey);
    setChats(loaded);
    const savedId = localStorage.getItem(getActiveKey(user?.id));
    const resumeId = loaded.some(c => c.id === savedId)
      ? savedId
      : loaded.length > 0
        ? [...loaded].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0].id
        : null;
    setActiveChatId(resumeId);
    setEphemeral([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAccessAi, storageKey, user?.id]);

  // Every chat mutation is saved to localStorage synchronously so nothing is
  // ever lost on remount, navigation, or refresh.
  const commitChats = useCallback((updater: (prev: Chat[]) => Chat[]) => {
    setChats(prev => {
      const next = updater(prev);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* storage full */ }
      return next;
    });
  }, [storageKey]);

  const activeChat = useMemo(
    () => chats.find(c => c.id === activeChatId) || null,
    [chats, activeChatId]
  );

  const feed = useMemo<FeedEntry[]>(() => {
    const base = (activeChat?.messages || []).map((m): FeedEntry => ({
      id: m.id,
      type: m.role === 'user' ? 'user' : 'ai-response',
      title: m.text,
      body: m.role === 'assistant' ? m.text : undefined,
      timestamp: new Date(m.ts),
      automated: m.automated,
    }));
    return [...base, ...ephemeral];
  }, [activeChat, ephemeral]);

  const sortedChats = useMemo(
    () => [...chats].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [chats]
  );

  useEffect(() => { feedEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [feed]);

  const appendMsg = useCallback((chatId: string, msg: ChatMessage) => {
    commitChats(prev => prev.map(c => c.id === chatId ? { ...c, messages: [...c.messages, msg], updatedAt: msg.ts } : c));
  }, [commitChats]);

  const pushEphemeral = useCallback((entry: Omit<FeedEntry, 'id' | 'timestamp'>) => {
    setEphemeral(prev => [...prev, { ...entry, id: genId(), timestamp: new Date() }]);
  }, []);

  const openChat = (id: string) => {
    setActiveChatId(id);
    setEphemeral([]);
    setExpandedMessages(new Set());
    try { localStorage.setItem(getActiveKey(user?.id), id); } catch { /* ignore */ }
  };

  const newChat = () => {
    trackUsage('ai', 'new-chat');
    setActiveChatId(null);
    setEphemeral([]);
    setExpandedMessages(new Set());
    try { localStorage.removeItem(getActiveKey(user?.id)); } catch { /* ignore */ }
    inputRef.current?.focus();
  };

  // "New AI Chat" shortcut: `?new=1` opens a fresh chat on arrival, and a live
  // event covers the case where the shortcut fires while already on this page
  // (same route → no remount, so the query effect alone would miss it).
  const newChatRef = useRef(newChat);
  newChatRef.current = newChat;
  useEffect(() => {
    let hasNew = false;
    try { hasNew = new URLSearchParams(window.location.search).get('new') === '1'; } catch {}
    if (hasNew) {
      newChatRef.current();
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('new');
        window.history.replaceState({}, '', url.pathname + (url.search ? `?${url.searchParams.toString()}` : ''));
      } catch {}
    }
    const onShortcut = () => newChatRef.current();
    window.addEventListener('shortcut:new-ai-chat', onShortcut);
    return () => window.removeEventListener('shortcut:new-ai-chat', onShortcut);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deleteChat = (id: string) => {
    commitChats(prev => prev.filter(c => c.id !== id));
    if (activeChatId === id) {
      setActiveChatId(null);
      setEphemeral([]);
      try { localStorage.removeItem(getActiveKey(user?.id)); } catch { /* ignore */ }
    }
    if (renamingChatId === id) setRenamingChatId(null);
  };

  const startRename = (chat: Chat) => {
    setRenameValue(chat.title || '');
    setRenamingChatId(chat.id);
  };

  const commitRename = (id: string) => {
    const value = renameValue.trim();
    setRenamingChatId(null);
    if (!value) return;
    commitChats(prev => prev.map(c => c.id === id ? { ...c, title: value } : c));
  };

  const stripMarkdown = (text: string = '') =>
    text.replace(/\*\*/g, '').replace(/\*/g, '').replace(/__/g, '').replace(/_/g, '');

  // Never let a raw JSON object reach the UI: if the reply text parses as (or
  // contains) a JSON action object, extract its human-readable message.
  const renderableReply = (text: string) => {
    const t = (text || '').trim();
    if (!t) return t;
    const jsonStart = t.indexOf('{');
    const jsonEnd = t.lastIndexOf('}') + 1;
    if (jsonStart !== -1 && jsonEnd > jsonStart) {
      try {
        const obj = JSON.parse(t.slice(jsonStart, jsonEnd));
        if (obj && typeof obj === 'object') {
          const msg = obj.message || obj.reply || obj.answer || obj.text;
          if (typeof msg === 'string' && msg.trim()) return stripMarkdown(msg);
          if (typeof obj.action !== 'undefined') return '';
        }
      } catch { /* not valid JSON — fall through */ }
    }
    return stripMarkdown(t);
  };

  const renderTaskCard = (task: Task) => {
    const col = board.columns.find(c => c.id === task.columnId);
    const priorityColors: Record<string, string> = {
      urgent: 'bg-priority-urgent/15 text-priority-urgent border-priority-urgent/20',
      high: 'bg-priority-high/15 text-priority-high border-priority-high/20',
      medium: 'bg-priority-medium/15 text-priority-medium border-priority-medium/20',
      low: 'bg-priority-low/15 text-priority-low border-priority-low/20',
    };
    return (
      <div key={task.id} className="flex items-center gap-2 px-3 py-2 bg-background border border-border rounded-lg text-xs">
        <span className="font-medium text-foreground truncate flex-1">{task.title}</span>
        {task.priority !== 'none' && (
          <span className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase ${priorityColors[task.priority] || 'bg-muted text-muted-foreground border-border'}`}>
            {task.priority}
          </span>
        )}
        {task.dueDate && (
          <span className="flex items-center gap-1 text-muted-foreground shrink-0">
            <Calendar className="w-3 h-3" />{task.dueDate}
          </span>
        )}
        {col && <span className="px-1.5 py-0.5 rounded text-[10px] bg-muted text-muted-foreground shrink-0">{col.title}</span>}
      </div>
    );
  };

  // Executes an AI action against the board and pushes any supplementary UI (confirm prompts, task cards).
  // The assistant's textual reply is persisted separately by the caller.
  const runAction = useCallback((action: string, actionData: any, chatId: string, automated = false): boolean => {
    const msg = (text: string, isAutomated = automated) => ({ id: genId(), role: 'assistant' as const, text, ts: new Date().toISOString(), automated: isAutomated });
    switch (action) {
      case 'create': {
        let columnId = board.columns[0]?.id;
        if (actionData.columnName) { const col = getColumnByName(actionData.columnName); if (col) columnId = col.id; }
        if (!columnId) {
          pushEphemeral({ type: 'result-error', title: 'No columns available', body: 'Create a column first.', automated: true });
          return true;
        }
        addTask(columnId, actionData.title, {
          description: actionData.description || '',
          priority: actionData.priority || 'none',
          dueDate: actionData.dueDate,
        });
        const colName = board.columns.find(c => c.id === columnId)?.title || 'first column';
        appendMsg(chatId, msg(`Task created: "${actionData.title}" → ${colName}${actionData.priority && actionData.priority !== 'none' ? ` · ${actionData.priority} priority` : ''}${actionData.dueDate ? ` · due ${actionData.dueDate}` : ''}`));
        return true;
      }
      case 'delete': {
        const matches = findTasksByTitle(actionData.taskTitle);
        if (matches.length === 0) {
          appendMsg(chatId, msg(`No task matching "${actionData.taskTitle}" was found.`));
        } else if (matches.length === 1) {
          const task = matches[0];
          pushEphemeral({
            type: 'confirm', title: `Delete "${task.title}"?`, body: 'This will permanently remove this task from your board.',
            tasks: [task], confirmLabel: 'Delete', automated: true,
            confirmAction: () => { deleteTask(task.id); appendMsg(chatId, msg(`"${task.title}" has been removed.`)); },
          });
        } else {
          pushEphemeral({ type: 'result-info', title: `Found ${matches.length} matching tasks`, body: `Multiple tasks match "${actionData.taskTitle}". Be more specific.`, tasks: matches, automated: true });
        }
        return true;
      }
      case 'move': {
        const matches = findTasksByTitle(actionData.taskTitle);
        const targetCol = getColumnByName(actionData.targetColumnName);
        if (matches.length === 0) {
          appendMsg(chatId, msg(`No task matching "${actionData.taskTitle}" found.`));
        } else if (!targetCol) {
          appendMsg(chatId, msg(`Which column should it move to? Available: ${board.columns.map(c => c.title).join(', ') || 'no columns yet'}.`));
        } else {
          const task = matches[0];
          moveTask(task.id, targetCol.id, 0);
          appendMsg(chatId, msg(`"${task.title}" moved to ${targetCol.title}.`));
        }
        return true;
      }
      case 'update': {
        const query = actionData.taskTitle || actionData.title || actionData.name || '';
        const directTask = actionData.taskId ? board.tasks.find(t => String(t.id) === String(actionData.taskId)) : undefined;
        const matches = directTask
          ? [directTask]
          : findTasksByTitle(query);
        const fuzzyTask = matches.length === 0 && query
          ? board.tasks.filter(t => t.title.toLowerCase().includes(String(query).toLowerCase()))
          : [];
        const finalMatches = matches.length > 0 ? matches : fuzzyTask;

        if (finalMatches.length === 0 && query) {
          const fallbackNote = notesCtx.findTasksByTitle(query)[0]
            || notesCtx.board.tasks.find(n => n.title.toLowerCase().includes(String(query).toLowerCase()));
          if (fallbackNote) {
            const noteUpdates: Partial<Task> = {};
            if (actionData.newTitle) noteUpdates.title = actionData.newTitle;
            if (actionData.description !== undefined || actionData.content !== undefined) {
              noteUpdates.description = actionData.content ?? actionData.description;
            }
            if (Array.isArray(actionData.subtasks)) {
              noteUpdates.subtasks = actionData.subtasks.map((s: any, idx: number) => ({
                id: s.id || `${genId()}-${idx}`,
                title: String(s.title ?? s.text ?? ''),
                completed: Boolean(s.completed),
              }));
            }
            if (Array.isArray(actionData.checklists)) {
              noteUpdates.checklists = actionData.checklists.map((cl: any, idx: number) => ({
                id: cl.id || `${genId()}-${idx}`,
                title: String(cl.title || 'Checklist'),
                items: Array.isArray(cl.items)
                  ? cl.items.map((it: any, i2: number) => ({
                      id: it.id || `${genId()}-${idx}-${i2}`,
                      text: String(it.text ?? it.title ?? ''),
                      completed: Boolean(it.completed),
                    }))
                  : [],
              }));
            }
            if (Array.isArray(actionData.labels)) noteUpdates.labels = actionData.labels;
            notesCtx.updateTask(fallbackNote.id, noteUpdates);
            appendMsg(chatId, msg(`Updated note "${fallbackNote.title}".`));
            return true;
          }
        }

        if (finalMatches.length === 0) {
          appendMsg(chatId, msg(`No task matching "${query}" found.`));
        } else {
          const task = finalMatches[0];
          const updates: Partial<Task> = {};
          if (actionData.newTitle) updates.title = actionData.newTitle;
          if (actionData.priority) updates.priority = actionData.priority;
          if (actionData.description !== undefined) updates.description = actionData.description;
          if (actionData.dueDate !== undefined) updates.dueDate = actionData.dueDate;
          if (actionData.dueTime !== undefined) updates.dueTime = actionData.dueTime;
          if (actionData.duration !== undefined) updates.duration = actionData.duration;
          if (actionData.status) updates.status = actionData.status;
          if (Array.isArray(actionData.subtasks)) {
            updates.subtasks = actionData.subtasks.map((s: any, idx: number) => ({
              id: s.id || `${genId()}-${idx}`,
              title: String(s.title ?? s.text ?? ''),
              completed: Boolean(s.completed),
            }));
          }
          if (Array.isArray(actionData.checklists)) {
            updates.checklists = actionData.checklists.map((cl: any, idx: number) => ({
              id: cl.id || `${genId()}-${idx}`,
              title: String(cl.title || 'Checklist'),
              items: Array.isArray(cl.items)
                ? cl.items.map((it: any, i2: number) => ({
                    id: it.id || `${genId()}-${idx}-${i2}`,
                    text: String(it.text ?? it.title ?? ''),
                    completed: Boolean(it.completed),
                  }))
                : [],
            }));
          }
          if (Array.isArray(actionData.labels)) updates.labels = actionData.labels;
          updateTask(task.id, updates);
          const changedFields = Object.keys(updates).join(', ');
          appendMsg(chatId, msg(`Updated task "${task.title}" (${changedFields || 'changes applied'}).`));
        }
        return true;
      }
      case 'update_note': {
        const query = actionData.noteTitle || actionData.title || actionData.name || '';
        const directId = actionData.noteId || actionData.id;
        const directNote = directId ? notesCtx.board.tasks.find(n => String(n.id) === String(directId)) : undefined;
        const noteMatches = directNote
          ? [directNote]
          : notesCtx.findTasksByTitle(query);
        const fuzzyNote = noteMatches.length === 0 && query
          ? notesCtx.board.tasks.filter(n => n.title.toLowerCase().includes(String(query).toLowerCase()))
          : [];
        const finalNoteMatches = noteMatches.length > 0 ? noteMatches : fuzzyNote;
        if (finalNoteMatches.length === 0) {
          appendMsg(chatId, msg(`No note matching "${query}" found.`));
        } else {
          const note = finalNoteMatches[0];
          const updates: Partial<Task> = {};
          if (actionData.newTitle) updates.title = actionData.newTitle;
          if (actionData.content !== undefined || actionData.description !== undefined) {
            updates.description = actionData.content ?? actionData.description;
          }
          if (actionData.color) updates.color = actionData.color;
          if (Array.isArray(actionData.subtasks)) {
            updates.subtasks = actionData.subtasks.map((s: any, idx: number) => ({
              id: s.id || `${genId()}-${idx}`,
              title: String(s.title ?? s.text ?? ''),
              completed: Boolean(s.completed),
            }));
          }
          if (Array.isArray(actionData.checklists)) {
            updates.checklists = actionData.checklists.map((cl: any, idx: number) => ({
              id: cl.id || `${genId()}-${idx}`,
              title: String(cl.title || 'Checklist'),
              items: Array.isArray(cl.items)
                ? cl.items.map((it: any, i2: number) => ({
                    id: it.id || `${genId()}-${idx}-${i2}`,
                    text: String(it.text ?? it.title ?? ''),
                    completed: Boolean(it.completed),
                  }))
                : [],
            }));
          }
          if (Array.isArray(actionData.labels)) updates.labels = actionData.labels;
          notesCtx.updateTask(note.id, updates);
          const changedFields = Object.keys(updates).join(', ');
          appendMsg(chatId, msg(`Updated note "${note.title}" (${changedFields || 'changes applied'}).`));
        }
        return true;
      }
      case 'show_overdue': {
        const today = new Date().toISOString().split('T')[0];
        const overdue = board.tasks.filter(t => t.dueDate && t.dueDate < today);
        if (overdue.length === 0) {
          appendMsg(chatId, msg('All your tasks are on track — no overdue items!'));
        } else {
          pushEphemeral({ type: 'result-warning', title: `${overdue.length} overdue task${overdue.length > 1 ? 's' : ''}`, body: 'These tasks are past their due date:', tasks: overdue, automated: true });
          appendMsg(chatId, msg(`Found ${overdue.length} overdue task${overdue.length > 1 ? 's' : ''}.`));
        }
        return true;
      }
      case 'clear_completed': {
        const doneCols = board.columns.filter(c => /done|completed|finish/i.test(c.title));
        const doneTasks = board.tasks.filter(t => doneCols.some(c => c.id === t.columnId));
        if (doneTasks.length === 0) {
          appendMsg(chatId, msg('No completed tasks found in Done/Completed columns.'));
        } else {
          pushEphemeral({
            type: 'confirm', title: `Delete ${doneTasks.length} completed task${doneTasks.length > 1 ? 's' : ''}?`, body: 'This will permanently remove all tasks from Done/Completed columns.',
            tasks: doneTasks, confirmLabel: `Delete ${doneTasks.length} task${doneTasks.length > 1 ? 's' : ''}`, automated: true,
            confirmAction: () => { bulkDeleteTasks(doneTasks.map(t => t.id)); appendMsg(chatId, msg(`Removed ${doneTasks.length} completed task${doneTasks.length > 1 ? 's' : ''}.`)); },
          });
        }
        return true;
      }
      case 'find_duplicates': {
        const dupes = findDuplicates();
        if (dupes.size === 0) {
          appendMsg(chatId, msg('All your tasks have unique titles — no duplicates found.'));
        } else {
          const allDupeTasks: Task[] = [];
          const lines: string[] = [];
          dupes.forEach((tasks, key) => { lines.push(`"${tasks[0].title}" appears ${tasks.length} times`); tasks.slice(1).forEach(t => allDupeTasks.push(t)); });
          pushEphemeral({
            type: 'confirm', title: `Found ${dupes.size} duplicate group${dupes.size > 1 ? 's' : ''}`, body: lines.join('\n') + `\n\nKeep the oldest copy and remove ${allDupeTasks.length} duplicate${allDupeTasks.length > 1 ? 's' : ''}?`,
            tasks: allDupeTasks, confirmLabel: `Remove ${allDupeTasks.length} duplicate${allDupeTasks.length > 1 ? 's' : ''}`, automated: true,
            confirmAction: () => { bulkDeleteTasks(allDupeTasks.map(t => t.id)); appendMsg(chatId, msg(`Removed ${allDupeTasks.length} duplicate task${allDupeTasks.length > 1 ? 's' : ''}.`)); },
          });
        }
        return true;
      }
      case 'summarize': {
        const summary = board.columns.map(col => { const colTasks = board.tasks.filter(t => t.columnId === col.id); return `${col.title}: ${colTasks.length} task${colTasks.length !== 1 ? 's' : ''}`; }).join('\n');
        appendMsg(chatId, msg(summary || 'No columns yet.'));
        return true;
      }
      default:
        return false;
    }
  }, [board, notesCtx, addTask, updateTask, deleteTask, moveTask, findTasksByTitle, findDuplicates, getColumnByName, bulkDeleteTasks, pushEphemeral, appendMsg]);

  const processCommand = useCallback(async (text: string) => {
    if (!text.trim() || loading) return;

    const wasNewChat = !activeChatId;
    let chatId = activeChatId;
    if (!chatId) {
      chatId = genId();
      const now = new Date().toISOString();
      commitChats(prev => [{ id: chatId!, title: 'New chat', createdAt: now, updatedAt: now, messages: [] }, ...prev]);
      setActiveChatId(chatId);
    }

    const userMsg: ChatMessage = { id: genId(), role: 'user', text: text.trim(), ts: new Date().toISOString() };
    appendMsg(chatId, userMsg);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          message: text.trim(),
          context: {
            tasks: board.tasks.map(t => ({
              id: t.id,
              title: t.title,
              description: (t.description || '').slice(0, 1200),
              priority: t.priority,
              dueDate: t.dueDate,
              dueTime: t.dueTime,
              columnId: t.columnId,
              completed: Boolean(t.completed),
              labels: t.labels,
              subtasks: (t.subtasks || []).slice(0, 20),
              checklists: (t.checklists || []).slice(0, 10),
            })),
            notes: notesCtx.board.tasks.map(n => ({
              id: n.id,
              title: n.title,
              description: (n.description || '').slice(0, 1200),
              color: n.color,
              pinned: Boolean((n as Task & { pinned?: boolean }).pinned),
              columnId: n.columnId,
              labels: n.labels,
              subtasks: (n.subtasks || []).slice(0, 20),
              checklists: (n.checklists || []).slice(0, 10),
            })),
            columns: board.columns.map(c => ({ id: c.id, title: c.title })),
          },
        }),
      });

      let data: any = null;
      try { data = await res.json(); } catch { /* non-JSON error body */ }

      if (!res.ok || !data) {
        const errBody = data?.details || data?.error || 'Failed to get a response from the AI service.';
        const errHint = data?.hint ? `\n\nTip: ${data.hint}` : '';
        pushEphemeral({ type: 'result-error', title: 'AI service error', body: errBody + errHint, automated: true });
        return;
      }

      const action = (data.action || 'chat') as string;
      if (action !== 'chat') {
        const handled = runAction(action, data.data || {}, chatId, Boolean(data.automated));
        if (!handled) {
          appendMsg(chatId, { id: genId(), role: 'assistant', text: renderableReply(data.reply) || 'I couldn\'t process that.', ts: new Date().toISOString(), automated: Boolean(data.automated) });
        }
      } else {
        appendMsg(chatId, { id: genId(), role: 'assistant', text: renderableReply(data.reply) || 'I couldn\'t process that.', ts: new Date().toISOString(), automated: Boolean(data.automated) });
      }

      if (wasNewChat) {
        commitChats(prev => prev.map(c => c.id === chatId ? { ...c, title: text.trim().slice(0, 40) || 'New chat' } : c));
      }
    } catch {
      pushEphemeral({ type: 'result-error', title: 'Connection failed', body: 'Could not reach the AI service. Make sure the server is running.' });
    } finally {
      setLoading(false);
    }
  }, [activeChatId, appendMsg, board, notesCtx, commitChats, loading, pushEphemeral, runAction]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (
      e.dataTransfer.types.includes('application/x-planner-item')
      || Boolean(getActiveDraggedPlannerItem())
      || e.dataTransfer.types.includes('text/plain')
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDragOver) setIsDragOver(true);
    }
  }, [isDragOver]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    const related = e.relatedTarget as Node | null;
    if (!related || !e.currentTarget.contains(related)) {
      setIsDragOver(false);
    }
  }, []);

  const attachPlannerItem = useCallback((parsed: Partial<DraggedPlannerItem> & { title?: string }) => {
    if (!parsed || (parsed.type !== 'task' && parsed.type !== 'note') || !parsed.title) return;
    const refItem = {
      type: parsed.type as 'task' | 'note',
      id: String(parsed.id || ''),
      title: String(parsed.title),
      column: parsed.column ? String(parsed.column) : undefined,
    };
    setReferencedItems(prev =>
      prev.some(it => it.type === refItem.type && it.id === refItem.id)
        ? prev
        : [...prev, refItem],
    );
    inputRef.current?.focus();
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const activeFallback = getActiveDraggedPlannerItem();
    endPlannerItemDrag();
    const raw = e.dataTransfer.getData('application/x-planner-item') || e.dataTransfer.getData('text/plain');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.type === 'task' || parsed.type === 'note') && parsed.title) {
          attachPlannerItem(parsed);
          return;
        }
      } catch { /* fallback below */ }
    }
    if (activeFallback) {
      attachPlannerItem(activeFallback);
    }
  }, [attachPlannerItem]);

  const openReferencedItem = useCallback((type: 'task' | 'note', id: string) => {
    navigate(`/${type === 'note' ? 'notes' : 'tasks'}?open=${encodeURIComponent(id)}`);
  }, [navigate]);

  const aiMainPanelRef = useRef<HTMLDivElement>(null);
  // Outline the panel as a drop target while any task/note drag is running.
  const [plannerDragActive, setPlannerDragActive] = useState(() => Boolean(getActiveDraggedPlannerItem()));
  useEffect(() => {
    const onState = (ev: Event) => {
      const active = Boolean((ev as CustomEvent).detail?.item);
      setPlannerDragActive(active);
      if (!active) setIsDragOver(false);
    };
    window.addEventListener(PLANNER_DRAG_STATE_EVENT, onState);
    return () => window.removeEventListener(PLANNER_DRAG_STATE_EVENT, onState);
  }, []);
  useEffect(() => {
    const el = aiMainPanelRef.current;
    if (!el) return;
    const onPointerHover = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as { target: HTMLElement | null; item: DraggedPlannerItem | null } | undefined;
      setIsDragOver(Boolean(detail?.item && detail?.target && detail.target === aiMainPanelRef.current));
    };
    const onPointerDrop = (ev: Event) => {
      setIsDragOver(false);
      const item = (ev as CustomEvent).detail as DraggedPlannerItem | undefined;
      if (item) attachPlannerItem(item);
    };
    window.addEventListener(PLANNER_DRAG_HOVER_EVENT, onPointerHover);
    el.addEventListener(PLANNER_CHAT_DROP_EVENT, onPointerDrop);
    return () => {
      window.removeEventListener(PLANNER_DRAG_HOVER_EVENT, onPointerHover);
      el.removeEventListener(PLANNER_CHAT_DROP_EVENT, onPointerDrop);
    };
    // canAccessAi: the panel only mounts once the plan resolves, so re-bind then.
  }, [attachPlannerItem, canAccessAi]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && referencedItems.length === 0) || loading) return;
    if (isMsgLimitReached) {
      if (!isPro) navigate('/pricing');
      return;
    }
    trackUsage('ai', 'send-message');
    const refNote = referencedItems.length > 0
      ? referencedItems.map(r => `[Referenced ${r.type}: "${r.title}"${r.id ? ` (id: ${r.id})` : ''}]`).join(' ') + '\n'
      : '';
    const attachmentNote = chatAttachments.length > 0
      ? `\n[Attached ${chatAttachments.length} file(s): ${chatAttachments.map(f => f.name).join(', ')}]`
      : '';
    const bodyText = input.trim() || 'Please inspect and help with the referenced item.';
    processCommand(refNote + bodyText + attachmentNote);
    setInput('');
    setReferencedItems([]);
    setChatAttachments([]);
    const nextCount = dailyMsgCount + 1;
    setDailyMsgCount(nextCount);
    try { localStorage.setItem(dailyMsgKey, String(nextCount)); } catch {}
  };

  const handleQuickAction = (prompt: string) => {
    if (isMsgLimitReached) {
      if (!isPro) navigate('/pricing');
      return;
    }
    processCommand(prompt);
    inputRef.current?.focus();
    const nextCount = dailyMsgCount + 1;
    setDailyMsgCount(nextCount);
    try { localStorage.setItem(dailyMsgKey, String(nextCount)); } catch {}
  };

  const quickActions = [
    { icon: Copy, label: 'Find duplicates', prompt: 'Find and remove duplicate tasks', color: 'text-label-orange' },
    { icon: Search, label: 'Overdue tasks', prompt: 'Show overdue tasks', color: 'text-destructive' },
    { icon: ListChecks, label: 'Task summary', prompt: 'Show my tasks summary', color: 'text-label-blue' },
    { icon: Plus, label: 'Create task', prompt: 'I want to create a new task. Ask me for the details.', color: 'text-label-green' },
  ];

  const toggleExpand = (id: string) => {
    setExpandedMessages(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  if (!canAccessAi) {
    return (
      <div className="ai-upgrade-state min-h-0 min-w-0 flex-1 flex flex-col items-center justify-center p-6 text-center animate-fade-in bg-background/50">
        <div className="w-24 h-24 rounded-[2rem] bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center mb-8 border border-primary/10 shadow-xl">
          <Wand2 className="w-10 h-10 text-primary" />
        </div>
        <h2 className="text-3xl font-black text-foreground mb-4">Meet Planora</h2>
        <p className="text-muted-foreground max-w-md mb-10 text-lg leading-relaxed">
          AI Assistant is available on Premium and Pro plans. Unlock the power of natural language to manage tasks, create notes, and get instant answers.
        </p>
        <div className="flex flex-col gap-4 w-full max-w-sm">
          <button onClick={() => navigate('/pricing')} className="flex items-center justify-center gap-3 px-8 py-4 bg-primary text-primary-foreground rounded-2xl font-black text-base hover:bg-primary/90 transition-all duration-300 hover:scale-[1.02] shadow-2xl shadow-primary/20">
            <Sparkles className="w-5 h-5 fill-current" />Upgrade to Premium
          </button>
          <button onClick={() => navigate('/pricing')} className="px-8 py-3 text-sm font-bold text-muted-foreground hover:text-foreground transition-colors">
            Learn more about AI features
          </button>
        </div>
      </div>
    );
  }

  const isChatLimitReached = sortedChats.length >= maxChats;
  const newChatProps = getLimitButtonProps({
    isLimitReached: isChatLimitReached,
    tier: planTier,
    defaultLabel: 'New chat',
    navigate,
    onAction: newChat,
  });

  return (
    <div className="ai-chat-page flex h-full overflow-hidden">
      {/* ── Sidebar: chat list ── */}
      <aside className="ai-chat-sidebar w-60 shrink-0 border-r border-border bg-card flex flex-col">
        <header className="h-16 px-3 border-b border-border flex items-center flex-shrink-0">
          <button
            onClick={newChatProps.onClick}
            disabled={newChatProps.disabled}
            title={newChatProps.title}
            className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border text-sm font-semibold transition-colors ${
              isChatLimitReached
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-500 hover:bg-amber-500/25'
                : 'border-border text-foreground hover:bg-muted'
            }`}
          >
            <PenSquare className="w-4 h-4" />
            <span>{newChatProps.label}</span>
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 space-y-1">
          <p className="px-2 pt-1 pb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Chats</p>
          {sortedChats.length === 0 && (
            <p className="text-xs text-muted-foreground px-2 py-2 leading-relaxed">
              No chats yet — send a message to start one.
            </p>
          )}
          {sortedChats.map(chat => (
            <div
              key={chat.id}
              onClick={() => openChat(chat.id)}
              className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors ${activeChatId === chat.id ? 'bg-primary/10' : 'hover:bg-muted/70'}`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              {renamingChatId === chat.id ? (
                <input
                  autoFocus
                  value={renameValue}
                  onChange={e => setRenameValue(e.target.value)}
                  onClick={e => e.stopPropagation()}
                  onFocus={e => e.currentTarget.select()}
                  onKeyDown={e => {
                    e.stopPropagation();
                    if (e.key === 'Enter') commitRename(chat.id);
                    else if (e.key === 'Escape') { setRenamingChatId(null); setRenameValue(''); }
                  }}
                  onBlur={() => { if (renamingChatId === chat.id) commitRename(chat.id); }}
                  placeholder="Chat name"
                  className="flex-1 min-w-0 bg-muted/60 border border-primary/40 rounded-md px-1.5 py-0.5 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              ) : (
                <button
                  onClick={e => { e.stopPropagation(); startRename(chat); }}
                  className="flex-1 min-w-0 truncate text-left text-[13px] text-foreground/90 hover:underline decoration-dotted underline-offset-2"
                  title="Click to rename chat"
                >
                  {chat.title || 'New chat'}
                </button>
              )}
              <button
                onClick={(e) => { e.stopPropagation(); deleteChat(chat.id); }}
                className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-all"
                title="Delete chat"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* ── Main panel ── */}
      <div
        ref={aiMainPanelRef}
        data-planner-chat-dropzone="ai"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`ai-chat-main flex-1 flex flex-col bg-background/40 relative transition-[box-shadow,background-color] duration-150 ${isDragOver ? 'ring-2 ring-inset ring-primary/60 bg-primary/5' : plannerDragActive ? 'ring-1 ring-inset ring-primary/30' : ''}`}
      >
        {/* Header */}
        <header className="px-4 sm:px-6 py-2 min-h-16 border-b border-border bg-card shrink-0 flex items-center">
          <div className="flex items-center justify-between gap-2 sm:gap-4 w-full min-w-0">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center border border-primary/10 shrink-0">
                <Wand2 className="w-4 h-4 text-primary" />
              </div>
              <div className="flex items-baseline gap-2 min-w-0">
                <h1 className="text-base font-bold text-foreground truncate">Planora</h1>
                <p className="ai-chat-subtitle hidden sm:block text-[11px] text-muted-foreground whitespace-nowrap">Your AI productivity partner</p>
              </div>
            </div>
            <div className="ai-chat-status hidden sm:flex items-center gap-2 flex-shrink-0">
              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-muted rounded-lg text-xs text-muted-foreground">
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold text-foreground">{board.tasks.length}</span>
                <span>tasks</span>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-muted rounded-lg text-xs text-muted-foreground">
                <Flag className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold text-foreground">{board.columns.length}</span>
                <span>columns</span>
              </div>
              <div className="flex items-center gap-1.5 pl-1">
                <div className="w-2 h-2 rounded-full bg-label-green animate-pulse-soft shrink-0" />
                <span className="text-xs text-muted-foreground">Ready</span>
              </div>
            </div>
          </div>
        </header>

        {/* Conversation */}
        <div className="ai-chat-conversation min-h-0 min-w-0 flex-1 overflow-y-auto">
          {feed.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center px-6 py-12 animate-fade-in">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-primary/10 to-primary/5 flex items-center justify-center border border-primary/10 mb-4">
                <Wand2 className="w-6 h-6 text-primary" />
              </div>
              <h2 className="text-base font-semibold text-foreground mb-1">Planora</h2>
              <p className="text-sm text-muted-foreground max-w-sm mb-2 leading-relaxed">
                Create, delete, move, and manage tasks using natural language. Try a quick action or type your own command.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border/50">
              {feed.map((entry) => {
                const timeStr = entry.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const isExpanded = expandedMessages.has(entry.id);
                const isLong = entry.title.length > 80;

                if (entry.type === 'user') {
                  const { refs: entryRefs, body: entryBody } = parseReferencedItems(entry.title);
                  return (
                    <div key={entry.id} className="px-6 py-3 flex items-start gap-2 hover:bg-muted/20 transition-colors group">
                      <button
                        onClick={() => isLong && toggleExpand(entry.id)}
                        className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center shrink-0 transition-all ${isLong ? 'hover:bg-primary/10 cursor-pointer' : 'cursor-default opacity-50'}`}
                      >
                        <ChevronRight className={`w-3.5 h-3.5 text-primary transition-transform duration-200 ${isExpanded ? 'rotate-90' : ''}`} />
                      </button>
                      <div className="flex-1 min-w-0">
                        {entryRefs.length > 0 && (
                          <div className="mb-1 flex flex-wrap gap-1.5">
                            {entryRefs.map((ref, idx) => (
                              <span key={`${ref.type}:${ref.id ?? ref.title}:${idx}`} className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-card px-2 py-1 text-xs">
                                {ref.type === 'note' ? <StickyNote className="w-3.5 h-3.5 shrink-0 text-amber-500" /> : <CheckSquare className="w-3.5 h-3.5 shrink-0 text-primary" />}
                                <span className="min-w-0 max-w-[200px] truncate font-medium text-foreground">{ref.title}</span>
                                {ref.id ? (
                                  <button
                                    type="button"
                                    onClick={() => openReferencedItem(ref.type, ref.id!)}
                                    className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/10"
                                    title={`Open ${ref.type}`}
                                  >
                                    Open
                                  </button>
                                ) : null}
                              </span>
                            ))}
                          </div>
                        )}
                        {entryBody ? (
                          <p className={`break-words text-sm text-foreground leading-relaxed ${!isExpanded && isLong ? 'line-clamp-1' : ''}`}>
                            {entryBody}
                          </p>
                        ) : null}
                      </div>
                      <span className="text-[11px] text-muted-foreground shrink-0 mt-0.5">{timeStr}</span>
                    </div>
                  );
                }

                const isWarning = entry.type === 'result-warning';
                const isError = entry.type === 'result-error';
                const isConfirm = entry.type === 'confirm';
                const isInfo = entry.type === 'result-info';

                return (
                  <div key={entry.id} className={`px-6 py-4 animate-slide-up ${isError ? 'bg-destructive/3' : isWarning || isConfirm ? 'bg-label-orange/5' : ''}`}>
                    {entry.automated && (
                      <div className="flex items-center gap-2 mb-2">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-destructive/10 border border-destructive/30 text-destructive text-[10px] font-bold uppercase tracking-wide">
                          <AlertTriangle className="w-3 h-3" />Automated Message
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-md bg-gradient-to-br from-primary/20 to-primary/5 flex items-center justify-center border border-primary/10 shrink-0">
                          {isError ? <XCircle className="w-3 h-3 text-destructive" /> :
                           isWarning || isConfirm ? <AlertTriangle className="w-3 h-3 text-label-orange" /> :
                           isInfo ? <Layers className="w-3 h-3 text-label-blue" /> :
                           <Wand2 className="w-3 h-3 text-primary" />}
                        </div>
                        <span className="text-xs font-semibold text-foreground">
                          {isError ? 'Error' : isConfirm ? 'Confirmation needed' : isWarning ? 'Warning' : isInfo ? entry.title : 'Planora'}
                        </span>
                      </div>
                      <span className="text-[11px] text-muted-foreground">{timeStr}</span>
                    </div>

                    {(entry.body || (isInfo && entry.title)) && (
                      <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap ml-7 mb-2">
                        {stripMarkdown(entry.body || (isInfo ? '' : entry.title))}
                      </p>
                    )}

                    {entry.tasks && entry.tasks.length > 0 && (
                      <div className="ml-7 mt-2 space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {entry.tasks.slice(0, 8).map(renderTaskCard)}
                        {entry.tasks.length > 8 && (
                          <p className="text-xs text-muted-foreground px-1">+{entry.tasks.length - 8} more</p>
                        )}
                      </div>
                    )}

                    {entry.type === 'confirm' && entry.confirmAction && (
                      <div className="ml-7 flex items-center gap-2 mt-3 pt-3 border-t border-border/60">
                        <button
                          onClick={() => { entry.confirmAction!(); setEphemeral(prev => prev.filter(e => e.id !== entry.id)); }}
                          className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-destructive text-destructive-foreground rounded-lg hover:bg-destructive/90 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {entry.confirmLabel || 'Confirm'}
                        </button>
                        <button
                          onClick={() => { setEphemeral(prev => prev.filter(e => e.id !== entry.id)); }}
                          className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-muted-foreground bg-muted hover:bg-muted/80 rounded-lg transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {loading && (
                <div className="px-6 py-4">
                  <div className="flex items-center gap-2 ml-7">
                    <div className="flex gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="w-1.5 h-1.5 rounded-full bg-primary/60 animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                    <span className="text-xs text-muted-foreground">Planora is thinking...</span>
                  </div>
                </div>
              )}
            </div>
          )}
          <div ref={feedEndRef} />
        </div>

        {/* Bottom bar */}
        <div className="min-w-0 shrink-0 border-t border-border bg-card">
          <div className="ai-chat-padding px-6 pt-3 pb-2 flex items-center gap-2 overflow-x-auto scrollbar-none">
            {quickActions.map((action, i) => (
              <button
                key={i}
                onClick={() => handleQuickAction(action.prompt)}
                disabled={loading}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-muted hover:bg-muted/70 rounded-lg transition-colors whitespace-nowrap disabled:opacity-40 shrink-0"
              >
                <action.icon className={`w-3.5 h-3.5 ${action.color} shrink-0`} />
                <span className="text-foreground/80 font-medium">{action.label}</span>
              </button>
            ))}
          </div>

          <div className="ai-chat-padding px-6 pb-3">
            {(referencedItems.length > 0 || chatAttachments.length > 0) && (
              <div className="flex flex-wrap gap-2 mb-2 p-2 bg-muted/30 border border-border/60 rounded-xl">
                {referencedItems.map(item => (
                  <span key={`${item.type}:${item.id}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-accent text-foreground border border-border text-xs font-medium">
                    {item.type === 'note' ? <StickyNote className="w-3.5 h-3.5 text-amber-500" /> : <CheckSquare className="w-3.5 h-3.5 text-primary" />}
                    <span className="max-w-[160px] truncate">{item.title}</span>
                    {item.id ? (
                      <button
                        type="button"
                        onClick={() => openReferencedItem(item.type, item.id)}
                        className="px-1 text-[10px] font-semibold text-primary hover:underline"
                        title={`Open ${item.type}`}
                      >
                        Open
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setReferencedItems(prev => prev.filter(r => !(r.type === item.type && r.id === item.id)))}
                      className="p-0.5 hover:text-destructive"
                      title="Remove reference"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {chatAttachments.map((f, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-xs font-medium">
                    <FileText className="w-3.5 h-3.5" />
                    <span className="max-w-[140px] truncate">{f.name}</span>
                    <button
                      type="button"
                      onClick={() => setChatAttachments(prev => prev.filter((_, i) => i !== idx))}
                      className="p-0.5 hover:text-destructive"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <form onSubmit={handleSubmit} className="min-w-0 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!isPro) {
                    navigate('/pricing');
                    return;
                  }
                  fileInputRef.current?.click();
                }}
                className="p-2.5 rounded-xl border border-border bg-muted text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-all shrink-0"
                title={isPro ? "Attach files & images" : "Attach files & images (Pro feature — click to upgrade)"}
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={e => {
                  if (!e.target.files) return;
                  setChatAttachments(prev => [...prev, ...Array.from(e.target.files!)]);
                }}
              />
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='Try: Create a task called... or Find duplicates'
                disabled={loading}
                className="min-w-0 flex-1 bg-muted border border-border rounded-xl px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/30 disabled:opacity-50 transition-all"
              />
              {isMsgLimitReached ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!isPro) navigate('/pricing');
                  }}
                  disabled={isPro}
                  title={isPro ? `Daily message limit reached (${maxDailyMsgs} msgs/day)` : `Daily message limit reached (${maxDailyMsgs} msgs/day). Click to upgrade.`}
                  className={`px-4 py-2.5 text-xs font-bold rounded-xl transition-all shrink-0 ${
                    isPro
                      ? 'bg-muted text-muted-foreground border border-border opacity-70 cursor-not-allowed'
                      : 'bg-amber-600 hover:bg-amber-700 text-white cursor-pointer shadow-xs'
                  }`}
                >
                  Limit reached
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={(!input.trim() && referencedItems.length === 0) || loading}
                  className="px-4 py-2.5 bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 shrink-0"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              )}
            </form>
          </div>

          <div className="ai-chat-padding px-6 pb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {[
              { label: 'Create', color: 'bg-label-green' },
              { label: 'Delete', color: 'bg-destructive' },
              { label: 'Move', color: 'bg-label-blue' },
              { label: 'Update', color: 'bg-label-orange' },
              { label: 'Analyse', color: 'bg-label-purple' },
            ].map(({ label, color }) => (
              <span key={label} className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className={`w-1.5 h-1.5 rounded-full ${color} shrink-0`} />{label}
              </span>
            ))}
            <span className="ml-auto text-[11px] text-muted-foreground">
              Messages today: {dailyMsgCount} / {Number.isFinite(maxDailyMsgs) ? maxDailyMsgs : 'unlimited'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AIChat;

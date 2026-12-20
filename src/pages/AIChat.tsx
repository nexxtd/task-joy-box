import { useLanguage } from '@/context/LanguageContext';
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBoardContext } from '@/context/BoardContext';
import { dailyAiCount, recordAiMessage } from '@/lib/aiUsage';
import { useNotesContext } from '@/context/NotesContext';
import {
  Wand2, Send, Loader2, Plus, Trash2, Search, Copy,
  XCircle, AlertTriangle,
  Calendar, Layers, Sparkles, ListChecks, X, PenSquare, MessageSquare, Paperclip, FileText,
  StickyNote, CheckSquare, FolderKanban, ExternalLink, RotateCcw, ArrowDown
} from 'lucide-react';
import { Task, Subtask, Checklist } from '@/types/board';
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
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { useCompactPane } from '@/hooks/useCompactPane';
import { useIsMobile } from '@/hooks/use-mobile';
import PlannerItemPicker, { type PickableItem } from '@/components/shared/PlannerItemPicker';
import AutoGrowTextarea from '@/components/shared/AutoGrowTextarea';
import { readChatAttachments, dragHasFiles, type ChatAttachmentPayload } from '@/lib/chatFiles';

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
  links?: ItemLink[];
  /** Follow-up prompts offered as one-click chips under the latest reply. */
  suggestions?: string[];
  /** The prompt to resend when the user clicks Retry on an error. */
  retryText?: string;
}

/** A clickable reference to something the assistant created, changed or cited. */
interface ItemLink {
  type: 'task' | 'note' | 'project' | 'page';
  id?: string;
  title: string;
  path: string;
  /** What happened to it ("Created", "Updated"...). Shown before the title. */
  verb?: string;
}

interface ActionResult {
  text: string;
  links: ItemLink[];
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  ts: string;
  automated?: boolean;
  links?: ItemLink[];
  suggestions?: string[];
}

const taskLink = (id: string, title: string, verb?: string): ItemLink => ({ type: 'task', id: String(id), title: title || 'Untitled task', path: `/tasks?open=${encodeURIComponent(String(id))}`, ...(verb ? { verb } : {}) });
const noteLink = (id: string, title: string, verb?: string): ItemLink => ({ type: 'note', id: String(id), title: title || 'Untitled note', path: `/notes?open=${encodeURIComponent(String(id))}`, ...(verb ? { verb } : {}) });
const PAGE_LINKS: Record<string, { title: string; path: string }> = {
  dashboard: { title: 'Dashboard', path: '/' },
  tasks: { title: 'Tasks', path: '/tasks' },
  notes: { title: 'Notes', path: '/notes' },
  projects: { title: 'Projects', path: '/projects' },
  calendar: { title: 'Calendar', path: '/calendar' },
  insights: { title: 'Insights', path: '/insights' },
  templates: { title: 'Templates', path: '/templates' },
  documents: { title: 'Documents', path: '/documents' },
  collaboration: { title: 'Collaboration', path: '/collaboration' },
  organizations: { title: 'Organizations', path: '/organizations' },
  support: { title: 'Support', path: '/support' },
  pricing: { title: 'Pricing', path: '/pricing' },
  settings: { title: 'Settings', path: '/settings' },
};
const pageLink = (page: string, verb?: string): ItemLink => {
  const p = PAGE_LINKS[String(page).toLowerCase().replace(/^\//, '')] || PAGE_LINKS.dashboard;
  return { type: 'page', title: p.title, path: p.path, ...(verb ? { verb } : {}) };
};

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

const stripMarkdown = (text: string = '') =>
  text.replace(/\*\*/g, '').replace(/\*/g, '').replace(/__/g, '').replace(/_/g, '');

/** Fallback follow-ups when the model gives none, so the next step is always one click away. */
function defaultSuggestions(action: string): string[] {
  switch (action) {
    case 'create': return ['Add a due date to it', 'Break it into subtasks', 'What should I do next?'];
    case 'create_note': return ['Turn this note into tasks', 'Summarise my notes'];
    case 'update': case 'complete': case 'move': return ['Show my tasks summary', 'What should I do next?'];
    case 'show_overdue': return ['Plan my day around these', 'Move the oldest one to tomorrow'];
    case 'summarize': return ['Show overdue tasks', 'What should I do next?'];
    default: return [];
  }
}

const PRIORITY_BADGE: Record<string, string> = {
  urgent: 'bg-priority-urgent/15 text-priority-urgent border-priority-urgent/20',
  high: 'bg-priority-high/15 text-priority-high border-priority-high/20',
  medium: 'bg-priority-medium/15 text-priority-medium border-priority-medium/20',
  low: 'bg-priority-low/15 text-priority-low border-priority-low/20',
};

interface FeedRowProps {
  entry: FeedEntry;
  isExpanded: boolean;
  isLatest: boolean;
  busy: boolean;
  columnTitles: Map<string, string>;
  onToggleExpand: (id: string) => void;
  onNavigate: (path: string) => void;
  onConfirm: (entry: FeedEntry) => void;
  onDismiss: (id: string) => void;
  onSuggestion: (text: string) => void;
  onRetry: (text: string) => void;
}

/**
 * One conversation row. Memoised (entries keep their identity between renders)
 * so typing or a new reply only re-renders the rows that changed, keeping long
 * chats smooth.
 */
const FeedRow = React.memo(function FeedRow({
  entry, isExpanded, isLatest, busy, columnTitles,
  onToggleExpand, onNavigate, onConfirm, onDismiss, onSuggestion, onRetry,
}: FeedRowProps) {
  const timeStr = entry.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (entry.type === 'user') {
    const { refs, body } = parseReferencedItems(entry.title);
    const isLong = body.length > 280;
    return (
      <div className="px-4 md:px-8 py-3 flex justify-end">
        <div className="max-w-[min(42rem,85%)] min-w-0 flex flex-col items-end gap-1">
          {refs.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {refs.map((ref, idx) => (
                <button
                  key={`${ref.type}:${ref.id ?? ref.title}:${idx}`}
                  type="button"
                  disabled={!ref.id}
                  onClick={() => ref.id && onNavigate(`/${ref.type === 'note' ? 'notes' : 'tasks'}?open=${encodeURIComponent(ref.id)}`)}
                  title={ref.id ? `Open ${ref.type}` : undefined}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border/60 bg-card px-2 py-1 text-xs hover:bg-muted disabled:hover:bg-card"
                >
                  {ref.type === 'note' ? <StickyNote className="w-3.5 h-3.5 shrink-0 text-amber-500" /> : <CheckSquare className="w-3.5 h-3.5 shrink-0 text-primary" />}
                  <span className="min-w-0 max-w-[200px] truncate font-medium text-foreground">{ref.title}</span>
                </button>
              ))}
            </div>
          )}
          {body ? (
            <div className="rounded-xl bg-primary/10 px-3.5 py-2 text-sm text-foreground leading-relaxed">
              <p className={`whitespace-pre-wrap break-words ${!isExpanded && isLong ? 'line-clamp-4' : ''}`}>{body}</p>
              {isLong && (
                <button type="button" onClick={() => onToggleExpand(entry.id)} className="mt-1 text-xs font-medium text-primary hover:underline">
                  {isExpanded ? 'Show less' : 'Show more'}
                </button>
              )}
            </div>
          ) : null}
          <span className="text-[11px] text-muted-foreground">{timeStr}</span>
        </div>
      </div>
    );
  }

  const isWarning = entry.type === 'result-warning';
  const isError = entry.type === 'result-error';
  const isConfirm = entry.type === 'confirm';
  const isInfo = entry.type === 'result-info';
  const text = stripMarkdown(entry.body || (isInfo ? '' : entry.title));

  return (
    <div className="px-4 md:px-8 py-3">
      <div className={`max-w-3xl rounded-xl ${isError ? 'border border-destructive/30 bg-destructive/5 p-3' : isConfirm || isWarning ? 'border border-label-orange/30 bg-label-orange/5 p-3' : ''}`}>
        <div className="flex items-center gap-2 mb-1.5">
          <div className="w-6 h-6 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
            {isError ? <XCircle className="w-3.5 h-3.5 text-destructive" /> :
             isWarning || isConfirm ? <AlertTriangle className="w-3.5 h-3.5 text-label-orange" /> :
             isInfo ? <Layers className="w-3.5 h-3.5 text-label-blue" /> :
             <Wand2 className="w-3.5 h-3.5 text-primary" />}
          </div>
          <span className="text-xs font-semibold text-foreground">
            {isError ? entry.title || 'Error' : isConfirm ? 'Confirmation needed' : isWarning ? 'Warning' : isInfo ? entry.title : 'Planora'}
          </span>
          {entry.automated && !isConfirm && !isError && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[11px] font-medium" title="The AI service was unreachable, so this reply was generated offline from your data.">
              Offline reply
            </span>
          )}
          <span className="ml-auto text-[11px] text-muted-foreground">{timeStr}</span>
        </div>

        {isConfirm && <p className="ml-8 text-sm font-medium text-foreground mb-1">{entry.title}</p>}
        {text && <p className="ml-8 text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap break-words">{text}</p>}

        {entry.links && entry.links.length > 0 && (
          <div className="ml-8 mt-2 flex flex-wrap gap-1.5" aria-label="Items the assistant changed or mentioned">
            {entry.links.map((link, idx) => {
              const Icon = link.type === 'note' ? StickyNote : link.type === 'task' ? CheckSquare : link.type === 'project' ? FolderKanban : ExternalLink;
              const deleted = link.verb === 'Deleted';
              return (
                <button
                  key={`${link.type}:${link.id ?? link.path}:${idx}`}
                  type="button"
                  onClick={() => onNavigate(link.path)}
                  title={deleted ? `Go to ${link.title}` : `Open ${link.title}`}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border/60 bg-card px-2.5 py-1 text-xs text-foreground hover:border-primary/40 hover:bg-primary/5 transition-colors"
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${link.type === 'note' ? 'text-amber-500' : 'text-primary'}`} />
                  {link.verb && <span className="text-muted-foreground shrink-0">{link.verb}</span>}
                  <span className="min-w-0 max-w-[220px] truncate font-medium">{link.title}</span>
                  <span className="shrink-0 text-primary">Open</span>
                </button>
              );
            })}
          </div>
        )}

        {entry.tasks && entry.tasks.length > 0 && (
          <div className="ml-8 mt-2 space-y-1.5">
            {entry.tasks.slice(0, 8).map(task => (
              <button
                key={task.id}
                type="button"
                onClick={() => onNavigate(`/tasks?open=${encodeURIComponent(String(task.id))}`)}
                className="w-full flex items-center gap-2 px-3 py-2 bg-card border border-border/60 rounded-lg text-xs text-left hover:bg-muted/60"
              >
                <span className="font-medium text-foreground truncate flex-1">{task.title}</span>
                {task.priority && task.priority !== 'none' && (
                  <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium capitalize ${PRIORITY_BADGE[task.priority] || 'bg-muted text-muted-foreground border-border'}`}>{task.priority}</span>
                )}
                {task.dueDate && (
                  <span className="flex items-center gap-1 text-muted-foreground shrink-0"><Calendar className="w-3 h-3" />{task.dueDate}</span>
                )}
                {columnTitles.get(String(task.columnId)) && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-muted text-muted-foreground shrink-0">{columnTitles.get(String(task.columnId))}</span>
                )}
              </button>
            ))}
            {entry.tasks.length > 8 && <p className="text-xs text-muted-foreground px-1">+{entry.tasks.length - 8} more</p>}
          </div>
        )}

        {isConfirm && entry.confirmAction && (
          <div className="ml-8 flex items-center gap-2 mt-3">
            <button
              type="button"
              onClick={() => onConfirm(entry)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-destructive text-destructive-foreground rounded-lg hover:bg-destructive/90 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {entry.confirmLabel || 'Confirm'}
            </button>
            <button
              type="button"
              onClick={() => onDismiss(entry.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground bg-muted hover:bg-muted/80 rounded-lg transition-colors"
            >
              <X className="w-3.5 h-3.5" />Cancel
            </button>
          </div>
        )}

        {isError && entry.retryText && (
          <div className="ml-8 mt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => onRetry(entry.retryText!)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-muted hover:bg-muted/80 rounded-lg disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />Try again
            </button>
          </div>
        )}

        {isLatest && !busy && entry.suggestions && entry.suggestions.length > 0 && (
          <div className="ml-8 mt-2.5 flex flex-wrap gap-1.5" aria-label="Suggested follow-ups">
            {entry.suggestions.map(s => (
              <button
                key={s}
                type="button"
                onClick={() => onSuggestion(s)}
                className="px-2.5 py-1 rounded-lg border border-border/60 text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

const AIChat: React.FC = () => {
  // Subscribe to language changes so dates/numbers and auto-translated JSX update straight away with no refresh.
  const { t } = useLanguage();
  const pageRef = useRef<HTMLDivElement>(null);
  const phone = useIsMobile();
  const compact = useCompactPane(pageRef, 800) || phone;
  const [historyOpen, setHistoryOpen] = useState(false);
  const navigate = useNavigate();
  const { user } = useAuth();
  const planTier = normalizePlanTier(user?.subscriptionTier);
  const isPremium = planTier === 'premium';
  const isPro = planTier === 'pro';
  const canAccessAi = isPremium || isPro;

  const maxChats = PLAN_LIMITS.aiChats[planTier];
  const maxDailyMsgs = PLAN_LIMITS.aiDailyMessages[planTier];

  const [dailyMsgCount, setDailyMsgCount] = useState(() => dailyAiCount(user?.id));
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
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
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

  // Feed entries are cached per stored message so unchanged rows keep their
  // identity and the memoised FeedRow skips re-rendering them.
  const entryCache = useRef(new WeakMap<ChatMessage, FeedEntry>());
  const feed = useMemo<FeedEntry[]>(() => {
    const base = (activeChat?.messages || []).map((m): FeedEntry => {
      const cached = entryCache.current.get(m);
      if (cached) return cached;
      const entry: FeedEntry = {
        id: m.id,
        type: m.role === 'user' ? 'user' : 'ai-response',
        title: m.text,
        body: m.role === 'assistant' ? m.text : undefined,
        timestamp: new Date(m.ts),
        automated: m.automated,
        links: m.links,
        suggestions: m.suggestions,
      };
      entryCache.current.set(m, entry);
      return entry;
    });
    return [...base, ...ephemeral];
  }, [activeChat, ephemeral]);
  const latestReplyId = useMemo(() => {
    for (let i = feed.length - 1; i >= 0; i--) if (feed[i].type !== 'user') return feed[i].id;
    return null;
  }, [feed]);
  const columnTitles = useMemo(() => new Map(board.columns.map(c => [String(c.id), c.title])), [board.columns]);

  const sortedChats = useMemo(
    () => [...chats].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [chats]
  );

  // Auto-scroll only while the user is already at the bottom, so reading older
  // messages is never interrupted. Scrolls only the conversation pane.
  const conversationRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const handleConversationScroll = useCallback(() => {
    const el = conversationRef.current;
    if (!el || !feed.length) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    stickToBottom.current = atBottom;
    setShowJump(prev => (prev === !atBottom ? prev : !atBottom));
  }, [feed.length]);
  const scrollToBottom = useCallback(() => {
    const el = conversationRef.current;
    if (!el) return;
    stickToBottom.current = true;
    el.scrollTop = el.scrollHeight;
    setShowJump(false);
  }, []);
  useEffect(() => {
    const el = conversationRef.current;
    if (!el) return;
    if (!feed.length) {
      el.scrollTop = 0;
      stickToBottom.current = true;
      setShowJump(false);
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [feed, loading]);
  // Opening another chat always starts at its latest message.
  useEffect(() => { stickToBottom.current = true; setShowJump(false); }, [activeChatId]);

  const appendMsg = useCallback((chatId: string, msg: ChatMessage) => {
    commitChats(prev => prev.map(c => c.id === chatId ? { ...c, messages: [...c.messages, msg], updatedAt: msg.ts } : c));
  }, [commitChats]);

  const pushEphemeral = useCallback((entry: Omit<FeedEntry, 'id' | 'timestamp'>) => {
    setEphemeral(prev => [...prev, { ...entry, id: genId(), timestamp: new Date() }]);
  }, []);

  const openChat = (id: string) => {
    setHistoryOpen(false);
    setActiveChatId(id);
    setEphemeral([]);
    setExpandedMessages(new Set());
    try { localStorage.setItem(getActiveKey(user?.id), id); } catch { /* ignore */ }
  };

  const newChat = () => {
    setHistoryOpen(false);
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

  // Executes an AI action against the board. Returns what was done (one line per
  // change) plus a link to every affected item so the chat can render "open" chips.
  // Confirm prompts (deletes) are pushed as ephemeral entries and report back later.
  const runAction = useCallback((action: string, actionData: any, chatId: string, automated = false): ActionResult | null => {
    const d = actionData || {};
    const msg = (text: string, links?: ItemLink[]) => ({ id: genId(), role: 'assistant' as const, text, ts: new Date().toISOString(), automated, ...(links && links.length ? { links } : {}) });
    const lower = (v: unknown) => String(v ?? '').trim().toLowerCase();
    const toSubtasks = (list: any[]): Subtask[] => list.map((s: any, idx: number) => ({
      id: String(s.id || `${genId()}-${idx}`),
      text: String(s.text ?? s.title ?? ''),
      completed: Boolean(s.completed),
    }));
    const toChecklists = (list: any[]): Checklist[] => list.map((cl: any, idx: number) => ({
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
    // Resolve a task by id first, then exact title, then a unique partial match.
    const resolveTask = (): Task[] => {
      const id = d.taskId ?? d.id;
      if (id) { const hit = board.tasks.find(t => String(t.id) === String(id)); if (hit) return [hit]; }
      const q = d.taskTitle || d.title || d.name || '';
      if (!q) return [];
      const exact = findTasksByTitle(q);
      if (exact.length) return exact;
      return board.tasks.filter(t => lower(t.title).includes(lower(q)));
    };
    const resolveNote = (): Task[] => {
      const id = d.noteId ?? d.id;
      if (id) { const hit = notesCtx.board.tasks.find(n => String(n.id) === String(id)); if (hit) return [hit]; }
      const q = d.noteTitle || d.title || d.name || '';
      if (!q) return [];
      const exact = notesCtx.findTasksByTitle(q);
      if (exact.length) return exact;
      return notesCtx.board.tasks.filter(n => lower(n.title).includes(lower(q)));
    };
    const doneColumn = () => board.columns.find(c => /done|completed|finish/i.test(c.title));

    switch (action) {
      case 'batch': {
        const steps = Array.isArray(d.actions) ? d.actions.slice(0, 10) : [];
        const lines: string[] = [];
        const links: ItemLink[] = [];
        for (const step of steps) {
          if (!step || typeof step.action !== 'string' || step.action === 'batch') continue;
          const r = runActionRef.current?.(step.action, step, chatId, automated);
          if (r) { if (r.text) lines.push(r.text); links.push(...r.links); }
        }
        return { text: lines.join('\n') || 'Nothing to change.', links };
      }
      case 'create': {
        let columnId = board.columns[0]?.id;
        if (d.columnName) { const col = getColumnByName(d.columnName); if (col) columnId = col.id; }
        if (!columnId) return { text: 'There are no task columns yet. Create one on the Tasks page first.', links: [pageLink('tasks')] };
        const title = String(d.title || 'New task').trim();
        const id = crypto.randomUUID();
        addTask(columnId, title, {
          id,
          description: d.description || '',
          priority: d.priority || 'none',
          dueDate: d.dueDate || undefined,
          dueTime: d.dueTime || undefined,
          ...(Array.isArray(d.subtasks) ? { subtasks: toSubtasks(d.subtasks) } : {}),
          ...(Array.isArray(d.checklists) ? { checklists: toChecklists(d.checklists) } : {}),
        });
        const colName = board.columns.find(c => c.id === columnId)?.title || 'first column';
        const extras = [colName, d.priority && d.priority !== 'none' ? `${d.priority} priority` : '', d.dueDate ? `due ${d.dueDate}` : ''].filter(Boolean).join(' · ');
        return { text: `Created task "${title}" (${extras}).`, links: [taskLink(id, title, 'Created')] };
      }
      case 'delete': {
        const matches = resolveTask();
        if (matches.length === 0) return { text: `No task matching "${d.taskTitle || ''}" was found.`, links: [] };
        if (matches.length > 1 && !d.taskId) {
          pushEphemeral({ type: 'result-info', title: `Found ${matches.length} matching tasks`, body: `Several tasks match "${d.taskTitle}". Tell me which one.`, tasks: matches, automated: true });
          return { text: `Several tasks match "${d.taskTitle}".`, links: matches.slice(0, 5).map(t => taskLink(t.id, t.title)) };
        }
        const task = matches[0];
        pushEphemeral({
          type: 'confirm', title: `Delete "${task.title}"?`, body: 'This permanently removes the task from your board.',
          tasks: [task], confirmLabel: 'Delete', automated: true,
          confirmAction: () => { deleteTask(task.id); appendMsg(chatId, msg(`Deleted task "${task.title}".`, [pageLink('tasks', 'Deleted')])); },
        });
        return { text: `Waiting for you to confirm deleting "${task.title}".`, links: [taskLink(task.id, task.title)] };
      }
      case 'move': {
        const matches = resolveTask();
        const targetCol = getColumnByName(d.targetColumnName || d.columnName || '');
        if (matches.length === 0) return { text: `No task matching "${d.taskTitle || ''}" was found.`, links: [] };
        if (!targetCol) return { text: `Which column should it move to? Available: ${board.columns.map(c => c.title).join(', ') || 'no columns yet'}.`, links: [] };
        const task = matches[0];
        moveTask(task.id, targetCol.id, 0);
        return { text: `Moved "${task.title}" to ${targetCol.title}.`, links: [taskLink(task.id, task.title, 'Moved')] };
      }
      case 'complete': {
        const matches = resolveTask();
        if (matches.length === 0) return { text: `No task matching "${d.taskTitle || ''}" was found.`, links: [] };
        const task = matches[0];
        const completed = d.completed !== false;
        updateTask(task.id, { completed, completedAt: completed ? new Date().toISOString() : undefined });
        const done = doneColumn();
        if (completed && done && task.columnId !== done.id) moveTask(task.id, done.id, 0);
        return { text: `Marked "${task.title}" as ${completed ? 'done' : 'not done'}.`, links: [taskLink(task.id, task.title, completed ? 'Completed' : 'Reopened')] };
      }
      case 'update': {
        const matches = resolveTask();
        if (matches.length === 0) {
          // The model sometimes says "task" for a note; fall back to notes.
          if (resolveNote().length > 0) return runActionRef.current?.('update_note', { ...d, noteTitle: d.taskTitle || d.title, content: d.content ?? d.description }, chatId, automated) ?? null;
          return { text: `No task matching "${d.taskTitle || d.title || ''}" was found.`, links: [] };
        }
        const task = matches[0];
        const updates: Partial<Task> = {};
        if (d.newTitle) updates.title = d.newTitle;
        if (d.priority) updates.priority = d.priority;
        if (d.description !== undefined) updates.description = d.description;
        if (d.dueDate !== undefined) updates.dueDate = d.dueDate || undefined;
        if (d.dueTime !== undefined) updates.dueTime = d.dueTime || undefined;
        if (d.duration !== undefined) updates.duration = d.duration;
        if (d.status) updates.status = d.status;
        if (Array.isArray(d.subtasks)) updates.subtasks = toSubtasks(d.subtasks);
        if (Array.isArray(d.checklists)) updates.checklists = toChecklists(d.checklists);
        if (Array.isArray(d.labels)) updates.labels = d.labels;
        if (Object.keys(updates).length === 0) return { text: `Nothing to change on "${task.title}".`, links: [taskLink(task.id, task.title)] };
        updateTask(task.id, updates);
        const fields = Object.keys(updates).map(k => (k === 'dueDate' ? 'due date' : k === 'dueTime' ? 'due time' : k)).join(', ');
        const title = updates.title || task.title;
        return { text: `Updated "${title}" (${fields}).`, links: [taskLink(task.id, title, 'Updated')] };
      }
      case 'create_note': {
        const columnId = notesCtx.board.columns[0]?.id;
        if (!columnId) return { text: 'There are no note sections yet. Create one on the Notes page first.', links: [pageLink('notes')] };
        const title = String(d.title || 'New note').trim();
        const id = crypto.randomUUID();
        notesCtx.addTask(columnId, title, {
          id,
          description: d.content ?? d.description ?? '',
          ...(d.color ? { color: d.color } : {}),
          ...(Array.isArray(d.subtasks) ? { subtasks: toSubtasks(d.subtasks) } : {}),
          ...(Array.isArray(d.checklists) ? { checklists: toChecklists(d.checklists) } : {}),
        });
        return { text: `Created note "${title}".`, links: [noteLink(id, title, 'Created')] };
      }
      case 'update_note': {
        const matches = resolveNote();
        if (matches.length === 0) return { text: `No note matching "${d.noteTitle || d.title || ''}" was found.`, links: [] };
        const note = matches[0];
        const updates: Partial<Task> = {};
        if (d.newTitle) updates.title = d.newTitle;
        if (d.content !== undefined || d.description !== undefined) updates.description = d.content ?? d.description;
        if (d.color) updates.color = d.color;
        if (Array.isArray(d.subtasks)) updates.subtasks = toSubtasks(d.subtasks);
        if (Array.isArray(d.checklists)) updates.checklists = toChecklists(d.checklists);
        if (Array.isArray(d.labels)) updates.labels = d.labels;
        if (Object.keys(updates).length === 0) return { text: `Nothing to change on "${note.title}".`, links: [noteLink(note.id, note.title)] };
        notesCtx.updateTask(note.id, updates);
        const title = updates.title || note.title;
        const fields = Object.keys(updates).map(k => (k === 'description' ? 'content' : k)).join(', ');
        return { text: `Updated note "${title}" (${fields}).`, links: [noteLink(note.id, title, 'Updated')] };
      }
      case 'delete_note': {
        const matches = resolveNote();
        if (matches.length === 0) return { text: `No note matching "${d.noteTitle || ''}" was found.`, links: [] };
        const note = matches[0];
        pushEphemeral({
          type: 'confirm', title: `Delete note "${note.title}"?`, body: 'This permanently removes the note.',
          confirmLabel: 'Delete', automated: true,
          confirmAction: () => { notesCtx.deleteTask(note.id); appendMsg(chatId, msg(`Deleted note "${note.title}".`, [pageLink('notes', 'Deleted')])); },
        });
        return { text: `Waiting for you to confirm deleting "${note.title}".`, links: [noteLink(note.id, note.title)] };
      }
      case 'open_page': {
        const link = pageLink(String(d.page || ''));
        return { text: '', links: [link] };
      }
      case 'show_overdue': {
        const today = new Date().toISOString().split('T')[0];
        const overdue = board.tasks.filter(t => t.dueDate && t.dueDate < today && !t.completed);
        if (overdue.length === 0) return { text: 'All your tasks are on track. Nothing is overdue.', links: [] };
        return { text: `${overdue.length} overdue task${overdue.length > 1 ? 's' : ''}:`, links: overdue.slice(0, 12).map(t => taskLink(t.id, t.title)) };
      }
      case 'clear_completed': {
        const doneCols = board.columns.filter(c => /done|completed|finish/i.test(c.title));
        const doneTasks = board.tasks.filter(t => t.completed || doneCols.some(c => c.id === t.columnId));
        if (doneTasks.length === 0) return { text: 'No completed tasks to clear.', links: [] };
        pushEphemeral({
          type: 'confirm', title: `Delete ${doneTasks.length} completed task${doneTasks.length > 1 ? 's' : ''}?`, body: 'This permanently removes every completed task.',
          tasks: doneTasks, confirmLabel: `Delete ${doneTasks.length} task${doneTasks.length > 1 ? 's' : ''}`, automated: true,
          confirmAction: () => { bulkDeleteTasks(doneTasks.map(t => t.id)); appendMsg(chatId, msg(`Removed ${doneTasks.length} completed task${doneTasks.length > 1 ? 's' : ''}.`, [pageLink('tasks')])); },
        });
        return { text: `Found ${doneTasks.length} completed task${doneTasks.length > 1 ? 's' : ''}. Confirm below to clear them.`, links: [] };
      }
      case 'find_duplicates': {
        const dupes = findDuplicates();
        if (dupes.size === 0) return { text: 'Every task has a unique title. No duplicates found.', links: [] };
        const allDupeTasks: Task[] = [];
        const lines: string[] = [];
        dupes.forEach((group) => { lines.push(`"${group[0].title}" appears ${group.length} times`); group.slice(1).forEach(t => allDupeTasks.push(t)); });
        pushEphemeral({
          type: 'confirm', title: `Found ${dupes.size} duplicate group${dupes.size > 1 ? 's' : ''}`, body: lines.join('\n') + `\n\nKeep the oldest copy and remove ${allDupeTasks.length} duplicate${allDupeTasks.length > 1 ? 's' : ''}?`,
          tasks: allDupeTasks, confirmLabel: `Remove ${allDupeTasks.length} duplicate${allDupeTasks.length > 1 ? 's' : ''}`, automated: true,
          confirmAction: () => { bulkDeleteTasks(allDupeTasks.map(t => t.id)); appendMsg(chatId, msg(`Removed ${allDupeTasks.length} duplicate task${allDupeTasks.length > 1 ? 's' : ''}.`, [pageLink('tasks')])); },
        });
        return { text: `Found ${dupes.size} group${dupes.size > 1 ? 's' : ''} of duplicates. Review below.`, links: [] };
      }
      case 'summarize': {
        const summary = board.columns.map(col => { const n = board.tasks.filter(t => t.columnId === col.id).length; return `${col.title}: ${n} task${n !== 1 ? 's' : ''}`; }).join('\n');
        return { text: summary || 'No columns yet.', links: [pageLink('tasks')] };
      }
      default:
        return null;
    }
  }, [board, notesCtx, addTask, updateTask, deleteTask, moveTask, findTasksByTitle, findDuplicates, getColumnByName, bulkDeleteTasks, pushEphemeral, appendMsg]);
  const runActionRef = useRef(runAction);
  runActionRef.current = runAction;

  // Turns the item references a chat answer cites into links (only items that exist).
  const linksFromRefs = useCallback((refs: unknown): ItemLink[] => {
    if (!Array.isArray(refs)) return [];
    const out: ItemLink[] = [];
    for (const r of refs.slice(0, 8)) {
      if (!r || typeof r !== 'object') continue;
      const { type, id } = r as { type?: string; id?: string | number };
      if (id === undefined || id === null) continue;
      if (type === 'task') { const t = board.tasks.find(x => String(x.id) === String(id)); if (t) out.push(taskLink(t.id, t.title)); }
      else if (type === 'note') { const n = notesCtx.board.tasks.find(x => String(x.id) === String(id)); if (n) out.push(noteLink(n.id, n.title)); }
      else if (type === 'project') { out.push({ type: 'project', id: String(id), title: String((r as any).title || (r as any).name || 'Project'), path: `/projects?project=${encodeURIComponent(String(id))}` }); }
    }
    return out;
  }, [board.tasks, notesCtx.board.tasks]);

  const processCommand = useCallback(async (text: string, opts?: { retry?: boolean; attachments?: ChatAttachmentPayload[] }) => {
    if (!text.trim() || loading) return;
    stickToBottom.current = true;
    // A retry resends the last message without adding it to the chat again.
    if (opts?.retry) setEphemeral(prev => prev.filter(e => e.type !== 'result-error'));

    const wasNewChat = !activeChatId;
    let chatId = activeChatId;
    if (!chatId) {
      chatId = genId();
      const now = new Date().toISOString();
      commitChats(prev => [{ id: chatId!, title: 'New chat', createdAt: now, updatedAt: now, messages: [] }, ...prev]);
      setActiveChatId(chatId);
    }

    if (!opts?.retry) {
      const userMsg: ChatMessage = { id: genId(), role: 'user', text: text.trim(), ts: new Date().toISOString() };
      appendMsg(chatId, userMsg);
    }
    const priorMessages = chats.find(c => c.id === chatId)?.messages || [];
    const historyMessages = opts?.retry && priorMessages[priorMessages.length - 1]?.role === 'user'
      ? priorMessages.slice(0, -1)
      : priorMessages;
    setInput('');
    setLoading(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          message: text.trim(),
          ...(opts?.attachments?.length ? { attachments: opts.attachments } : {}),
          history: historyMessages.slice(-8).map(m => ({ role: m.role, text: m.text })),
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
        const errBody = res.status === 401
          ? 'Your session has expired. Sign in again to keep chatting.'
          : res.status === 403
            ? (data?.error || 'Your plan does not include the AI assistant.')
            : res.status === 429
              ? 'Too many requests right now. Wait a few seconds and try again.'
              : data?.details || data?.error || 'The AI service did not answer. Your message was kept, so you can try again.';
        const errHint = data?.hint ? `\n\nTip: ${data.hint}` : '';
        pushEphemeral({ type: 'result-error', title: "Couldn't get a reply", body: errBody + errHint, automated: true, retryText: res.status === 401 ? undefined : text.trim() });
        return;
      }

      const action = (data.action || 'chat') as string;
      const isAutomated = Boolean(data.automated);
      const aiText = renderableReply(data.reply);
      const serverSuggestions: string[] = Array.isArray(data.suggestions)
        ? data.suggestions.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 3)
        : [];
      const suggestions = serverSuggestions.length > 0 ? serverSuggestions : defaultSuggestions(action);
      const withSuggestions = suggestions.length ? { suggestions } : {};
      if (action !== 'chat') {
        const result = runAction(action, data.data || {}, chatId, isAutomated);
        // Lead with the assistant's own wording, then the factual list of changes.
        const parts = [aiText, result?.text].filter((p): p is string => Boolean(p && p.trim()));
        const unique = parts.filter((p, i) => parts.indexOf(p) === i);
        appendMsg(chatId, {
          id: genId(), role: 'assistant', ts: new Date().toISOString(), automated: isAutomated,
          text: unique.join('\n') || 'I couldn\'t process that.',
          ...(result && result.links.length ? { links: result.links } : {}),
          ...withSuggestions,
        });
      } else {
        const links = linksFromRefs(data.data?.refs);
        appendMsg(chatId, { id: genId(), role: 'assistant', text: aiText || 'I couldn\'t process that.', ts: new Date().toISOString(), automated: isAutomated, ...(links.length ? { links } : {}), ...withSuggestions });
      }

      if (wasNewChat) {
        commitChats(prev => prev.map(c => c.id === chatId ? { ...c, title: text.trim().slice(0, 40) || 'New chat' } : c));
      }
    } catch {
      pushEphemeral({ type: 'result-error', title: 'Connection failed', body: 'Could not reach Planora. Check your connection and try again.', retryText: text.trim() });
    } finally {
      setLoading(false);
    }
  }, [activeChatId, appendMsg, board, notesCtx, chats, commitChats, loading, pushEphemeral, runAction, linksFromRefs]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (
      e.dataTransfer.types.includes('application/x-planner-item')
      || Boolean(getActiveDraggedPlannerItem())
      || e.dataTransfer.types.includes('text/plain')
      || dragHasFiles(e)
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
    // Files dragged from the desktop attach to the message.
    if (dragHasFiles(e) && e.dataTransfer.files.length) {
      endPlannerItemDrag();
      if (!isPro) { navigate('/pricing'); return; }
      setChatAttachments(prev => [...prev, ...Array.from(e.dataTransfer.files)].slice(0, 5));
      inputRef.current?.focus();
      return;
    }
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
  }, [attachPlannerItem, isPro, navigate]);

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

  const pickableTasks = useMemo<PickableItem[]>(() => board.tasks.map(t => ({ type: 'task', id: String(t.id), title: t.title, column: columnTitles.get(String(t.columnId)), done: Boolean(t.completed) })), [board.tasks, columnTitles]);
  const pickableNotes = useMemo<PickableItem[]>(() => notesCtx.board.tasks.map(n => ({ type: 'note', id: String(n.id), title: n.title || 'Untitled note' })), [notesCtx.board.tasks]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && referencedItems.length === 0 && chatAttachments.length === 0) || loading) return;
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
    const bodyText = input.trim() || (chatAttachments.length && !referencedItems.length ? 'Please look at the attached file(s) and help me with them.' : 'Please inspect and help with the referenced item.');
    const files = chatAttachments;
    setInput('');
    setReferencedItems([]);
    setChatAttachments([]);
    const attachments = files.length ? await readChatAttachments(files) : undefined;
    processCommand(refNote + bodyText + attachmentNote, { attachments });
    setDailyMsgCount(recordAiMessage(user?.id));
  };

  const handleQuickAction = (prompt: string) => {
    if (isMsgLimitReached) {
      if (!isPro) navigate('/pricing');
      return;
    }
    processCommand(prompt);
    inputRef.current?.focus();
    setDailyMsgCount(recordAiMessage(user?.id));
  };

  // Starting points shown on an empty chat and as chips above the composer.
  const quickActions = [
    { icon: Calendar, label: 'Plan my day', description: 'Order today\'s and this week\'s work', prompt: 'Look at what is due today and this week and suggest the order I should work in today. Link the tasks.', color: 'text-primary' },
    { icon: Sparkles, label: 'What should I do next?', description: 'One task to focus on, with the reason', prompt: 'Which single task should I work on next and why? Link it.', color: 'text-label-purple' },
    { icon: Search, label: 'Overdue tasks', description: 'Everything past its due date', prompt: 'Show overdue tasks', color: 'text-destructive' },
    { icon: ListChecks, label: 'Task summary', description: 'How many tasks are in each column', prompt: 'Show my tasks summary', color: 'text-label-blue' },
    { icon: Plus, label: 'Create task', description: 'Describe it and I will fill in the details', prompt: 'I want to create a new task. Ask me for the details.', color: 'text-label-green' },
    { icon: Copy, label: 'Find duplicates', description: 'Spot and remove repeated tasks', prompt: 'Find and remove duplicate tasks', color: 'text-label-orange' },
  ];

  const toggleExpand = useCallback((id: string) => {
    setExpandedMessages(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  // Stable handlers for the memoised rows; refs point at the latest closures.
  const quickActionRef = useRef(handleQuickAction);
  quickActionRef.current = handleQuickAction;
  const processRef = useRef(processCommand);
  processRef.current = processCommand;
  const onRowSuggestion = useCallback((text: string) => quickActionRef.current(text), []);
  const onRowRetry = useCallback((text: string) => { void processRef.current(text, { retry: true }); }, []);
  const onRowNavigate = useCallback((path: string) => navigate(path), [navigate]);
  const onRowDismiss = useCallback((id: string) => setEphemeral(prev => prev.filter(e => e.id !== id)), []);
  const onRowConfirm = useCallback((entry: FeedEntry) => {
    entry.confirmAction?.();
    setEphemeral(prev => prev.filter(e => e.id !== entry.id));
  }, []);

  // AutoGrowTextarea owns sizing, including when the split pane is resized.

  if (!canAccessAi) {
    return (
      <div ref={pageRef} className="ai-upgrade-state h-full min-h-0 overflow-y-auto">
        <header className="workspace-bar flex items-center gap-3 px-4 md:px-6">
          <Wand2 className="size-5 shrink-0 text-primary" />
          <h1 className="text-xl font-semibold tracking-tight text-foreground">AI Assistant</h1>
        </header>
        <div className="w-full px-4 md:px-6 py-6">
          <p className="text-sm text-muted-foreground">Ask questions about your work and let Planora create, update and organise tasks and notes for you.</p>
          <div className="mt-6 rounded-xl border border-border/60 bg-card p-5 max-w-2xl">
            <div className="flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-primary" />
              <h2 className="text-base font-semibold text-foreground">Available on Premium and Pro</h2>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">Upgrade to manage tasks and notes in plain language, plan your day and get answers about your own data. Every change links to the item it touched.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => navigate('/pricing')} className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors">
                <Sparkles className="w-4 h-4" />See plans
              </button>
            </div>
          </div>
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
  const canSend = (input.trim().length > 0 || referencedItems.length > 0 || chatAttachments.length > 0) && !loading;

  const newChatButton = (
    <button
      type="button"
      onClick={newChatProps.onClick}
      disabled={newChatProps.disabled}
      aria-label={newChatProps.label}
      title={newChatProps.title || newChatProps.label}
      className={`ai-new-chat flex items-center justify-center gap-2 h-10 px-3 rounded-lg border text-sm font-semibold transition-colors ${
        isChatLimitReached
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-400 hover:bg-amber-500/20'
          : 'border-border text-foreground bg-card hover:bg-muted'
      }`}
    >
      <PenSquare className="size-4 shrink-0" />
      <span className="truncate">{newChatProps.label}</span>
    </button>
  );

  const chatList = (
    <div className="ai-chat-list min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 space-y-1">
      {!compact && <p className="px-2 py-1 text-xs font-medium text-muted-foreground">Chats</p>}
      {sortedChats.length === 0 && (
        <p className="text-xs text-muted-foreground px-2 py-2 leading-relaxed">No chats yet. Send a message to start one.</p>
      )}
      {sortedChats.map(chat => (
        <div
          key={chat.id}
          onClick={() => openChat(chat.id)}
          className={`group flex items-center gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors ${activeChatId === chat.id ? 'bg-primary/10' : 'hover:bg-muted/70'}`}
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
              className="flex-1 min-w-0 bg-muted/60 rounded-md px-1.5 py-0.5 text-[13px] text-foreground placeholder:text-muted-foreground outline-none ring-1 ring-primary/40"
            />
          ) : (
            <button
              type="button"
              onDoubleClick={e => { e.stopPropagation(); startRename(chat); }}
              className="flex-1 min-w-0 truncate text-left text-[13px] min-h-7 text-foreground/90"
              title={`${chat.title || 'New chat'} (double-click to rename)`}
            >
              {chat.title || 'New chat'}
            </button>
          )}
          <button
            type="button"
            onClick={e => { e.stopPropagation(); startRename(chat); }}
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-opacity"
            title="Rename chat"
          >
            <PenSquare className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); deleteChat(chat.id); }}
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-md text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-opacity"
            title="Delete chat"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );

  return (
    <div ref={pageRef} className="ai-chat-page flex h-full min-h-0 overflow-hidden">
      {!compact && (
        <aside className="ai-chat-sidebar flex w-60 shrink-0 border-r border-border bg-card flex-col">
          <div className="workspace-bar flex items-center px-3">
            {newChatButton}
          </div>
          {chatList}
        </aside>
      )}

      {/* Main panel: conversation + composer. Also a drop target for tasks/notes. */}
      <div
        ref={aiMainPanelRef}
        data-planner-chat-dropzone="ai"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`ai-chat-main min-w-0 flex-1 flex flex-col bg-background relative ${isDragOver ? 'outline outline-2 -outline-offset-2 outline-primary/60 bg-primary/5' : plannerDragActive ? 'outline outline-1 -outline-offset-1 outline-primary/30' : ''}`}
      >
        <header className="workspace-bar ai-chat-header px-4 md:px-6 flex items-center gap-3">
          <div className="flex items-center min-w-0 flex-1 gap-3">
            <span className="ai-chat-symbol grid size-10 place-items-center rounded-xl shrink-0 bg-primary/10 text-primary">
              <Wand2 className="size-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-xl leading-6 font-semibold tracking-tight text-foreground truncate">AI Assistant</h1>
              <p className="ai-chat-subtitle mt-0.5 text-xs text-muted-foreground truncate">Ask about your work or tell Planora what to change.</p>
            </div>
          </div>
          {compact ? (
            <>
              <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
                <SheetTrigger asChild>
                  <button type="button" className="grid size-11 shrink-0 place-items-center rounded-lg border border-border hover:bg-muted" aria-label={t('Chats')} title={t('Chats')}>
                    <MessageSquare className="size-[18px]" />
                  </button>
                </SheetTrigger>
                <SheetContent side="left" aria-describedby={undefined} className="ai-chat-history flex flex-col gap-0 p-0 bg-card">
                  <SheetTitle className="workspace-bar flex items-center px-4 text-base">Chats</SheetTitle>
                  {chatList}
                </SheetContent>
              </Sheet>
              {newChatButton}
            </>
          ) : (
            <span className="ai-chat-status text-xs text-muted-foreground" title="What the assistant can see right now">
              {board.tasks.length} tasks · {notesCtx.board.tasks.length} notes
            </span>
          )}
        </header>

        <div
          ref={conversationRef}
          onScroll={handleConversationScroll}
          className="ai-chat-conversation min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {feed.length === 0 ? (
            <div className="ai-chat-welcome w-full px-4 md:px-6 py-6">
              <h2 className="text-base font-semibold text-foreground">What can I help with?</h2>
              <p className="text-sm text-muted-foreground mb-4">Pick a starting point or type your own request. Every change links to the task, note or page it touched.</p>
              <div className="ai-chat-suggestions grid gap-3 max-w-5xl">
                {quickActions.map(action => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={() => handleQuickAction(action.prompt)}
                    disabled={loading}
                    className="flex items-start gap-3 rounded-xl border border-border/60 bg-card p-4 text-left hover:bg-muted/60 transition-colors disabled:opacity-50"
                  >
                    <action.icon className={`w-4 h-4 mt-0.5 shrink-0 ${action.color}`} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground">{action.label}</span>
                      <span className="block text-xs text-muted-foreground">{action.description}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="py-2">
              {feed.map(entry => (
                <FeedRow
                  key={entry.id}
                  entry={entry}
                  isExpanded={expandedMessages.has(entry.id)}
                  isLatest={entry.id === latestReplyId}
                  busy={loading}
                  columnTitles={columnTitles}
                  onToggleExpand={toggleExpand}
                  onNavigate={onRowNavigate}
                  onConfirm={onRowConfirm}
                  onDismiss={onRowDismiss}
                  onSuggestion={onRowSuggestion}
                  onRetry={onRowRetry}
                />
              ))}
              {loading && (
                <div className="px-4 md:px-8 py-3" role="status" aria-live="polite">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                      <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
                    </div>
                    <span className="text-xs text-muted-foreground">Planora is reading your data and working on it...</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {showJump && (
          <button
            type="button"
            onClick={scrollToBottom}
            className="absolute right-6 bottom-36 z-10 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border/60 bg-card text-xs text-foreground shadow-sm hover:bg-muted"
            title="Jump to the latest message"
          >
            <ArrowDown className="w-3.5 h-3.5" />Latest
          </button>
        )}

        {/* Composer */}
        <div className="ai-chat-composer min-w-0 shrink-0 border-t border-border bg-card px-4 md:px-6 py-3">
          {feed.length > 0 && (
            <div className="pb-2 flex items-center gap-2 overflow-x-auto scrollbar-none">
              {quickActions.map(action => (
                <button
                  key={action.label}
                  type="button"
                  onClick={() => handleQuickAction(action.prompt)}
                  disabled={loading}
                  title={action.description}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-muted hover:bg-muted/70 rounded-lg transition-colors whitespace-nowrap disabled:opacity-40 shrink-0"
                >
                  <action.icon className={`w-3.5 h-3.5 ${action.color} shrink-0`} />
                  <span className="text-foreground/80 font-medium">{action.label}</span>
                </button>
              ))}
            </div>
          )}

          {(referencedItems.length > 0 || chatAttachments.length > 0) && (
            <div className="ai-chat-references flex flex-wrap gap-2 mb-2 overflow-y-auto max-h-[18dvh]">
              {referencedItems.map(item => (
                <span key={`${item.type}:${item.id}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted text-foreground border border-border/60 text-xs font-medium">
                  {item.type === 'note' ? <StickyNote className="w-3.5 h-3.5 text-amber-500" /> : <CheckSquare className="w-3.5 h-3.5 text-primary" />}
                  <span className="max-w-[160px] truncate">{item.title}</span>
                  {item.id ? (
                    <button type="button" onClick={() => openReferencedItem(item.type, item.id)} className="px-1 text-[11px] font-medium text-primary hover:underline" title={`Open ${item.type}`}>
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
                <span key={`${f.name}:${idx}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-xs font-medium">
                  <FileText className="w-3.5 h-3.5" />
                  <span className="max-w-[140px] truncate">{f.name}</span>
                  <button type="button" onClick={() => setChatAttachments(prev => prev.filter((_, i) => i !== idx))} className="p-0.5 hover:text-destructive" title="Remove file">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <form ref={formRef} onSubmit={handleSubmit} className="min-w-0 flex items-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (!isPro) { navigate('/pricing'); return; }
                fileInputRef.current?.click();
              }}
              className="p-2.5 rounded-lg border border-border/60 bg-muted text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors shrink-0"
              title={isPro ? 'Attach files and images' : 'Attach files and images (Pro feature, click to upgrade)'}
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={e => {
                const picked = e.target.files ? Array.from(e.target.files) : [];
                // Reset so choosing the same file again still fires onChange.
                e.target.value = '';
                if (!picked.length) return;
                setChatAttachments(prev => [...prev, ...picked].slice(0, 5));
                inputRef.current?.focus();
              }}
            />
            <PlannerItemPicker
              tasks={pickableTasks}
              notes={pickableNotes}
              onPick={item => attachPlannerItem(item)}
              disabled={loading}
            />
            <AutoGrowTextarea
              ref={inputRef}
              rows={1}
              maxHeight={240}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends, Shift+Enter adds a new line (IME composition is left alone).
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (canSend) formRef.current?.requestSubmit();
                }
              }}
              placeholder={compact ? t('Message Planora') : t('Ask anything, or try "Create a task to call the dentist tomorrow"')}
              aria-label="Message the AI assistant"
              className="min-w-0 flex-1 bg-muted border border-border/60 rounded-lg px-3.5 py-2.5 text-sm leading-5 text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-primary/20"
            />
            {isMsgLimitReached ? (
              <button
                type="button"
                onClick={() => { if (!isPro) navigate('/pricing'); }}
                disabled={isPro}
                title={isPro ? `Daily message limit reached (${maxDailyMsgs} messages a day)` : `Daily message limit reached (${maxDailyMsgs} messages a day). Click to upgrade.`}
                className={`ai-message-limit px-4 py-2.5 text-xs font-medium rounded-lg transition-colors shrink-0 ${
                  isPro ? 'bg-muted text-muted-foreground border border-border/60 opacity-70 cursor-not-allowed' : 'bg-amber-600 hover:bg-amber-700 text-white'
                }`}
              >
                Limit reached
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                title="Send (Enter)"
                className="px-4 py-2.5 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 shrink-0"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            )}
          </form>

          <div className="ai-chat-hint pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            {!compact && <span>Enter to send · Shift+Enter for a new line · Drop files, tasks or notes here to attach them</span>}
            <span className="ml-auto">
              Messages today: {dailyMsgCount} / {Number.isFinite(maxDailyMsgs) ? maxDailyMsgs : 'unlimited'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AIChat;

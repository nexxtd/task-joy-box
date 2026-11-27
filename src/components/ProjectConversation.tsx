import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/hooks/use-toast';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Download,
  FileText,
  GripVertical,
  Image as ImageIcon,
  Link2,
  Loader2,
  Maximize2,
  MessageCircle,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Scaling,
  Search,
  Send,
  StickyNote,
  CheckSquare,
  X,
  Upload,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  getActiveDraggedPlannerItem,
  setActiveDraggedPlannerItem,
  PLANNER_CHAT_DROP_EVENT,
  PLANNER_DRAG_HOVER_EVENT,
  PLANNER_DRAG_STATE_EVENT,
  type DraggedPlannerItem,
} from '@/lib/plannerDrag';
import { changeChatWindow, fitChatWindow, type ChatResizeDirection, type ChatWindowAction, type ChatWindowRect } from '@/lib/projectChatWindow';
import './ProjectConversation.css';

export interface ConversationMessage {
  id: string;
  text: string;
  authorName: string;
  authorId: number;
  createdAt: string;
  attachmentUrl?: string | null;
  attachmentName?: string | null;
  attachmentType?: string | null;
  attachmentSize?: number | null;
  linkedType?: 'task' | 'note' | null;
  linkedId?: string | null;
  linkedTitle?: string | null;
  linkedColumn?: string | null;
}

export interface LinkableItem {
  id: string;
  title: string;
  columnName?: string;
  done?: boolean;
}

export type ConversationMode = 'inline' | 'docked' | 'floating';

interface Props {
  projectId: number | null;
  projectName: string;
  currentUserId?: number;
  tasks: LinkableItem[];
  notes: LinkableItem[];
  mode: ConversationMode;
  onClose?: () => void;
  onModeChange?: (mode: ConversationMode) => void;
  onPopOutToSide?: (targetMode: 'docked' | 'floating', point?: { x: number; y: number }) => void;
  onChatMoveStateChange?: (moving: boolean, point?: { x: number; y: number }) => void;
  onOpenTask?: (taskId: string) => void;
  onOpenNote?: (noteId: string) => void;
}

const WINDOW_KEY = 'project_chat_window_v1';

// Dragging the docked chat out unmounts the docked instance and mounts a new
// floating one. The pointer is still down, so the floating instance picks the
// gesture up from here and keeps moving the window with the cursor.
let pendingFloatHandoff: { pointerId: number; x: number; y: number; previousUserSelect: string } | null = null;

const viewportSize = () => ({
  width: typeof window !== 'undefined' ? window.innerWidth : 1200,
  height: typeof window !== 'undefined' ? window.innerHeight : 800,
});

function formatBytes(size?: number | null) {
  if (!size) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function isImageMessage(msg: ConversationMessage) {
  const type = msg.attachmentType || '';
  const name = msg.attachmentName || '';
  return type.startsWith('image/') || /\.(jpe?g|png|gif|webp|svg|avif)$/i.test(name);
}

function readStoredWindow() {
  try {
    const raw = localStorage.getItem(WINDOW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as { x?: number; y?: number; w?: number; h?: number };
  } catch {
    return null;
  }
}

export const ProjectConversation: React.FC<Props> = ({
  projectId,
  projectName,
  currentUserId,
  tasks,
  notes,
  mode,
  onClose,
  onModeChange,
  onPopOutToSide,
  onChatMoveStateChange,
  onOpenTask,
  onOpenNote,
}) => {
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [link, setLink] = useState<{ type: 'task' | 'note'; id: string; title: string; column?: string } | null>(null);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [linkTab, setLinkTab] = useState<'task' | 'note'>('task');
  const [linkSearch, setLinkSearch] = useState('');
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);
  const [inlineMoveGhost, setInlineMoveGhost] = useState<{ x: number; y: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const linkPickerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const isFloating = mode === 'floating';

  // --- Window position / size (floating mode) -----------------------------
  const [windowRect, setWindowRect] = useState<ChatWindowRect>(() =>
    fitChatWindow(typeof window !== 'undefined' ? readStoredWindow() : null, viewportSize()));
  const windowRectRef = useRef(windowRect);
  windowRectRef.current = windowRect;

  const dragRef = useRef<{
    kind: ChatWindowAction;
    startX: number;
    startY: number;
    startRect: ChatWindowRect;
    pointerId: number;
    element: HTMLElement;
    previousUserSelect: string;
  } | null>(null);

  // Keep the window reachable after a viewport resize.
  useEffect(() => {
    if (!isFloating) return;
    const handleResize = () => setWindowRect(current => fitChatWindow(current, viewportSize()));
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isFloating]);

  useEffect(() => {
    if (!isFloating) return;
    try { localStorage.setItem(WINDOW_KEY, JSON.stringify(windowRect)); } catch {}
  }, [isFloating, windowRect]);

  const onDragMove = useCallback((event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (typeof event.pointerId === 'number' && event.pointerId !== drag.pointerId) return;
    if (event.cancelable) event.preventDefault();
    setWindowRect(changeChatWindow(drag.startRect, drag.kind,
      event.clientX - drag.startX, event.clientY - drag.startY, viewportSize()));
    if (drag.kind === 'move') {
      onChatMoveStateChange?.(true, { x: event.clientX, y: event.clientY });
    }
  }, [onChatMoveStateChange]);

  const endDrag = useCallback((event?: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (event && typeof event.pointerId === 'number' && event.pointerId !== drag.pointerId) return;
    // Apply the release coordinates, even when a browser coalesces the last move.
    if (event?.type === 'pointerup') onDragMove(event);
    dragRef.current = null;
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    try { drag.element.releasePointerCapture(drag.pointerId); } catch {}
    document.body.style.userSelect = drag.previousUserSelect;
    if (drag.kind === 'move') {
      onChatMoveStateChange?.(false);
      if (event?.type === 'pointerup' && onModeChange) {
        const dockZone = document.querySelector<HTMLElement>('[data-chat-dock-dropzone="true"]');
        if (dockZone) {
          const r = dockZone.getBoundingClientRect();
          if (event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) {
            onModeChange('docked');
          }
        }
      }
    }
  }, [onDragMove, onChatMoveStateChange, onModeChange]);

  const startDrag = useCallback((kind: ChatWindowAction, event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    endDrag();
    dragRef.current = {
      kind, startX: event.clientX, startY: event.clientY, startRect: windowRect,
      pointerId: event.pointerId, element: event.currentTarget,
      previousUserSelect: document.body.style.userSelect,
    };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
    document.body.style.userSelect = 'none';
    if (kind === 'move') {
      onChatMoveStateChange?.(true, { x: event.clientX, y: event.clientY });
    }
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }, [windowRect, onDragMove, endDrag, onChatMoveStateChange]);

  useEffect(() => () => endDrag(), [isFloating, endDrag]);

  const startDockedDragOut = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !onModeChange) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    let promoted = false;
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      if (typeof ev.pointerId === 'number' && ev.pointerId !== pointerId) return;
      if (promoted) return;
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (dist >= 10) {
        promoted = true;
        cleanupPreDrag();
        const cur = windowRectRef.current;
        const nextRect = fitChatWindow({
          ...cur,
          x: ev.clientX - 44,
          y: Math.max(12, ev.clientY - 22),
        }, viewportSize());
        try { localStorage.setItem(WINDOW_KEY, JSON.stringify(nextRect)); } catch {}
        setWindowRect(nextRect);
        // This docked instance unmounts on the mode switch; hand the live
        // gesture to the floating instance that replaces it.
        pendingFloatHandoff = { pointerId, x: ev.clientX, y: ev.clientY, previousUserSelect: prevSelect };
        document.body.style.userSelect = 'none';
        onChatMoveStateChange?.(true, { x: ev.clientX, y: ev.clientY });
        onModeChange('floating');
      }
    };

    const onUp = (ev: PointerEvent) => {
      if (typeof ev.pointerId === 'number' && ev.pointerId !== pointerId) return;
      cleanupPreDrag();
      document.body.style.userSelect = prevSelect;
      if (!promoted) {
        onModeChange('floating');
      }
    };

    const cleanupPreDrag = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, [onModeChange, onChatMoveStateChange]);

  // Continue a drag that started on the docked chat's move grip.
  useEffect(() => {
    if (!isFloating) return;
    const handoff = pendingFloatHandoff;
    pendingFloatHandoff = null;
    const el = rootRef.current;
    if (!handoff || !el) return;
    const startRect = fitChatWindow(readStoredWindow() ?? windowRectRef.current, viewportSize());
    setWindowRect(startRect);
    dragRef.current = {
      kind: 'move',
      startX: handoff.x,
      startY: handoff.y,
      startRect,
      pointerId: handoff.pointerId,
      element: el,
      previousUserSelect: handoff.previousUserSelect,
    };
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    // Mount-only: the handoff is consumed once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFloating]);

  const startInlineMoveDrag = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (!onPopOutToSide && !onModeChange)) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    let moved = false;
    const prevSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      if (typeof ev.pointerId === 'number' && ev.pointerId !== pointerId) return;
      const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
      if (dist >= 8) {
        moved = true;
        setInlineMoveGhost({ x: ev.clientX, y: ev.clientY });
        onChatMoveStateChange?.(true, { x: ev.clientX, y: ev.clientY });
      }
    };

    const onUp = (ev: PointerEvent) => {
      if (typeof ev.pointerId === 'number' && ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.userSelect = prevSelect;
      setInlineMoveGhost(null);
      onChatMoveStateChange?.(false);

      const dockZone = document.querySelector<HTMLElement>('[data-chat-dock-dropzone="true"]');
      const dockRect = dockZone?.getBoundingClientRect();
      const hitDock = Boolean(
        dockRect &&
        ev.clientX >= dockRect.left &&
        ev.clientX <= dockRect.right &&
        ev.clientY >= dockRect.top &&
        ev.clientY <= dockRect.bottom,
      );

      if (hitDock) {
        onPopOutToSide?.('docked');
        return;
      }
      if (!moved) {
        onPopOutToSide?.('docked');
        return;
      }
      const cur = windowRectRef.current;
      const nextRect = fitChatWindow({
        ...cur,
        x: ev.clientX - Math.round(cur.w / 2),
        y: Math.max(12, ev.clientY - 24),
      }, viewportSize());
      try { localStorage.setItem(WINDOW_KEY, JSON.stringify(nextRect)); } catch {}
      setWindowRect(nextRect);
      onPopOutToSide?.('floating', { x: nextRect.x, y: nextRect.y });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, [onPopOutToSide, onModeChange, onChatMoveStateChange]);

  const adjustWindowWithKeyboard = (kind: ChatWindowAction, event: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? 40 : 10;
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    event.stopPropagation();
    setWindowRect(current => changeChatWindow(current, kind, dx, dy, viewportSize()));
  };

  // --- Messages ------------------------------------------------------------
  useEffect(() => {
    if (!projectId) { setMessages([]); return; }
    let cancelled = false;
    const fetchMessages = async () => {
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 8000);
        const res = await fetch(`/api/projects/${projectId}/chat`, { credentials: 'include', signal: ctrl.signal });
        clearTimeout(tid);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        setMessages((data.messages || []).map((m: any) => ({
          id: String(m.id),
          text: m.message,
          authorName: m.authorName,
          authorId: m.userId,
          createdAt: m.createdAt,
          attachmentUrl: m.attachmentUrl ?? null,
          attachmentName: m.attachmentName ?? null,
          attachmentType: m.attachmentType ?? null,
          attachmentSize: m.attachmentSize ?? null,
          linkedType: m.linkedType ?? null,
          linkedId: m.linkedId ?? null,
          linkedTitle: m.linkedTitle ?? null,
          linkedColumn: m.linkedColumn ?? null,
        })));
      } catch {}
    };
    fetchMessages();
    const interval = setInterval(() => { if (!document.hidden) fetchMessages(); }, 5000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [projectId]);

  // Only autoscroll when the reader is already near the bottom, so polling every
  // few seconds doesn't yank them back down while they read history.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distance < 220) bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) { setPreviewUrl(null); return; }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Close the link picker on outside clicks.
  useEffect(() => {
    if (!linkPickerOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (linkPickerRef.current?.contains(event.target as Node)) return;
      setLinkPickerOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [linkPickerOpen]);

  const canSend = Boolean(input.trim() || file || link) && !sending && Boolean(projectId);

  const postLinkedCard = async (item: { type: 'task' | 'note'; id: string; title: string; column?: string }) => {
    if (!projectId) return;
    const tempId = `temp-link-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimistic: ConversationMessage = {
      id: tempId,
      text: '',
      authorName: 'You',
      authorId: currentUserId,
      createdAt: new Date().toISOString(),
      linkedType: item.type,
      linkedId: String(item.id),
      linkedTitle: item.title,
      linkedColumn: item.column || null,
    };
    setMessages(prev => [...prev, optimistic]);
    try {
      const form = new FormData();
      form.append('message', '');
      form.append('linkedType', item.type);
      form.append('linkedId', String(item.id));
      form.append('linkedTitle', item.title);
      form.append('linkedColumn', item.column || '');
      const res = await fetch(`/api/projects/${projectId}/chat`, {
        method: 'POST',
        credentials: 'include',
        body: form,
      });
      if (!res.ok) {
        // Don't leave a card on screen that the server rejected.
        const err = await res.json().catch(() => ({}));
        setMessages(prev => prev.filter(msg => msg.id !== tempId));
        const reason = err?.message || err?.error || 'Could not share that item.';
        setUploadError(reason);
        toast({ title: 'Could not share item', description: reason, variant: 'destructive' });
        return;
      }
      const data = await res.json().catch(() => null);
      const m = data?.message;
      if (m?.id) {
        setMessages(prev => prev.map(msg => msg.id === tempId ? {
          id: String(m.id),
          text: m.message || '',
          authorName: m.authorName || 'You',
          authorId: m.userId ?? currentUserId,
          createdAt: m.createdAt || optimistic.createdAt,
          linkedType: m.linkedType ?? optimistic.linkedType,
          linkedId: m.linkedId ?? optimistic.linkedId,
          linkedTitle: m.linkedTitle ?? optimistic.linkedTitle,
          linkedColumn: m.linkedColumn ?? optimistic.linkedColumn,
        } : msg));
      }
    } catch {
      setMessages(prev => prev.filter(msg => msg.id !== tempId));
      toast({
        title: 'Could not share item',
        description: 'Check your connection and try again.',
        variant: 'destructive',
      });
    }
  };
  const postLinkedCardRef = useRef(postLinkedCard);
  postLinkedCardRef.current = postLinkedCard;

  const handleSend = async () => {
    if (!canSend || !projectId) return;
    setSending(true);
    setUploadError(null);
    // Optimistic: show the message right away, clear the composer, and roll
    // back (restoring the draft) if the server rejects it.
    const draft = { input, file, link };
    const tempId = `temp-msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimistic: ConversationMessage = {
      id: tempId,
      text: input.trim() || (file ? file.name : ''),
      authorName: 'You',
      authorId: currentUserId ?? -1,
      createdAt: new Date().toISOString(),
      attachmentUrl: file && previewUrl ? previewUrl : null,
      attachmentName: file ? file.name : null,
      attachmentType: file ? file.type : null,
      attachmentSize: file ? file.size : null,
      linkedType: link?.type ?? null,
      linkedId: link ? String(link.id) : null,
      linkedTitle: link?.title ?? null,
      linkedColumn: link?.column ?? null,
    };
    setMessages(prev => [...prev, optimistic]);
    setInput('');
    setLink(null);
    setLinkPickerOpen(false);
    const rollback = (reason: string) => {
      setMessages(prev => prev.filter(msg => msg.id !== tempId));
      setInput(current => current || draft.input);
      if (draft.link) setLink(current => current ?? draft.link);
      setUploadError(reason);
      toast({ title: 'Message not sent', description: reason, variant: 'destructive' });
    };
    try {
      const form = new FormData();
      form.append('message', draft.input.trim());
      if (draft.file) form.append('file', draft.file);
      if (draft.link) {
        form.append('linkedType', draft.link.type);
        form.append('linkedId', String(draft.link.id));
        form.append('linkedTitle', draft.link.title);
        form.append('linkedColumn', draft.link.column || '');
      }
      const res = await fetch(`/api/projects/${projectId}/chat`, {
        method: 'POST',
        credentials: 'include',
        body: form,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        rollback(data.message || data.error || `Could not send message (${res.status}).`);
        return;
      }
      const data = await res.json();
      const m = data.message;
      setMessages(prev => [...prev.filter(msg => msg.id !== tempId), {
        id: String(m.id),
        text: m.message,
        authorName: m.authorName,
        authorId: m.userId,
        createdAt: m.createdAt,
        attachmentUrl: m.attachmentUrl ?? null,
        attachmentName: m.attachmentName ?? null,
        attachmentType: m.attachmentType ?? null,
        attachmentSize: m.attachmentSize ?? null,
        linkedType: m.linkedType ?? null,
        linkedId: m.linkedId ?? null,
        linkedTitle: m.linkedTitle ?? null,
        linkedColumn: m.linkedColumn ?? null,
      }]);
      if (draft.file) {
        setFile(null);
        setPreviewUrl(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    } catch {
      rollback('Could not send message. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  const attachDroppedOrPickedFile = (picked: File | null) => {
    if (!picked) return;
    if (picked.size > 25 * 1024 * 1024) {
      setUploadError('File too large. Max 25MB.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setUploadError(null);
    setFile(picked);
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0] || null;
    attachDroppedOrPickedFile(picked);
  };

  const clearFile = () => {
    setFile(null);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const linkSource = linkTab === 'task' ? tasks : notes;
  const filteredLinkSource = useMemo(() => {
    const query = linkSearch.trim().toLowerCase();
    if (!query) return linkSource.slice(0, 60);
    return linkSource.filter(item => item.title.toLowerCase().includes(query)).slice(0, 60);
  }, [linkSource, linkSearch]);

  const openLinkedItem = (msg: ConversationMessage) => {
    if (!msg.linkedId) return;
    if (msg.linkedType === 'note') onOpenNote?.(msg.linkedId);
    else onOpenTask?.(msg.linkedId);
  };

  const [isDropTarget, setIsDropTarget] = useState(false);
  const [dropHintKind, setDropHintKind] = useState<'file' | 'planner' | 'invalid'>('planner');

  // Only this project's own tasks and notes may be dropped into its chat.
  const isProjectItem = useCallback((type: 'task' | 'note', id: string | number, itemProjectId?: number | null) => {
    if (!projectId) return false;
    if (itemProjectId !== undefined && itemProjectId !== null && Number(itemProjectId) === Number(projectId)) return true;
    // The item may carry no / a stale projectId (e.g. dragged from the Tasks
    // page) while still being one of this project's tasks or notes.
    const list = type === 'note' ? notes : tasks;
    return list.some(item => String(item.id) === String(id));
  }, [projectId, notes, tasks]);

  // While any task/note drag is in progress, outline the chat as a drop target
  // (green when the item belongs here, red when it doesn't).
  const [dragCandidate, setDragCandidate] = useState<DraggedPlannerItem | null>(() => getActiveDraggedPlannerItem());
  useEffect(() => {
    const onState = (ev: Event) => {
      const item = ((ev as CustomEvent).detail?.item ?? null) as DraggedPlannerItem | null;
      setDragCandidate(item);
      if (!item) setIsDropTarget(false);
    };
    window.addEventListener(PLANNER_DRAG_STATE_EVENT, onState);
    return () => window.removeEventListener(PLANNER_DRAG_STATE_EVENT, onState);
  }, []);
  const dragCandidateValid = dragCandidate ? isProjectItem(dragCandidate.type, dragCandidate.id, dragCandidate.projectId) : false;
  const dragRingClass = dragCandidate && !isDropTarget
    ? (dragCandidateValid ? 'ring-2 ring-primary/50 ring-offset-1 ring-offset-background' : 'ring-1 ring-destructive/30')
    : '';
  const dragBadge = dragCandidate && !isDropTarget ? (
    <div
      className={cn(
        'pointer-events-none absolute left-1/2 top-14 z-30 -translate-x-1/2 rounded-full px-3 py-1 text-[11px] font-semibold shadow-md animate-fade-in whitespace-nowrap max-w-[90%] truncate',
        dragCandidateValid ? 'bg-primary text-primary-foreground' : 'bg-destructive/90 text-destructive-foreground',
      )}
    >
      {dragCandidateValid ? 'Drop here to share' : 'Not in this project'}
    </div>
  ) : null;

  const rejectForeignItem = useCallback(() => {
    toast({
      title: 'Not in this project',
      description: `Only tasks and notes in ${projectName} can be dropped into its chat.`,
      variant: 'destructive',
    });
  }, [projectName]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const onPointerHover = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as {
        item: DraggedPlannerItem | null;
        target: HTMLElement | null;
      } | undefined;
      if (!detail?.item || !detail.target || detail.target !== rootRef.current) {
        setIsDropTarget(false);
        return;
      }
      const valid = isProjectItem(detail.item.type, detail.item.id, detail.item.projectId);
      setDropHintKind(valid ? 'planner' : 'invalid');
      setIsDropTarget(true);
    };

    const onPointerDrop = (ev: Event) => {
      const item = (ev as CustomEvent).detail as DraggedPlannerItem | undefined;
      setIsDropTarget(false);
      if (!item) return;
      if (!isProjectItem(item.type, item.id, item.projectId)) {
        rejectForeignItem();
        return;
      }
      void postLinkedCardRef.current({
        type: item.type,
        id: String(item.id),
        title: String(item.title || (item.type === 'note' ? 'Untitled note' : 'Untitled task')),
        column: item.column ? String(item.column) : undefined,
      });
    };

    window.addEventListener(PLANNER_DRAG_HOVER_EVENT, onPointerHover);
    el.addEventListener(PLANNER_CHAT_DROP_EVENT, onPointerDrop);
    return () => {
      window.removeEventListener(PLANNER_DRAG_HOVER_EVENT, onPointerHover);
      el.removeEventListener(PLANNER_CHAT_DROP_EVENT, onPointerDrop);
    };
  }, [isProjectItem, rejectForeignItem, mode]);

  const handleDragOver = (e: React.DragEvent) => {
    const types = Array.from(e.dataTransfer?.types || []);
    const activeItem = getActiveDraggedPlannerItem();
    if (activeItem && !isProjectItem(activeItem.type, activeItem.id, activeItem.projectId)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
      if (dropHintKind !== 'invalid') setDropHintKind('invalid');
      if (!isDropTarget) setIsDropTarget(true);
      return;
    }
    const hasFiles = types.includes('Files');
    const hasPlanner =
      types.includes('application/x-planner-item') ||
      Boolean(activeItem) ||
      types.includes('text/plain');
    if (!hasFiles && !hasPlanner) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const nextKind: 'file' | 'planner' = hasFiles && !activeItem ? 'file' : 'planner';
    if (dropHintKind !== nextKind) setDropHintKind(nextKind);
    if (!isDropTarget) setIsDropTarget(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDropTarget(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDropTarget(false);

    // 1. OS / Desktop file drop
    const droppedFiles = e.dataTransfer?.files;
    if (droppedFiles && droppedFiles.length > 0) {
      attachDroppedOrPickedFile(droppedFiles[0]);
      setActiveDraggedPlannerItem(null);
      return;
    }
    if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
      for (const item of Array.from(e.dataTransfer.items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) {
            attachDroppedOrPickedFile(f);
            setActiveDraggedPlannerItem(null);
            return;
          }
        }
      }
    }

    // 2. Task or Note cross-pane / split-screen drop (dataTransfer OR active memory fallback)
    const activeFallback = getActiveDraggedPlannerItem();
    setActiveDraggedPlannerItem(null);
    const rawData =
      e.dataTransfer?.getData('application/x-planner-item') ||
      e.dataTransfer?.getData('text/plain') ||
      '';
    if (activeFallback && !isProjectItem(activeFallback.type, activeFallback.id, activeFallback.projectId)) {
      rejectForeignItem();
      return;
    }

    if (rawData) {
      try {
        const parsed = JSON.parse(rawData);
        if (parsed && (parsed.type === 'task' || parsed.type === 'note') && parsed.id) {
          if (!isProjectItem(parsed.type, parsed.id, parsed.projectId)) {
            rejectForeignItem();
            return;
          }
          void postLinkedCard({
            type: parsed.type,
            id: String(parsed.id),
            title: String(parsed.title || (parsed.type === 'note' ? 'Untitled note' : 'Untitled task')),
            column: parsed.column ? String(parsed.column) : undefined,
          });
          return;
        }
      } catch {
        const query = rawData.trim().toLowerCase();
        const matchedTask = tasks.find(t => t.title.toLowerCase() === query);
        if (matchedTask) {
          void postLinkedCard({ type: 'task', id: String(matchedTask.id), title: matchedTask.title, column: matchedTask.columnName });
          return;
        }
        const matchedNote = notes.find(n => n.title.toLowerCase() === query);
        if (matchedNote) {
          void postLinkedCard({ type: 'note', id: String(matchedNote.id), title: matchedNote.title });
          return;
        }
        if (query) {
          rejectForeignItem();
        }
      }
    }

    if (activeFallback) {
      if (!isProjectItem(activeFallback.type, activeFallback.id, activeFallback.projectId)) {
        rejectForeignItem();
        return;
      }
      void postLinkedCard({
        type: activeFallback.type,
        id: String(activeFallback.id),
        title: String(activeFallback.title || (activeFallback.type === 'note' ? 'Untitled note' : 'Untitled task')),
        column: activeFallback.column ? String(activeFallback.column) : undefined,
      });
    }
  };

  const dropOverlay = isDropTarget && (
    <div
      className={cn(
        'absolute inset-0 z-30 border-2 border-dashed rounded-2xl flex flex-col items-center justify-center pointer-events-none backdrop-blur-[1px] transition-all animate-fade-in px-4 text-center',
        dropHintKind === 'invalid'
          ? 'bg-destructive/10 border-destructive/70'
          : 'bg-primary/15 border-primary',
      )}
    >
      <div
        className={cn(
          'p-3 rounded-full bg-card shadow-lg mb-2',
          dropHintKind === 'invalid' ? 'text-destructive' : 'text-primary',
        )}
      >
        {dropHintKind === 'invalid' ? (
          <AlertTriangle className="w-6 h-6" />
        ) : dropHintKind === 'file' ? (
          <Upload className="w-6 h-6 animate-bounce" />
        ) : (
          <Link2 className="w-6 h-6 animate-pulse" />
        )}
      </div>
      <span className={cn('text-sm font-semibold', dropHintKind === 'invalid' ? 'text-destructive' : 'text-foreground')}>
        {dropHintKind === 'invalid'
          ? 'Not in this project'
          : dropHintKind === 'file'
            ? 'Drop file to attach'
            : 'Drop to share link card'}
      </span>
      <span className="text-[11px] text-muted-foreground mt-0.5">
        {dropHintKind === 'invalid'
          ? `Only tasks and notes assigned to ${projectName} can be dropped here`
          : dropHintKind === 'file'
            ? 'Images, PDF, Office docs, TXT (max 25MB)'
            : `Posts a link card into ${projectName}`}
      </span>
    </div>
  );

  const header = (
    <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-border flex-shrink-0">
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {isFloating ? (
          <>
            <button
              type="button"
              onPointerDown={event => startDrag('nw', event)}
              onLostPointerCapture={event => endDrag(event.nativeEvent)}
              onKeyDown={event => adjustWindowWithKeyboard('nw', event)}
              title="Drag the top-left corner to resize; arrow keys adjust size"
              aria-label="Resize chat from top left"
              className="flex h-7 w-7 flex-shrink-0 cursor-nwse-resize touch-none items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Scaling className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onPointerDown={event => startDrag('move', event)}
              onLostPointerCapture={event => endDrag(event.nativeEvent)}
              onKeyDown={event => adjustWindowWithKeyboard('move', event)}
              title="Drag to move or drop onto the right dock"
              aria-label="Move chat window"
              className="flex h-7 w-7 flex-shrink-0 cursor-move touch-none items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </button>
          </>
        ) : mode === 'docked' && onModeChange ? (
          <button
            type="button"
            onPointerDown={startDockedDragOut}
            title="Drag left out of dock to float chat window"
            aria-label="Drag docked chat out"
            className="flex h-7 w-7 flex-shrink-0 cursor-grab active:cursor-grabbing touch-none items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
        ) : mode === 'inline' && (onPopOutToSide || onModeChange) ? (
          <button
            type="button"
            onPointerDown={startInlineMoveDrag}
            title="Click or drag into the side chat"
            aria-label="Move chat to side panel"
            className="flex h-7 flex-shrink-0 cursor-grab active:cursor-grabbing touch-none items-center gap-1 rounded-lg border border-border/70 bg-muted/50 px-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <GripVertical className="h-3.5 w-3.5" />
            <span>Move</span>
          </button>
        ) : null}
        <div className="w-8 h-8 rounded-full bg-label-pink/15 flex items-center justify-center flex-shrink-0">
          <MessageCircle className="w-4 h-4 text-label-pink" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground truncate">Project Chat</h3>
          <p className="text-xs text-muted-foreground truncate">
            {projectName} · {messages.length} {messages.length === 1 ? 'message' : 'messages'}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 flex-shrink-0" onPointerDown={event => event.stopPropagation()}>
        {onModeChange && (
          <button
            onClick={() => onModeChange(mode === 'docked' ? 'floating' : 'docked')}
            title={mode === 'docked' ? 'Float the chat window' : 'Dock the chat to the side'}
            aria-label={mode === 'docked' ? 'Float the chat window' : 'Dock the chat to the side'}
            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
          >
            {mode === 'docked' ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
          </button>
        )}
        {onClose && (
          <button onClick={onClose} title="Close chat" className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  const messageList = (
    <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 min-h-0">
      {messages.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-full gap-3 text-center py-10">
          <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center">
            <MessageCircle className="w-7 h-7 text-muted-foreground/50" />
          </div>
          <p className="text-sm font-medium text-foreground">No messages yet</p>
          <p className="text-xs text-muted-foreground max-w-xs">Start the conversation with your project team. Share updates, ask questions, or leave notes.</p>
        </div>
      ) : (
        messages.map(msg => {
          const isMe = msg.authorId === currentUserId;
          const hasAttachment = Boolean(msg.attachmentUrl && msg.attachmentName);
          const hasLink = Boolean(msg.linkedType && msg.linkedTitle);
          return (
            <div key={msg.id} className={`flex flex-col gap-0.5 ${isMe ? 'items-end' : 'items-start'}`}>
              <span className="text-[10px] text-muted-foreground px-1">{msg.authorName}</span>
              <div className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed break-words ${
                isMe ? 'bg-primary text-primary-foreground rounded-tr-sm' : 'bg-muted text-foreground rounded-tl-sm'
              }`}>
                {msg.text && <div className="whitespace-pre-wrap break-words">{msg.text}</div>}

                {hasLink && (
                  <button
                    onClick={() => openLinkedItem(msg)}
                    title={msg.linkedTitle ? `Open ${msg.linkedType}: ${msg.linkedTitle}` : 'Open linked item'}
                    className={cn(
                      'mt-1.5 flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition-colors',
                      isMe ? 'bg-white/15 hover:bg-white/25' : 'bg-background border border-border hover:bg-muted',
                    )}
                  >
                    {msg.linkedType === 'note'
                      ? <StickyNote className="h-3.5 w-3.5 flex-shrink-0 opacity-80" />
                      : <CheckSquare className="h-3.5 w-3.5 flex-shrink-0 opacity-80" />}
                    <span className="min-w-0 flex-1">
                      <span className="block text-[10px] uppercase tracking-wide opacity-70">{msg.linkedType}</span>
                      <span className="block text-xs font-semibold truncate">{msg.linkedTitle}</span>
                    </span>
                    {msg.linkedColumn && <span className="text-[10px] opacity-70 flex-shrink-0">{msg.linkedColumn}</span>}
                  </button>
                )}

                {hasAttachment && (
                  <div className="mt-1.5">
                    {isImageMessage(msg) ? (
                      <div className="block">
                        <button onClick={() => setLightbox({ url: msg.attachmentUrl!, name: msg.attachmentName || 'image' })} className="block text-left">
                          <img
                            src={msg.attachmentUrl!}
                            alt={msg.attachmentName || 'image'}
                            loading="eager"
                            decoding="async"
                            // Eager on purpose: a lazy img inside this fixed/overflow-hidden
                            // panel is never intersected, so shared images silently never
                            // load. The chat caps at 200 messages, so the cost is small.
                            className="min-h-[64px] min-w-[48px] max-h-[320px] rounded-xl border border-black/10 object-contain bg-black/5 cursor-zoom-in hover:opacity-90 transition-opacity"
                            style={{ maxWidth: 'min(280px, 100%)' }}
                          />
                        </button>
                        <span className="text-[11px] opacity-75 flex items-center gap-1 mt-1">
                          <ImageIcon className="w-3 h-3" />
                          {msg.attachmentName}{msg.attachmentSize ? ` (${formatBytes(msg.attachmentSize)})` : ''}
                        </span>
                      </div>
                    ) : (
                      <a
                        href={msg.attachmentUrl!}
                        target="_blank"
                        rel="noopener noreferrer"
                        download={msg.attachmentName || undefined}
                        className={cn(
                          'flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium transition-colors',
                          isMe ? 'bg-white/15 hover:bg-white/25' : 'bg-background border border-border hover:bg-muted',
                        )}
                      >
                        <FileText className="h-4 w-4 flex-shrink-0" />
                        <span className="truncate">{msg.attachmentName}</span>
                        {msg.attachmentSize ? <span className="opacity-70 flex-shrink-0">{formatBytes(msg.attachmentSize)}</span> : null}
                        <Download className="h-3.5 w-3.5 ml-auto flex-shrink-0" />
                      </a>
                    )}
                  </div>
                )}
              </div>
              <span className="text-[10px] text-muted-foreground px-1">
                {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                {' · '}
                {new Date(msg.createdAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
              </span>
            </div>
          );
        })
      )}
      <div ref={bottomRef} />
    </div>
  );

  const composer = (
    <div className="p-3 border-t border-border flex-shrink-0">
      {(file || link) && (
        <div className="flex flex-wrap items-center gap-2 mb-2">
          {file && (
            <div className="flex items-center gap-2 bg-muted/50 border border-border rounded-xl px-2.5 py-1.5 max-w-full">
              {previewUrl ? (
                <img src={previewUrl} alt="preview" loading="lazy" decoding="async" className="w-9 h-9 rounded-lg object-cover border border-border flex-shrink-0" />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center flex-shrink-0">
                  <FileText className="h-4 w-4 text-muted-foreground" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium truncate max-w-[160px]">{file.name}</p>
                <p className="text-[10px] text-muted-foreground">{formatBytes(file.size)}</p>
              </div>
              <button onClick={clearFile} className="p-1 hover:bg-muted rounded-lg flex-shrink-0" title="Remove attachment">
                <X className="h-3.5 w-3.5 text-muted-foreground" />
              </button>
            </div>
          )}
          {link && (
            <div className="flex items-center gap-1.5 bg-primary/10 border border-primary/20 rounded-xl px-2.5 py-1.5">
              {link.type === 'note' ? <StickyNote className="h-3.5 w-3.5 text-primary flex-shrink-0" /> : <CheckSquare className="h-3.5 w-3.5 text-primary flex-shrink-0" />}
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wide text-primary/80">{link.type}</p>
                <p className="text-xs font-medium truncate max-w-[160px]">{link.title}</p>
              </div>
              <button onClick={() => setLink(null)} className="p-1 hover:bg-muted/60 rounded-lg flex-shrink-0" title="Remove link">
                <X className="h-3.5 w-3.5 text-primary" />
              </button>
            </div>
          )}
        </div>
      )}

      {uploadError && (
        <p className="mb-2 text-[11px] text-destructive">{uploadError}</p>
      )}

      <div className="flex items-end gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.pdf,.txt,.csv,.md,.zip,.doc,.docx,.xls,.xlsx"
          className="hidden"
          onChange={handleFileSelect}
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={sending}
          title="Attach an image or file"
          className="p-2.5 bg-muted border border-border rounded-2xl hover:bg-muted/70 transition-colors flex-shrink-0 disabled:opacity-50"
        >
          <Paperclip className="h-4 w-4 text-muted-foreground" />
        </button>

        <div className="relative flex-shrink-0" ref={linkPickerRef}>
          <button
            onClick={() => setLinkPickerOpen(open => !open)}
            disabled={sending}
            title="Link a task or note to this message"
            className={cn(
              'p-2.5 border rounded-2xl transition-colors disabled:opacity-50',
              link ? 'bg-primary/10 border-primary/30 text-primary' : 'bg-muted border-border hover:bg-muted/70 text-muted-foreground',
            )}
          >
            <Link2 className="h-4 w-4" />
          </button>

          {linkPickerOpen && (
            <div className="absolute bottom-full left-0 mb-2 w-[300px] max-w-[calc(100vw-48px)] rounded-2xl border border-border bg-card shadow-2xl overflow-hidden z-30">
              <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
                <div className="flex items-center gap-1 rounded-xl bg-muted/60 p-0.5">
                  {(['task', 'note'] as const).map(tab => (
                    <button
                      key={tab}
                      onClick={() => { setLinkTab(tab); setLinkSearch(''); }}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors',
                        linkTab === tab ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {tab === 'task' ? <CheckSquare className="h-3 w-3" /> : <StickyNote className="h-3 w-3" />}
                      {tab === 'task' ? 'Tasks' : 'Notes'}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-2 px-3 py-2 border-b border-border">
                <Search className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />
                <input
                  autoFocus
                  value={linkSearch}
                  onChange={event => setLinkSearch(event.target.value)}
                  placeholder={linkTab === 'task' ? 'Search tasks…' : 'Search notes…'}
                  className="w-full bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                />
              </div>
              <div className="max-h-56 overflow-y-auto p-1.5">
                {filteredLinkSource.length === 0 ? (
                  <p className="px-2.5 py-4 text-center text-[11px] text-muted-foreground">
                    {linkTab === 'task' ? 'No tasks in this project yet.' : 'No notes in this project yet.'}
                  </p>
                ) : (
                  filteredLinkSource.map(item => (
                    <button
                      key={item.id}
                      onClick={() => {
                        setLink({ type: linkTab, id: String(item.id), title: item.title, column: item.columnName });
                        setLinkPickerOpen(false);
                        setLinkSearch('');
                      }}
                      className={cn(
                        'w-full flex items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-muted',
                        link?.id === String(item.id) && link.type === linkTab && 'bg-muted',
                      )}
                    >
                      {linkTab === 'task'
                        ? <CheckSquare className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />
                        : <StickyNote className="h-3.5 w-3.5 text-muted-foreground flex-shrink-0" />}
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-medium truncate">{item.title}</span>
                        {item.columnName ? <span className="block text-[10px] text-muted-foreground truncate">{item.columnName}</span> : null}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <textarea
          value={input}
          onChange={event => setInput(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); handleSend(); }
          }}
          placeholder="Type a message…"
          rows={1}
          className="min-w-0 flex-1 bg-muted/50 border border-border rounded-2xl px-4 py-2.5 text-sm resize-none outline-none focus:border-primary focus:ring-2 focus:ring-primary/10 transition-colors"
          style={{ minHeight: 40, maxHeight: 120 }}
        />
        <button
          onClick={handleSend}
          disabled={!canSend}
          className="p-2.5 bg-primary text-primary-foreground rounded-2xl hover:opacity-90 transition-all disabled:opacity-40 flex-shrink-0"
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </div>
      <p className="text-[10px] text-muted-foreground mt-2 text-center">Messages are shared with all project members.</p>
    </div>
  );

  const lightboxOverlay = lightbox ? (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={() => setLightbox(null)}>
      <div className="relative max-w-[90vw] max-h-[90vh] flex flex-col items-center" onClick={event => event.stopPropagation()}>
        <button onClick={() => setLightbox(null)} className="absolute -top-2 -right-2 p-2 bg-white/10 hover:bg-white/20 rounded-full backdrop-blur-md transition-colors">
          <X className="h-5 w-5 text-white" />
        </button>
        <img src={lightbox.url} alt={lightbox.name} loading="lazy" decoding="async" className="max-w-[90vw] max-h-[85vh] rounded-xl object-contain shadow-2xl" />
        <span className="text-sm text-white/80 mt-3">{lightbox.name}</span>
      </div>
    </div>
  ) : null;

  // Resize affordances for the floating window: corners + edges.
  const resizeHandles = isFloating ? (
    <>
      {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as ChatResizeDirection[]).map(dir => (
        <div
          key={dir}
          aria-hidden="true"
          onPointerDown={event => startDrag(dir, event)}
          onLostPointerCapture={event => endDrag(event.nativeEvent)}
          className={cn(
            'absolute z-10 touch-none',
            dir === 'n' && 'top-0 left-3 right-3 h-1.5 cursor-ns-resize',
            dir === 's' && 'bottom-0 left-3 right-3 h-1.5 cursor-ns-resize',
            dir === 'e' && 'right-0 top-3 bottom-3 w-1.5 cursor-ew-resize',
            dir === 'w' && 'left-0 top-3 bottom-3 w-1.5 cursor-ew-resize',
            dir === 'nw' && 'top-0 left-0 w-4 h-4 cursor-nwse-resize',
            dir === 'se' && 'bottom-0 right-0 w-4 h-4 cursor-nwse-resize',
            dir === 'ne' && 'top-0 right-0 w-4 h-4 cursor-nesw-resize',
            dir === 'sw' && 'bottom-0 left-0 w-4 h-4 cursor-nesw-resize',
          )}
        />
      ))}
    </>
  ) : null;

  const inlineGhostPortal = inlineMoveGhost && typeof document !== 'undefined' ? createPortal(
    <div
      className="fixed z-[130] pointer-events-none rounded-xl border border-primary/50 bg-card/95 backdrop-blur-md px-3 py-2 shadow-2xl flex items-center gap-2 text-xs font-semibold text-foreground"
      style={{ left: inlineMoveGhost.x + 12, top: inlineMoveGhost.y + 12 }}
    >
      <MessageCircle className="w-3.5 h-3.5 text-label-pink" />
      <span>{projectName} Chat — drop on dock or release to pop out</span>
    </div>,
    document.body,
  ) : null;

  if (mode === 'floating') {
    return createPortal(
      <>
        <div
          ref={rootRef}
          data-planner-chat-dropzone="project"
          className={cn('project-chat-window fixed z-50 min-w-0 min-h-0 bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-modal-in transition-shadow duration-150', dragRingClass)}
          style={{
            left: windowRect.x,
            top: windowRect.y,
            width: windowRect.w,
            height: windowRect.h,
            maxWidth: 'calc(100vw - 24px)',
            maxHeight: 'calc(100vh - 24px)',
          }}
          role="dialog"
          aria-label={`${projectName} conversation`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {resizeHandles}
          {isFloating && (
            <svg
              aria-hidden="true"
              viewBox="0 0 10 10"
              className="pointer-events-none absolute bottom-1 right-1 z-20 h-3 w-3 text-muted-foreground/50"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeLinecap="round"
            >
              <path d="M1.5 8.5 8.5 1.5" />
              <path d="M5.5 8.5 8.5 5.5" />
            </svg>
          )}
          {dropOverlay}
          {dragBadge}
          {header}
          {messageList}
          {composer}
        </div>
        {lightboxOverlay}
      </>,
      document.body,
    );
  }

  if (mode === 'docked') {
    return (
      <aside
        ref={rootRef as React.RefObject<HTMLElement>}
        data-planner-chat-dropzone="project"
        className={cn('relative h-full w-full min-w-0 flex flex-col bg-card border-l border-border transition-shadow duration-150', dragRingClass && 'ring-inset', dragRingClass)}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {dropOverlay}
        {dragBadge}
        {header}
        {messageList}
        {composer}
        {lightboxOverlay}
      </aside>
    );
  }

  return (
    <div
      ref={rootRef}
      data-planner-chat-dropzone="project"
      className={cn('relative h-full min-h-[380px] rounded-3xl border border-border bg-card shadow-sm flex flex-col overflow-hidden transition-shadow duration-150', dragRingClass)}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dropOverlay}
      {dragBadge}
      {header}
      {messageList}
      {composer}
      {lightboxOverlay}
      {inlineGhostPortal}
    </div>
  );
};

export default ProjectConversation;

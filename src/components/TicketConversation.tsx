import React, { useEffect, useRef, useState, useCallback } from 'react';
import { notifyToast as appToast } from '@/components/shared/confirmDialog';
import { X, Send, Loader2, Paperclip, Download, Image as ImageIcon, FileText, Scaling, Upload, Headphones, User as UserIcon, CheckCircle2 } from 'lucide-react';
import { format, isSameDay, isToday, isYesterday } from 'date-fns';
import AutoGrowTextarea from '@/components/shared/AutoGrowTextarea';
import { useFileDrop } from '@/lib/chatFiles';

export interface TicketMessage {
  id: number;
  ticketId: number;
  senderId: number;
  senderType: 'user' | 'staff';
  message: string;
  readByUser: boolean;
  readByStaff: boolean;
  createdAt: string;
  senderName: string;
  attachmentUrl?: string | null;
  attachmentName?: string | null;
  attachmentType?: string | null;
  attachmentSize?: number | null;
}

export interface TicketData {
  id: number;
  type: string;
  subject: string;
  status: string;
  staffReplied: boolean;
  createdAt: string;
  userId?: number;
  userName?: string;
}

interface Props {
  ticket: TicketData;
  messages: TicketMessage[];
  viewAs: 'user' | 'admin';
  currentUserName: string;
  onClose: () => void;
  onCloseTicket?: () => void;
  onSendMessage: (text: string, file?: File | null) => Promise<void>;
  onUserNameClick?: () => void;
  sending?: boolean;
  leftPanel?: React.ReactNode;
  /** @deprecated No longer used — full-page expand was removed. Kept for backward compat. */
  expanded?: boolean;
  /** @deprecated No longer used — full-page expand was removed. Kept for backward compat. */
  onToggleExpand?: () => void;
  /** @deprecated No longer used — all chats render as bottom-right modal. Kept for backward compat. */
  embedded?: boolean;
}


export const TicketConversation: React.FC<Props> = ({
  ticket,
  messages,
  viewAs,
  currentUserName,
  onClose,
  onCloseTicket,
  onSendMessage,
  onUserNameClick,
  sending = false,
  leftPanel,
}) => {
  const [input, setInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Resizable bottom-right modal. Drag the top-left handle to resize.
  const [size, setSize] = useState({ w: 400, h: 560 });
  const resizeRef = useRef<{ startX: number; startY: number; startW: number; startH: number } | null>(null);

  const onResizeMove = useCallback((e: PointerEvent) => {
    const s = resizeRef.current;
    if (!s || typeof window === 'undefined') return;
    // Dragging top-left: moving left/up grows, right/down shrinks.
    const dw = s.startX - e.clientX;
    const dh = s.startY - e.clientY;
    const maxW = Math.min(860, window.innerWidth - 32);
    const maxH = Math.min(window.innerHeight - 32, 820);
    const w = Math.max(320, Math.min(maxW, s.startW + dw));
    const h = Math.max(380, Math.min(maxH, s.startH + dh));
    setSize({ w, h });
  }, []);

  const endResize = useCallback(() => {
    resizeRef.current = null;
    try { window.removeEventListener('pointermove', onResizeMove as any); } catch {}
    try { window.removeEventListener('pointerup', endResize as any); } catch {}
    try { document.body.style.userSelect = ''; } catch {}
  }, [onResizeMove]);

  const startResize = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = { startX: e.clientX, startY: e.clientY, startW: size.w, startH: size.h };
    try { document.body.style.userSelect = 'none'; } catch {}
    window.addEventListener('pointermove', onResizeMove as any);
    window.addEventListener('pointerup', endResize as any);
  }, [size, onResizeMove, endResize]);

  useEffect(() => {
    return () => {
      try { window.removeEventListener('pointermove', onResizeMove as any); } catch {}
      try { window.removeEventListener('pointerup', endResize as any); } catch {}
    };
  }, [onResizeMove, endResize]);

  useEffect(() => {
    // Scroll only the message list. scrollIntoView also scrolled the page behind the chat, which made it jump.
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    if (selectedFile && selectedFile.type.startsWith('image/')) {
      const url = URL.createObjectURL(selectedFile);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    } else {
      setPreviewUrl(null);
    }
  }, [selectedFile]);

  const handleSend = async () => {
    const trimmed = input.trim();
    if ((!trimmed && !selectedFile) || sending) return;
    const fileToSend = selectedFile;
    setInput('');
    setSelectedFile(null);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    await onSendMessage(trimmed, fileToSend);
  };

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  const pickFile = useCallback((f: File | null | undefined) => {
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) {
      appToast('File too large. Max 25MB');
      return;
    }
    setSelectedFile(f);
  }, []);
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    pickFile(e.target.files?.[0]);
    e.target.value = '';
  };
  // Paste a screenshot straight into the message box.
  const handlePaste = (e: React.ClipboardEvent) => {
    const file = Array.from(e.clipboardData.files || [])[0];
    if (file) { e.preventDefault(); pickFile(file); }
  };

  const isImageAttachment = (msg: TicketMessage) => {
    const t = msg.attachmentType || '';
    const name = msg.attachmentName || '';
    return t.startsWith('image/') || /\.(jpe?g|png|gif|webp|svg)$/i.test(name);
  };

  const isClosed = ticket.status === 'closed';
  const drop = useFileDrop(files => pickFile(files[0]), { disabled: isClosed || sending });
  const dayLabel = (d: Date) => (isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, 'EEE, MMM d'));
  const isCurrentUserMessage = (msg: TicketMessage) =>
    viewAs === 'user' ? msg.senderType === 'user' : msg.senderType === 'staff';
  const headerLabel = viewAs === 'admin' ? ticket.userName || 'User' : 'Support Team';

  const conversationPanel = (
    <div
      className="bg-card border border-border/60 rounded-2xl shadow-2xl flex flex-col min-h-0 overflow-hidden relative"
      style={{ width: leftPanel ? undefined : size.w, height: size.h, maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 32px)' }}
      {...drop.bind}
    >
      {drop.dragging && (
        <div className="absolute inset-0 z-20 m-2 rounded-xl border-2 border-dashed border-primary bg-primary/10 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2 text-primary pointer-events-none">
          <Upload className="w-6 h-6" />
          <p className="text-sm font-semibold">Drop to attach</p>
        </div>
      )}
      {/* Header: solid band with who you're talking to, the ticket type and status. */}
      <div className="relative bg-primary text-white flex-shrink-0">
        <button
          onPointerDown={startResize}
          title="Drag to resize"
          aria-label="Resize chat window"
          className="absolute top-1.5 left-1.5 z-10 p-1.5 rounded-lg hover:bg-white/15 cursor-nwse-resize text-white/80 hover:text-white transition-colors touch-none"
        >
          <Scaling className="w-3.5 h-3.5" />
        </button>
        <div className="flex items-center justify-between gap-2 pl-9 pr-3 pt-3 pb-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center flex-shrink-0">
              {viewAs === 'admin' ? <UserIcon className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              {viewAs === 'admin' && onUserNameClick ? (
                <button onClick={onUserNameClick} className="block text-sm font-semibold hover:underline truncate">{headerLabel}</button>
              ) : (
                <span className="block text-sm font-semibold truncate">{headerLabel}</span>
              )}
              <span className="block text-[11px] text-white/80">
                {isClosed ? 'Resolved' : viewAs === 'user' ? 'We usually reply within a day' : 'Open ticket'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0">
            {viewAs === 'admin' && onCloseTicket && !isClosed && (
              <button onClick={onCloseTicket} className="inline-flex items-center gap-1 text-xs px-2.5 py-1 bg-white/15 rounded-lg hover:bg-white/25 transition-colors font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" /> Close ticket
              </button>
            )}
            <button onClick={onClose} aria-label="Close chat" className="p-1.5 hover:bg-white/15 rounded-lg transition-colors"><X className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="flex items-center gap-2 px-3 pb-2.5 min-w-0">
          <span className="text-[11px] font-mono text-white/80 flex-shrink-0">#{ticket.id}</span>
          <span className="text-[11px] font-medium capitalize px-2 py-0.5 rounded-md bg-white/20 flex-shrink-0">{ticket.type}</span>
          <p className="text-xs text-white/90 truncate" title={ticket.subject}>{ticket.subject}</p>
        </div>
      </div>
      <div ref={listRef} className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-3 min-h-0 bg-muted/20">
        {messages.length === 0 && <p className="text-xs text-muted-foreground text-center py-4">No messages yet. Say hello!</p>}
        {messages.map((msg, i) => {
          const isMe = isCurrentUserMessage(msg);
          const at = new Date(msg.createdAt);
          const prev = messages[i - 1];
          const newDay = !prev || !isSameDay(new Date(prev.createdAt), at);
          const sameSender = !newDay && prev && prev.senderType === msg.senderType;
          const name = msg.senderName || (msg.senderType === 'staff' ? 'Support' : 'You');
          return (
            <React.Fragment key={msg.id}>
              {newDay && (
                <div className="flex items-center gap-2 py-1" aria-hidden>
                  <span className="h-px flex-1 bg-border" />
                  <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{dayLabel(at)}</span>
                  <span className="h-px flex-1 bg-border" />
                </div>
              )}
              <div className={`flex gap-2 ${isMe ? 'flex-row-reverse' : 'flex-row'} ${sameSender ? '-mt-1.5' : ''}`}>
                <span className={`w-7 h-7 rounded-full flex-shrink-0 flex items-center justify-center text-[11px] font-semibold ${sameSender ? 'invisible' : ''} ${isMe ? 'bg-primary/15 text-primary' : 'bg-muted text-foreground/70'}`} aria-hidden>
                  {msg.senderType === 'staff' && viewAs === 'user' ? <Headphones className="w-3.5 h-3.5" /> : name.slice(0, 1).toUpperCase()}
                </span>
                <div className={`flex flex-col gap-0.5 min-w-0 max-w-[78%] ${isMe ? 'items-end' : 'items-start'}`}>
                  {!sameSender && <span className="text-[10px] text-muted-foreground px-1">{name}</span>}
                  <div className={`px-3 py-2 rounded-2xl text-sm shadow-sm ${isMe ? 'bg-primary text-primary-foreground rounded-tr-md' : 'bg-card border border-border/60 text-foreground rounded-tl-md'}`}>
                    {msg.message && <div className="whitespace-pre-wrap break-words">{msg.message}</div>}
                    {msg.attachmentUrl && (
                      <div className={msg.message ? 'mt-2' : ''}>
                        {isImageAttachment(msg) ? (
                          <div className="block">
                            <button onClick={() => setLightbox({ url: msg.attachmentUrl!, name: msg.attachmentName || 'image' })} className="block text-left">
                              <img src={msg.attachmentUrl} alt={msg.attachmentName || 'image'} loading="lazy" decoding="async" className="max-w-[260px] max-h-[300px] rounded-lg border border-white/20 object-contain bg-black/5 cursor-zoom-in hover:opacity-90 transition-opacity" />
                            </button>
                            <span className="text-[11px] opacity-80 flex items-center gap-1 mt-1"><ImageIcon className="w-3 h-3" />{msg.attachmentName} {msg.attachmentSize ? `(${(msg.attachmentSize / 1024).toFixed(1)}KB)` : ''}</span>
                          </div>
                        ) : (
                          <a href={msg.attachmentUrl} target="_blank" rel="noopener noreferrer" download={msg.attachmentName || undefined} className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium ${isMe ? 'bg-white/15 text-white hover:bg-white/20' : 'bg-background border border-border hover:bg-muted'} transition-colors`}>
                            <FileText className="w-4 h-4 flex-shrink-0" /><span className="truncate">{msg.attachmentName || 'File'}</span>{msg.attachmentSize && <span className="opacity-70">({(msg.attachmentSize / 1024).toFixed(1)}KB)</span>}<Download className="w-3.5 h-3.5 ml-auto flex-shrink-0" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] text-muted-foreground px-1">{format(at, 'HH:mm')}</span>
                </div>
              </div>
            </React.Fragment>
          );
        })}
        <div ref={bottomRef} />
      </div>
      <div className="p-3 border-t border-border flex-shrink-0 bg-card">
        {isClosed ? (
          <p className="text-xs text-center text-muted-foreground py-1">This ticket is resolved. Open a new request if you need more help.</p>
        ) : (
          <div className="space-y-2">
            {selectedFile && (
              <div className="flex items-center gap-2 bg-muted/50 border border-border rounded-xl px-3 py-2">
                {previewUrl ? <img src={previewUrl} alt="preview" loading="lazy" decoding="async" className="w-10 h-10 rounded-lg object-cover border border-border" /> : <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center"><FileText className="w-5 h-5 text-muted-foreground" /></div>}
                <div className="min-w-0 flex-1"><p className="text-xs font-medium truncate">{selectedFile.name}</p><p className="text-[11px] text-muted-foreground">{(selectedFile.size / 1024).toFixed(1)}KB</p></div>
                <button onClick={() => { setSelectedFile(null); setPreviewUrl(null); if (fileInputRef.current) fileInputRef.current.value=''; }} aria-label="Remove attachment" className="p-1 hover:bg-muted rounded-lg"><X className="w-4 h-4 text-muted-foreground" /></button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <input ref={fileInputRef} type="file" accept="image/*,.pdf,.txt,.csv,.md,.zip,.doc,.docx" className="hidden" onChange={handleFileSelect} />
              <button onClick={() => fileInputRef.current?.click()} disabled={sending} className="p-2.5 bg-muted border border-border rounded-xl hover:bg-muted/80 transition-colors flex-shrink-0" title="Attach image or file (or drag one in)" aria-label="Attach a file"><Paperclip className="w-4 h-4 text-muted-foreground" /></button>
              <AutoGrowTextarea
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKey}
                onPaste={handlePaste}
                placeholder="Type a message…"
                aria-label="Message"
                rows={1}
                maxHeight={180}
                className="flex-1 bg-muted/50 border border-border rounded-xl px-3 py-2 text-sm leading-5 outline-none focus:border-primary transition-colors"
              />
              <button onClick={handleSend} disabled={(!input.trim() && !selectedFile) || sending} aria-label="Send" className="bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-55 transition-colors p-2.5 rounded-xl flex-shrink-0">{sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}</button>
            </div>
            <p className="text-[10px] text-muted-foreground">Enter to send · Shift+Enter for a new line · Drop or paste a file to attach</p>
          </div>
        )}
      </div>
    </div>
  );

  const lightboxOverlay = lightbox ? (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80" onClick={() => setLightbox(null)}>
      <div className="relative max-w-[90vw] max-h-[90vh] flex flex-col items-center" onClick={e => e.stopPropagation()}>
        <button onClick={() => setLightbox(null)} className="absolute -top-2 -right-2 p-2 bg-white/10 hover:bg-white/20 rounded-full transition-colors">
          <X className="w-5 h-5 text-white" />
        </button>
        <img src={lightbox.url} alt={lightbox.name} loading="lazy" decoding="async" className="max-w-[90vw] max-h-[85vh] rounded-xl object-contain shadow-2xl" />
        <span className="text-sm text-white/80 mt-3">{lightbox.name}</span>
      </div>
    </div>
  ) : null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const totalW = leftPanel ? Math.min(size.w + 420, vw - 32) : size.w;

  return (
    <>
      {/* Clicking outside the modal closes it */}
      <div className="fixed inset-0 z-40" onClick={onClose} aria-hidden="true" />
      <div
        className="fixed bottom-4 right-4 z-50 flex gap-3 items-end"
        style={{ maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 32px)' }}
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-label={`Ticket #${ticket.id} chat`}
      >
        {leftPanel && (
          <div
            className="hidden sm:flex bg-card border border-border/60 rounded-xl shadow-lg flex-col overflow-hidden flex-shrink-0"
            style={{ width: 380, height: size.h, maxHeight: 'calc(100vh - 32px)' }}
          >
            {leftPanel}
          </div>
        )}
        <div style={{ width: leftPanel ? size.w : totalW, maxWidth: 'calc(100vw - 32px)' }} className="flex-shrink-0">
          {conversationPanel}
        </div>
      </div>
      {lightboxOverlay}
    </>
  );
};

export default TicketConversation;

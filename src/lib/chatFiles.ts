import { useCallback, useRef, useState } from 'react';
import type React from 'react';

/** True when a drag carries files from the desktop / file manager. */
export function dragHasFiles(e: React.DragEvent | DragEvent): boolean {
  const types = e.dataTransfer?.types;
  return !!types && Array.from(types).includes('Files');
}

/**
 * Drag-and-drop files onto a chat box. Spread `bind` on the drop area and
 * render an overlay while `dragging` is true. Only file drags are handled, so
 * task/note drags and text selections keep working as before.
 */
export function useFileDrop(onFiles: (files: File[]) => void, opts: { disabled?: boolean } = {}) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const onDragEnter = useCallback((e: React.DragEvent) => {
    if (opts.disabled || !dragHasFiles(e)) return;
    e.preventDefault();
    depth.current += 1;
    setDragging(true);
  }, [opts.disabled]);
  const onDragOver = useCallback((e: React.DragEvent) => {
    if (opts.disabled || !dragHasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, [opts.disabled]);
  const onDragLeave = useCallback((e: React.DragEvent) => {
    if (!dragHasFiles(e)) return;
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setDragging(false);
  }, []);
  const onDrop = useCallback((e: React.DragEvent) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    depth.current = 0;
    setDragging(false);
    if (opts.disabled) return;
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) onFiles(files);
  }, [onFiles, opts.disabled]);
  return { dragging, bind: { onDragEnter, onDragOver, onDragLeave, onDrop } };
}

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|xml|html?|css|js|jsx|ts|tsx|py|java|c|cpp|h|cs|go|rb|php|rs|swift|kt|sql|ya?ml|toml|ini|log|sh|bat|ps1|env\.example)$/i;

/** Whether a file's contents can be read as plain text for the AI. */
export function isTextFile(f: File): boolean {
  return f.type.startsWith('text/') || /json|xml|javascript|typescript|csv|yaml/.test(f.type) || TEXT_EXT.test(f.name);
}

export interface ChatAttachmentPayload { name: string; type: string; size: number; text?: string }

/** Reads attached files for the AI: text files with their (trimmed) content, others by name only. */
export async function readChatAttachments(files: File[], maxChars = 12000): Promise<ChatAttachmentPayload[]> {
  return Promise.all(files.slice(0, 5).map(async f => {
    const base = { name: f.name, type: f.type || 'application/octet-stream', size: f.size };
    if (!isTextFile(f) || f.size > 2_000_000) return base;
    try {
      const text = await f.text();
      return { ...base, text: text.length > maxChars ? text.slice(0, maxChars) + '\n…(trimmed)' : text };
    } catch {
      return base;
    }
  }));
}

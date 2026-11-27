import { useCallback, useEffect, useState } from 'react';

interface UseResizablePanelWidthOptions {
  storageKey: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  side: 'left' | 'right';
}

/**
 * Shared persisted drag-to-resize state for horizontal sidebars & docked panels.
 * `side === 'left'` puts the grip on the right edge (widening rightward);
 * `side === 'right'` puts the grip on the left edge (widening leftward).
 */
export function useResizablePanelWidth({
  storageKey,
  defaultWidth,
  minWidth,
  maxWidth,
  side,
}: UseResizablePanelWidthOptions) {
  const clampWidth = useCallback(
    (w: number) => {
      const upper = Math.max(minWidth, maxWidth);
      return Math.round(Math.max(minWidth, Math.min(upper, w)));
    },
    [minWidth, maxWidth],
  );

  const readStored = useCallback((key: string) => {
    if (typeof window === 'undefined') return defaultWidth;
    try {
      const raw = Number(localStorage.getItem(key));
      if (Number.isFinite(raw) && raw > 0) return raw;
    } catch {}
    return defaultWidth;
  }, [defaultWidth]);

  const [width, setWidth] = useState<number>(() => readStored(storageKey));
  const [loadedKey, setLoadedKey] = useState(storageKey);
  const [isResizing, setIsResizing] = useState(false);

  // The key can change after mount (e.g. the signed-in user loads). Re-read the
  // saved width for the new key instead of overwriting it with the old value.
  if (loadedKey !== storageKey) {
    setLoadedKey(storageKey);
    setWidth(readStored(storageKey));
  }

  const clampedWidth = clampWidth(width);

  useEffect(() => {
    if (loadedKey !== storageKey || isResizing) return;
    try {
      localStorage.setItem(storageKey, String(clampedWidth));
    } catch {}
  }, [storageKey, loadedKey, clampedWidth, isResizing]);

  const startResize = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const startX = event.clientX;
      const startW = clampedWidth;
      const prevSelect = document.body.style.userSelect;
      const prevCursor = document.body.style.cursor;
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';
      setIsResizing(true);

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const delta = side === 'left' ? dx : -dx;
        setWidth(clampWidth(startW + delta));
      };

      const onUp = () => {
        setIsResizing(false);
        document.body.style.userSelect = prevSelect;
        document.body.style.cursor = prevCursor;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [clampedWidth, clampWidth, side],
  );

  const resetWidth = useCallback(() => {
    setWidth(clampWidth(defaultWidth));
  }, [clampWidth, defaultWidth]);

  return { width: clampedWidth, startResize, resetWidth, isResizing };
}

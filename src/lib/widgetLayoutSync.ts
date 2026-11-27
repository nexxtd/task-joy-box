import { useCallback, useEffect, useRef } from 'react';
import { toast } from '@/hooks/use-toast';
import { tt } from '@/i18n/translations';
import {
  clearLayoutCustomization,
  hasLayoutCustomizationFlag,
  markLayoutCustomized,
} from '@/lib/widgetDefaults';

/**
 * Server persistence for widget grid layouts.
 *
 * localStorage stays the instant first-paint copy; the server
 * (/api/dashboard/layouts/:key) is the cross-device source of truth.
 * Only user-driven changes are uploaded (call `markUserChange` right before
 * the setLayout that applies them). A failed save rolls back to the last
 * layout the server confirmed and shows an error toast.
 */
export interface ServerLayoutResponse<T> {
  layout: T[] | null;
  customized: boolean;
  updatedAt: string | null;
}

export async function fetchServerLayout<T>(serverKey: string): Promise<ServerLayoutResponse<T> | null> {
  try {
    const res = await fetch(`/api/dashboard/layouts/${encodeURIComponent(serverKey)}`, { credentials: 'include' });
    if (!res.ok) return null;
    return (await res.json()) as ServerLayoutResponse<T>;
  } catch {
    return null;
  }
}

export async function saveServerLayout<T>(serverKey: string, layout: T[], customized: boolean): Promise<boolean> {
  try {
    const res = await fetch(`/api/dashboard/layouts/${encodeURIComponent(serverKey)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ layout, customized }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

interface LayoutLike { id: string; type: string; col: number; row: number; w: number; h: number }

export interface UseServerLayoutSyncOptions<T extends LayoutLike> {
  /** Server key; when undefined syncing is disabled (local-only grid). */
  serverKey?: string;
  /** localStorage key the grid already uses (customization flag lives next to it). */
  storageKey: string;
  layout: T[];
  setLayout: (next: T[]) => void;
  /** True once the grid has hydrated from localStorage for `storageKey`. */
  loaded: boolean;
  /** Drops unknown widget types and packs geometry; return null to ignore the payload. */
  sanitize: (raw: T[]) => T[] | null;
  debounceMs?: number;
}

export function useServerLayoutSync<T extends LayoutLike>({
  serverKey,
  storageKey,
  layout,
  setLayout,
  loaded,
  sanitize,
  debounceMs = 500,
}: UseServerLayoutSyncOptions<T>) {
  const pendingRef = useRef(false);
  const userChangedRef = useRef(false);
  const lastSavedRef = useRef<T[] | null>(null);
  const timerRef = useRef<number | null>(null);
  const latestRef = useRef<T[]>(layout);
  const sanitizeRef = useRef(sanitize);
  sanitizeRef.current = sanitize;
  const setLayoutRef = useRef(setLayout);
  setLayoutRef.current = setLayout;
  latestRef.current = layout;

  // Hydrate from the server once per key, without clobbering edits made meanwhile.
  useEffect(() => {
    if (!serverKey || !loaded) return;
    let cancelled = false;
    userChangedRef.current = false;
    lastSavedRef.current = null;
    void fetchServerLayout<T>(serverKey).then(remote => {
      if (cancelled || !remote) return;
      if (Array.isArray(remote.layout)) {
        const clean = sanitizeRef.current(remote.layout);
        if (!clean) return;
        lastSavedRef.current = clean;
        if (userChangedRef.current) return;
        if (remote.customized) markLayoutCustomized(storageKey);
        else clearLayoutCustomization(storageKey);
        // An uncustomized server copy just mirrors an old default: keep the
        // (possibly newer) local default instead of resurrecting it.
        if (remote.customized) setLayoutRef.current(clean);
        return;
      }
      // Nothing on the server yet: migrate a customized local layout up.
      if (hasLayoutCustomizationFlag(storageKey) && !userChangedRef.current) {
        const local = latestRef.current;
        void saveServerLayout(serverKey, local, true).then(ok => { if (ok) lastSavedRef.current = local; });
      }
    });
    return () => { cancelled = true; };
  }, [serverKey, storageKey, loaded]);

  useEffect(() => {
    if (!serverKey || !pendingRef.current) return;
    pendingRef.current = false;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const snapshot = latestRef.current;
      const customized = hasLayoutCustomizationFlag(storageKey);
      void saveServerLayout(serverKey, snapshot, customized).then(ok => {
        if (ok) {
          lastSavedRef.current = snapshot;
          return;
        }
        // Only roll back if nothing newer was applied while the request ran.
        if (latestRef.current === snapshot && lastSavedRef.current) {
          setLayoutRef.current(lastSavedRef.current);
        }
        toast({
          title: tt("Couldn't save layout"),
          description: tt('Your last widget change was undone. Check your connection and try again.'),
          variant: 'destructive',
        });
      });
    }, debounceMs);
  }, [layout, serverKey, storageKey, debounceMs]);

  useEffect(() => () => { if (timerRef.current) window.clearTimeout(timerRef.current); }, []);

  /** Call right before a user-driven setLayout so the result is uploaded. */
  const markUserChange = useCallback(() => {
    userChangedRef.current = true;
    pendingRef.current = true;
    if (lastSavedRef.current === null) lastSavedRef.current = latestRef.current;
  }, []);

  return { markUserChange };
}

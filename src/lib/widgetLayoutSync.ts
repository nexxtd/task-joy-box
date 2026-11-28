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
 * the setLayout that applies them). A failed save keeps the local layout,
 * leaves it marked unsynced and retries on the next load.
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

export async function saveServerLayout<T>(serverKey: string, layout: T[], customized: boolean, keepalive = false): Promise<boolean> {
  try {
    const res = await fetch(`/api/dashboard/layouts/${encodeURIComponent(serverKey)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ layout, customized }),
      // keepalive lets a flush issued while the page unloads still reach the server.
      ...(keepalive ? { keepalive: true } : {}),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const UNSYNCED_SUFFIX = '__unsynced';

/** True when the local layout has user changes the server has not confirmed yet. */
export function hasUnsyncedLayout(storageKey: string): boolean {
  try { return localStorage.getItem(`${storageKey}${UNSYNCED_SUFFIX}`) === '1'; } catch { return false; }
}

function setUnsyncedLayout(storageKey: string, unsynced: boolean): void {
  try {
    if (unsynced) localStorage.setItem(`${storageKey}${UNSYNCED_SUFFIX}`, '1');
    else localStorage.removeItem(`${storageKey}${UNSYNCED_SUFFIX}`);
  } catch { /* ignore quota / private mode */ }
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

/**
 * localStorage is the durable local copy and is never rolled back: a user
 * change is marked "unsynced" until the server confirms it. While a change is
 * unsynced, hydration pushes the local layout up instead of letting an older
 * server copy overwrite it (this used to reset layouts after a refresh when a
 * debounced save was lost on unmount/reload or the save request failed).
 */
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
  const timerRef = useRef<number | null>(null);
  const latestRef = useRef<T[]>(layout);
  const sanitizeRef = useRef(sanitize);
  sanitizeRef.current = sanitize;
  const setLayoutRef = useRef(setLayout);
  setLayoutRef.current = setLayout;
  latestRef.current = layout;
  const keysRef = useRef({ serverKey, storageKey, loaded });
  keysRef.current = { serverKey, storageKey, loaded };
  const warnedRef = useRef(false);

  const pushNow = useCallback((keepalive = false) => {
    const { serverKey: key, storageKey: sKey, loaded: isLoaded } = keysRef.current;
    if (!key || !isLoaded) return;
    const snapshot = latestRef.current;
    const customized = hasLayoutCustomizationFlag(sKey);
    void saveServerLayout(key, snapshot, customized, keepalive).then(ok => {
      if (ok) {
        // Only clear the flag if nothing newer was applied while the request ran.
        if (latestRef.current === snapshot && !timerRef.current) setUnsyncedLayout(sKey, false);
        return;
      }
      if (keepalive || warnedRef.current) return;
      warnedRef.current = true;
      toast({
        title: tt("Couldn't sync layout"),
        description: tt('Your layout is saved on this device and will sync when the connection is back.'),
      });
    });
  }, []);

  // Hydrate from the server once per key, without clobbering edits made meanwhile.
  useEffect(() => {
    if (!serverKey || !loaded) return;
    let cancelled = false;
    userChangedRef.current = false;
    void fetchServerLayout<T>(serverKey).then(remote => {
      if (cancelled || !remote) return;
      // Local changes the server never confirmed win over the server copy.
      if (userChangedRef.current || hasUnsyncedLayout(storageKey)) {
        if (!userChangedRef.current) pushNow();
        return;
      }
      if (Array.isArray(remote.layout)) {
        const clean = sanitizeRef.current(remote.layout);
        if (!clean) return;
        if (remote.customized) markLayoutCustomized(storageKey);
        else clearLayoutCustomization(storageKey);
        // An uncustomized server copy just mirrors an old default: keep the
        // (possibly newer) local default instead of resurrecting it.
        if (remote.customized) setLayoutRef.current(clean);
        return;
      }
      // Nothing on the server yet: migrate a customized local layout up.
      if (hasLayoutCustomizationFlag(storageKey)) pushNow();
    });
    return () => { cancelled = true; };
  }, [serverKey, storageKey, loaded, pushNow]);

  useEffect(() => {
    if (!serverKey || !pendingRef.current) return;
    pendingRef.current = false;
    setUnsyncedLayout(storageKey, true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      pushNow();
    }, debounceMs);
  }, [layout, serverKey, storageKey, debounceMs, pushNow]);

  // Flush a pending debounced save instead of dropping it when the page is
  // left (unmount / route change) or the tab is closed or reloaded.
  useEffect(() => {
    const flush = (keepalive: boolean) => {
      if (!timerRef.current) return;
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
      pushNow(keepalive);
    };
    const onPageHide = () => flush(true);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      flush(true);
    };
  }, [pushNow]);

  /** Call right before a user-driven setLayout so the result is uploaded. */
  const markUserChange = useCallback(() => {
    userChangedRef.current = true;
    pendingRef.current = true;
  }, []);

  return { markUserChange };
}

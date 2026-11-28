import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Per-user, per-page list of project ids hidden from the Tasks / Notes pages.
 *
 * - Updates are optimistic: state + localStorage change synchronously on click,
 *   so the section disappears on the same frame (no network wait).
 * - The list is pushed to the server (debounced) so it follows the user to
 *   other devices; a server copy only replaces the local one when there are no
 *   unsynced local edits, so a slow/stale response can never un-hide a project.
 */
export type HiddenProjectsPage = 'tasks' | 'notes';

const storageKey = (page: HiddenProjectsPage, userId: number | string | null | undefined) =>
  `${page}-hidden-projects-${userId ?? 'anon'}`;
const dirtyKey = (key: string) => `${key}-dirty`;

const normalize = (value: unknown): number[] => {
  if (!Array.isArray(value)) return [];
  const out: number[] = [];
  for (const v of value) {
    const n = Number(v);
    if (Number.isFinite(n) && !out.includes(n)) out.push(n);
  }
  return out;
};

const readLocal = (key: string): number[] | null => {
  try {
    const raw = localStorage.getItem(key);
    if (raw == null) return null;
    return normalize(JSON.parse(raw));
  } catch { return null; }
};

const writeLocal = (key: string, ids: number[], dirty: boolean) => {
  try {
    localStorage.setItem(key, JSON.stringify(ids));
    if (dirty) localStorage.setItem(dirtyKey(key), '1');
    else localStorage.removeItem(dirtyKey(key));
  } catch { /* quota / private mode */ }
};

const isDirty = (key: string) => {
  try { return localStorage.getItem(dirtyKey(key)) === '1'; } catch { return false; }
};

const sameIds = (a: number[], b: number[]) => a.length === b.length && a.every(id => b.includes(id));

export function useHiddenProjects(page: HiddenProjectsPage, userId: number | string | null | undefined) {
  const key = storageKey(page, userId);
  const [store, setStore] = useState<{ key: string; ids: number[] }>(() => ({ key, ids: readLocal(key) ?? [] }));
  // Key changed (user resolved / switched): read the new list synchronously in
  // this render instead of waiting for an effect, so there is no flash.
  let current = store;
  if (store.key !== key) {
    current = { key, ids: readLocal(key) ?? [] };
    setStore(current);
  }
  const hiddenProjects = current.ids;

  const versionRef = useRef(0);
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPush = useRef<(() => void) | null>(null);

  const pushToServer = useCallback((ids: number[], pushKey: string) => {
    if (userId == null) return;
    if (pushTimer.current) clearTimeout(pushTimer.current);
    const send = () => {
      pushTimer.current = null;
      pendingPush.current = null;
      const sentVersion = versionRef.current;
      fetch('/api/settings/hidden-projects', {
        method: 'PUT',
        credentials: 'include',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page, ids }),
      }).then(res => {
        // Only clear the dirty flag if nothing changed while the request ran.
        if (res.ok && versionRef.current === sentVersion) {
          try { localStorage.removeItem(dirtyKey(pushKey)); } catch { /* ignore */ }
        }
      }).catch(() => { /* stays dirty; retried on next load */ });
    };
    pendingPush.current = send;
    pushTimer.current = setTimeout(send, 400);
  }, [page, userId]);

  // Flush a pending push when leaving the page / tab.
  useEffect(() => {
    const flush = () => { if (pendingPush.current) { if (pushTimer.current) clearTimeout(pushTimer.current); pendingPush.current(); } };
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
      flush();
    };
  }, [key]);

  // Mirror of the latest list so rapid clicks build on each other without
  // running side effects inside a state updater.
  const idsRef = useRef<{ key: string; ids: number[] }>(current);
  idsRef.current = current;

  const commit = useCallback((updater: (prev: number[]) => number[]) => {
    const base = idsRef.current.key === key ? idsRef.current.ids : (readLocal(key) ?? []);
    const next = updater(base);
    if (sameIds(base, next)) return;
    versionRef.current += 1;
    idsRef.current = { key, ids: next };
    writeLocal(key, next, userId != null);
    setStore({ key, ids: next });
    pushToServer(next, key);
  }, [key, userId, pushToServer]);

  const setProjectHidden = useCallback((projectId: number, hidden: boolean) => {
    const id = Number(projectId);
    commit(prev => hidden
      ? (prev.includes(id) ? prev : [...prev, id])
      : prev.filter(x => x !== id));
  }, [commit]);

  const showAllHiddenProjects = useCallback(() => { commit(() => []); }, [commit]);

  // Load the server copy once per user/page. Local unsynced edits win (and are
  // re-pushed); otherwise the server copy is adopted.
  useEffect(() => {
    if (userId == null) return;
    let cancelled = false;
    const startVersion = versionRef.current;
    const ctrl = new AbortController();
    fetch(`/api/settings/hidden-projects?page=${page}`, { credentials: 'include', cache: 'no-store', signal: ctrl.signal })
      .then(res => (res.ok ? res.json() : null))
      .then((data: { ids?: unknown } | null) => {
        if (cancelled || !data) return;
        const local = readLocal(key) ?? [];
        if (isDirty(key)) {
          pushToServer(local, key);
          return;
        }
        // Ignore the response if the user toggled something while it was in flight.
        if (versionRef.current !== startVersion) return;
        const serverIds = normalize(data.ids);
        if (sameIds(serverIds, local)) return;
        writeLocal(key, serverIds, false);
        setStore({ key, ids: serverIds });
      })
      .catch(() => { /* offline: keep local copy */ });
    return () => { cancelled = true; ctrl.abort(); };
  }, [key, page, userId, pushToServer]);

  // Keep other tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key) return;
      const ids = readLocal(key) ?? [];
      setStore(prev => (prev.key === key && sameIds(prev.ids, ids) ? prev : { key, ids }));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);

  return { hiddenProjects, setProjectHidden, showAllHiddenProjects };
}

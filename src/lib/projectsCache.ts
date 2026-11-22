/**
 * Shared client cache for /api/projects across Notes, Tasks, Projects,
 * member-assignment popups, and background prefetching so project metadata
 * and project notes render immediately without waiting on repeated fetches.
 */
export interface CachedProjectMeta {
  id: number;
  name: string;
  color: string;
  icon?: string | null;
  role?: string;
  ownerId?: number;
  inviteCode?: string;
  members?: Array<{ id: number; name: string; email?: string; role?: string }>;
  memberCount?: number;
}

const STORAGE_PREFIX = 'projects_cache_v1_';
const CACHE_TTL_MS = 60_000;

let memUserKey: string | null = null;
let memProjects: CachedProjectMeta[] | null = null;
let memUpdatedAt = 0;
let inFlightPromise: Promise<CachedProjectMeta[]> | null = null;
let inFlightKey: string | null = null;

function userKeyFor(userId?: number | null): string {
  return userId != null ? String(userId) : 'anon';
}

/** Synchronously reads the most recently cached projects list if available. */
export function readCachedProjects(userId?: number | null): CachedProjectMeta[] {
  const key = userKeyFor(userId);
  if (memProjects && memUserKey === key) return memProjects;
  try {
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.projects)) {
        memUserKey = key;
        memProjects = parsed.projects;
        memUpdatedAt = Number(parsed.ts) || 0;
        return memProjects;
      }
    }
  } catch { /* storage unavailable */ }
  return [];
}

/** Updates both memory and session caches with a fresh projects list. */
export function writeCachedProjects(userId: number | null | undefined, list: CachedProjectMeta[]): void {
  const key = userKeyFor(userId);
  memUserKey = key;
  memProjects = list;
  memUpdatedAt = Date.now();
  try {
    sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify({ ts: memUpdatedAt, projects: list }));
  } catch { /* storage unavailable */ }
}

/** Synchronously updates or inserts a single project in the cache. */
export function upsertCachedProject(userId: number | null | undefined, project: CachedProjectMeta): void {
  const existing = readCachedProjects(userId);
  const idx = existing.findIndex(p => Number(p.id) === Number(project.id));
  const next = idx >= 0
    ? existing.map((p, i) => (i === idx ? { ...p, ...project } : p))
    : [...existing, project];
  writeCachedProjects(userId, next);
}

/** Clears cached project metadata so the next read revalidates from the server. */
export function invalidateProjectsCache(userId?: number | null): void {
  const key = userKeyFor(userId);
  if (memUserKey === key || userId == null) {
    memProjects = null;
    memUpdatedAt = 0;
  }
  try {
    sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch { /* ignore */ }
}

/** Fetches /api/projects with in-flight request deduplication and TTL freshness. */
export async function fetchProjectsCached(userId?: number | null, force = false): Promise<CachedProjectMeta[]> {
  const key = userKeyFor(userId);
  const existing = readCachedProjects(userId);
  if (!force && existing.length > 0 && memUserKey === key && Date.now() - memUpdatedAt < CACHE_TTL_MS) {
    return existing;
  }
  if (!force && inFlightPromise && inFlightKey === key) return inFlightPromise;

  const req = (async () => {
    try {
      const res = await fetch('/api/projects', { credentials: 'include' });
      if (!res.ok) return existing;
      const data = await res.json().catch(() => ({}));
      const list = Array.isArray(data?.projects) ? (data.projects as CachedProjectMeta[]) : [];
      writeCachedProjects(userId, list);
      return list;
    } catch {
      return existing;
    } finally {
      if (inFlightPromise === req) {
        inFlightPromise = null;
        inFlightKey = null;
      }
    }
  })();

  inFlightPromise = req;
  inFlightKey = key;
  return req;
}

/** Resolves member list for a specific project, refetching if cached members are empty. */
export async function fetchProjectMembersCached(
  projectId: number,
  userId?: number | null,
  force = false,
): Promise<Array<{ id: number; name: string; email?: string; role?: string }>> {
  let list = await fetchProjectsCached(userId, force);
  let found = list.find(p => Number(p.id) === Number(projectId));
  let members = Array.isArray(found?.members) ? found.members : [];
  if (!force && members.length === 0) {
    list = await fetchProjectsCached(userId, true);
    found = list.find(p => Number(p.id) === Number(projectId));
    members = Array.isArray(found?.members) ? found.members : [];
  }
  return members;
}


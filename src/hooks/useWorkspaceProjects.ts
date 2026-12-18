import { useCallback, useMemo, type SetStateAction } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { writeCachedProjects } from '@/lib/projectsCache';
import { visibleProjectBoard } from '../../shared/projectBoard';
import type { Board } from '@/types/board';

export interface ProjectMember {
  id: number;
  name: string;
  email: string;
  role: 'owner' | 'member' | 'view' | 'edit' | 'full edit' | 'admin';
}

export interface ProjectMeta {
  id: number;
  name: string;
  color: string;
  description: string;
  archived: boolean;
  completed: boolean;
  inviteCode: string;
  ownerId: number;
  members: ProjectMember[];
  memberCount: number;
}

const noProjects: ProjectMeta[] = [];

// This list controls access to cached boards, so never initialize it from
// disk. A successful empty response also supersedes any prior memberships.
export function useWorkspaceProjects() {
  const userId = useAuth().user?.id;
  const client = useQueryClient();
  const key = useMemo(() => ['workspace-projects', userId] as const, [userId]);
  const query = useQuery({
    queryKey: key,
    enabled: userId != null,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: true,
    retry: 1,
    queryFn: async ({ signal }): Promise<ProjectMeta[]> => {
      const controller = new AbortController();
      const cancel = () => controller.abort();
      const timeout = setTimeout(cancel, 8000);
      signal.addEventListener('abort', cancel);
      try {
        const response = await fetch('/api/projects', {
          credentials: 'include', cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw new Error('Could not load projects');
        const data = await response.json();
        if (!Array.isArray(data.projects)) throw new Error('Invalid projects response');
        if (!signal.aborted) writeCachedProjects(userId, data.projects);
        return data.projects;
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
      }
    },
  });

  const setProjects = useCallback((update: SetStateAction<ProjectMeta[]>) => {
    // A request begun before a leave/delete must not resurrect that project.
    void client.cancelQueries({ queryKey: key });
    const next = client.setQueryData<ProjectMeta[]>(key, previous =>
      typeof update === 'function' ? update(previous ?? []) : update,
    );
    if (next) writeCachedProjects(userId, next);
  }, [client, key, userId]);

  return {
    projects: query.isError ? noProjects : query.data ?? noProjects,
    projectsLoading: query.isLoading,
    projectsError: query.isError,
    setProjects,
  };
}

export function useVisibleBoard(snapshot: Board) {
  const { projects, projectsLoading } = useWorkspaceProjects();
  const allowed = useMemo(() => new Set(projects.map(p => Number(p.id))), [projects]);
  const board = useMemo(() => visibleProjectBoard(snapshot, allowed), [snapshot, allowed]);
  return { board, projectsLoading };
}

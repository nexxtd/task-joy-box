import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { BoardProvider, useBoardContext } from '@/context/BoardContext';
import { NotesProvider, useNotesContext } from '@/context/NotesContext';
import { invalidateProjectsCache, readCachedProjects } from '@/lib/projectsCache';
import { useWorkspaceProjects } from './useWorkspaceProjects';

vi.mock('@/context/AuthContext', () => {
  const user = { id: 7, name: 'User', subscriptionTier: 'pro' };
  return { useAuth: () => ({ user, planConfirmed: true }) };
});

afterEach(() => {
  vi.unstubAllGlobals();
  invalidateProjectsCache(7);
  sessionStorage.clear();
  localStorage.clear();
});

it('keeps cached project items hidden until verified and removes both boards’ items after the last leave', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const project = { id: 12, name: 'Testing' };
  const stored = {
    columns: [{ id: 'personal' }, { id: 'team', projectId: 12 }],
    tasks: [
      { id: 'mine', title: 'Mine', projectId: null },
      { id: 'team-item', title: 'Confidential', projectId: 12, projectName: 'Testing' },
    ],
  };
  localStorage.setItem('projects_cache', JSON.stringify([project]));
  sessionStorage.setItem('projects_cache_v1_7', JSON.stringify({ projects: [project], ts: Date.now() }));
  localStorage.setItem('board_7', JSON.stringify(stored));
  localStorage.setItem('note_board_7', JSON.stringify(stored));

  let finish!: (response: Response) => void;
  const fetchMock = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient();
  const container = document.createElement('div');
  const root = createRoot(container);
  function Consumer() {
    const tasks = useBoardContext();
    const notes = useNotesContext();
    const { projects, setProjects } = useWorkspaceProjects();
    return (
      <button onClick={() => setProjects([])}>
        {projects.length} projects, {tasks.board.tasks.length} tasks, {notes.board.tasks.length} notes,
        {' '}{notes.findTasksByTitle('Confidential').length} matches
      </button>
    );
  }
  const respond = async (projects: typeof project[]) => {
    await act(async () => {
      finish(new Response(JSON.stringify({ projects })));
      await new Promise(resolve => setTimeout(resolve, 20));
    });
  };
  const personal = '0 projects, 1 tasks, 1 notes, 0 matches';
  try {
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <BoardProvider><NotesProvider><Consumer /></NotesProvider></BoardProvider>
      </QueryClientProvider>,
    ));
    expect(container.textContent).toBe(personal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await respond([]);
    expect(container.textContent).toBe(personal);
    expect(readCachedProjects(7)).toEqual([]);
    void client.refetchQueries();
    await respond([project]);
    expect(container.textContent).toBe('1 projects, 2 tasks, 2 notes, 1 matches');
    // Simulate an older refresh arriving after a successful leave.
    void client.refetchQueries();
    await act(async () => container.querySelector('button')!.click());
    await respond([project]);
    expect(container.textContent).toBe(personal);
    expect(readCachedProjects(7)).toEqual([]);
  } finally {
    act(() => root.unmount());
    client.clear();
  }
});

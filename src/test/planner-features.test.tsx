import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DragDropContext } from '@hello-pangea/dnd';
import { MemoryRouter } from 'react-router-dom';
import type { Label, Task } from '@/types/board';

const authUser = {
  id: 1,
  name: 'Orel Owner',
  email: 'orel@example.com',
  subscriptionTier: 'pro',
};

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: authUser,
    loading: false,
  }),
}));

vi.mock('@/context/LanguageContext', () => ({
  useLanguage: () => ({
    lang: 'en',
    setLang: vi.fn(),
  }),
}));

import { PlannerTableView, PlannerViewToggle, PlannerQuickFilterBar, matchesPlannerQuickFilter } from '@/components/shared/PlannerTableView';
import { WidgetMetricHeader } from '@/components/shared/WidgetMetricHeader';
import { CustomSelect, CustomDatePicker } from '@/components/shared/CustomPickers';
import { AssignedBadge, stripMemberFromTask } from '@/components/shared/AssignedBadge';
import ProjectConversation from '@/components/ProjectConversation';
import { ProjectHomeWidgetBody } from '@/components/projects/ProjectHomeCardBody';
import { ProjectUsersTab } from '@/components/projects/ProjectUsersTab';
import { TaskFullView } from '@/pages/Tasks';
import { TaskFullView as NoteFullView } from '@/pages/Notes';
import { invalidateProjectsCache } from '@/lib/projectsCache';
import { beginPointerPlannerDrag, finishPointerPlannerDrag, PLANNER_CHAT_DROP_EVENT, setActiveDraggedPlannerItem } from '@/lib/plannerDrag';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: overrides.id ?? 'task-1',
    title: overrides.title ?? 'Write launch brief',
    description: '',
    columnId: overrides.columnId ?? 'col-todo',
    projectId: overrides.projectId === undefined ? 42 : overrides.projectId,
    projectName: overrides.projectName ?? 'Launch Alpha',
    priority: overrides.priority ?? 'high',
    labels: overrides.labels ?? [],
    checklists: overrides.checklists ?? [],
    subtasks: overrides.subtasks ?? [],
    attachments: [],
    images: [],
    comments: [],
    order: overrides.order ?? 0,
    completed: overrides.completed ?? false,
    status: overrides.status ?? (overrides.completed ? 'completed' : 'to_do'),
    createdAt: '2026-11-10T10:00:00.000Z',
    updatedAt: '2026-11-15T10:00:00.000Z',
    ...overrides,
  };
}

function findByText(rootEl: ParentNode, pattern: string | RegExp): HTMLElement | null {
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode() as HTMLElement | null;
  while (node) {
    const text = (node.textContent || '').trim();
    const matches = typeof pattern === 'string' ? text === pattern : pattern.test(text);
    if (matches && node.children.length === 0) return node;
    node = walker.nextNode() as HTMLElement | null;
  }
  return null;
}

describe('Planner Table View, Assigned Members, Project Home Widgets, and Chat Drag', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    Element.prototype.scrollIntoView = vi.fn();
    localStorage.clear();
    sessionStorage.clear();
    invalidateProjectsCache();
    setActiveDraggedPlannerItem(null);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    setActiveDraggedPlannerItem(null);
  });

  it.each([['task', TaskFullView], ['note', NoteFullView]] as const)(
    'keeps the %s editor and sidebar scrollable with one completion control', async (_kind, Editor) => {
      vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ templates: [] }) })));
      const update = vi.fn();
      await act(async () => {
        root.render(<MemoryRouter>
          <Editor task={makeTask({ projectId: null })} boardColumns={[]} projects={[]} allTags={[]}
            onUpdateTask={update} onClose={vi.fn()} onDeleteTask={vi.fn()}
            onToggleChecklistItem={vi.fn()} onAddChecklistItem={vi.fn()} onDeleteChecklistItem={vi.fn()}
            onToggleTag={vi.fn()} onCreateTag={vi.fn()} onDeleteTagEverywhere={vi.fn()}
            onRenameTagEverywhere={vi.fn()} onColorChangeTagEverywhere={vi.fn()} isPremium isPro />
        </MemoryRouter>);
      });
      const side = container.querySelector('[data-testid="task-side-view-panel"]')!;
      expect(side.textContent).toContain('Ask AI');
      expect(side.parentElement!.classList.contains('overflow-hidden')).toBe(false);
      expect(side.previousElementSibling!.classList.contains('overflow-y-auto')).toBe(true);
      expect(side.querySelector('.overflow-y-auto')).not.toBeNull();
      const controls = Array.from(container.querySelectorAll('button')).filter(b => /Mark Complete|Mark as finished/i.test(b.textContent || ''));
      expect(controls).toHaveLength(1);
      expect(side.contains(controls[0])).toBe(true);
      act(() => controls[0].click());
      expect(update).toHaveBeenCalledWith('task-1', expect.objectContaining({ completed: true, status: 'completed' }));
    },
  );

  it('switches cleanly between List and Table via PlannerViewToggle', () => {
    const Wrapper = () => {
      const [mode, setMode] = useState<'list' | 'table'>('list');
      return <PlannerViewToggle value={mode} onChange={setMode} />;
    };
    act(() => {
      root.render(<Wrapper />);
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const listBtn = buttons.find(b => b.textContent?.includes('List'))!;
    const tableBtn = buttons.find(b => b.textContent?.includes('Table'))!;

    expect(listBtn.getAttribute('aria-pressed')).toBe('true');
    expect(tableBtn.getAttribute('aria-pressed')).toBe('false');

    act(() => {
      tableBtn.click();
    });
    expect(tableBtn.getAttribute('aria-pressed')).toBe('true');
    expect(listBtn.getAttribute('aria-pressed')).toBe('false');
  });

  it('renders Tasks & Notes tables with dashes for missing fields, separated active drop zones (min-h-[48px]) above Completed, row open, and inline quick edits', () => {
    const onOpenItem = vi.fn();
    const onUpdateItem = vi.fn();
    const activeTask = makeTask({
      id: 't-active',
      title: 'Prepare QA checklist',
      projectId: 42,
      columnId: 'col-active',
      subtasks: [{ id: 's1', text: 'One', completed: true }, { id: 's2', text: 'Two', completed: false }],
      dueDate: undefined,
      startDate: undefined,
      duration: undefined,
    });
    const completedOnlyTask = makeTask({
      id: 't-done',
      title: 'Done archive task',
      projectId: 42,
      columnId: 'col-completed-only',
      completed: true,
      status: 'completed',
    });

    const projectGroups = [
      {
        project: { id: 42, name: 'Launch Alpha', color: '#3b82f6' },
        tasks: [activeTask],
        columnGroups: [
          {
            column: { id: 'col-active', title: 'To Do', color: '#3b82f6' },
            tasks: [activeTask],
            completed: [],
          },
          {
            column: { id: 'col-completed-only', title: 'Done Only Col', color: '#10b981' },
            tasks: [],
            completed: [completedOnlyTask],
          },
        ],
        uncategorized: [],
        uncategorizedCompleted: [],
      },
    ];

    const tags: Label[] = [{ id: 'tag-1', name: 'UrgentOps', color: 'red' }];

    act(() => {
      root.render(
        <DragDropContext onDragEnd={() => {}}>
          <PlannerTableView
            mode="tasks"
            currentUserId={1}
            allColumns={[
              { id: 'col-active', title: 'To Do' },
              { id: 'col-completed-only', title: 'Done Only Col' },
            ]}
            allTags={tags}
            personalDroppableId="my-tasks"
            personalLabel="My Tasks"
            personalItems={[]}
            personalCompleted={[]}
            personalCollapsed={false}
            onTogglePersonalCollapse={vi.fn()}
            projectGroups={projectGroups}
            collapsedProjects={[]}
            onToggleProjectCollapse={vi.fn()}
            collapsedColumns={[]}
            onToggleColumnCollapse={vi.fn()}
            isTaskDragging={false}
            isDeleteMode={false}
            selectedDeleteIds={[]}
            onToggleDeleteSelect={vi.fn()}
            renderTaskClone={() => null}
            renderCompletedSection={(sectionKey, items) => (
              <div data-testid={`completed-${sectionKey}`}>Completed ({items.length})</div>
            )}
            onOpenItem={onOpenItem}
            onToggleComplete={vi.fn()}
            onUpdateItem={onUpdateItem}
            onToggleTag={vi.fn()}
            isCompletedFn={t => Boolean(t.completed)}
          />
        </DragDropContext>,
      );
    });

    // Completed-only column hides empty active gap when idle so Completed sits directly below header
    const doneSection = container.querySelector('[data-testid="completed-col-col-completed-only"]');
    expect(doneSection?.textContent).toContain('Completed (1)');
    expect(container.textContent).not.toContain('Drop here to keep uncompleted');
    expect(container.textContent).not.toContain('Has Due Date');

    // During drag, BOTH active (uncompleted) and completed drop previews appear even on completed-only / empty sections
    act(() => {
      root.render(
        <DragDropContext onDragEnd={() => {}}>
          <PlannerTableView
            mode="tasks"
            currentUserId={1}
            allColumns={[
              { id: 'col-active', title: 'To Do' },
              { id: 'col-completed-only', title: 'Done Only Col' },
            ]}
            allTags={tags}
            personalDroppableId="my-tasks"
            personalLabel="My Tasks"
            personalItems={[]}
            personalCompleted={[]}
            personalCollapsed={false}
            onTogglePersonalCollapse={vi.fn()}
            projectGroups={projectGroups}
            collapsedProjects={[]}
            onToggleProjectCollapse={vi.fn()}
            collapsedColumns={[]}
            onToggleColumnCollapse={vi.fn()}
            isTaskDragging={true}
            isDeleteMode={false}
            selectedDeleteIds={[]}
            onToggleDeleteSelect={vi.fn()}
            renderTaskClone={() => null}
            renderCompletedSection={(sectionKey, items) => (
              <div data-testid={`completed-${sectionKey}`}>Completed ({items.length})</div>
            )}
            onOpenItem={onOpenItem}
            onToggleComplete={vi.fn()}
            onUpdateItem={onUpdateItem}
            onToggleTag={vi.fn()}
            isCompletedFn={t => Boolean(t.completed)}
          />
        </DragDropContext>,
      );
    });
    const droppables = Array.from(container.querySelectorAll('.min-h-\\[48px\\]'));
    expect(droppables.length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).toContain('Drop here to keep uncompleted');

    // Subtask summary renders '1/2' and missing fields render '—'
    expect(container.textContent).toContain('1/2');
    expect(container.textContent).toContain('—');

    // Row click opens full detail view
    const rowTitle = findByText(container, 'Prepare QA checklist');
    expect(rowTitle).not.toBeNull();
    act(() => {
      rowTitle!.click();
    });
    expect(onOpenItem).toHaveBeenCalledWith('t-active');

    // Notes mode renders dashes for date cells even when startDate / dueDate exist
    const noteItem = makeTask({
      id: 'n-1',
      title: 'Design Notes',
      dueDate: '2026-12-10',
      startDate: '2026-11-25',
    });
    act(() => {
      root.render(
        <DragDropContext onDragEnd={() => {}}>
          <PlannerTableView
            mode="notes"
            currentUserId={1}
            allColumns={[{ id: 'col-active', title: 'To Do' }]}
            allTags={tags}
            personalDroppableId="my-notes"
            personalLabel="My Notes"
            personalItems={[noteItem]}
            personalCompleted={[]}
            personalCollapsed={false}
            onTogglePersonalCollapse={vi.fn()}
            projectGroups={[]}
            collapsedProjects={[]}
            onToggleProjectCollapse={vi.fn()}
            collapsedColumns={[]}
            onToggleColumnCollapse={vi.fn()}
            isTaskDragging={false}
            isDeleteMode={false}
            selectedDeleteIds={[]}
            onToggleDeleteSelect={vi.fn()}
            renderTaskClone={() => null}
            renderCompletedSection={() => null}
            onOpenItem={onOpenItem}
            onToggleComplete={vi.fn()}
            onUpdateItem={onUpdateItem}
            onToggleTag={vi.fn()}
            isCompletedFn={t => Boolean(t.completed)}
          />
        </DragDropContext>,
      );
    });
    expect(container.textContent).toContain('Design Notes');
    expect(container.textContent).not.toContain('Dec 10');
    expect(container.textContent).not.toContain('Nov 25');
  });

  it('opens project-members-only AssigneeModal from AssignedBadge and clears leaving members via stripMemberFromTask', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/projects' || url.includes('/api/projects/99/members')) {
        return {
          ok: true,
          json: async () => ({
            projects: [
              {
                id: 99,
                name: 'QA Project',
                color: '#3b82f6',
                members: [
                  { id: 1, name: 'Orel Owner', email: 'orel@example.com', role: 'owner' },
                  { id: 2, name: 'Dana Designer', email: 'dana@example.com', role: 'member' },
                ],
              },
            ],
            members: [
              { id: 1, name: 'Orel Owner', email: 'orel@example.com', role: 'owner' },
              { id: 2, name: 'Dana Designer', email: 'dana@example.com', role: 'member' },
            ],
          }),
        } as Response;
      }
      if (url.includes('/api/projects/99/invite') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({ message: 'Invitation sent to project member.' }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const onUpdateTask = vi.fn();
    const task = makeTask({ id: 't-assign', projectId: 99, title: 'Review specs' });

    act(() => {
      root.render(
        <AssignedBadge
          task={task}
          currentUserId={1}
          projectId={99}
          onUpdateTask={onUpdateTask}
          showEmptyWithoutProject={true}
        />,
      );
    });

    const assignBtn = container.querySelector('button[aria-label*="Assign" i]') as HTMLButtonElement | null
      ?? container.querySelector('button');
    expect(assignBtn).not.toBeNull();

    await act(async () => {
      assignBtn!.click();
      await new Promise(r => setTimeout(r, 20));
    });

    // Portal renders AssigneeModal into document.body
    const danaEl = findByText(document.body, 'Dana Designer');
    expect(danaEl).not.toBeNull();

    await act(async () => {
      danaEl!.closest('button')!.click();
    });

    expect(onUpdateTask).toHaveBeenCalledWith({
      assignedToUsers: [{ id: 2, name: 'Dana Designer' }],
      assignedToUserIds: [2],
      assignedToUserId: 2,
      assignedToUserName: 'Dana Designer',
    });

    // Verify stripMemberFromTask removes leaving member cleanly while keeping remaining assignees
    const assignedTask = makeTask({
      projectId: 99,
      assignedToUsers: [
        { id: 2, name: 'Dana Designer' },
        { id: 1, name: 'Orel Owner' },
      ],
      assignedToUserIds: [2, 1],
      assignedToUserId: 2,
      assignedToUserName: 'Dana Designer',
    });
    expect(stripMemberFromTask(assignedTask, 2)).toEqual({
      assignedToUsers: [{ id: 1, name: 'Orel Owner' }],
      assignedToUserIds: [1],
      assignedToUserId: 1,
      assignedToUserName: 'Orel Owner',
    });

    // Non-project item shows Project required restriction instead of assigning non-members
    act(() => {
      root.render(
        <AssignedBadge
          task={makeTask({ projectId: null })}
          currentUserId={1}
          projectId={null}
          onUpdateTask={onUpdateTask}
          showEmptyWithoutProject={true}
        />,
      );
    });
    const nonProjBtn = container.querySelector('button');
    await act(async () => {
      nonProjBtn?.click();
    });
    expect(document.body.textContent).toContain('Project required');
  });

  it('posts link card on valid project item drop into chat and shows "Not in this project" hint for other-project items', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST' && url.includes('/api/projects/42/chat')) {
        const body = init.body as FormData;
        return {
          ok: true,
          json: async () => ({
            message: {
              id: 501,
              message: String(body.get('message') ?? ''),
              createdAt: '2026-11-20T12:00:00.000Z',
              authorName: 'Orel Owner',
              userId: 1,
              linkedType: body.get('linkedType'),
              linkedId: body.get('linkedId'),
              linkedTitle: body.get('linkedTitle'),
              linkedColumn: body.get('linkedColumn'),
            },
          }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({ messages: [], projectName: 'Launch Alpha' }),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <ProjectConversation
          projectId={42}
          projectName="Launch Alpha"
          currentUserId={1}
          tasks={[]}
          notes={[]}
          mode="docked"
          onModeChange={vi.fn()}
        />,
      );
    });

    const chatAside = container.querySelector('aside')!;

    // Foreign-project task shows "Not in this project" hint and does not post on drop
    setActiveDraggedPlannerItem({ type: 'task', id: 'foreign-1', title: 'Other Project Task', projectId: 999 });
    act(() => {
      const ev = new Event('dragover', { bubbles: true, cancelable: true }) as any;
      ev.dataTransfer = { types: ['application/x-planner-item'], dropEffect: 'none' };
      chatAside.dispatchEvent(ev);
    });
    expect(container.textContent).toContain('Not in this project');

    await act(async () => {
      const ev = new Event('drop', { bubbles: true, cancelable: true }) as any;
      ev.dataTransfer = { types: ['application/x-planner-item'], getData: () => '' };
      chatAside.dispatchEvent(ev);
    });
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/chat') && (c[1] as RequestInit)?.method === 'POST')).toHaveLength(0);

    // Matching-project note highlights drop zone and attaches a card to the composer on drop
    setActiveDraggedPlannerItem({ type: 'note', id: 'note-42', title: 'Release Checklist', column: 'Docs', projectId: 42 });
    act(() => {
      const ev = new Event('dragover', { bubbles: true, cancelable: true }) as any;
      ev.dataTransfer = { types: ['application/x-planner-item'], dropEffect: 'link' };
      chatAside.dispatchEvent(ev);
    });
    expect(container.textContent).toContain('Drop to add to your message');

    await act(async () => {
      const ev = new Event('drop', { bubbles: true, cancelable: true }) as any;
      ev.dataTransfer = { types: ['application/x-planner-item'], getData: () => '' };
      chatAside.dispatchEvent(ev);
      await new Promise(r => setTimeout(r, 10));
    });

    // Dropping no longer posts on its own; the item waits on the composer as a card
    expect(fetchMock.mock.calls.filter(c => String(c[0]).includes('/api/projects/42/chat') && (c[1] as RequestInit)?.method === 'POST')).toHaveLength(0);
    expect(container.textContent).toContain('Release Checklist');
  });

  it('renders ProjectHomeCardBody with headline, trend, breakdown, link, and distinct compact vs expanded layouts', () => {
    const onNavigateTab = vi.fn();
    const project = {
      id: 42,
      name: 'Launch Alpha',
      color: '#3b82f6',
      description: 'Core Q4 release goals',
      archived: false,
      completed: false,
      members: [
        { id: 1, name: 'Orel Owner', email: 'orel@example.com', role: 'owner' },
        { id: 2, name: 'Dana Designer', email: 'dana@example.com', role: 'member' },
      ],
      memberCount: 2,
    };

    act(() => {
      root.render(
        <MemoryRouter>
          <ProjectHomeWidgetBody
            type="summary-stats"
            width={4}
            height={2}
            project={project}
            projectTasks={[
              makeTask({ id: 't1', completed: true }),
              makeTask({ id: 't2', completed: false }),
            ]}
            projectNotes={[{ id: 'n1' } as Task]}
            columns={[{ id: 'col-todo', title: 'To Do', color: '#3b82f6', order: 0 }]}
            milestones={[]}
            recentActivity={[]}
            joinRequests={[]}
            canEdit={true}
            canManage={true}
            currentUserRole="owner"
            joinDecisionId={null}
            onNavigateTab={onNavigateTab}
            onOpenNotesPage={vi.fn()}
            onUpdateDescription={vi.fn()}
            onOpenTask={vi.fn()}
            onOpenNote={vi.fn()}
            onSelectMember={vi.fn()}
            onAddMilestone={vi.fn()}
            onToggleMilestone={vi.fn()}
            onEditMilestone={vi.fn()}
            onDeleteMilestone={vi.fn()}
            onJoinDecision={vi.fn()}
          />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain('total tasks');
    expect(container.textContent).not.toContain('Open tasks');
    const buttons = Array.from(container.querySelectorAll('button'));
    const linkBtn = buttons.find(b => b.textContent?.includes('List view'))!;
    expect(linkBtn).toBeTruthy();
    act(() => {
      linkBtn.click();
    });
    expect(onNavigateTab).toHaveBeenCalledWith('list');

    // Larger size reveals extra detail metrics (Open tasks, Overdue, Notes)
    act(() => {
      root.render(
        <MemoryRouter>
          <ProjectHomeWidgetBody
            type="summary-stats"
            width={8}
            height={5}
            project={project}
            projectTasks={[
              makeTask({ id: 't1', completed: true }),
              makeTask({ id: 't2', completed: false }),
            ]}
            projectNotes={[{ id: 'n1' } as Task]}
            columns={[{ id: 'col-todo', title: 'To Do', color: '#3b82f6', order: 0 }]}
            milestones={[]}
            recentActivity={[]}
            joinRequests={[]}
            canEdit={true}
            canManage={true}
            currentUserRole="owner"
            joinDecisionId={null}
            onNavigateTab={onNavigateTab}
            onOpenNotesPage={vi.fn()}
            onUpdateDescription={vi.fn()}
            onOpenTask={vi.fn()}
            onOpenNote={vi.fn()}
            onSelectMember={vi.fn()}
            onAddMilestone={vi.fn()}
            onToggleMilestone={vi.fn()}
            onEditMilestone={vi.fn()}
            onDeleteMilestone={vi.fn()}
            onJoinDecision={vi.fn()}
          />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain('Open tasks');
    expect(container.textContent).toContain('Notes');

    // task-status renders column breakdown + trend + Board link
    act(() => {
      root.render(
        <MemoryRouter>
          <ProjectHomeWidgetBody
            type="task-status"
            width={8}
            height={5}
            project={project}
            projectTasks={[makeTask({ id: 't2', completed: false, columnId: 'col-todo' })]}
            projectNotes={[]}
            columns={[{ id: 'col-todo', title: 'To Do', color: '#3b82f6', order: 0 }]}
            milestones={[]}
            recentActivity={[]}
            joinRequests={[]}
            canEdit={true}
            canManage={true}
            currentUserRole="owner"
            joinDecisionId={null}
            onNavigateTab={onNavigateTab}
            onOpenNotesPage={vi.fn()}
            onUpdateDescription={vi.fn()}
            onOpenTask={vi.fn()}
            onOpenNote={vi.fn()}
            onSelectMember={vi.fn()}
            onAddMilestone={vi.fn()}
            onToggleMilestone={vi.fn()}
            onEditMilestone={vi.fn()}
            onDeleteMilestone={vi.fn()}
            onJoinDecision={vi.fn()}
          />
        </MemoryRouter>,
      );
    });
    expect(container.textContent).toContain('To Do');
  });

  it('ProjectUsersTab renders solid progress bars without gradients and includes role description dropdown', async () => {
    const onChangeMemberRole = vi.fn(async () => {});
    await act(async () => {
      root.render(
        <ProjectUsersTab
          projectId={42}
          projectName="Launch Alpha"
          isOwner={true}
          canEdit={true}
          currentUserId={1}
          members={[
            { id: 1, name: 'Orel Owner', email: 'orel@example.com', role: 'owner' },
            { id: 2, name: 'Dana Designer', email: 'dana@example.com', role: 'edit' },
          ]}
          tasks={[
            makeTask({ id: 't1', completed: true, assignedToUserIds: [2], assignedToUsers: [{ id: 2, name: 'Dana Designer' }] }),
            makeTask({ id: 't2', completed: false, assignedToUserIds: [2], assignedToUsers: [{ id: 2, name: 'Dana Designer' }] }),
          ]}
          notes={[]}
          onUpdateTask={vi.fn()}
          onUpdateNote={vi.fn()}
          onOpenTask={vi.fn()}
          onOpenNote={vi.fn()}
          onInviteClick={vi.fn()}
          onChangeMemberRole={onChangeMemberRole}
          onRemoveMember={vi.fn()}
        />,
      );
    });

    expect(container.innerHTML).not.toContain('bg-gradient-');
    const roleTrigger = container.querySelector('button[aria-label="Change role for Dana Designer"]');
    expect(roleTrigger).not.toBeNull();
  });

  it('rejects foreign-project text/plain drags into ProjectConversation when active fallback is from another project', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ messages: [] }),
    } as any));
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <ProjectConversation
          mode="inline"
          projectId={42}
          projectName="Launch Alpha"
          currentUserId={1}
          tasks={[makeTask({ id: 't-local', projectId: 42, title: 'Shared Title' })]}
          notes={[]}
        />,
      );
    });

    const dropTarget = container.querySelector('.rounded-3xl')!;
    expect(dropTarget).not.toBeNull();
    setActiveDraggedPlannerItem({ type: 'task', id: 't-foreign', projectId: 99, title: 'Shared Title' });

    await act(async () => {
      const dropEvent = new Event('drop', { bubbles: true, cancelable: true }) as any;
      dropEvent.dataTransfer = {
        files: [],
        items: [],
        types: ['text/plain'],
        getData: (t: string) => (t === 'text/plain' ? 'Shared Title' : ''),
      };
      dropTarget.dispatchEvent(dropEvent);
    });

    const postCalls = fetchMock.mock.calls.filter(
      ([, init]: any[]) => init?.method === 'POST',
    );
    expect(postCalls).toHaveLength(0);
    setActiveDraggedPlannerItem(null);
  });

  it('filters All/Assigned/Unassigned/Overdue without Has Due Date and keeps WidgetMetricHeader font fixed when compact', () => {
    const overdueTask = makeTask({
      id: 't-over',
      title: 'Past due',
      dueDate: '2020-01-01',
      completed: false,
      assignedToUsers: [{ id: 2, name: 'Dana' }],
      assignedToUserIds: [2],
    });
    const unassignedTask = makeTask({
      id: 't-unassigned',
      title: 'Free item',
      dueDate: '2099-01-01',
      completed: false,
    });

    expect(matchesPlannerQuickFilter(overdueTask, 'all', false)).toBe(true);
    expect(matchesPlannerQuickFilter(overdueTask, 'assigned', false)).toBe(true);
    expect(matchesPlannerQuickFilter(overdueTask, 'unassigned', false)).toBe(false);
    expect(matchesPlannerQuickFilter(overdueTask, 'overdue', false)).toBe(true);
    expect(matchesPlannerQuickFilter(unassignedTask, 'unassigned', false)).toBe(true);
    expect(matchesPlannerQuickFilter(unassignedTask, 'overdue', false)).toBe(false);

    const onFilterChange = vi.fn();
    act(() => {
      root.render(
        <div>
          <PlannerQuickFilterBar value="all" onChange={onFilterChange} />
          <WidgetMetricHeader headline="75%" compact={false} />
          <WidgetMetricHeader headline="42%" compact={true} />
        </div>,
      );
    });
    expect(container.textContent).toContain('All');
    expect(container.textContent).toContain('Assigned');
    expect(container.textContent).toContain('Unassigned');
    expect(container.textContent).toContain('Overdue');
    expect(container.textContent).not.toContain('Has Due Date');

    const h75 = findByText(container, '75%')!;
    const h42 = findByText(container, '42%')!;
    expect(h75.className).toBe(h42.className);
    expect(h42.className).toContain('text-2xl');

    act(() => {
      findByText(container, 'Overdue')!.click();
    });
    expect(onFilterChange).toHaveBeenCalledWith('overdue');
  });

  it('dispatches pointer planner-drag drops onto hovered chat dropzone and renders custom select/date pickers', () => {
    const onSelectChange = vi.fn();
    const onDateChange = vi.fn();
    const dropListener = vi.fn();
    let dropZoneEl: HTMLDivElement | null = null;

    act(() => {
      root.render(
        <div>
          <div ref={el => { dropZoneEl = el; }} data-planner-chat-dropzone="project" />
          <CustomSelect
            value="medium"
            onChange={onSelectChange}
            options={[
              { value: 'low', label: 'Low' },
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
            ]}
          />
          <CustomDatePicker value="2026-11-23" onChange={onDateChange} />
        </div>,
      );
    });

    // No native selects or date inputs rendered
    expect(container.querySelector('select')).toBeNull();
    expect(container.querySelector('input[type="date"]')).toBeNull();

    // Pointer planner drag bridge detects hovered [data-planner-chat-dropzone]
    dropZoneEl!.addEventListener(PLANNER_CHAT_DROP_EVENT, dropListener);
    const origElementsFromPoint = (document as any).elementsFromPoint;
    (document as any).elementsFromPoint = vi.fn(() => [dropZoneEl]);
    try {
      beginPointerPlannerDrag({
        type: 'task',
        id: 'task-drag-1',
        title: 'Pointer Dragged Task',
        projectId: 42,
      });
      window.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 500, clientY: 300 }));
      window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 500, clientY: 300 }));
      const handled = finishPointerPlannerDrag();
      expect(handled).toBe(true);
      expect(dropListener).toHaveBeenCalledTimes(1);
    } finally {
      (document as any).elementsFromPoint = origElementsFromPoint;
    }

    // CustomSelect opens custom menu and updates value
    const selectTrigger = container.querySelector('button[aria-haspopup="listbox"]') as HTMLButtonElement;
    expect(selectTrigger).not.toBeNull();
    act(() => {
      selectTrigger.click();
    });
    const highOption = findByText(document.body, 'High')!;
    act(() => {
      highOption.closest('button')!.click();
    });
    expect(onSelectChange).toHaveBeenCalledWith('high');
  });
});

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@/types/board';
import { assistantContext, reviewChanges, type AssistantScope } from '@/lib/scopedAssistant';
import { ScopedAssistant } from './ScopedAssistant';

vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 7, subscriptionTier: 'pro' } }) }));
vi.mock('@/hooks/usePublicSettings', () => ({ useFeatureEnabled: () => () => true }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const task: Task = {
  id: 'a', title: 'Print proof', description: 'Check map', columnId: 'todo', projectId: 1,
  checklists: [], subtasks: [{ id: 's', text: 'Read', completed: true }], priority: 'low',
  labels: [], createdAt: '', order: 0,
};
const note = { ...task, title: 'Briefing', description: 'Meet at noon' };
function projectScope() {
  return {
    kind: 'project', canEdit: true,
    project: { id: 1, name: 'City guide', description: '', members: [{ id: 3, name: 'Avery' }] },
    tasks: [task, { ...task, id: 'outside', title: 'Private task', projectId: 2 }],
    notes: [note, { ...note, id: 'personal', title: 'Private note', projectId: null }],
    milestones: [], activeCounts: { task: 1, note: 1 },
    columns: [
      { id: 'other', title: 'Private column', order: 0, color: '', projectId: 2 },
      { id: 'todo', title: 'To Do', order: 1, color: '', projectId: 1 },
    ],
    changeProject: vi.fn(), update: vi.fn(), create: vi.fn(),
  } satisfies AssistantScope;
}

describe('scoped AI edits', () => {
  it('limits project context and commits explicit project, note and task targets through their own callbacks', async () => {
    const scope = projectScope();
    expect(JSON.stringify(assistantContext(scope))).not.toContain('Private');
    const review = reviewChanges(scope, [
      { target: 'project', fields: { description: 'Prepare the final proof.' } },
      { target: 'note:a', fields: { title: 'Revised briefing' } },
      { target: 'task:a', fields: { dueDate: '2027-01-02', assignees: ['Avery'] } },
      { target: 'new_note', fields: { title: 'Locations' } },
      { target: 'new_task', fields: { title: 'Walk the route' } },
    ], 'premium');
    expect(scope.update).not.toHaveBeenCalled();
    for (const change of review) await change.apply();
    expect(scope.changeProject).toHaveBeenCalledWith({ description: 'Prepare the final proof.' });
    expect(scope.update).toHaveBeenCalledWith('note', 'a', { title: 'Revised briefing' });
    expect(scope.update).toHaveBeenCalledWith('task', 'a', expect.objectContaining({ assignedToUserIds: [3], dueDate: '2027-01-02' }));
    expect(scope.create).toHaveBeenCalledWith('note', 'todo', 'Locations', expect.objectContaining({ projectId: 1 }));
    expect(scope.create).toHaveBeenCalledWith('task', 'todo', 'Walk the route', expect.objectContaining({ projectId: 1 }));
  });

  it('rejects unsafe batches and respects plan, lazy note bodies and project permissions', () => {
    const scope = projectScope();
    const edit = { target: 'task:a', fields: { priority: 'urgent' } };
    expect(reviewChanges({ ...scope, canEdit: false }, [edit], 'pro')).toEqual([]);
    expect(reviewChanges(scope, [edit], 'free')).toEqual([]);
    expect(() => reviewChanges(scope, [edit, { ...edit, target: 'task:outside' }], 'pro')).toThrow();
    for (const fields of [{ projectId: 2 }, { column: 'Private column' }, { assignees: ['Unknown'] },
      { dueDate: '2027-02-30' }, { completed: 'yes' }, { attachments: [] }]) {
      expect(() => reviewChanges(scope, [{ target: 'task:a', fields }], 'pro')).toThrow();
    }
    scope.notes[0] = { ...note, _bodyDeferred: true };
    expect(() => reviewChanges(scope, [{ target: 'note:a', fields: { description: 'Replace' } }], 'pro')).toThrow();
    expect(scope.update).not.toHaveBeenCalled();
  });

  it('appends steps and keeps completed status consistent on an individual task', () => {
    const scope = { kind: 'task', item: task, update: vi.fn() } satisfies AssistantScope;
    const fields = { addSubtasks: ['Proofread'], addChecklist: ['Scan QR'], status: 'completed' };
    const [entry] = reviewChanges(scope, [{ target: 'item', fields }], 'pro');
    entry.apply();
    expect(scope.update).toHaveBeenCalledWith('a', expect.objectContaining({
      status: 'completed', completed: true, completedAt: expect.any(String),
      subtasks: [task.subtasks[0], expect.objectContaining({ text: 'Proofread', completed: false })],
      checklists: [expect.objectContaining({ items: [expect.objectContaining({ text: 'Scan QR' })] })],
    }));
    expect(() => reviewChanges(scope, [{ target: 'new_task', fields: { title: 'Other' } }], 'pro')).toThrow();
  });

  it('only offers assignments and columns within the current item’s project', () => {
    const { columns } = projectScope();
    const members = [{ id: 3, name: 'Avery', email: 'personal@example.test' }];
    const scope = { kind: 'note', item: note, columns, members, update: vi.fn() } satisfies AssistantScope;
    expect(JSON.stringify(assistantContext(scope))).not.toMatch(/personal@example|Private column/);
    const edit = { target: 'item', fields: { column: 'To Do', assignees: ['Avery'] } };
    expect(reviewChanges({ ...scope, canEdit: false }, [edit], 'pro')).toEqual([]);
    reviewChanges(scope, [edit], 'pro')[0].apply();
    expect(scope.update).toHaveBeenCalledWith('a', expect.objectContaining({ columnId: 'todo', assignedToUsers: [{ id: 3, name: 'Avery' }] }));
    expect(() => reviewChanges({ ...scope, item: { ...note, projectId: null } }, [edit], 'pro')).toThrow();
  });
});

describe('Ask AI control', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  const button = (name: string) => Array.from(document.querySelectorAll('button')).find(b =>
    b.textContent === name || b.getAttribute('aria-label') === name)!;
  const click = async (label: string) => act(async () => { button(label).click(); });
  const update = vi.fn();
  const fetchReply = vi.fn(async (_url: string, _options: RequestInit) => ({
    ok: true, json: async () => ({ message: 'Suggested title', changes: [{ target: 'item', fields: { title: 'Updated briefing' } }] }),
  }));
  const show = (item = note) => act(async () => {
    root.render(<ScopedAssistant scope={{ kind: 'note', item, update }} />);
  });
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    vi.clearAllMocks();
    localStorage.clear();
    vi.stubGlobal('fetch', fetchReply);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  it('sends just the open note and changes nothing before review', async () => {
    await show();
    await click('Ask AI');
    await click('Add an action checklist');
    await click('Send to AI');
    const [url, options] = fetchReply.mock.calls[0];
    expect(url).toBe('/api/ai/assist');
    expect(JSON.parse(String(options.body)).context.items).toEqual([expect.objectContaining({ title: 'Briefing' })]);
    expect(host.textContent).toContain('Updated briefing');
    expect(update).not.toHaveBeenCalled();
    await click('Apply changes');
    expect(update).toHaveBeenCalledExactlyOnceWith('a', { title: 'Updated briefing' });
    expect(host.textContent).toContain('Changes applied');
  });
  it('blocks stale previews and clears the conversation on switching items', async () => {
    await show();
    await click('Ask AI');
    await click('Summarize this note');
    await click('Send to AI');
    await show({ ...note, description: 'Edited since asking' });
    await click('Apply changes');
    expect(host.textContent).toContain('changed');
    expect(update).not.toHaveBeenCalled();
    await show({ ...note, id: 'b' });
    expect(host.textContent).not.toContain('Updated briefing');
  });
  it('opens the project dialog from the header and hides edit suggestions for viewers', async () => {
    await act(async () => root.render(<ScopedAssistant scope={{ ...projectScope(), canEdit: false }} />));
    await click('Ask AI about this project');
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('City guide');
    expect(dialog?.textContent).toContain('View only');
    expect(dialog?.textContent).not.toContain('Create tasks');
  });
});

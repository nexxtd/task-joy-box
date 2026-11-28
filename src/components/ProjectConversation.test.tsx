import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ProjectConversation, { type ConversationMode } from './ProjectConversation';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const storedRect = { x: 500, y: 200, w: 420, h: 500 };
const props = { projectId: 1, projectName: 'Layout review', currentUserId: 1, tasks: [], notes: [] };
const key = 'project_chat_window_v1';
let root: Root;
let container: HTMLDivElement;
const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

function button(label: string) {
  const result = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  expect(result).not.toBeNull();
  return result!;
}

function rect() {
  const window = document.querySelector<HTMLElement>('[role="dialog"]');
  expect(window).not.toBeNull();
  return { x: parseFloat(window!.style.left), y: parseFloat(window!.style.top),
    w: parseFloat(window!.style.width), h: parseFloat(window!.style.height) };
}

function pointer(target: EventTarget, type: string, x: number, y: number) {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
}

function DockableConversation() {
  const [mode, setMode] = useState<ConversationMode>('floating');
  return <ProjectConversation {...props} mode={mode} onModeChange={setMode} />;
}

describe('project chat window controls', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ messages: [] }) })));
    vi.stubGlobal('innerWidth', 1200);
    vi.stubGlobal('innerHeight', 800);
    HTMLElement.prototype.scrollIntoView = vi.fn();
    localStorage.clear();
    localStorage.setItem(key, JSON.stringify(storedRect));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.style.userSelect = '';
    if (originalScrollIntoView) HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    else delete HTMLElement.prototype.scrollIntoView;
    vi.unstubAllGlobals();
  });

  it('places the move handle directly after the top-left resize handle and portals the window', async () => {
    await act(async () => root.render(<ProjectConversation {...props} mode="floating" />));
    expect(button('Resize chat from top left').nextElementSibling).toBe(button('Move chat window'));
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('uses the top-left resize handle to move the top/left edges instead of the bottom/right edges', async () => {
    await act(async () => root.render(<ProjectConversation {...props} mode="floating" />));
    act(() => {
      pointer(button('Resize chat from top left'), 'pointerdown', 512, 212);
      pointer(window, 'pointermove', 412, 162);
      pointer(window, 'pointerup', 412, 162);
    });
    expect(rect()).toEqual({ x: 400, y: 150, w: 520, h: 550 });
  });

  it('moves from the separate handle and applies final pointer-up coordinates', async () => {
    await act(async () => root.render(<ProjectConversation {...props} mode="floating" />));
    act(() => {
      pointer(button('Move chat window'), 'pointerdown', 550, 220);
      pointer(window, 'pointerup', 600, 260);
    });
    expect(rect()).toEqual({ x: 550, y: 240, w: 420, h: 500 });
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(rect());
  });

  it('supports keyboard movement and top-left resizing', async () => {
    await act(async () => root.render(<ProjectConversation {...props} mode="floating" />));
    act(() => {
      button('Move chat window').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      button('Resize chat from top left').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true, bubbles: true }));
    });
    expect(rect()).toEqual({ x: 490, y: 160, w: 420, h: 540 });
  });

  it('preserves the existing dock/float action and restores the floating rectangle', async () => {
    await act(async () => root.render(<DockableConversation />));
    act(() => {
      pointer(button('Move chat window'), 'pointerdown', 550, 220);
      pointer(window, 'pointerup', 600, 260);
    });
    const floating = rect();
    await act(async () => button('Dock the chat to the side').click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('aside')).not.toBeNull();
    await act(async () => button('Float the chat window').click());
    expect(rect()).toEqual(floating);
  });

  it('ends pointer cancellation and restores the previous text-selection setting', async () => {
    await act(async () => root.render(<ProjectConversation {...props} mode="floating" />));
    document.body.style.userSelect = 'text';
    act(() => {
      pointer(button('Move chat window'), 'pointerdown', 550, 220);
      pointer(window, 'pointermove', 600, 260);
      pointer(window, 'pointercancel', 600, 260);
    });
    const cancelled = rect();
    expect(document.body.style.userSelect).toBe('text');
    act(() => pointer(window, 'pointermove', 1000, 600));
    expect(rect()).toEqual(cancelled);
  });

  it('keeps the floating window inside a newly smaller viewport', async () => {
    await act(async () => root.render(<ProjectConversation {...props} mode="floating" />));
    act(() => {
      vi.stubGlobal('innerWidth', 375);
      vi.stubGlobal('innerHeight', 300);
      window.dispatchEvent(new Event('resize'));
    });
    expect(rect()).toEqual({ x: 12, y: 12, w: 351, h: 276 });
  });

  it('supports tearing docked chat back out to floating mode from top-left drag handle', async () => {
    function DockedWithFloatCallback() {
      const [mode, setMode] = useState<ConversationMode>('docked');
      return (
        <ProjectConversation
          {...props}
          mode={mode}
          onModeChange={setMode}
        />
      );
    }
    await act(async () => root.render(<DockedWithFloatCallback />));
    const dragOutBtn = button('Drag docked chat out');
    act(() => {
      pointer(dragOutBtn, 'pointerdown', 900, 120);
      pointer(window, 'pointermove', 650, 220);
      pointer(window, 'pointerup', 650, 220);
    });
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('supports inline chat top-left Move drag handle into side/dock or float', async () => {
    const onPopOutToSide = vi.fn();
    await act(async () =>
      root.render(
        <div className="flex">
          <ProjectConversation {...props} mode="inline" onPopOutToSide={onPopOutToSide} />
          <div data-chat-dock-dropzone="true" style={{ width: 300, height: 600 }} />
        </div>,
      ),
    );
    const moveBtn = button('Move chat to side panel');
    const dockZone = document.querySelector('[data-chat-dock-dropzone="true"]') as HTMLElement;
    dockZone.getBoundingClientRect = () => ({
      left: 900,
      right: 1200,
      top: 0,
      bottom: 600,
      width: 300,
      height: 600,
      x: 900,
      y: 0,
      toJSON: () => ({}),
    });

    // Dropping on dock zone snaps chat into side dock
    act(() => {
      pointer(moveBtn, 'pointerdown', 100, 100);
      pointer(window, 'pointermove', 950, 250);
      pointer(window, 'pointerup', 950, 250);
    });
    expect(onPopOutToSide).toHaveBeenCalledWith('docked');

    // Dragging & releasing away from dock pops chat into floating mode
    onPopOutToSide.mockClear();
    act(() => {
      pointer(moveBtn, 'pointerdown', 100, 100);
      pointer(window, 'pointermove', 400, 200);
      pointer(window, 'pointerup', 400, 200);
    });
    expect(onPopOutToSide).toHaveBeenCalledWith('floating', expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }));
  });
  it('attaches a pangea-dragged task to the composer even if the release event was missed, then sends it with the message', async () => {
    const { beginPointerPlannerDrag, finishPointerPlannerDrag } = await import('@/lib/plannerDrag');
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      json: async () => (init?.method === 'POST'
        ? { message: { id: 9, message: 'see this', userId: 1, authorName: 'Me', createdAt: new Date().toISOString(), linkedType: 'task', linkedId: 't1', linkedTitle: 'Ship it' } }
        : { messages: [] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const onOpenTask = vi.fn();
    await act(async () => root.render(
      <ProjectConversation {...props} tasks={[{ id: 't1', title: 'Ship it' }]} mode="floating" onOpenTask={onOpenTask} />,
    ));
    const chat = document.querySelector<HTMLElement>('[data-planner-chat-dropzone]')!;
    const original = document.elementsFromPoint;
    document.elementsFromPoint = (() => [chat]) as typeof document.elementsFromPoint;
    try {
      act(() => beginPointerPlannerDrag({ type: 'task', id: 't1', title: 'Ship it', projectId: null }));
      expect(document.body.textContent).toContain('Drop here to attach');
      act(() => pointer(window, 'pointermove', 600, 300));
      let handled = false;
      await act(async () => { handled = finishPointerPlannerDrag(); });
      expect(handled).toBe(true);
      // Dropping only attaches a card to the composer; nothing is posted yet.
      expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'POST')).toBe(false);
      expect(document.body.textContent).toContain('Ship it');
      expect(document.body.textContent).not.toContain('Drop here to attach');
      const open = document.querySelector<HTMLButtonElement>('button[title="Open task"]');
      expect(open).not.toBeNull();
      act(() => open!.click());
      expect(onOpenTask).toHaveBeenCalledWith('t1');
    } finally {
      document.elementsFromPoint = original;
    }
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    act(() => {
      setValue.call(textarea, 'see this');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
    expect(post).toBeDefined();
    const body = (post![1] as RequestInit).body as FormData;
    expect(body.get('message')).toBe('see this');
    expect(body.get('linkedType')).toBe('task');
    expect(body.get('linkedId')).toBe('t1');
    expect(body.get('linkedTitle')).toBe('Ship it');
  });

  it('attaches a natively dragged task when dragend lands on the chat without a drop event', async () => {
    const { startPlannerItemDrag } = await import('@/lib/plannerDrag');
    await act(async () => root.render(
      <ProjectConversation {...props} tasks={[{ id: 't2', title: 'Write docs' }]} mode="docked" />,
    ));
    const chat = document.querySelector<HTMLElement>('[data-planner-chat-dropzone]')!;
    const original = document.elementsFromPoint;
    document.elementsFromPoint = (() => [chat]) as typeof document.elementsFromPoint;
    try {
      const row = document.createElement('div');
      document.body.appendChild(row);
      const dataTransfer = { setData: vi.fn(), effectAllowed: 'all' };
      act(() => {
        startPlannerItemDrag({ target: row, dataTransfer, nativeEvent: new Event('dragstart') } as unknown as React.DragEvent,
          { type: 'task', id: 't2', title: 'Write docs', projectId: null });
      });
      act(() => {
        window.dispatchEvent(new MouseEvent('dragover', { clientX: 300, clientY: 300 }));
        window.dispatchEvent(new MouseEvent('dragend', { clientX: 300, clientY: 300 }));
      });
      expect(document.body.textContent).toContain('Write docs');
      expect(document.querySelector('button[title="Remove link"]')).not.toBeNull();
      row.remove();
    } finally {
      document.elementsFromPoint = original;
    }
  });
});

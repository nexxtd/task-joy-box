import type React from 'react';

export interface DraggedPlannerItem {
  type: 'task' | 'note';
  id: string;
  title: string;
  column?: string;
  projectId?: number | null;
  projectName?: string;
}

export const PLANNER_DRAG_HOVER_EVENT = 'planner-drag-hover';
export const PLANNER_CHAT_DROP_EVENT = 'planner-chat-drop';
/** Fired on window whenever a planner drag starts or ends (detail: { item }). */
export const PLANNER_DRAG_STATE_EVENT = 'planner-drag-state';

let activeDraggedItem: DraggedPlannerItem | null = null;
let pointerDraggedItem: DraggedPlannerItem | null = null;
let pointerDragDropHandled = false;
let pointerListenersAttached = false;
let lastPointer: { x: number; y: number } | null = null;
let lastBroadcastItem: DraggedPlannerItem | null = null;

function broadcastDragState() {
  if (typeof window === 'undefined') return;
  const item = activeDraggedItem ?? pointerDraggedItem;
  if (item === lastBroadcastItem) return;
  lastBroadcastItem = item;
  try {
    window.dispatchEvent(new CustomEvent(PLANNER_DRAG_STATE_EVENT, { detail: { item } }));
  } catch {
    // Ignore environments without CustomEvent.
  }
}

export function setActiveDraggedPlannerItem(item: DraggedPlannerItem | null): void {
  activeDraggedItem = item;
  broadcastDragState();
}

export function getActiveDraggedPlannerItem(): DraggedPlannerItem | null {
  return activeDraggedItem ?? pointerDraggedItem;
}

export function startPlannerItemDrag(
  e: React.DragEvent,
  item: DraggedPlannerItem,
): boolean {
  const target = e.target as HTMLElement | null;
  if (target?.closest('input, textarea, select, [contenteditable="true"], button, a')) {
    return false;
  }
  const payload: DraggedPlannerItem = {
    type: item.type,
    id: String(item.id),
    title: item.title || (item.type === 'note' ? 'Untitled note' : 'Untitled task'),
    ...(item.column ? { column: item.column } : {}),
    ...(item.projectId !== undefined ? { projectId: item.projectId } : {}),
    ...(item.projectName ? { projectName: item.projectName } : {}),
  };
  const encoded = JSON.stringify(payload);
  setActiveDraggedPlannerItem(payload);
  try {
    e.dataTransfer.setData('application/x-planner-item', encoded);
    e.dataTransfer.setData('text/plain', encoded);
    e.dataTransfer.effectAllowed = 'copyLink';
  } catch {
    // Ignore environments with synthetic/restricted dataTransfer objects.
  }
  // A pangea drag handle around this row cancels the native drag (preventDefault
  // on dragstart), so no dragend ever fires. Clear the stale payload then, and
  // on any dragend, so chats don't keep showing a drop target.
  if (typeof window !== 'undefined') {
    const native = (e as unknown as { nativeEvent?: Event }).nativeEvent;
    const clearIfStale = () => {
      if (activeDraggedItem === payload) setActiveDraggedPlannerItem(null);
    };
    // Track the cursor during the native drag so dragend can hit-test chat
    // drop zones (Firefox reports 0,0 on dragend).
    let lastNativePoint: { x: number; y: number } | null = null;
    const onOver = (ev: DragEvent) => {
      if (ev.clientX || ev.clientY) lastNativePoint = { x: ev.clientX, y: ev.clientY };
    };
    const onEnd = (ev: Event) => {
      window.removeEventListener('dragend', onEnd, true);
      window.removeEventListener('dragover', onOver, true);
      // Fallback: the drag ended over a chat but no chat drop handler ran
      // (they clear the payload). Drop it on the zone under the cursor so the
      // item still lands in the composer.
      if (activeDraggedItem === payload) {
        const de = ev as DragEvent;
        const point = lastNativePoint ?? (de.clientX || de.clientY ? { x: de.clientX, y: de.clientY } : null);
        if (point) {
          const dropzone = findDropzoneAtPoint(point.x, point.y);
          if (dropzone) {
            setActiveDraggedPlannerItem(null);
            dropzone.dispatchEvent(new CustomEvent(PLANNER_CHAT_DROP_EVENT, { detail: payload, bubbles: true }));
          }
        }
      }
      window.setTimeout(clearIfStale, 0);
    };
    window.addEventListener('dragover', onOver, true);
    window.addEventListener('dragend', onEnd, true);
    window.setTimeout(() => {
      if (native?.defaultPrevented) {
        // No dragend will follow a cancelled native drag.
        window.removeEventListener('dragend', onEnd, true);
        window.removeEventListener('dragover', onOver, true);
        clearIfStale();
      }
    }, 0);
  }
  return true;
}

export function endPlannerItemDrag(): void {
  setActiveDraggedPlannerItem(null);
}

function findDropzoneAtPoint(clientX: number, clientY: number): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  if (typeof document.elementsFromPoint === 'function') {
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const el of stack) {
      const dz = (el as HTMLElement).closest?.('[data-planner-chat-dropzone]');
      if (dz instanceof HTMLElement) return dz;
    }
  }
  const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
  const dz = el?.closest?.('[data-planner-chat-dropzone]');
  return dz instanceof HTMLElement ? dz : null;
}

function pointFromEvent(e: PointerEvent | MouseEvent | TouchEvent): { x: number; y: number } | null {
  const touchEvent = e as TouchEvent;
  if (touchEvent.changedTouches && touchEvent.changedTouches.length > 0) {
    const t = touchEvent.changedTouches[0];
    return { x: t.clientX, y: t.clientY };
  }
  const m = e as MouseEvent;
  if (typeof m.clientX === 'number' && typeof m.clientY === 'number') return { x: m.clientX, y: m.clientY };
  return null;
}

let lastHoverTarget: HTMLElement | null = null;

function handleGlobalPointerMove(e: PointerEvent | MouseEvent | TouchEvent) {
  if (!pointerDraggedItem || typeof window === 'undefined') return;
  const point = pointFromEvent(e);
  if (!point) return;
  lastPointer = point;
  const target = findDropzoneAtPoint(point.x, point.y);
  // pointermove + mousemove both fire for one gesture; skip duplicate events
  // that don't change the hovered dropzone.
  if (target === lastHoverTarget && e.type === 'mousemove') return;
  lastHoverTarget = target;
  window.dispatchEvent(
    new CustomEvent(PLANNER_DRAG_HOVER_EVENT, {
      detail: {
        item: pointerDraggedItem,
        target,
        clientX: point.x,
        clientY: point.y,
      },
    }),
  );
}

function dropOnZoneAt(item: DraggedPlannerItem, x: number, y: number): boolean {
  const dropzone = findDropzoneAtPoint(x, y);
  if (!dropzone) return false;
  pointerDragDropHandled = true;
  // The pangea onDragEnd sees finishPointerPlannerDrag() === true and skips
  // its reorder, so no synthetic Escape is needed (it used to close open
  // dialogs/side panels right after the drop).
  dropzone.dispatchEvent(
    new CustomEvent(PLANNER_CHAT_DROP_EVENT, {
      detail: item,
      bubbles: true,
    }),
  );
  return true;
}

function handleGlobalPointerUp(e: PointerEvent | MouseEvent | TouchEvent) {
  if (!pointerDraggedItem || typeof window === 'undefined') return;
  const item = pointerDraggedItem;
  const point = pointFromEvent(e) ?? lastPointer;
  window.dispatchEvent(
    new CustomEvent(PLANNER_DRAG_HOVER_EVENT, {
      detail: { item: null, target: null, clientX: point?.x ?? 0, clientY: point?.y ?? 0 },
    }),
  );
  if (point) dropOnZoneAt(item, point.x, point.y);
  detachGlobalPointerBridge();
}

// A touch drag can cancel the pointer stream (pointercancel) while the pangea
// touch sensor keeps dragging. Keep the bridge alive and rely on touchmove /
// touchend (or finishPointerPlannerDrag's last-point fallback) instead.
function handleGlobalPointerCancel() {
  /* intentionally keep listening */
}

function attachGlobalPointerBridge() {
  if (typeof window === 'undefined' || pointerListenersAttached) return;
  pointerListenersAttached = true;
  window.addEventListener('pointermove', handleGlobalPointerMove, true);
  window.addEventListener('mousemove', handleGlobalPointerMove, true);
  window.addEventListener('pointerup', handleGlobalPointerUp, true);
  window.addEventListener('mouseup', handleGlobalPointerUp, true);
  window.addEventListener('touchmove', handleGlobalPointerMove, { capture: true, passive: true });
  window.addEventListener('touchend', handleGlobalPointerUp, true);
  window.addEventListener('pointercancel', handleGlobalPointerCancel, true);
}

function detachGlobalPointerBridge() {
  pointerDraggedItem = null;
  lastPointer = null;
  lastHoverTarget = null;
  broadcastDragState();
  if (typeof window === 'undefined' || !pointerListenersAttached) return;
  pointerListenersAttached = false;
  window.removeEventListener('pointermove', handleGlobalPointerMove, true);
  window.removeEventListener('mousemove', handleGlobalPointerMove, true);
  window.removeEventListener('pointerup', handleGlobalPointerUp, true);
  window.removeEventListener('mouseup', handleGlobalPointerUp, true);
  window.removeEventListener('touchmove', handleGlobalPointerMove, true);
  window.removeEventListener('touchend', handleGlobalPointerUp, true);
  window.removeEventListener('pointercancel', handleGlobalPointerCancel, true);
}

export function beginPointerPlannerDrag(item: DraggedPlannerItem): void {
  pointerDragDropHandled = false;
  // During a pangea drag the row's native dragstart/dragend don't fire, so a
  // payload left over from an earlier native drag would shadow this item.
  activeDraggedItem = null;
  pointerDraggedItem = {
    type: item.type,
    id: String(item.id),
    title: item.title || (item.type === 'note' ? 'Untitled note' : 'Untitled task'),
    ...(item.column ? { column: item.column } : {}),
    ...(item.projectId !== undefined ? { projectId: item.projectId } : {}),
    ...(item.projectName ? { projectName: item.projectName } : {}),
  };
  lastPointer = null;
  lastHoverTarget = null;
  attachGlobalPointerBridge();
  broadcastDragState();
}

export function finishPointerPlannerDrag(): boolean {
  // Fallback: the release event never reached us (touch cancel, a child that
  // stopped propagation, ...). Use the last pointer position we saw.
  if (!pointerDragDropHandled && pointerDraggedItem && lastPointer) {
    dropOnZoneAt(pointerDraggedItem, lastPointer.x, lastPointer.y);
  }
  const handled = pointerDragDropHandled;
  pointerDragDropHandled = false;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(PLANNER_DRAG_HOVER_EVENT, {
        detail: { item: null, target: null, clientX: 0, clientY: 0 },
      }),
    );
  }
  detachGlobalPointerBridge();
  return handled;
}

/**
 * Run a synchronous layout change (collapsing expanded rows, mounting drop
 * hints) right before a @hello-pangea/dnd lift, and keep the grabbed row at
 * the same spot on screen.
 *
 * Without this, content above the grabbed row grows or shrinks during
 * onBeforeCapture, the row slides away from the cursor, and dnd measures the
 * lift from the moved position — the card then floats offset from the pointer
 * and the drop index feels wrong. We measure the row before and after, and
 * scroll its nearest scroll container by the difference.
 */
export function runKeepingDraggableAnchored(draggableId: string | undefined, mutate: () => void): void {
  const find = () => (draggableId && typeof document !== 'undefined'
    ? document.querySelector<HTMLElement>(`[data-rfd-draggable-id="${CSS.escape(draggableId)}"]`)
    : null);
  const before = find()?.getBoundingClientRect().top;
  mutate();
  if (before == null) return;
  const el = find();
  if (!el) return;
  const delta = el.getBoundingClientRect().top - before;
  if (Math.abs(delta) < 1) return;
  let node: HTMLElement | null = el.parentElement;
  while (node && node !== document.body) {
    const oy = getComputedStyle(node).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight) {
      node.scrollTop += delta;
      return;
    }
    node = node.parentElement;
  }
  // Page-level scrolling fallback.
  window.scrollBy(0, delta);
}

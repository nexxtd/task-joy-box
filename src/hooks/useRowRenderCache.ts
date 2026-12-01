import { useRef } from 'react';
import type { ReactElement } from 'react';

/**
 * Reuses the rendered JSX of list rows across renders of a big page.
 *
 * The Tasks / Notes pages are single huge components, so any UI-only state
 * change there (collapsing or hiding a project, opening a filter menu,
 * switching the project filter) used to rebuild every row on the page. React
 * skips a subtree when it receives the exact same element object, so rows are
 * cached per item and handed back unchanged until something they actually read
 * changes:
 *  - `deps`: every page-level value a row reads (board data, row UI state…).
 *    Any change drops the whole cache, so a cached row never holds a stale
 *    handler for state it depends on.
 *  - per row: the item object, the drag-handle props and the dragging flag.
 */
type Entry = { item: unknown; handle: unknown; dragging: boolean; el: ReactElement };

const sameDeps = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

export function useRowRenderCache(deps: readonly unknown[]) {
  const ref = useRef<{ deps: readonly unknown[]; map: Map<string, Entry> } | null>(null);
  if (!ref.current || !sameDeps(ref.current.deps, deps)) {
    ref.current = { deps, map: new Map() };
  }
  const map = ref.current.map;
  return <T extends { id: string }>(
    item: T,
    handle: unknown,
    dragging: boolean | undefined,
    build: () => ReactElement,
  ): ReactElement => {
    const hit = map.get(item.id);
    const isDragging = !!dragging;
    if (hit && hit.item === item && hit.handle === handle && hit.dragging === isDragging) return hit.el;
    const el = build();
    map.set(item.id, { item, handle, dragging: isDragging, el });
    return el;
  };
}

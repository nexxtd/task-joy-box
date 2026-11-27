import { describe, expect, it } from 'vitest';
import {
  compactWidgets, getWidgetGrab, moveWidgetFromGrab, normalizeWidget,
  resizeWidget, widgetColumnPitch, widgetsIntersect, widgetDensity, WIDGET_ROW_PITCH,
} from './widgetGeometry';

const widget = (id: string, col: number, row: number, w = 6, h = 5) => ({ id, col, row, w, h });

describe('widget layout compaction', () => {
  it('fills the gap left when a module is made shorter', () => {
    const resized = widget('resized', 1, 1, 6, 5);
    const result = compactWidgets([resized, widget('below', 1, 10), widget('adjacent', 7, 1)], resized.id);
    expect(result.find(item => item.id === 'below')?.row).toBe(6);
    expect(result.find(item => item.id === 'adjacent')?.row).toBe(1);
    expect(result.find(item => item.id === 'resized')).toEqual(resized);
  });

  it('only pulls a module into a space that fits its full width and height', () => {
    const result = compactWidgets([
      widget('resized', 1, 1, 6, 5), widget('beside', 7, 1, 6, 7),
      widget('narrow-below', 1, 10, 6, 5), widget('wide-below', 1, 16, 12, 5),
    ], 'resized');
    expect(result.find(item => item.id === 'narrow-below')?.row).toBe(6);
    expect(result.find(item => item.id === 'wide-below')?.row).toBe(11);
    for (const left of result) for (const right of result) {
      if (left.id !== right.id) expect(widgetsIntersect(left, right)).toBe(false);
    }
  });

  it('does not move the actively resized module out from under the pointer', () => {
    const active = widget('active', 5, 7, 6, 5);
    const result = compactWidgets([active, widget('below', 5, 14)], active.id);
    expect(result.find(item => item.id === active.id)).toEqual(active);
    expect(result.find(item => item.id === 'below')?.row).toBe(1);
  });

  it('heals tiny legacy modules and overlapping saved positions without mutating input', () => {
    const input = [widget('old', 12, 1, 1, 1), widget('other', 9, 1, 6, 5)];
    const before = structuredClone(input);
    const result = compactWidgets(input);
    expect(input).toEqual(before);
    expect(result.every(item => item.w >= 6 && item.h >= 5)).toBe(true);
    expect(result.every(item => item.col + item.w <= 13)).toBe(true);
    expect(widgetsIntersect(result[0], result[1])).toBe(false);
  });
});

describe('widget pointer anchoring', () => {
  const bounds = { left: 100, top: 40, width: 1216 };
  const pitch = widgetColumnPitch(bounds.width);

  it('keeps a grab near the left edge instead of centering the module', () => {
    const current = widget('moving', 5, 3, 6, 5);
    const pointer = { x: bounds.left + 4 * pitch + 7, y: bounds.top + 2 * WIDGET_ROW_PITCH + 19 };
    const grab = getWidgetGrab(pointer.x, pointer.y, bounds, current);
    expect(grab.x).toBeCloseTo(7);
    expect(grab.y).toBe(19);
    expect(moveWidgetFromGrab(pointer.x, pointer.y, bounds, grab, current)).toEqual({ col: 5, row: 3, w: 6, h: 5 });
    expect(moveWidgetFromGrab(pointer.x + pitch, pointer.y + WIDGET_ROW_PITCH, bounds, grab, current))
      .toEqual({ col: 6, row: 4, w: 6, h: 5 });
  });

  it('uses the grid gutter when translating horizontal movement', () => {
    expect(pitch).toBeCloseTo((1216 + 16) / 12);
    const current = widget('moving', 1, 1);
    expect(moveWidgetFromGrab(bounds.left + 3 * pitch + 10, bounds.top + 20, bounds, { x: 10, y: 20 }, current).col).toBe(4);
  });

  it('tracks a scrolled grid through its viewport rectangle without counting the scroll twice', () => {
    const current = widget('moving', 1, 5);
    const grab = { x: 13, y: 21 };
    const pointerX = bounds.left + grab.x;
    const pointerY = bounds.top + 4 * WIDGET_ROW_PITCH + grab.y;
    const scrolled = { ...bounds, top: bounds.top - 2 * WIDGET_ROW_PITCH };
    expect(moveWidgetFromGrab(pointerX, pointerY, scrolled, grab, current).row).toBe(7);
  });

  it('preserves the original picker-card grab point when adding a module', () => {
    const dimensions = widget('new', 1, 1, 6, 5);
    const grab = { x: 9, y: 15 };
    const result = moveWidgetFromGrab(bounds.left + 2 * pitch + grab.x, bounds.top + WIDGET_ROW_PITCH + grab.y,
      bounds, grab, dimensions);
    expect(result).toEqual({ col: 3, row: 2, w: 6, h: 5 });
  });

  it('keeps a dragged module inside the grid at either horizontal edge', () => {
    const current = widget('moving', 1, 1, 6, 5);
    expect(moveWidgetFromGrab(-1000, -1000, bounds, { x: 10, y: 10 }, current)).toEqual({ col: 1, row: 1, w: 6, h: 5 });
    expect(moveWidgetFromGrab(10000, 300, bounds, { x: 10, y: 10 }, current).col).toBe(7);
  });
});

describe('widget resize limits', () => {
  it('prevents unreadable small modules', () => {
    expect(resizeWidget(widget('sizing', 1, 1, 8, 6), -10000, -10000, 1200))
      .toEqual({ col: 1, row: 1, w: 6, h: 5 });
  });

  it('respects custom size limits per module', () => {
    const limits = { minW: 8, minH: 6, maxW: 10, maxH: 8 };
    expect(resizeWidget(widget('custom', 1, 1, 8, 6), -10000, -10000, 1200, limits))
      .toEqual({ col: 1, row: 1, w: 8, h: 6 });
    expect(resizeWidget(widget('custom', 1, 1, 8, 6), 10000, 10000, 1200, limits))
      .toEqual({ col: 1, row: 1, w: 10, h: 8 });
  });

  it('keeps a resized module within the remaining grid columns', () => {
    expect(resizeWidget(widget('sizing', 5, 1, 6, 5), 10000, 10000, 1200))
      .toEqual({ col: 5, row: 1, w: 8, h: 30 });
  });

  it('normalizes malformed saved dimensions into finite valid geometry', () => {
    expect(normalizeWidget({ col: Infinity, row: NaN, w: -100, h: 500 }))
      .toEqual({ col: 1, row: 1, w: 6, h: 30 });
  });

  it('enforces limitsMap bounds resolved by both module id and widget type', () => {
    const items = [
      { id: 'w-stats', type: 'stats', col: 1, row: 1, w: 6, h: 2 },
      { id: 'w-id-override', type: 'notes', col: 7, row: 1, w: 6, h: 2 },
    ];
    const limitsMap = {
      stats: { minW: 8, minH: 6, maxW: 12, maxH: 9 },
      'w-id-override': { minW: 6, minH: 5, maxW: 8, maxH: 7 },
    };

    const compacted = compactWidgets(items, 'w-stats', limitsMap);
    const stats = compacted.find((w) => w.id === 'w-stats')!;
    const override = compacted.find((w) => w.id === 'w-id-override')!;

    expect(stats.w).toBe(8);
    expect(stats.h).toBe(6);
    expect(override.w).toBe(6);
    expect(override.h).toBe(5);
    expect(widgetsIntersect(stats, override)).toBe(false);
  });
});

describe('grid rules: no gaps, fitting widgets move up, non-fitting stay', () => {
  const small = { minW: 3, minH: 1 };
  const limits = { a: small, b: small, c: small, d: small };
  const kpi = (id: string, col: number, row: number, w: number, h: number) => ({ id, type: id, col, row, w, h });

  it('pulls a widget up into freed space when it fits', () => {
    // 'a' was removed from rows 1-2; 'b' below it moves up.
    const out = compactWidgets([kpi('b', 1, 3, 6, 2), kpi('c', 7, 1, 6, 4)], undefined, limits);
    expect(out.find(w => w.id === 'b')?.row).toBe(1);
    expect(out.find(w => w.id === 'c')?.row).toBe(1);
  });

  it('leaves a widget below when the freed space is too narrow for it', () => {
    const out = compactWidgets([
      kpi('a', 1, 1, 6, 2),
      kpi('c', 10, 1, 3, 2),
      kpi('b', 1, 3, 12, 2), // 12 wide: cannot slide next to a/c
    ], undefined, limits);
    expect(out.find(w => w.id === 'b')?.row).toBe(3);
  });

  it('never leaves a vertical hole under a column after compaction', () => {
    const out = compactWidgets([
      kpi('a', 1, 4, 4, 1), kpi('b', 5, 9, 4, 2), kpi('c', 9, 20, 4, 3), kpi('d', 1, 30, 12, 1),
    ], undefined, limits);
    expect(out.map(w => w.row).slice(0, 3)).toEqual([1, 1, 1]);
    expect(out.find(w => w.id === 'd')?.row).toBe(4);
    for (const x of out) for (const y of out) if (x.id !== y.id) expect(widgetsIntersect(x, y)).toBe(false);
  });

  it('allows 3x1 KPI tiles when a widget opts into compact limits', () => {
    expect(resizeWidget(widget('kpi', 1, 1, 6, 4), -10000, -10000, 1200, small)).toEqual({ col: 1, row: 1, w: 3, h: 1 });
  });

  it('maps box size to a content density without touching type size', () => {
    expect(widgetDensity(6, 1)).toBe('tiny');
    expect(widgetDensity(12, 2)).toBe('small');
    expect(widgetDensity(3, 5)).toBe('small');
    expect(widgetDensity(6, 4)).toBe('medium');
    expect(widgetDensity(8, 3)).toBe('large');
  });
});

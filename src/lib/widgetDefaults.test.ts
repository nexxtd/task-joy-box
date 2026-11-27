import { describe, expect, it, beforeEach } from 'vitest';
import {
  COMPACT_MIN_WIDGET_COLUMNS,
  COMPACT_MIN_WIDGET_ROWS,
  MIN_WIDGET_COLUMNS,
  MIN_WIDGET_ROWS,
  compactWidgets,
  normalizeWidget,
  resizeWidget,
} from './widgetGeometry';
import {
  clearLayoutCustomization,
  hasLayoutCustomizationFlag,
  layoutSignature,
  layoutTypeSignature,
  markLayoutCustomized,
  shouldUpgradeUncustomizedLayout,
} from './widgetDefaults';
import {
  PROJECT_HOME_WIDGETS,
  defaultProjectHomeLayout,
  legacyDefaultProjectHomeLayout,
} from '@/components/projects/projectHomeWidgets';

const PROJECT_HOME_LIMITS = Object.fromEntries(
  PROJECT_HOME_WIDGETS.map(w => [
    w.type,
    { minW: w.minW, minH: w.minH, maxW: w.maxW, maxH: w.maxH },
  ]),
);

describe('Project Home compact widget bounds & gap compaction', () => {
  it('allows shorter heights down to 2 rows while preventing skinny widths below 4 columns when explicit limits are provided', () => {
    const resized = resizeWidget(
      { id: 'w1', type: 'progress-overview', col: 1, row: 1, w: 6, h: 4 },
      -900,
      -500,
      1200,
      { minW: 4, minH: 2 },
    );

    expect(resized.w).toBeGreaterThanOrEqual(COMPACT_MIN_WIDGET_COLUMNS);
    expect(resized.w).toBe(4);
    // Explicit limits win; the global compact floor (3x1) is lower still.
    expect(resized.h).toBe(2);
    expect(resized.h).toBeGreaterThanOrEqual(COMPACT_MIN_WIDGET_ROWS);
  });

  it('still enforces standard 6x5 defaults when no custom limits are passed', () => {
    const normalized = normalizeWidget({ id: 'w1', col: 1, row: 1, w: 3, h: 2 });
    expect(normalized.w).toBe(MIN_WIDGET_COLUMNS);
    expect(normalized.h).toBe(MIN_WIDGET_ROWS);
  });

  it('closes gaps when a widget is removed by pulling fitting widgets up while leaving wider blockers below in place', () => {
    const initial = [
      { id: 'top-left', type: 'summary-stats', col: 1, row: 1, w: 6, h: 3 },
      { id: 'top-right', type: 'members', col: 7, row: 1, w: 6, h: 3 },
      { id: 'narrow-fit', type: 'progress-overview', col: 1, row: 4, w: 6, h: 2 },
      { id: 'too-wide', type: 'milestones', col: 1, row: 6, w: 12, h: 3 },
    ];

    // Removing top-left leaves a 6x3 hole at col 1 row 1. narrow-fit (w=6) pulls up,
    // while too-wide (w=12) stays below top-right (row 1+3 = 4) instead of colliding.
    const remaining = initial.filter(w => w.id !== 'top-left');
    const compacted = compactWidgets(remaining, undefined, PROJECT_HOME_LIMITS);
    const byId = new Map(compacted.map(w => [w.id, w]));

    expect(byId.get('narrow-fit')?.row).toBe(1);
    expect(byId.get('top-right')?.row).toBe(1);
    expect(byId.get('too-wide')?.row).toBe(4);
  });

  it('keeps all defaultProjectHomeLayout widgets within their configured min/max limits and includes short thin+thick tiles', () => {
    const legacy = legacyDefaultProjectHomeLayout();
    const fresh = defaultProjectHomeLayout();

    expect(fresh.some(w => w.h <= 2)).toBe(true);
    expect(fresh.some(w => w.w <= 4)).toBe(true);
    expect(fresh.some(w => w.w >= 8)).toBe(true);
    expect(legacy.length).toBeGreaterThan(0);

    const compacted = compactWidgets(fresh, undefined, PROJECT_HOME_LIMITS);
    const byId = new Map(compacted.map(w => [w.id, w]));
    fresh.forEach(orig => {
      const packed = byId.get(orig.id);
      expect(packed?.col).toBe(orig.col);
      expect(packed?.row).toBe(orig.row);
      expect(packed?.w).toBe(orig.w);
      expect(packed?.h).toBe(orig.h);
    });
  });
});

describe('Default widget layout migration vs user customization protection', () => {
  const storageKey = 'test_grid_layout_v1';

  beforeEach(() => {
    localStorage.clear();
  });

  it('upgrades untouched legacy default layouts to new defaults for users who never customized', () => {
    const legacy = legacyDefaultProjectHomeLayout();
    const shouldUpgrade = shouldUpgradeUncustomizedLayout(
      storageKey,
      legacy,
      [layoutSignature(legacy)],
      [layoutTypeSignature(legacy)],
    );
    expect(shouldUpgrade).toBe(true);
  });

  it('never wipes layouts once the user has customized or after __customized flag is set', () => {
    const legacy = legacyDefaultProjectHomeLayout();
    const customized = [
      ...legacy.slice(0, 2),
      { ...legacy[2], col: 1, row: 12, w: 6, h: 4 },
    ];

    expect(
      shouldUpgradeUncustomizedLayout(
        storageKey,
        customized,
        [layoutSignature(legacy)],
        [layoutTypeSignature(legacy)],
      ),
    ).toBe(false);

    markLayoutCustomized(storageKey);
    expect(hasLayoutCustomizationFlag(storageKey)).toBe(true);
    expect(
      shouldUpgradeUncustomizedLayout(
        storageKey,
        legacy,
        [layoutSignature(legacy)],
        [layoutTypeSignature(legacy)],
      ),
    ).toBe(false);

    clearLayoutCustomization(storageKey);
    expect(hasLayoutCustomizationFlag(storageKey)).toBe(false);
  });
});

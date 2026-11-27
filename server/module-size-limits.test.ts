import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Dashboard and Insights widget definition minimums', () => {
  it('supports compact module minimums (>= 3x1 KPI tiles) while keeping compact options enabled on Insights and Dashboard', () => {
    const rootDir = process.cwd();
    for (const relPath of ['src/pages/Insights.tsx', 'src/pages/Dashboard.tsx']) {
      const source = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      const minHValues = [...source.matchAll(/\bminH\s*:\s*(\d+)/g)].map(m => Number(m[1]));
      const minWValues = [...source.matchAll(/\bminW\s*:\s*(\d+)/g)].map(m => Number(m[1]));

      expect(minHValues.length, `${relPath} should declare custom module minH bounds`).toBeGreaterThan(0);
      for (const h of minHValues) {
        expect(h, `${relPath} had minH:${h} below compact floor 1`).toBeGreaterThanOrEqual(1);
      }
      for (const w of minWValues) {
        expect(w, `${relPath} had minW:${w} below compact floor 3`).toBeGreaterThanOrEqual(3);
      }
      expect(minHValues.some(h => h <= 1), `${relPath} should allow 1-row KPI widgets (minH <= 1)`).toBe(true);
      expect(minWValues.some(w => w <= 3), `${relPath} should allow 3-column KPI widgets (minW <= 3)`).toBe(true);
    }
  });
});


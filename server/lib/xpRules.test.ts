import { describe, it, expect } from 'vitest';
import {
  DEFAULT_XP_CONFIG as cfg, diffSnapshotXp, applyCap, focusAward, levelFromXp, computeStreak, isChecklistDone, shiftDay,
} from './xpRules';
import { isMascotItemUnlocked, effectiveMascot, MASCOT_SPECIES, sanitizeMascotConfig } from '../../shared/mascots';

const NOW = Date.parse('2026-11-27T12:00:00Z');
const old = '2026-11-20T09:00:00Z';
const task = (over: Record<string, unknown> = {}) => ({ id: 't1', title: 'T', createdAt: old, completed: false, subtasks: [], checklists: [], ...over });

describe('diffSnapshotXp (tasks)', () => {
  it('awards a task once when it flips to done', () => {
    const d = diffSnapshotXp('task', [task()], [task({ completed: true })], NOW, cfg);
    expect(d.awards).toEqual([{ sourceType: 'task', sourceId: 't1', base: 10 }]);
    expect(d.revokes).toEqual([]);
  });
  it('revokes on uncomplete (undo)', () => {
    const d = diffSnapshotXp('task', [task({ status: 'completed' })], [task({ status: 'to_do' })], NOW, cfg);
    expect(d.revokes).toEqual([{ sourceType: 'task', sourceId: 't1' }]);
    expect(d.awards).toEqual([]);
  });
  it('gives nothing for a task created and ticked straight away', () => {
    const fresh = new Date(NOW - 20_000).toISOString();
    expect(diffSnapshotXp('task', [task({ createdAt: fresh })], [task({ createdAt: fresh, completed: true })], NOW, cfg).awards).toEqual([]);
    // brand-new in the same save also earns nothing
    expect(diffSnapshotXp('task', [], [task({ completed: true })], NOW, cfg).awards).toEqual([]);
  });
  it('awards nested subtasks individually', () => {
    const prev = task({ subtasks: [{ id: 's1', completed: false, children: [{ id: 's2', completed: false }] }] });
    const next = task({ subtasks: [{ id: 's1', completed: true, children: [{ id: 's2', completed: true }] }] });
    const d = diffSnapshotXp('task', [prev], [next], NOW, cfg);
    expect(d.awards.map(a => a.sourceId)).toEqual(['t1/s1', 't1/s2']);
    expect(d.awards.every(a => a.base === 5)).toBe(true);
  });
  it('deleting a completed task keeps XP (no revoke)', () => {
    expect(diffSnapshotXp('task', [task({ completed: true })], [], NOW, cfg).revokes).toEqual([]);
  });
});

describe('checklists', () => {
  const cl = (n: number, done: boolean) => ({ id: 'c1', title: 'C', items: Array.from({ length: n }, (_, i) => ({ id: 'i' + i, text: 'x', completed: done })) });
  it('needs at least 3 items', () => {
    expect(isChecklistDone(cl(2, true), 3)).toBe(false);
    expect(isChecklistDone(cl(3, true), 3)).toBe(true);
    expect(diffSnapshotXp('task', [task({ checklists: [cl(2, false)] })], [task({ checklists: [cl(2, true)] })], NOW, cfg).awards).toEqual([]);
  });
  it('awards when all items are ticked and revokes when one is unticked', () => {
    const a = diffSnapshotXp('note', [task({ checklists: [cl(3, false)] })], [task({ checklists: [cl(3, true)] })], NOW, cfg);
    expect(a.awards).toEqual([{ sourceType: 'checklist', sourceId: 'note:t1/c1', base: 10 }]);
    const r = diffSnapshotXp('note', [task({ checklists: [cl(3, true)] })], [task({ checklists: [cl(3, false)] })], NOW, cfg);
    expect(r.revokes).toEqual([{ sourceType: 'checklist', sourceId: 'note:t1/c1' }]);
  });
});

describe('notes', () => {
  it('awards once when marked as finished', () => {
    const d = diffSnapshotXp('note', [task()], [task({ finished: true })], NOW, cfg);
    expect(d.awards).toEqual([{ sourceType: 'note', sourceId: 't1', base: 5 }]);
  });
  it('a note already finished that also gets completed earns nothing more', () => {
    expect(diffSnapshotXp('note', [task({ finished: true })], [task({ finished: true, completed: true })], NOW, cfg).awards).toEqual([]);
  });
});

describe('caps', () => {
  it('clamps to what is left of the daily cap', () => {
    expect(applyCap(10, 0, 50)).toBe(10);
    expect(applyCap(10, 45, 50)).toBe(5);
    expect(applyCap(10, 50, 50)).toBe(0);
    expect(applyCap(10, 70, 50)).toBe(0);
    expect(applyCap(10, 999, null)).toBe(10);
  });
});

describe('focus', () => {
  it('earns nothing under the minimum', () => {
    expect(focusAward(4, true, cfg)).toBeNull();
  });
  it('1 XP per minute plus bonus for a full session', () => {
    expect(focusAward(25, true, cfg)).toEqual({ perMinute: 25, bonus: 10, total: 35 });
  });
  it('ending early keeps per-minute XP without bonus', () => {
    expect(focusAward(12, false, cfg)).toEqual({ perMinute: 12, bonus: 0, total: 12 });
  });
});

describe('levels', () => {
  it('maps XP onto levels with progress', () => {
    expect(levelFromXp(0, [0, 50, 120]).level).toBe(1);
    const l = levelFromXp(75, [0, 50, 120]);
    expect(l.level).toBe(2);
    expect(l.nextLevelXp).toBe(120);
    expect(l.levelProgress).toBeCloseTo(25 / 70);
  });
  it('keeps levelling past the table', () => {
    const l = levelFromXp(260, [0, 50, 120]);
    expect(l.level).toBe(5); // step 70: 190 -> 4, 260 -> 5
  });
});

describe('streaks', () => {
  const today = '2026-11-27';
  const days = (n: number, from = today) => Array.from({ length: n }, (_, i) => shiftDay(from, -i));
  it('counts consecutive days ending today', () => {
    expect(computeStreak(days(4), today, 0).streak).toBe(4);
  });
  it('is not broken yet when today has no activity', () => {
    const r = computeStreak(days(3, shiftDay(today, -1)), today, 0);
    expect(r.streak).toBe(3);
    expect(r.atRisk).toBe(true);
  });
  it('a freeze bridges one missed day', () => {
    const active = [today, shiftDay(today, -1), shiftDay(today, -3), shiftDay(today, -4)];
    expect(computeStreak(active, today, 0).streak).toBe(2);
    const r = computeStreak(active, today, 1);
    expect(r.streak).toBe(4);
    expect(r.freezesLeft).toBe(0);
    expect(r.frozenDays).toEqual([shiftDay(today, -2)]);
  });
  it('two missed days in a row always break it', () => {
    const active = [today, shiftDay(today, -3)];
    expect(computeStreak(active, today, 5).streak).toBe(1);
  });
  it('a missed yesterday can be frozen', () => {
    const active = [shiftDay(today, -2), shiftDay(today, -3)];
    expect(computeStreak(active, today, 1).streak).toBe(2);
    expect(computeStreak(active, today, 0).streak).toBe(0);
  });
  it('tracks the longest run', () => {
    const active = [...days(2), ...days(5, shiftDay(today, -10))];
    expect(computeStreak(active, today, 0).longestStreak).toBe(5);
  });
});

describe('mascot unlocks', () => {
  const owl = MASCOT_SPECIES.find(s => s.id === 'owl')!;
  it('free keeps the original only; premium unlocks by level; pro unlocks all', () => {
    expect(isMascotItemUnlocked(owl, 'free', 99)).toBe(false);
    expect(isMascotItemUnlocked(owl, 'premium', 2)).toBe(false);
    expect(isMascotItemUnlocked(owl, 'premium', 3)).toBe(true);
    expect(isMascotItemUnlocked(owl, 'pro', 1)).toBe(true);
  });
  it('falls back to the original when a plan ends', () => {
    const stored = sanitizeMascotConfig({ name: 'Ollie', species: 'owl', color: '#3b82f6', look: 'crown', mood: 'happy' });
    const eff = effectiveMascot(stored, 'free', 20);
    expect(eff.species).toBe('fox');
    expect(eff.look).toBe('none');
    expect(eff.name).toBe('Ollie');
    expect(eff.color).toBe('#3b82f6');
  });
});

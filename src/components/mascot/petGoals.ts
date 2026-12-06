import type { XpSummary } from './useXp';

export interface PetGoal {
  id: 'tasks' | 'focus' | 'streak' | 'xp';
  label: string;
  done: number;
  target: number;
  unit: string;
  to: string;
  cta: string;
}

/**
 * Daily challenges your pet sets. They grow a little with your level so the
 * pet keeps nudging you to do a bit more than last time.
 */
export function petGoals(s: XpSummary): PetGoal[] {
  const lvl = Math.max(1, s.level || 1);
  const taskTarget = Math.min(8, 2 + Math.floor(lvl / 4));
  const focusTarget = Math.min(90, 20 + Math.floor(lvl / 3) * 5);
  const xpTarget = Math.min(250, 40 + lvl * 8);
  return [
    { id: 'tasks', label: 'Finish tasks', done: s.tasksCompletedToday || 0, target: taskTarget, unit: '', to: '/tasks', cta: 'Open tasks' },
    { id: 'focus', label: 'Deep Focus', done: s.focusMinutesToday || 0, target: focusTarget, unit: ' min', to: '#focus', cta: 'Start focus' },
    { id: 'streak', label: 'Keep your streak', done: s.activeToday ? 1 : 0, target: 1, unit: '', to: '/tasks', cta: 'Finish one thing' },
    { id: 'xp', label: 'Earn XP', done: s.todayXp || 0, target: xpTarget, unit: ' XP', to: '/tasks', cta: 'Get going' },
  ];
}

/** The goal the pet pushes next (first unfinished one), or null when all are done. */
export function nextPetGoal(s: XpSummary | null): PetGoal | null {
  if (!s) return null;
  return petGoals(s).find(g => g.done < g.target) || null;
}

import type { XpSummary } from './useXp';
import type { MascotMood } from '../../../shared/mascots';
import { nextPetGoal } from './petGoals';

/*
 * Mascot cheers: short, context-aware encouragement shown in a small bubble
 * (MascotCheerBubble). Any feature can fire one with cheer('task', {...}).
 * Proactive cheers (greeting, idle nudge, almost-levelled) respect the mascot
 * reminder setting; reactive ones (you finished something) always show,
 * replacing the old plain "+XP" toast. Cooldowns keep it from spamming.
 */

export const MASCOT_CHEER_EVENT = 'mascot:cheer';

export type CheerKind =
  | 'task' | 'note' | 'checklist' | 'focus-start' | 'focus-done' | 'streak'
  | 'level-near' | 'morning' | 'welcome' | 'idle' | 'xp' | 'custom'
  /** Opened a page (tasks, notes, calendar...): a short page-specific hello. */
  | 'visit'
  /** Several things finished in a short burst. */
  | 'combo';

export interface CheerDetail {
  kind: CheerKind;
  text?: string;
  /** Task / note title, quoted in the line. */
  title?: string;
  amount?: number;
  /** For 'visit': the route that was opened. */
  page?: string;
}

export interface CheerLine { text: string; mood: MascotMood }

/** Cheers the mascot starts on its own; they follow the reminder frequency (off = never). */
export const PROACTIVE_KINDS: CheerKind[] = ['morning', 'welcome', 'idle', 'level-near', 'visit'];

export function cheer(kind: CheerKind, detail: Omit<CheerDetail, 'kind'> = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<CheerDetail>(MASCOT_CHEER_EVENT, { detail: { kind, ...detail } }));
}

// Never say the exact same line twice in a row.
let lastPicked = '';
const pick = <T,>(xs: T[]): T => {
  if (xs.length < 2) return xs[0];
  for (let i = 0; i < 4; i++) {
    const x = xs[Math.floor(Math.random() * xs.length)];
    if (String(x) !== lastPicked) { lastPicked = String(x); return x; }
  }
  return xs[0];
};

/** Page-specific hellos for 'visit' cheers (first matching prefix wins). */
const VISIT_LINES: Array<[string, string[]]> = [
  ['/tasks', ['Which one are we crushing first?', 'Pick the smallest task and start there. I will cheer when it is done.', 'Let us clear a few of these together.']],
  ['/notes', ['Notes time. Write it down so your brain can rest.', 'Got an idea? Let us catch it before it flies away.', 'Finishing a note earns XP too.']],
  ['/calendar', ['Planning ahead? Future you says thanks.', 'A good plan is half the work.']],
  ['/projects', ['Big projects are just small tasks in a trench coat.', 'Let us move one project forward today.']],
  ['/goals', ['Goals check-in! Small steps still count.', 'Every task you finish moves these bars.']],
  ['/habits', ['Habits are streaks in disguise. Keep them going!', 'Tick one habit and I will do a little dance.']],
  ['/insights', ['Look how far you have come.', 'Charts going up? That is all you.']],
  ['/mascot', ['Hey, it is me! Want to try a new outfit?', 'Welcome to my place. Dress me up!', 'You found my room. Tap me to say hi.']],
  ['/dashboard', ['Morning check: what is the one thing that matters most today?', 'Here is your day at a glance. You have got this.']],
];
const quote = (t?: string) => (t ? '"' + (t.length > 40 ? t.slice(0, 39) + '…' : t) + '"' : '');

export interface CheerCtx { dueTodayOpen?: number; hour?: number }

/** The words for a cheer. Uses the XP summary to stay specific (streak, XP to next level, tasks left). */
export function cheerLine(d: CheerDetail, s: XpSummary | null, ctx: CheerCtx = {}): CheerLine {
  if (d.text) return { text: d.text, mood: 'cheer' };
  const hour = ctx.hour ?? new Date().getHours();
  const due = ctx.dueTodayOpen ?? 0;
  const left = due > 0 ? (due === 1 ? ' One left for today.' : ' ' + due + ' left for today.') : '';
  // The pet always points at the next thing to do: today's next unfinished goal.
  const goal = nextPetGoal(s);
  const push = goal
    ? ' Next goal: ' + goal.label.toLowerCase() + (goal.id === 'streak' ? '.' : ' (' + goal.done + '/' + goal.target + goal.unit + ').')
    : " All of today's goals are done!";
  switch (d.kind) {
    case 'task': {
      const q = quote(d.title);
      return { mood: 'cheer', text: pick([
        (q ? q + ' done.' : 'Task done.') + ' Nice work!' + left,
        (q ? 'Crossed off ' + q + '.' : 'One more crossed off.') + left,
        'Look at you go!' + (left || push),
        (q ? q + ' is finished.' : 'Done and dusted.') + ' I knew you had it.' + left,
        (q ? q + ' done!' : 'Task done!') + ' Ready for the next one?' + push,
      ]) };
    }
    case 'note':
      return { mood: 'cheer', text: pick([
        (d.title ? quote(d.title) + ' finished.' : 'Note finished.') + ' Your future self says thanks.',
        'Wrapped up that note. Clear head, clear page.',
        'Note done! That idea is safe now.' + push,
      ]) };
    case 'checklist':
      return { mood: 'cheer', text: pick(['Checklist cleared. Satisfying, right?', 'Every box ticked. Great job!', 'Checklist complete. On to the next one.']) };
    case 'focus-start':
      return { mood: 'focus', text: pick(["Let's focus. I'll keep you company.", 'Phones down, focus up. You got this.', 'Deep Focus on. One thing at a time.']) };
    case 'focus-done':
      return { mood: 'cheer', text: (d.amount ? '+' + d.amount + ' XP. ' : '') + pick(['Focus session done. Take a breather.', 'That was solid focus. Proud of you.', 'Session complete. Stretch, sip some water.', 'Great session! Want to go for one more round?']) };
    case 'streak': {
      const n = s?.streak || 1;
      const milestone = [3, 7, 14, 30, 50, 100, 365].includes(n);
      if (milestone) return { mood: 'cheer', text: n + '-day streak milestone! ' + pick(['I am so proud of you.', 'That is a real habit now.', 'Take a bow, you earned it.']) };
      return { mood: 'cheer', text: n > 1 ? pick([n + '-day streak! Keep it rolling.', 'Day ' + n + ' locked in. See you tomorrow?', n + ' days in a row. That is a habit now.']) : 'Streak started! Come back tomorrow to make it two.' };
    }
    case 'level-near': {
      const toNext = s && s.nextLevelXp != null ? Math.max(0, s.nextLevelXp - s.totalXp) : 0;
      return { mood: 'happy', text: 'Only ' + toNext + ' XP to level ' + ((s?.level || 1) + 1) + '. One more task might do it!' };
    }
    case 'morning':
      return { mood: 'happy', text: 'Good morning!' + (due ? ' ' + due + ' task' + (due === 1 ? '' : 's') + ' due today.' : '') + (s && s.streak > 1 ? ' Your streak is at ' + s.streak + ' days.' : ' Ready to start?') };
    case 'welcome':
      return { mood: 'happy', text: (hour < 18 ? 'Welcome back!' : 'Good evening!') + (due ? ' ' + due + ' task' + (due === 1 ? '' : 's') + ' due today.' : '') + (s?.streakAtRisk ? ' One small win keeps your ' + s.streak + '-day streak.' : '') };
    case 'idle':
      if (s?.streakAtRisk) return { mood: 'focus', text: 'Your ' + s.streak + '-day streak needs one finished thing today. Got a quick one?' };
      return { mood: 'calm', text: pick([
        due ? 'Pick the smallest of your ' + due + ' tasks? Starting is the hard part.' : 'How about a short Deep Focus session?',
        'Quick check-in: what is one small thing you can finish now?',
        goal ? "Let's hit today's goal: " + goal.label.toLowerCase() + (goal.id === 'streak' ? '.' : ' (' + goal.done + '/' + goal.target + goal.unit + ').') : 'You smashed every goal today. Rest or go for bonus XP?',
        'Five focused minutes is all it takes to get rolling. Want to try?',
      ]) };
    case 'visit': {
      const hit = VISIT_LINES.find(([p]) => (d.page || '').startsWith(p));
      return { mood: 'happy', text: hit ? pick(hit[1]) : pick(['Hi again!', 'I am right here if you need a boost.']) };
    }
    case 'combo': {
      const n = d.amount || 2;
      return { mood: 'cheer', text: pick([n + ' in a row! You are on fire.', 'Combo x' + n + '! Keep that rhythm.', n + ' done in a few minutes. Unstoppable!']) };
    }
    case 'xp':
      return { mood: 'cheer', text: (d.amount ? '+' + d.amount + ' XP. ' : '') + pick(['Nice work.', 'Keep going!', 'That counts!']) };
    default:
      return { mood: 'happy', text: 'Nice work.' };
  }
}

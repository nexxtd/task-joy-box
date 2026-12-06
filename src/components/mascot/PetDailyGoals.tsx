import React from 'react';
import { Link } from 'react-router-dom';
import { CheckSquare, Timer, Flame, Sparkles, ArrowRight, Check } from 'lucide-react';
import { useXpSummary } from './useXp';
import { petGoals } from './petGoals';
import { mascotName } from '../../../shared/mascots';

const ICONS = { tasks: CheckSquare, focus: Timer, streak: Flame, xp: Sparkles } as const;

export const PetDailyGoals: React.FC = () => {
  const { summary: s } = useXpSummary();
  if (!s) return null;
  const goals = petGoals(s);
  const doneCount = goals.filter(g => g.done >= g.target).length;
  const next = goals.find(g => g.done < g.target);
  const name = mascotName(s.mascot);
  const message = doneCount === goals.length
    ? `Every goal done today. ${name} is doing a happy dance!`
    : doneCount === 0
      ? `${name} believes in you. Start with: ${next!.label.toLowerCase()}.`
      : `${doneCount} of ${goals.length} done. ${name} says: one more push, ${next!.label.toLowerCase()} next!`;

  return (
    <section className="card-accent rounded-xl border border-border/60 bg-card p-5" aria-label="Today's goals">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-foreground">Today's goals from {name}</h2>
          <p className="text-sm text-muted-foreground">{message}</p>
        </div>
        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary tabular-nums">{doneCount}/{goals.length}</span>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {goals.map(g => {
          const Icon = ICONS[g.id];
          const pct = Math.min(100, Math.round((g.done / g.target) * 100));
          const complete = g.done >= g.target;
          return (
            <div key={g.id} className={'rounded-lg border p-3 min-w-0 transition-colors ' + (complete ? 'border-emerald-500/40 bg-emerald-500/5' : 'border-border/60 bg-background/40')}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-medium text-foreground min-w-0">
                  <Icon className={'h-4 w-4 flex-shrink-0 ' + (complete ? 'text-emerald-500' : 'text-primary')} />
                  <span className="truncate">{g.label}</span>
                </span>
                {complete
                  ? <Check className="h-4 w-4 text-emerald-500" aria-label="Done" />
                  : <span className="text-xs text-muted-foreground tabular-nums">{g.id === 'streak' ? '0/1' : `${g.done}/${g.target}${g.unit}`}</span>}
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden">
                <div className={'h-full rounded-full transition-all ' + (complete ? 'bg-emerald-500' : 'bg-gradient-to-r from-primary to-primary/60')} style={{ width: pct + '%' }} />
              </div>
              {!complete && (g.to === '#focus' ? (
                <button type="button" onClick={() => document.dispatchEvent(new CustomEvent('openDeepFocus', { detail: {} }))} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  {g.cta} <ArrowRight className="h-3 w-3" />
                </button>
              ) : (
                <Link to={g.to} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                  {g.cta} <ArrowRight className="h-3 w-3" />
                </Link>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default PetDailyGoals;

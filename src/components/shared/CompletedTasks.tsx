import React from 'react';
import { Trash2 } from 'lucide-react';
import { Task } from '@/types/board';
import { CircleToggle } from '@/components/ToggleComponents';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { PLAN_LIMITS, normalizePlanTier } from '@/lib/planLimits';

/** How many days completed items are kept on this plan (Infinity = never auto-deleted). */
export const autoDeleteRetentionDays = (tier?: string | null, kind: 'task' | 'note' = 'task'): number => {
  const t = normalizePlanTier(tier);
  return kind === 'note' ? PLAN_LIMITS.noteAutoDeleteDays[t] : PLAN_LIMITS.taskAutoDeleteDays[t];
};

/**
 * Days left before a completed item is auto-deleted, or null when the plan
 * keeps completed items forever (Pro). Retention comes from the plan instead
 * of a hard-coded 5 days, so Premium shows 30 and Pro never shows a countdown.
 */
export const daysUntilAutoDelete = (completedAt?: string, retentionDays: number = PLAN_LIMITS.taskAutoDeleteDays.free): number | null => {
  if (!Number.isFinite(retentionDays)) return null;
  if (!completedAt) return retentionDays;
  const started = new Date(completedAt);
  if (Number.isNaN(started.getTime())) return retentionDays;
  const expires = new Date(started);
  expires.setDate(expires.getDate() + retentionDays);
  return Math.max(0, Math.ceil((expires.getTime() - Date.now()) / 86400000));
};

/** "Auto-delete in N days" pill; renders nothing on plans that never auto-delete. */
export const AutoDeleteBadge: React.FC<{ completedAt?: string; tier?: string | null; kind?: 'task' | 'note' }> = ({ completedAt, tier, kind = 'task' }) => {
  const { t } = useLanguage();
  const { planConfirmed } = useAuth();
  // Wait for the server-confirmed plan so a stale cached "free" never shows a
  // Pro user a countdown for items their plan keeps forever.
  const days = planConfirmed ? daysUntilAutoDelete(completedAt, autoDeleteRetentionDays(tier, kind)) : null;
  if (days === null) return null;
  return (
    <span className="text-[10px] px-2 py-0.5 rounded-full bg-label-green/15 text-label-green font-medium flex-shrink-0">
      {days === 1 ? t('Auto-delete in 1 day') : t('Auto-delete in {{count}} days', { count: days })}
    </span>
  );
};

interface CompletedTaskRowProps {
  task: Task;
  onToggleComplete?: (task: Task) => void;
  onOpenTask?: (task: Task) => void;
  onDeleteTask?: (task: Task) => void;
  isDeleteMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (task: Task) => void;
}

export const CompletedTaskRow: React.FC<CompletedTaskRowProps> = ({
  task,
  onToggleComplete,
  onOpenTask,
  onDeleteTask,
  isDeleteMode = false,
  isSelected = false,
  onToggleSelect,
}) => {
  const { t } = useLanguage();
  const { user } = useAuth();
  return (
    <div
      onClick={() => (isDeleteMode ? onToggleSelect?.(task) : onOpenTask?.(task))}
      className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border cursor-pointer transition-all group ${
        isDeleteMode
          ? isSelected
            ? 'border-destructive bg-destructive/5 hover:bg-destructive/10'
            : 'border-border bg-background/50 hover:bg-muted/20'
          : 'border-label-green/15 bg-background/70 hover:bg-muted/40'
      }`}
    >
      {isDeleteMode ? (
        <input
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect?.(task)}
          onClick={(e) => e.stopPropagation()}
          className="w-4 h-4 rounded border-border accent-destructive flex-shrink-0 cursor-pointer"
        />
      ) : (
        <CircleToggle
          completed
          onClick={(e) => { e.stopPropagation(); onToggleComplete?.(task); }}
          size="md"
          title={t('Mark active')}
        />
      )}
      <span className={`text-sm text-left flex-1 ${isDeleteMode ? 'text-foreground font-medium' : 'text-muted-foreground/80 line-through'}`}>
        {task.title}
      </span>
      <AutoDeleteBadge completedAt={task.completedAt} tier={user?.subscriptionTier} />
      {onDeleteTask && (
        <button
          onClick={(e) => { e.stopPropagation(); onDeleteTask(task); }}
          className="p-1.5 rounded-md text-muted-foreground/40 hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0"
          title={t('Delete task')}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

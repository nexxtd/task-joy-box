import React from 'react';
import { createPortal } from 'react-dom';
import { CustomDatePicker, CustomSelect, CustomTimePicker, type CustomSelectOption } from '@/components/shared/CustomPickers';
import { Priority, PRIORITY_CONFIG } from '@/types/board';
import { cn } from '@/lib/utils';

/**
 * Every quick-edit surface closes on click-away (and Escape), like the table
 * popovers. Clicks inside portalled picker panels (date/time/select menus)
 * don't count as "away", otherwise the pick would never be saved.
 */
function useQuickEditDismiss(onDismiss: () => void, enabled = true) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const cbRef = React.useRef(onDismiss);
  cbRef.current = onDismiss;
  React.useEffect(() => {
    if (!enabled) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Element | null;
      if (!t || !ref.current) return;
      if (ref.current.contains(t as Node)) return;
      if (t.closest?.('[data-custom-picker-panel], [data-priority-menu], [role="listbox"], [role="dialog"]')) return;
      cbRef.current();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') cbRef.current(); };
    // Registered after the opening click has finished propagating.
    const id = window.setTimeout(() => {
      document.addEventListener('mousedown', onDown);
      document.addEventListener('touchstart', onDown, { passive: true });
      document.addEventListener('keydown', onKey);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [enabled]);
  return ref;
}

interface QuickEditDateTimeProps {
  label?: string;
  dateValue?: string;
  timeValue?: string;
  onDateChange: (val: string | undefined) => void;
  onTimeChange: (val: string | undefined) => void;
  onClear?: () => void;
  onDone: () => void;
  layout?: 'inline' | 'popover';
}

/**
 * Shared quick-edit date/time surface used identically across table popovers,
 * list rows, board cards, Tasks, and Notes.
 */
export const QuickEditDateTime: React.FC<QuickEditDateTimeProps> = ({
  label,
  dateValue = '',
  timeValue = '',
  onDateChange,
  onTimeChange,
  onClear,
  onDone,
  layout = 'inline',
}) => {
  const dismissRef = useQuickEditDismiss(onDone, layout === 'inline');
  return (
    <div
      ref={dismissRef}
      onClick={e => e.stopPropagation()}
      className={cn(
        layout === 'inline'
          ? 'border-t border-border px-3.5 sm:px-4 py-3 bg-muted/20 rounded-b-xl space-y-2.5 animate-in fade-in-0 duration-150'
          : 'space-y-2.5',
      )}
    >
      {label && (
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
          {label}
        </span>
      )}
      <div className={cn('flex gap-2', layout === 'popover' ? 'flex-col' : 'flex-wrap items-center')}>
        <CustomDatePicker
          value={dateValue}
          onChange={v => onDateChange(v || undefined)}
          placeholder="Pick date…"
          className={layout === 'popover' ? 'w-full' : 'flex-1 min-w-[170px]'}
        />
        <CustomTimePicker
          value={timeValue}
          onChange={v => onTimeChange(v || undefined)}
          placeholder="Time…"
          className={layout === 'popover' ? 'w-full' : 'w-[140px]'}
        />
        <div className={cn('flex items-center gap-1.5', layout === 'popover' ? 'justify-between pt-1' : 'ml-auto')}>
          {(dateValue || timeValue) && onClear ? (
            <button
              type="button"
              onClick={onClear}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-destructive hover:bg-destructive/10 transition-colors"
            >
              Clear
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onDone}
              className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface QuickEditDurationProps {
  value: number;
  onChange: (minutes: number) => void;
  onApply: (minutes?: number) => void;
  onCancel: () => void;
  layout?: 'inline' | 'popover';
}

const DURATION_PRESETS = [15, 30, 45, 60, 90, 120];

export const QuickEditDuration: React.FC<QuickEditDurationProps> = ({
  value,
  onChange,
  onApply,
  onCancel,
  layout = 'inline',
}) => {
  const dismissRef = useQuickEditDismiss(onCancel, layout === 'inline');
  return (
    <div
      ref={dismissRef}
      onClick={e => e.stopPropagation()}
      className={cn(
        layout === 'inline'
          ? 'border-t border-border px-3.5 sm:px-4 py-3 bg-muted/20 rounded-b-xl space-y-2.5 animate-in fade-in-0 duration-150'
          : 'space-y-2.5',
      )}
    >
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
        Duration (mins)
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {DURATION_PRESETS.map(m => (
          <button
            key={m}
            type="button"
            onClick={() => {
              onChange(m);
              onApply(m);
            }}
            className={cn(
              'px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors',
              value === m
                ? 'border-primary bg-primary/15 text-primary font-semibold'
                : 'border-border bg-card hover:bg-muted text-foreground',
            )}
          >
            {m}m
          </button>
        ))}
        <div className="flex items-center gap-1.5 ml-auto">
          <input
            type="number"
            min={0}
            value={value}
            onChange={e => onChange(Math.max(0, Number(e.target.value) || 0))}
            onKeyDown={e => {
              if (e.key === 'Enter') onApply();
              if (e.key === 'Escape') onCancel();
            }}
            className="w-20 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium outline-none focus:border-primary"
          />
          <span className="text-[11px] text-muted-foreground">min</span>
        </div>
      </div>
      <div className="flex items-center justify-between pt-0.5">
        <button
          type="button"
          onClick={() => {
            onChange(0);
            onApply(0);
          }}
          className="px-2 py-1 rounded-lg text-xs font-semibold text-destructive hover:bg-destructive/10 transition-colors"
        >
          Clear
        </button>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            className="px-2.5 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onApply()}
            className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};

/** Shared priority palette for every quick-edit surface (badges, menus, table). */
export const QUICK_EDIT_PRIORITY_COLORS: Record<Priority, { bg: string; label: string }> = {
  urgent: { bg: '#dc2626', label: 'Urgent' },
  high: { bg: '#ea580c', label: 'High' },
  medium: { bg: '#ca8a04', label: 'Medium' },
  low: { bg: '#2563eb', label: 'Low' },
  none: { bg: '#9ca3af', label: 'None' },
};

const PRIORITY_ORDER: Priority[] = ['urgent', 'high', 'medium', 'low', 'none'];

/** Priority options for CustomSelect — same colours/labels as the priority badge menu. */
export const QUICK_EDIT_PRIORITY_OPTIONS: CustomSelectOption[] = PRIORITY_ORDER.map(p => ({
  value: p,
  label: QUICK_EDIT_PRIORITY_COLORS[p].label,
  dotColor: QUICK_EDIT_PRIORITY_COLORS[p].bg,
}));

/** Shared status palette/options for every status picker (forms, quick edits, tables). */
export const QUICK_EDIT_STATUS_OPTIONS: CustomSelectOption[] = [
  { value: 'to_do', label: 'To Do', dotColor: '#9ca3af' },
  { value: 'in_progress', label: 'In Progress', dotColor: '#3b82f6' },
  { value: 'review', label: 'Review', dotColor: '#f97316' },
  { value: 'completed', label: 'Completed', dotColor: '#22c55e' },
];

/** The option list itself — identical in the badge menu and the table popover. */
export const QuickEditPriorityOptions: React.FC<{ value: Priority; onSelect: (p: Priority) => void }> = ({ value, onSelect }) => (
  <div className="space-y-0.5">
    {PRIORITY_ORDER.map(p => {
      const c = QUICK_EDIT_PRIORITY_COLORS[p];
      return (
        <button
          key={p}
          type="button"
          onClick={e => { e.stopPropagation(); onSelect(p); }}
          className={cn(
            'w-full flex items-center gap-2.5 px-3 py-2 min-h-[36px] text-xs rounded-lg transition-colors text-left',
            value === p ? 'bg-primary/10 text-foreground font-bold' : 'hover:bg-muted text-foreground',
          )}
        >
          <span className="inline-block w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: c.bg }} />
          <span className="truncate">{p === 'none' ? 'None' : (PRIORITY_CONFIG[p]?.label ?? c.label)}</span>
        </button>
      );
    })}
  </div>
);

interface QuickEditPriorityProps {
  value: Priority;
  onSelect: (p: Priority) => void;
}

export const QuickEditPriority: React.FC<QuickEditPriorityProps> = ({ value, onSelect }) => (
  <div className="space-y-1">
    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
      Priority
    </span>
    <QuickEditPriorityOptions value={value} onSelect={onSelect} />
  </div>
);

/**
 * Priority pill + quick-edit menu used by every row/card (Tasks, Notes, List
 * view, board cards). The menu is portalled with fixed positioning so
 * overflow-hidden / transformed row containers never clip it.
 */
export const QuickEditPriorityBadge: React.FC<{
  task: { priority: Priority };
  onUpdate: (priority: Priority) => void;
  isOpen: boolean;
  onToggle: () => void;
  size?: 'xs' | 'sm';
}> = ({ task, onUpdate, isOpen, onToggle, size = 'sm' }) => {
  const btnRef = React.useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = React.useState<{ top: number; left: number } | null>(null);
  React.useLayoutEffect(() => {
    if (!isOpen || !btnRef.current) { setMenuPos(null); return; }
    const update = () => {
      const el = btnRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = 160;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
      setMenuPos({ top: rect.bottom + 4, left });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [isOpen]);
  React.useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest?.('[data-priority-menu]')) return;
      if (btnRef.current && !btnRef.current.contains(target)) onToggle();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onToggle(); };
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onToggle]);
  const pc = QUICK_EDIT_PRIORITY_COLORS[task.priority] ?? QUICK_EDIT_PRIORITY_COLORS.none;
  const textSize = size === 'xs' ? 'text-[10px]' : 'text-[11px]';
  return (
    <div className="relative flex-shrink-0 flex items-center">
      {task.priority !== 'none' ? (
        <button
          ref={btnRef}
          type="button"
          onClick={e => { e.stopPropagation(); onToggle(); }}
          style={{ backgroundColor: pc.bg }}
          className={cn(textSize, 'px-2 py-0.5 rounded-full font-medium flex-shrink-0 text-white inline-flex items-center transition-opacity hover:opacity-90')}
        >
          {pc.label}
        </button>
      ) : isOpen ? (
        <button
          ref={btnRef}
          type="button"
          onClick={e => { e.stopPropagation(); onToggle(); }}
          className={cn(textSize, 'px-2 py-0.5 rounded-full font-semibold flex-shrink-0 border border-border text-muted-foreground')}
        >
          Priority
        </button>
      ) : null}
      {isOpen && menuPos && typeof document !== 'undefined' && createPortal(
        <div
          data-priority-menu
          className="fixed z-[100] w-40 rounded-2xl border border-border bg-popover p-1.5 shadow-2xl animate-in fade-in-0 zoom-in-95 duration-150"
          style={{ top: menuPos.top, left: menuPos.left }}
          onClick={e => e.stopPropagation()}
        >
          <QuickEditPriorityOptions value={task.priority} onSelect={p => { onUpdate(p); onToggle(); }} />
        </div>,
        document.body,
      )}
    </div>
  );
};

interface QuickEditSelectProps {
  label: string;
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

/** Inline single-choice quick edit (e.g. move to project) in the shared style. */
export const QuickEditSelect: React.FC<QuickEditSelectProps> = ({ label, value, options, onChange, onSave, onCancel }) => {
  const dismissRef = useQuickEditDismiss(onCancel);
  return (
  <div
    ref={dismissRef}
    onClick={e => e.stopPropagation()}
    className="border-t border-border px-3.5 sm:px-4 py-3 bg-muted/20 rounded-b-xl space-y-2.5 animate-in fade-in-0 duration-150"
  >
    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">{label}</span>
    <div className="flex flex-wrap items-center gap-2">
      <CustomSelect
        ariaLabel={label}
        size="sm"
        value={value}
        options={options}
        onChange={onChange}
        className="flex-1 min-w-[170px] max-w-xs"
      />
      <div className="flex items-center gap-1.5 ml-auto">
        <button
          type="button"
          onClick={onCancel}
          className="px-2.5 py-1.5 rounded-lg border border-border text-xs text-muted-foreground hover:bg-muted transition-colors"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onSave}
          className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
        >
          Save
        </button>
      </div>
    </div>
  </div>
  );
};

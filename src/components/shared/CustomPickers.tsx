import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface CustomSelectOption {
  value: string;
  label: string;
  description?: string;
  dotColor?: string;
  disabled?: boolean;
}

interface FloatingPos {
  top: number;
  left: number;
  minWidth: number;
}

function computeAnchoredPos(trigger: HTMLElement | null, panelW: number, panelH: number): FloatingPos {
  if (!trigger || typeof window === 'undefined') {
    return { top: 80, left: 80, minWidth: panelW };
  }
  const rect = trigger.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const minWidth = Math.min(vw - 16, Math.max(rect.width, panelW));
  const left = Math.max(8, Math.min(rect.left, vw - panelW - 8));
  const openBelow = rect.bottom + 6 + panelH <= vh - 8 || rect.top < panelH + 16;
  const top = openBelow ? Math.min(rect.bottom + 6, vh - panelH - 8) : Math.max(8, rect.top - panelH - 6);
  return { top: Math.max(8, top), left, minWidth };
}

function useDismissPopover(
  open: boolean,
  onClose: () => void,
  triggerRef: React.RefObject<HTMLElement | null>,
  panelRef: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('touchstart', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('touchstart', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose, triggerRef, panelRef]);
}

export interface CustomSelectProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  size?: 'xs' | 'sm' | 'md';
  maxPanelWidth?: number;
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  id,
  ariaLabel,
  value,
  options,
  onChange,
  placeholder = 'Select…',
  disabled = false,
  className,
  size = 'md',
  maxPanelWidth = 280,
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<FloatingPos>({ top: 0, left: 0, minWidth: 180 });

  useDismissPopover(open, () => setOpen(false), triggerRef, panelRef);

  const selected = options.find(o => o.value === value);

  const toggleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    if (!open) {
      const estimatedH = Math.min(280, options.length * 40 + 16);
      const nextPos = computeAnchoredPos(triggerRef.current, Math.min(maxPanelWidth, Math.max(180, triggerRef.current?.offsetWidth || 200)), estimatedH);
      setPos(nextPos);
    }
    setOpen(v => !v);
  };

  const sizeCls = size === 'xs'
    ? 'px-2.5 py-1 text-[11px] rounded-lg'
    : size === 'sm'
      ? 'px-3 py-1.5 text-xs rounded-xl'
      : 'px-3.5 py-2.5 text-sm rounded-xl';

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={toggleOpen}
        className={cn(
          'inline-flex items-center justify-between gap-2 bg-card border border-border text-foreground font-medium shadow-xs transition-all duration-150',
          'hover:border-primary/40 hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50 disabled:cursor-not-allowed',
          open && 'border-primary/50 ring-2 ring-primary/15',
          sizeCls,
          className,
        )}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {selected?.dotColor && (
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: selected.dotColor }} />
          )}
          <span className="truncate">{selected ? selected.label : placeholder}</span>
        </span>
        <ChevronDown className={cn('w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-150', open && 'rotate-180')} />
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={panelRef}
          data-custom-picker-panel
          role="listbox"
          onClick={e => e.stopPropagation()}
          style={{ position: 'fixed', top: pos.top, left: pos.left, minWidth: pos.minWidth, maxWidth: 340 }}
          className="z-[120] rounded-2xl border border-border bg-popover p-1.5 shadow-2xl animate-in fade-in-0 zoom-in-95 duration-150"
        >
          <div className="max-h-64 overflow-y-auto space-y-0.5 pr-0.5">
            {options.map(opt => {
              const active = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  disabled={opt.disabled}
                  onClick={() => {
                    if (opt.disabled) return;
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={cn(
                    'w-full flex items-start justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors',
                    active ? 'bg-primary/12 text-primary font-semibold' : 'text-foreground hover:bg-muted/70',
                    opt.disabled && 'opacity-45 cursor-not-allowed',
                  )}
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    {opt.dotColor && (
                      <span className="w-2.5 h-2.5 rounded-full shrink-0 mt-1" style={{ backgroundColor: opt.dotColor }} />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs leading-snug truncate">{opt.label}</div>
                      {opt.description && (
                        <div className="text-[10px] text-muted-foreground leading-tight mt-0.5 line-clamp-2">{opt.description}</div>
                      )}
                    </div>
                  </div>
                  {active && <Check className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />}
                </button>
              );
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(raw?: string): Date | null {
  if (!raw) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatReadableDate(raw?: string): string {
  const d = parseIsoDate(raw);
  if (!d) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export interface CustomDatePickerProps {
  value?: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  clearable?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  compact?: boolean;
}

export const CustomDatePicker: React.FC<CustomDatePickerProps> = ({
  value = '',
  onChange,
  placeholder = 'Select date…',
  className,
  clearable = true,
  disabled = false,
  ariaLabel = 'Choose date',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<FloatingPos>({ top: 0, left: 0, minWidth: 268 });
  const initialDate = parseIsoDate(value) || new Date();
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());

  useEffect(() => {
    const parsed = parseIsoDate(value);
    if (parsed) {
      setViewYear(parsed.getFullYear());
      setViewMonth(parsed.getMonth());
    }
  }, [value, open]);

  useDismissPopover(open, () => setOpen(false), triggerRef, panelRef);

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list: Array<{ date: Date; inMonth: boolean }> = [];
    for (let i = startOffset - 1; i >= 0; i--) {
      list.push({ date: new Date(viewYear, viewMonth, -i), inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ date: new Date(viewYear, viewMonth, d), inMonth: true });
    }
    while (list.length % 7 !== 0) {
      const nextIdx = list.length - (startOffset + daysInMonth) + 1;
      list.push({ date: new Date(viewYear, viewMonth + 1, nextIdx), inMonth: false });
    }
    return list;
  }, [viewYear, viewMonth]);

  const todayIso = toIsoDate(new Date());
  const tomorrowIso = toIsoDate(new Date(Date.now() + 86400000));
  const nextWeekIso = toIsoDate(new Date(Date.now() + 7 * 86400000));

  const openPicker = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    if (!open) setPos(computeAnchoredPos(triggerRef.current, 276, 332));
    setOpen(v => !v);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={openPicker}
        className={cn(
          'inline-flex items-center justify-between gap-2 bg-card border border-border rounded-xl text-foreground transition-all duration-150',
          'hover:border-primary/40 hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50',
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs',
          open && 'border-primary/50 ring-2 ring-primary/15',
          className,
        )}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          <CalendarIcon className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span className={cn('truncate', value ? 'text-foreground font-medium' : 'text-muted-foreground')}>
            {value ? formatReadableDate(value) : placeholder}
          </span>
        </span>
        {clearable && value && !disabled && (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Clear date"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setOpen(false);
            }}
            className="p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive shrink-0"
          >
            <X className="w-3 h-3" />
          </span>
        )}
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={panelRef}
          data-custom-picker-panel
          onClick={e => e.stopPropagation()}
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: 276 }}
          className="z-[120] rounded-2xl border border-border bg-popover p-3 shadow-2xl space-y-2.5 animate-in fade-in-0 zoom-in-95 duration-150"
        >
          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => {
                if (viewMonth === 0) { setViewMonth(11); setViewYear(y => y - 1); }
                else setViewMonth(m => m - 1);
              }}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-bold text-foreground">
              {MONTHS[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={() => {
                if (viewMonth === 11) { setViewMonth(0); setViewYear(y => y + 1); }
                else setViewMonth(m => m + 1);
              }}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map(w => (
              <span key={w} className="text-[10px] font-bold text-muted-foreground py-0.5">{w}</span>
            ))}
            {cells.map(({ date, inMonth }) => {
              const iso = toIsoDate(date);
              const selected = value?.slice(0, 10) === iso;
              const isToday = iso === todayIso;
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                  className={cn(
                    'h-8 w-full rounded-lg text-xs font-medium transition-all flex items-center justify-center',
                    selected
                      ? 'bg-primary text-primary-foreground font-bold shadow-xs'
                      : isToday
                        ? 'border border-primary/50 text-primary font-semibold hover:bg-primary/10'
                        : inMonth
                          ? 'text-foreground hover:bg-muted'
                          : 'text-muted-foreground/40 hover:bg-muted/50',
                  )}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 pt-2 border-t border-border">
            <button type="button" onClick={() => { onChange(todayIso); setOpen(false); }} className="flex-1 py-1 rounded-lg bg-muted/60 hover:bg-muted text-[11px] font-semibold text-foreground">Today</button>
            <button type="button" onClick={() => { onChange(tomorrowIso); setOpen(false); }} className="flex-1 py-1 rounded-lg bg-muted/60 hover:bg-muted text-[11px] font-semibold text-foreground">Tomorrow</button>
            <button type="button" onClick={() => { onChange(nextWeekIso); setOpen(false); }} className="flex-1 py-1 rounded-lg bg-muted/60 hover:bg-muted text-[11px] font-semibold text-foreground">+7d</button>
            {clearable && value && (
              <button type="button" onClick={() => { onChange(''); setOpen(false); }} className="px-2 py-1 rounded-lg text-[11px] font-semibold text-destructive hover:bg-destructive/10">Clear</button>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export interface CustomTimePickerProps {
  value?: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  clearable?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  compact?: boolean;
}

const QUICK_TIMES = ['08:00', '09:00', '10:00', '12:00', '14:00', '16:00', '17:00', '19:00', '21:00'];

export const CustomTimePicker: React.FC<CustomTimePickerProps> = ({
  value = '',
  onChange,
  placeholder = 'Time…',
  className,
  clearable = true,
  disabled = false,
  ariaLabel = 'Choose time',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<FloatingPos>({ top: 0, left: 0, minWidth: 236 });

  const [hh, mm] = useMemo(() => {
    const m = /^(\d{1,2}):(\d{2})$/.exec((value || '').trim());
    if (!m) return ['09', '00'];
    return [m[1].padStart(2, '0'), m[2]];
  }, [value]);

  const [hour, setHour] = useState(hh);
  const [minute, setMinute] = useState(mm);

  useEffect(() => {
    setHour(hh);
    setMinute(mm);
  }, [hh, mm, open]);

  useDismissPopover(open, () => setOpen(false), triggerRef, panelRef);

  const openPicker = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    if (!open) setPos(computeAnchoredPos(triggerRef.current, 248, 280));
    setOpen(v => !v);
  };

  const applyTime = (nextH: string, nextM: string, closeAfter = false) => {
    setHour(nextH);
    setMinute(nextM);
    onChange(`${nextH}:${nextM}`);
    if (closeAfter) setOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={openPicker}
        className={cn(
          'inline-flex items-center justify-between gap-2 bg-card border border-border rounded-xl text-foreground transition-all duration-150',
          'hover:border-primary/40 hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50',
          compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs',
          open && 'border-primary/50 ring-2 ring-primary/15',
          className,
        )}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          <Clock3 className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <span className={cn('tabular-nums truncate', value ? 'text-foreground font-medium' : 'text-muted-foreground')}>
            {value || placeholder}
          </span>
        </span>
        {clearable && value && !disabled && (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Clear time"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setOpen(false);
            }}
            className="p-0.5 rounded hover:bg-destructive/15 text-muted-foreground hover:text-destructive shrink-0"
          >
            <X className="w-3 h-3" />
          </span>
        )}
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={panelRef}
          data-custom-picker-panel
          onClick={e => e.stopPropagation()}
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: 248 }}
          className="z-[120] rounded-2xl border border-border bg-popover p-3 shadow-2xl space-y-2.5 animate-in fade-in-0 zoom-in-95 duration-150"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Time ({hour}:{minute})</span>
            {clearable && value && (
              <button type="button" onClick={() => { onChange(''); setOpen(false); }} className="text-[11px] font-semibold text-destructive hover:underline">
                Clear
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <span className="block text-[10px] font-semibold text-muted-foreground mb-1">Hour</span>
              <div className="grid grid-cols-4 gap-1 max-h-32 overflow-y-auto pr-0.5">
                {Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')).map(h => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => applyTime(h, minute)}
                    className={cn(
                      'py-1 rounded-md text-[11px] tabular-nums transition-colors',
                      hour === h ? 'bg-primary text-primary-foreground font-bold' : 'bg-muted/50 hover:bg-muted text-foreground',
                    )}
                  >
                    {h}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="block text-[10px] font-semibold text-muted-foreground mb-1">Min</span>
              <div className="grid grid-cols-2 gap-1 max-h-32 overflow-y-auto pr-0.5">
                {['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'].map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => applyTime(hour, m)}
                    className={cn(
                      'py-1 rounded-md text-[11px] tabular-nums transition-colors',
                      minute === m ? 'bg-primary text-primary-foreground font-bold' : 'bg-muted/50 hover:bg-muted text-foreground',
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-border">
            <span className="block text-[10px] font-semibold text-muted-foreground mb-1">Quick presets</span>
            <div className="flex flex-wrap gap-1">
              {QUICK_TIMES.map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    const [nh, nm] = t.split(':');
                    applyTime(nh, nm, true);
                  }}
                  className={cn(
                    'px-2 py-0.5 rounded-md text-[10px] font-semibold tabular-nums transition-colors',
                    value === t ? 'bg-primary text-primary-foreground' : 'bg-muted/60 hover:bg-muted text-foreground',
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export interface CustomDateTimePickerProps {
  value?: string;
  onChange: (isoDateTimeLocal: string) => void;
  className?: string;
  disabled?: boolean;
}

export const CustomDateTimePicker: React.FC<CustomDateTimePickerProps> = ({
  value = '',
  onChange,
  className,
  disabled,
}) => {
  const [datePart, timePart] = value ? value.split('T') : ['', ''];
  const cleanTime = (timePart || '').slice(0, 5);
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <CustomDatePicker
        value={datePart || ''}
        disabled={disabled}
        onChange={(nextDate) => {
          if (!nextDate) {
            onChange('');
          } else {
            onChange(`${nextDate}T${cleanTime || '09:00'}`);
          }
        }}
        className="flex-1 min-w-0"
      />
      <CustomTimePicker
        value={cleanTime}
        disabled={disabled || !datePart}
        onChange={(nextTime) => {
          if (!datePart) return;
          onChange(`${datePart}T${nextTime || '09:00'}`);
        }}
        className="w-[116px] shrink-0"
      />
    </div>
  );
};


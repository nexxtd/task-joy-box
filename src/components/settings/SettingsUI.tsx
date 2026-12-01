import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * One settings section: title, a one-line purpose, then its controls.
 * Shared by every Settings tab so the page reads as one consistent style.
 * When `disabled` is set the body is greyed out and made non-interactive
 * (inert) and `disabledHint` explains how to turn it on.
 */
export function SettingsCard({
  title, description, icon: Icon, action, disabled, disabledHint, className, bodyClassName, children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  action?: React.ReactNode;
  disabled?: boolean;
  disabledHint?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children?: React.ReactNode;
}) {
  return (
    <section className={cn('rounded-xl border border-border/60 bg-card p-5', className)} aria-disabled={disabled || undefined}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className={cn('min-w-0', disabled && 'opacity-60')}>
          <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
            {Icon && <Icon className="h-4 w-4 text-muted-foreground" />}
            {title}
          </h3>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {disabled && disabledHint && (
        <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{disabledHint}</p>
      )}
      {children != null && (
        <div
          className={cn('mt-4', disabled && 'pointer-events-none select-none opacity-50 grayscale', bodyClassName)}
          {...(disabled ? { inert: '' as any, 'aria-hidden': true } : {})}
        >
          {children}
        </div>
      )}
    </section>
  );
}

/** Pill on/off switch with a circle knob, same look everywhere in Settings. */
export function PillSwitch({
  checked, onChange, disabled, label, testId,
}: { checked: boolean; onChange: () => void; disabled?: boolean; label: string; testId?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        'relative h-6 w-11 flex-shrink-0 rounded-full transition-colors duration-200 disabled:opacity-60',
        checked ? 'bg-primary' : 'bg-muted-foreground/25',
      )}
    >
      <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200', checked ? 'translate-x-5' : 'translate-x-0.5')} />
    </button>
  );
}

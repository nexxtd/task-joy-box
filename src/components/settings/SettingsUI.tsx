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

/**
 * Wraps the parts of a page that belong to a feature the user can switch off.
 * When `off` the children stay visible but greyed out and non-interactive
 * (inert), with an optional hint above them. The wrapper keeps the same DOM
 * either way so toggling never remounts the children.
 */
export function FeatureGate({ off, hint, className, children }: { off: boolean; hint?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={className} aria-disabled={off || undefined}>
      {off && hint && <p className="mb-3 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{hint}</p>}
      <div
        className={cn('transition-[opacity,filter] duration-200', off && 'pointer-events-none select-none opacity-50 grayscale')}
        {...(off ? { inert: '' as any, 'aria-hidden': true } : {})}
      >
        {children}
      </div>
    </div>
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
        'relative inline-block h-6 w-11 flex-shrink-0 overflow-hidden rounded-full p-0 align-middle transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60',
        checked ? 'bg-primary' : 'bg-muted-foreground/25',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white shadow-md transition-transform duration-200 ease-out',
          checked ? 'translate-x-[22px]' : 'translate-x-0.5',
        )}
      />
    </button>
  );
}

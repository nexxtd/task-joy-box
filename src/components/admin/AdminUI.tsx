// Shared building blocks for every admin section, so all of them use the same
// header, card, badge, table and form styles (one visual language instead of
// the several that had accumulated in the old single-file dashboard).
import React from 'react';
import { cn } from '@/lib/utils';

/** Page-level header shown at the top of each admin section. */
export const AdminPageHeader: React.FC<{ title: string; description: string; actions?: React.ReactNode }> = ({ title, description, actions }) => (
  <div className="flex flex-wrap items-start justify-between gap-3">
    <div className="min-w-0">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

/** Card with a title and a one-line purpose description. */
export const AdminCard: React.FC<{
  title?: string;
  description?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  /** Set false for edge-to-edge content such as tables and lists. */
  padded?: boolean;
}> = ({ title, description, actions, children, className, padded = true }) => (
  <section className={cn('rounded-xl border border-border/60 bg-card', className)}>
    {(title || actions) && (
      <div className={cn('flex flex-wrap items-start justify-between gap-3 px-5 pt-5', children === undefined ? 'pb-5' : padded ? 'pb-0' : 'pb-4 border-b border-border/60')}>
        <div className="min-w-0">
          {title && <h2 className="text-base font-semibold text-foreground">{title}</h2>}
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    )}
    {children !== undefined && <div className={padded ? (title || actions ? 'px-5 pb-5 pt-4' : 'p-5') : ''}>{children}</div>}
  </section>
);

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';
const TONES: Record<BadgeTone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  success: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  warning: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  danger: 'bg-destructive/10 text-destructive',
  info: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  primary: 'bg-primary/10 text-primary',
};
export const AdminBadge: React.FC<{ tone?: BadgeTone; children: React.ReactNode; className?: string }> = ({ tone = 'neutral', children, className }) => (
  <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium', TONES[tone], className)}>{children}</span>
);

export const tierTone = (tier?: string | null): BadgeTone => (tier === 'pro' ? 'primary' : tier === 'premium' ? 'warning' : 'neutral');
export const tierLabel = (tier?: string | null) => (tier === 'pro' ? 'Pro' : tier === 'premium' ? 'Premium' : 'Free');

/** A muted, centered message for empty lists. */
export const AdminEmpty: React.FC<{ icon?: React.ElementType; children: React.ReactNode }> = ({ icon: Icon, children }) => (
  <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center text-sm text-muted-foreground">
    {Icon && <Icon className="h-6 w-6 opacity-40" />}
    <div>{children}</div>
  </div>
);

/** Segmented control. Every option keeps the same width/weight when active, so switching never shifts layout. */
export function AdminSegmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex items-center rounded-lg border border-border/60 bg-muted/50 p-0.5">
      {options.map(o => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
            value === o.value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Class names shared by tables, inputs and buttons across sections.
export const adminCls = {
  th: 'px-4 py-2.5 text-left text-xs font-medium text-muted-foreground whitespace-nowrap',
  td: 'px-4 py-3 text-sm',
  tr: 'border-b border-border/60 last:border-0',
  input: 'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20',
  label: 'mb-1.5 block text-sm font-medium text-foreground',
  hint: 'mt-1 text-xs text-muted-foreground',
  btnPrimary: 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50',
  btnSecondary: 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50',
  btnGhost: 'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50',
  btnDanger: 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-destructive/10 px-3.5 py-2 text-sm font-medium text-destructive transition-colors hover:bg-destructive/20 disabled:opacity-50',
  /** Modal overlay without backdrop-blur (blur over a large area is expensive to paint). */
  overlay: 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4',
  modal: 'w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-border bg-card p-6 shadow-xl',
};

/** JSON fetch helper for admin endpoints: same-origin cookies, throws the server's error message. */
export async function adminApi<T = any>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'include',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any)?.error || `Server answered ${res.status}`);
  return data as T;
}

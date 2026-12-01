import React from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';

/** Shared loading / error states for the Settings sections that load from the API. */

export function SectionHeader({ title, description, action }: { title: string; description?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold tracking-tight text-foreground">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function SectionSkeleton({ title, rows = 2 }: { title: string; rows?: number }) {
  return (
    <div className="space-y-4" role="status" aria-live="polite">
      <SectionHeader title={title} />
      <span className="sr-only">Loading {title.toLowerCase()}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`animate-pulse rounded-xl border border-border/60 bg-card motion-reduce:animate-none ${i === 0 ? 'h-32' : 'h-24'}`} />
      ))}
    </div>
  );
}

export function SectionError({ title, message, onRetry, retrying }: { title: string; message: string; onRetry: () => void; retrying?: boolean }) {
  return (
    <div className="space-y-4">
      <SectionHeader title={title} />
      <div role="alert" className="flex flex-col items-center rounded-xl border border-border/60 bg-card px-6 py-10 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-destructive/10">
          <AlertCircle className="h-5 w-5 text-destructive" />
        </div>
        <p className="mt-3 text-sm font-semibold text-foreground">We couldn't load this page</p>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          className="mt-4 inline-flex items-center gap-2 rounded-xl border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:opacity-60"
        >
          {retrying ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Try again
        </button>
      </div>
    </div>
  );
}

const TIMEOUT_MS = 20_000;

/**
 * fetch + JSON with a timeout and friendly errors, so a slow cold start, an
 * HTML fallback page or a dropped connection never leaves a section spinning
 * forever or rendering with a half-shaped response.
 */
export async function fetchSectionJson<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, { credentials: 'include', ...init, signal: init.signal || ctrl.signal });
  } catch (e: any) {
    throw new Error(e?.name === 'AbortError'
      ? 'The server took too long to answer. Please try again.'
      : "You seem to be offline, or the server can't be reached. Please try again.");
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text().catch(() => '');
  let data: any = null;
  try { data = text ? JSON.parse(text) : {}; } catch { data = null; }
  if (!res.ok) {
    if (data?.error && res.status < 500) throw Object.assign(new Error(String(data.error)), { status: res.status });
    if (res.status === 401) throw Object.assign(new Error('Your session expired. Please sign in again.'), { status: 401 });
    throw Object.assign(new Error(data?.error || 'Something went wrong on our side. Please try again in a moment.'), { status: res.status });
  }
  if (data === null || typeof data !== 'object') {
    throw new Error('The server sent an unexpected response. Please try again in a moment.');
  }
  return data as T;
}

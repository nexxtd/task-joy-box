// Help centre FAQ store. The built-in list ships in src/data/supportContent.ts;
// admins can replace it (Admin > Help centre FAQ). The edited list is fetched
// once and written into the shared FAQS array in place, so search and every
// view that reads FAQS see the same questions.
import { useSyncExternalStore } from 'react';
import { FAQS, type FaqItem } from '@/data/supportContent';

export const BUILTIN_FAQS: readonly FaqItem[] = FAQS.slice();

let version = 0;
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => { version += 1; listeners.forEach(l => l()); };

/** Replace the live FAQ list (null restores the built-in one). */
export function applyFaqs(list: FaqItem[] | null) {
  const next = list && list.length ? list : BUILTIN_FAQS;
  FAQS.splice(0, FAQS.length, ...next);
  emit();
}

export function loadFaqs(force = false): Promise<void> {
  if (loaded && !force) return loaded;
  loaded = fetch('/api/support/faqs', { credentials: 'include' })
    .then(r => (r.ok ? r.json() : null))
    .then(d => { if (d && Array.isArray(d.faqs)) applyFaqs(d.faqs as FaqItem[]); })
    .catch(() => { /* keep the built-in list */ });
  return loaded;
}

/** Re-renders when the FAQ list changes; returns a version number for memo deps. */
export function useFaqsVersion(): number {
  const v = useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => version,
  );
  void loadFaqs();
  return v;
}

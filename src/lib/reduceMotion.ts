// "Reduce motion" (Settings > Appearance). Toggles .reduce-motion on <html>;
// src/index.css shortens/disables animations under that class and under
// prefers-reduced-motion. The account value (user_settings.reduce_motion) is
// mirrored to localStorage so the class is applied before the first paint.
export const REDUCE_MOTION_KEY = 'reduceMotion';

export function readReduceMotion(): boolean {
  try { return localStorage.getItem(REDUCE_MOTION_KEY) === 'true'; } catch { return false; }
}

export function applyReduceMotion(on: boolean): void {
  try { localStorage.setItem(REDUCE_MOTION_KEY, String(on)); } catch { /* ignore */ }
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('reduce-motion', on);
}

/** Applies the stored preference without rewriting storage (call on boot). */
export function applyStoredReduceMotion(): void {
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('reduce-motion', readReduceMotion());
}

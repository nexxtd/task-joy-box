/**
 * Helpers for tracking whether a user has customized a widget grid layout.
 * New users and users whose stored layout still matches an earlier uncustomized
 * default receive updated default layouts without overwriting anyone's custom grid.
 */
export interface LayoutGeometryLike {
  type: string;
  col: number;
  row: number;
  w: number;
  h: number;
}

const CUSTOMIZED_SUFFIX = '__customized';

/** Computes a deterministic order-independent signature for a widget layout. */
export function layoutSignature(widgets: ReadonlyArray<LayoutGeometryLike>): string {
  return [...widgets]
    .map(w => `${w.type}:${w.col}:${w.row}:${w.w}:${w.h}`)
    .sort()
    .join('|');
}

/** Computes a type-only signature to catch legacy defaults after geometry normalization. */
export function layoutTypeSignature(widgets: ReadonlyArray<LayoutGeometryLike>): string {
  return [...widgets]
    .map(w => w.type)
    .sort()
    .join('|');
}

/** Returns true if the user has ever manually modified this layout key. */
export function hasLayoutCustomizationFlag(storageKey: string): boolean {
  try {
    return localStorage.getItem(`${storageKey}${CUSTOMIZED_SUFFIX}`) === '1';
  } catch {
    return false;
  }
}

/** Marks a grid storage key as explicitly customized by the user. */
export function markLayoutCustomized(storageKey: string): void {
  try {
    localStorage.setItem(`${storageKey}${CUSTOMIZED_SUFFIX}`, '1');
  } catch { /* ignore quota / private mode */ }
}

/** Clears customization tracking when the user resets back to the default layout. */
export function clearLayoutCustomization(storageKey: string): void {
  try {
    localStorage.removeItem(`${storageKey}${CUSTOMIZED_SUFFIX}`);
  } catch { /* ignore */ }
}

/**
 * Determines whether a stored layout came from a genuine user customization.
 * If no flag is stored yet, compares against known legacy default signatures
 * so untouched layouts automatically upgrade cleanly.
 */
export function shouldUpgradeUncustomizedLayout(
  storageKey: string,
  parsed: ReadonlyArray<LayoutGeometryLike>,
  legacySignatures: string[],
  legacyTypeSignatures: string[] = [],
): boolean {
  if (hasLayoutCustomizationFlag(storageKey)) return false;
  if (legacySignatures.length === 0 && legacyTypeSignatures.length === 0) return false;
  const sig = layoutSignature(parsed);
  if (legacySignatures.includes(sig)) return true;
  if (legacyTypeSignatures.includes(layoutTypeSignature(parsed)) && parsed.every(w => w.col >= 1 && w.row >= 1)) {
    // Only match type signature if the count & composition match an exact untouched default
    // whose dimensions were clamped by earlier MIN_WIDGET_* normalization.
    return legacyTypeSignatures.includes(layoutTypeSignature(parsed));
  }
  return false;
}


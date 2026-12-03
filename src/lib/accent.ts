const ACCENT_CSS_VARS = ['--primary', '--ring', '--sidebar-primary', '--sidebar-ring'] as const;

export const LEGACY_DEFAULT_HEX = '#111827';
export const LEGACY_DEFAULT_HSL = '220 39% 11%';
/* Old defaults (near-black, then pure black). Saved values equal to these are
   migrated to the current default so existing users get the new look. */
const OLD_DEFAULT_HSLS = [LEGACY_DEFAULT_HSL, '0 0% 0%'];
const OLD_DEFAULT_HEXES = [LEGACY_DEFAULT_HEX, '#000000'];
export const DEFAULT_HEX = '#5458EE';
export const DEFAULT_HSL = '239 82% 63%';

export function applyAccentHsl(hsl: string) {
  const root = document.documentElement;
  ACCENT_CSS_VARS.forEach(v => root.style.setProperty(v, hsl));
}

export function applyAccentFromStorage() {
  const hsl = localStorage.getItem('accentHsl');
  if (hsl) applyAccentHsl(hsl);
}

export function normalizeAccent(hex?: string | null, hsl?: string | null): { hex: string; hsl: string } {
  const isLegacyDefault =
    OLD_DEFAULT_HSLS.includes((hsl || '').trim()) ||
    OLD_DEFAULT_HEXES.includes((hex || '').toUpperCase());
  if (isLegacyDefault) return { hex: DEFAULT_HEX, hsl: DEFAULT_HSL };
  return { hex: hex || DEFAULT_HEX, hsl: hsl || DEFAULT_HSL };
}
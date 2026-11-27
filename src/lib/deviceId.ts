// Persistent, privacy-light device identifier used by the referral program's
// device lock (one referral / one counted account per device). It combines a
// coarse browser fingerprint with a random part kept in localStorage.
const KEY = 'planner.deviceId';
const PENDING_CODE_KEY = 'planner.referralCode';

function hash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 + c, 2246822507) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

function fingerprint(): string {
  if (typeof window === 'undefined') return 'srv';
  const n = window.navigator || ({} as Navigator);
  const s = window.screen || ({} as Screen);
  let tz = '';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* ignore */ }
  return hash([
    n.userAgent, n.language, (n as any).platform, n.hardwareConcurrency, (n as any).deviceMemory,
    s.width, s.height, s.colorDepth, window.devicePixelRatio, tz, n.maxTouchPoints,
  ].join('|'));
}

export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(KEY);
    if (existing && existing.length >= 8) return existing;
    const rand = (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 18);
    const id = `${fingerprint()}.${rand}`;
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    return `${fingerprint()}.nostore`;
  }
}

/** Code captured from a referral link (?ref= / ?code= / /r/CODE), kept until sign-up. */
export function getPendingReferralCode(): string {
  try { return localStorage.getItem(PENDING_CODE_KEY) || ''; } catch { return ''; }
}

export function setPendingReferralCode(code: string): void {
  try {
    const c = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    if (c) localStorage.setItem(PENDING_CODE_KEY, c);
    else localStorage.removeItem(PENDING_CODE_KEY);
  } catch { /* ignore */ }
}

/** Records a click once per landing and remembers the code for sign-up. */
export function captureReferralCode(code: string): void {
  const c = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
  if (!c) return;
  setPendingReferralCode(c);
  try {
    const seenKey = `planner.refClick.${c}`;
    if (sessionStorage.getItem(seenKey)) return;
    sessionStorage.setItem(seenKey, '1');
  } catch { /* ignore */ }
  void fetch('/api/referrals/click', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ code: c, deviceId: getDeviceId() }),
  }).catch(() => {});
}

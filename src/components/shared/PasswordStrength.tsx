import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import { fetchPublicAppSettings, type PublicAppSettings } from '@/components/shared/AnnouncementBanner';

type Policy = PublicAppSettings['passwordPolicy'];
const DEFAULT_POLICY: Policy = { minLength: 8, requireUppercase: false, requireNumber: false, requireSymbol: false };

const COMMON = ['password', '123456', 'qwerty', 'letmein', 'welcome', 'admin', 'iloveyou', 'abc123', 'monkey', 'dragon', 'football', 'planner'];

export interface StrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  tips: string[];
  /** Meets the site's password rules (what the server enforces). */
  meetsPolicy: boolean;
}

/** Scores a password and lists what would make it stronger. */
export function passwordStrength(pw: string, policy: Policy = DEFAULT_POLICY): StrengthResult {
  const tips: string[] = [];
  const lower = /[a-z]/.test(pw), upper = /[A-Z]/.test(pw), digit = /\d/.test(pw), symbol = /[^A-Za-z0-9]/.test(pw);
  const variety = [lower, upper, digit, symbol].filter(Boolean).length;
  let points = 0;
  if (pw.length >= policy.minLength) points++;
  if (pw.length >= 12) points++;
  if (pw.length >= 16) points++;
  points += Math.max(0, variety - 1);
  const lowerPw = pw.toLowerCase();
  const common = COMMON.some(c => lowerPw.includes(c));
  const repeats = /(.)\1{2,}/.test(pw) || /(?:0123|1234|2345|3456|4567|5678|6789|abcd|qwer)/i.test(pw);
  if (common) points -= 2;
  if (repeats) points -= 1;

  if (pw.length < policy.minLength) tips.push(`Use at least ${policy.minLength} characters`);
  else if (pw.length < 12) tips.push('Make it 12+ characters long');
  if (!upper) tips.push('Add an uppercase letter');
  if (!lower) tips.push('Add a lowercase letter');
  if (!digit) tips.push('Add a number');
  if (!symbol) tips.push('Add a symbol like ! ? # or %');
  if (common) tips.push('Avoid common words like "password"');
  if (repeats) tips.push('Avoid repeats and sequences like "aaa" or "1234"');

  const meetsPolicy = pw.length >= policy.minLength
    && (!policy.requireUppercase || upper)
    && (!policy.requireNumber || digit)
    && (!policy.requireSymbol || symbol);
  if (pw.length < policy.minLength) return { score: 0, label: 'Too short', tips, meetsPolicy };
  const score = Math.max(1, Math.min(4, points)) as 1 | 2 | 3 | 4;
  const label = (['Too short', 'Weak', 'Fair', 'Good', 'Strong'] as const)[score];
  return { score, label, tips, meetsPolicy };
}

/** The site's password rules from /api/settings/public (falls back to 8 characters). */
export function usePasswordPolicy(): Policy {
  const [policy, setPolicy] = useState<Policy>(DEFAULT_POLICY);
  useEffect(() => {
    let alive = true;
    void fetchPublicAppSettings().then(s => { if (alive && s?.passwordPolicy) setPolicy(s.passwordPolicy); });
    return () => { alive = false; };
  }, []);
  return policy;
}

const BAR = ['bg-destructive', 'bg-red-500', 'bg-amber-500', 'bg-lime-500', 'bg-emerald-500'];
const TEXT = ['text-destructive', 'text-red-500', 'text-amber-600 dark:text-amber-400', 'text-lime-600 dark:text-lime-400', 'text-emerald-600 dark:text-emerald-400'];

/**
 * Strength meter shown under a new-password field: a four-step bar, a label
 * (Weak / Fair / Good / Strong) and what to improve. Renders nothing while
 * the field is empty.
 */
export const PasswordStrengthMeter: React.FC<{ password: string; className?: string; compact?: boolean }> = ({ password, className = '', compact }) => {
  const policy = usePasswordPolicy();
  if (!password) return null;
  const r = passwordStrength(password, policy);
  const rules: Array<{ ok: boolean; text: string }> = [
    { ok: password.length >= policy.minLength, text: `${policy.minLength}+ characters` },
    ...(policy.requireUppercase ? [{ ok: /[A-Z]/.test(password), text: 'An uppercase letter' }] : []),
    ...(policy.requireNumber ? [{ ok: /\d/.test(password), text: 'A number' }] : []),
    ...(policy.requireSymbol ? [{ ok: /[^A-Za-z0-9]/.test(password), text: 'A symbol' }] : []),
  ];
  return (
    <div className={'mt-2 space-y-1.5 ' + className} aria-live="polite">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 gap-1" aria-hidden>
          {[1, 2, 3, 4].map(i => (
            <span key={i} className={'h-1.5 flex-1 rounded-full transition-colors ' + (r.score >= i ? BAR[r.score] : 'bg-muted')} />
          ))}
        </div>
        <span className={'text-[11px] font-semibold w-16 text-right ' + TEXT[r.score]}>{r.label}</span>
      </div>
      {!compact && (
        <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
          {rules.map(rule => (
            <li key={rule.text} className={'inline-flex items-center gap-1 text-[11px] ' + (rule.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}>
              {rule.ok ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}{rule.text}
            </li>
          ))}
        </ul>
      )}
      {r.score < 4 && r.tips.length > 0 && (
        <p className="text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground/80">To improve: </span>{r.tips.slice(0, compact ? 2 : 3).join(' · ')}
        </p>
      )}
    </div>
  );
};

export default PasswordStrengthMeter;

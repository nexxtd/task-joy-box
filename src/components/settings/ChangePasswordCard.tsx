import React, { useEffect, useState } from 'react';
import { KeyRound, Eye, EyeOff, Loader2 } from 'lucide-react';
import { SettingsCard } from './SettingsUI';
import { PasswordStrengthMeter, passwordStrength, usePasswordPolicy } from '@/components/shared/PasswordStrength';
import { toast } from '@/hooks/use-toast';

/** Settings > Security: change your password (or set one if you signed up with Google). */
export const ChangePasswordCard: React.FC = () => {
  const policy = usePasswordPolicy();
  const [hasPassword, setHasPassword] = useState<boolean | null>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/auth/password-status', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setHasPassword(d ? !!d.hasPassword : true))
      .catch(() => setHasPassword(true));
  }, []);

  const strength = passwordStrength(next, policy);
  const mismatch = confirm.length > 0 && confirm !== next;
  const canSave = !saving && strength.meetsPolicy && next === confirm && (!hasPassword || current.length > 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not change your password');
      setCurrent(''); setNext(''); setConfirm('');
      setHasPassword(true);
      toast({ title: hasPassword ? 'Password changed' : 'Password set', description: 'Use it the next time you sign in.' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change your password');
    } finally {
      setSaving(false);
    }
  };

  const field = 'w-full px-3 py-2 rounded-lg border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/60';
  return (
    <SettingsCard
      title={hasPassword === false ? 'Set a password' : 'Change password'}
      icon={KeyRound}
      description={hasPassword === false ? 'You signed up with Google. Add a password to also sign in with your email.' : 'Use a long, unique password you don\'t use anywhere else.'}
    >
      <form onSubmit={submit} className="grid gap-3 max-w-md">
        {hasPassword !== false && (
          <label className="block">
            <span className="block text-xs font-medium text-foreground mb-1">Current password</span>
            <input type={show ? 'text' : 'password'} autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} className={field} />
          </label>
        )}
        <label className="block">
          <span className="flex items-center justify-between text-xs font-medium text-foreground mb-1">
            New password
            <button type="button" onClick={() => setShow(v => !v)} className="inline-flex items-center gap-1 text-[11px] font-normal text-muted-foreground hover:text-foreground">
              {show ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}{show ? 'Hide' : 'Show'}
            </button>
          </span>
          <input type={show ? 'text' : 'password'} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} className={field} />
          <PasswordStrengthMeter password={next} />
        </label>
        <label className="block">
          <span className="block text-xs font-medium text-foreground mb-1">Confirm new password</span>
          <input type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} className={field + (mismatch ? ' border-destructive' : '')} />
          {mismatch && <span className="mt-1 block text-[11px] text-destructive">Passwords don't match</span>}
        </label>
        {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
        <div>
          <button type="submit" disabled={!canSave} className="btn-gradient inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            {hasPassword === false ? 'Set password' : 'Change password'}
          </button>
        </div>
      </form>
    </SettingsCard>
  );
};

export default ChangePasswordCard;

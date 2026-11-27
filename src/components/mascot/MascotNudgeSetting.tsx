import React, { useEffect, useState } from 'react';
import { CustomSelect } from '@/components/shared/CustomPickers';
import { toast } from '@/hooks/use-toast';
import { refreshXp } from './useXp';
import type { NudgeFrequency } from '../../../shared/mascots';

const OPTIONS: Array<{ value: NudgeFrequency; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: 'low', label: 'Low (1 a day)' },
  { value: 'normal', label: 'Normal (up to 3 a day)' },
  { value: 'high', label: 'High (up to 6 a day)' },
];

/** Settings > Notifications: how often the mascot nudges you. */
export const MascotNudgeSetting: React.FC = () => {
  const [value, setValue] = useState<NudgeFrequency>('normal');
  const [name, setName] = useState('Planora');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/xp/mascot', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive && d) { setValue(d.nudgeFrequency || 'normal'); setName(d.mascot?.name || 'Planora'); } })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const change = async (next: string) => {
    const prev = value;
    setValue(next as NudgeFrequency);
    setSaving(true);
    try {
      const res = await fetch('/api/xp/mascot', {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nudgeFrequency: next }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Save failed');
      toast({ title: 'Saved', duration: 1500 });
      void refreshXp();
    } catch (e) {
      setValue(prev);
      toast({ title: "Couldn't save mascot reminders", description: e instanceof Error ? e.message : 'Please try again.', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 bg-card border border-border rounded-xl">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex-1 min-w-[180px]">
          <p className="text-sm font-medium text-foreground">Mascot reminders</p>
          <p className="text-xs text-muted-foreground">How often {name} nudges you about due tasks, your streak in the evening and Deep Focus.</p>
        </div>
        <div className="w-full sm:w-56">
          <CustomSelect ariaLabel="Mascot reminder frequency" value={value} options={OPTIONS} onChange={change} disabled={saving} size="sm" />
        </div>
      </div>
    </div>
  );
};

export default MascotNudgeSetting;

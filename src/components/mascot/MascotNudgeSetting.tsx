import React, { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { CustomSelect } from '@/components/shared/CustomPickers';
import { toast } from '@/hooks/use-toast';
import { refreshXp, useXpSummary } from './useXp';
import { mascotName, type NudgeFrequency } from '../../../shared/mascots';

const OPTIONS: Array<{ value: NudgeFrequency; label: string }> = [
  { value: 'off', label: 'Off' },
  { value: 'low', label: 'Low (1 a day)' },
  { value: 'normal', label: 'Normal (up to 3 a day)' },
  { value: 'high', label: 'High (up to 6 a day)' },
];

/** Mascot page: how often the mascot nudges you. */
export const MascotNudgeSetting: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { summary } = useXpSummary();
  const [value, setValue] = useState<NudgeFrequency>('normal');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch('/api/xp/mascot', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive && d) setValue(d.nudgeFrequency || 'normal'); })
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

  const name = mascotName(summary?.mascot);
  return (
    <div className={'p-4 bg-card border border-border rounded-2xl ' + className}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-start gap-3 flex-1 min-w-[200px]">
          <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><BellRing className="h-4 w-4" /></span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">Mascot reminders</p>
            <p className="text-xs text-muted-foreground">How often {name} nudges you about tasks due today, your streak in the evening and Deep Focus. Reminders only arrive between 8:00 and 22:00.</p>
          </div>
        </div>
        <div className="w-full sm:w-56">
          <CustomSelect ariaLabel="Mascot reminder frequency" value={value} options={OPTIONS} onChange={change} disabled={saving} size="sm" />
        </div>
      </div>
    </div>
  );
};

export default MascotNudgeSetting;

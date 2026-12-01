import React, { useEffect, useRef, useState } from 'react';
import { BellRing } from 'lucide-react';
import { CustomSelect } from '@/components/shared/CustomPickers';
import { toast } from '@/hooks/use-toast';
import { applyMascotState, refreshXp, useXpSummary, type MascotState } from './useXp';
import { mascotName, type NudgeFrequency } from '../../../shared/mascots';

const OPTIONS: Array<{ value: NudgeFrequency; label: string }> = [
  { value: 'off', label: 'Off (only celebrates finished work)' },
  { value: 'low', label: 'Low (1 a day)' },
  { value: 'normal', label: 'Normal (up to 3 a day)' },
  { value: 'high', label: 'High (up to 6 a day)' },
];

/** Mascot page: how often the mascot nudges you. */
export const MascotNudgeSetting: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { summary } = useXpSummary();
  // Seeded from the shared XP summary: no separate request, no flash of the wrong value.
  const [value, setValue] = useState<NudgeFrequency>(summary?.nudgeFrequency || 'normal');
  const [saving, setSaving] = useState(false);
  const touched = useRef(false);
  useEffect(() => { if (!touched.current && summary?.nudgeFrequency) setValue(summary.nudgeFrequency); }, [summary?.nudgeFrequency]);

  const change = async (next: string) => {
    const prev = value;
    touched.current = true;
    setValue(next as NudgeFrequency);
    setSaving(true);
    try {
      const res = await fetch('/api/xp/mascot', {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nudgeFrequency: next }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Save failed');
      if (data?.mascot) applyMascotState({ ...(data as MascotState), nudgeFrequency: next as NudgeFrequency });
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
    <section className={'rounded-xl border border-border/60 bg-card p-5 ' + className} aria-label="Mascot reminders">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3 flex-1 min-w-[220px]">
          <BellRing className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground">Reminders and cheers</h2>
            <p className="text-sm text-muted-foreground">How often {name} checks in: a daily greeting, nudges about tasks due today, your streak in the evening and Deep Focus. Only between 8:00 and 22:00. Celebrations when you finish something always show.</p>
          </div>
        </div>
        <div className="w-full sm:w-64">
          <CustomSelect ariaLabel="Mascot reminder frequency" value={value} options={OPTIONS} onChange={change} disabled={saving} size="sm" />
        </div>
      </div>
    </section>
  );
};

export default MascotNudgeSetting;

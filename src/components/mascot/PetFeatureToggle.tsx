import React, { useState } from 'react';
import { Power } from 'lucide-react';
import { PillSwitch } from '@/components/settings/SettingsUI';
import { toast } from '@/hooks/use-toast';
import { setPetEnabled, usePetEnabled } from './useXp';

/**
 * Master switch for the pet: when off there is no cheer bubble, no reminders,
 * no pet in Deep Focus and no Pet link in the sidebar. XP, levels and streaks
 * keep counting, so nothing is lost when you turn it back on.
 */
export const PetFeatureToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const enabled = usePetEnabled();
  const [saving, setSaving] = useState(false);
  const toggle = async () => {
    setSaving(true);
    try {
      await setPetEnabled(!enabled);
      toast({ title: enabled ? 'Pet turned off' : 'Pet turned on', description: enabled ? 'You can turn it back on here or in Settings > Pet.' : 'Your pet is back and ready to cheer you on.', duration: 2500 });
    } catch (e) {
      toast({ title: "Couldn't change the pet setting", description: e instanceof Error ? e.message : 'Please try again.', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className={'card-accent rounded-xl border border-border/60 bg-card p-5 ' + className} aria-label="Pet features">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-3 flex-1 min-w-[220px]">
          <span className="icon-chip mt-0.5"><Power className="h-4 w-4" /></span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-foreground">Pet features</h2>
            <p className="text-sm text-muted-foreground">
              {enabled
                ? 'Your pet sets daily goals and joins Deep Focus sessions. Cheers and reminders appear only on the Pet page.'
                : 'The pet is off: no cheer bubble, reminders or pet in Deep Focus. XP, levels and streaks still count.'}
            </p>
          </div>
        </div>
        <PillSwitch checked={enabled} onChange={toggle} disabled={saving} label="Pet features" testId="toggle-pet-features" />
      </div>
    </section>
  );
};

export default PetFeatureToggle;

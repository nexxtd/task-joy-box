import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import MascotWardrobe from '@/components/mascot/MascotWardrobe';
import MascotNudgeSetting from '@/components/mascot/MascotNudgeSetting';
import PetFeatureToggle from '@/components/mascot/PetFeatureToggle';
import { usePetEnabled } from '@/components/mascot/useXp';
import { FeatureGate } from '@/components/settings/SettingsUI';

/** Settings > Pet: on/off switch, character, wardrobe and reminders (the Pet page minus the stats). */
export const MascotSection: React.FC = () => {
  const enabled = usePetEnabled();
  return (
    <div className="space-y-4">
      <PetFeatureToggle />
      <FeatureGate off={!enabled} hint="Pet features are off. Turn them on above to change your pet, its outfit and reminders." className="space-y-4">
        <div className="space-y-4">
          <MascotWardrobe compact />
          <MascotNudgeSetting />
        </div>
      </FeatureGate>
      <Link to="/mascot" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
        Open the Pet page for your streak, goals and XP trends <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  );
};

export default MascotSection;

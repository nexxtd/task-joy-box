import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import MascotWardrobe from '@/components/mascot/MascotWardrobe';
import MascotNudgeSetting from '@/components/mascot/MascotNudgeSetting';
import PetFeatureToggle from '@/components/mascot/PetFeatureToggle';
import { usePetEnabled } from '@/components/mascot/useXp';

/** Settings > Pet: on/off switch, character, wardrobe and reminders (the Pet page minus the stats). */
export const MascotSection: React.FC = () => {
  const enabled = usePetEnabled();
  return (
    <div className="space-y-4">
      <PetFeatureToggle />
      {enabled && <MascotWardrobe compact />}
      {enabled && <MascotNudgeSetting />}
      <Link to="/mascot" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
        Open the Pet page for your streak, goals and XP trends <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  );
};

export default MascotSection;

import React from 'react';
import MascotInsights from '@/components/mascot/MascotInsights';
import MascotWardrobe from '@/components/mascot/MascotWardrobe';
import MascotNudgeSetting from '@/components/mascot/MascotNudgeSetting';
import PetDailyGoals from '@/components/mascot/PetDailyGoals';
import PetFeatureToggle from '@/components/mascot/PetFeatureToggle';
import { usePetEnabled } from '@/components/mascot/useXp';

/**
 * /mascot: the Pet page. Progress first (streak, level, XP trends and the
 * pet's goals for today), then the character and its wardrobe, reminders,
 * and the switch that turns pet features off. One scroll container and a
 * single live 3D canvas; everything else is a cached snapshot image.
 */
const MascotPage: React.FC = () => {
  const enabled = usePetEnabled();
  return (
    <div className="h-full min-h-0 w-full flex-1 overflow-y-auto">
      <div className="w-full px-4 md:px-8 py-6 space-y-6">
        <header>
          <h1 className="text-2xl font-bold tracking-tight text-foreground w-fit">Pet</h1>
          <p className="text-sm text-muted-foreground">Your companion grows with every task, note, checklist and focus session you finish. It sets you goals, cheers you on and keeps your streak going.</p>
        </header>
        <MascotInsights />
        {enabled && <PetDailyGoals />}
        <MascotWardrobe />
        {enabled && <MascotNudgeSetting />}
        <PetFeatureToggle />
      </div>
    </div>
  );
};

export default MascotPage;

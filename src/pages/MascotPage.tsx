import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import MascotInsights from '@/components/mascot/MascotInsights';
import MascotWardrobe from '@/components/mascot/MascotWardrobe';
import MascotNudgeSetting from '@/components/mascot/MascotNudgeSetting';
import MascotWatcher from '@/components/mascot/MascotWatcher';
import PetDailyGoals from '@/components/mascot/PetDailyGoals';
import PetFeatureToggle from '@/components/mascot/PetFeatureToggle';
import { usePetEnabled } from '@/components/mascot/useXp';
import { FeatureGate } from '@/components/settings/SettingsUI';

/**
 * /mascot: the Pet page. Progress first (streak, level, XP trends and the
 * pet's goals for today), then the character and its wardrobe, reminders,
 * and the switch that turns pet features off. With pet features off, the pet
 * sections stay visible but greyed out. One scroll container and a single
 * live 3D canvas; everything else is a cached snapshot image.
 */
const MascotPage: React.FC = () => {
  const { user } = useAuth();
  const enabled = usePetEnabled();
  // The Pet page is admin-only for now; everyone else is sent to the dashboard.
  if (!user?.isAdmin) return <Navigate to="/" replace />;
  return (
    <div className="h-full min-h-0 w-full flex-1 overflow-y-auto">
      {/* Keep the preview's polling, cheers and reminders on this admin-only page. */}
      {enabled && <MascotWatcher userId={user.id} />}
      <div className="w-full px-4 md:px-8 py-6 space-y-6">
        <header>
          <h1 className="text-2xl font-bold tracking-tight text-foreground w-fit">Pet</h1>
          <p className="text-sm text-muted-foreground">This preview is available to admins. Level-ups, cheers and reminders appear only on this page.</p>
        </header>
        <MascotInsights />
        <FeatureGate off={!enabled} hint="Pet features are off. Turn them on at the bottom of this page to get goals, dress up your pet and get reminders.">
          <div className="space-y-6">
            <PetDailyGoals />
            <MascotWardrobe />
            <MascotNudgeSetting />
          </div>
        </FeatureGate>
        <PetFeatureToggle />
      </div>
    </div>
  );
};

export default MascotPage;

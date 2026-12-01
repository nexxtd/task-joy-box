import React from 'react';
import MascotInsights from '@/components/mascot/MascotInsights';
import MascotWardrobe from '@/components/mascot/MascotWardrobe';
import MascotNudgeSetting from '@/components/mascot/MascotNudgeSetting';

/**
 * /mascot: your character and its wardrobe, your streak, level and XP trends,
 * and how often the mascot checks in. One scroll container for the whole page
 * (no nested scroll areas) and a single live 3D canvas; everything else is a
 * cached snapshot image.
 */
const MascotPage: React.FC = () => (
  <div className="h-full min-h-0 w-full flex-1 overflow-y-auto">
    <div className="w-full px-4 md:px-8 py-6 space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Mascot</h1>
        <p className="text-sm text-muted-foreground">Your companion grows with every task, note, checklist and focus session you finish. Pick a character, dress it up and keep your streak going.</p>
      </header>
      <MascotWardrobe />
      <MascotInsights />
      <MascotNudgeSetting />
    </div>
  </div>
);

export default MascotPage;

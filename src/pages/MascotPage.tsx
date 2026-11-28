import React from 'react';
import { useXpSummary } from '@/components/mascot/useXp';
import MascotInsights from '@/components/mascot/MascotInsights';
import MascotWardrobe from '@/components/mascot/MascotWardrobe';
import MascotNudgeSetting from '@/components/mascot/MascotNudgeSetting';
import { mascotName } from '../../shared/mascots';

/** /mascot: your progress (streak, level, XP trends), your character and its wardrobe. */
const MascotPage: React.FC = () => {
  const { summary } = useXpSummary();
  return (
    <div className="min-w-0 flex-1 flex flex-col min-h-0 overflow-hidden">
      <header className="px-4 sm:px-6 py-2 min-h-16 border-b border-border flex items-center justify-between gap-2 flex-shrink-0 bg-background">
        <div className="min-w-0">
          <h1 className="text-base font-bold text-foreground truncate">{summary ? mascotName(summary.mascot) : 'Mascot'}</h1>
          <p className="text-xs text-muted-foreground truncate">Grows with every task, note, checklist and focus session you finish.</p>
        </div>
      </header>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto w-full max-w-6xl p-4 sm:p-6 space-y-4">
          <MascotInsights />
          <MascotWardrobe />
          <MascotNudgeSetting />
        </div>
      </div>
    </div>
  );
};

export default MascotPage;

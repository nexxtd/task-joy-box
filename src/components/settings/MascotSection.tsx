import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import MascotWardrobe from '@/components/mascot/MascotWardrobe';
import MascotNudgeSetting from '@/components/mascot/MascotNudgeSetting';

/** Settings > Mascot: character, wardrobe and mascot reminders (same as the mascot page, minus the stats). */
export const MascotSection: React.FC = () => (
  <div className="space-y-4">
    <MascotWardrobe compact />
    <MascotNudgeSetting />
    <Link to="/mascot" className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
      Open the mascot page for your streak and XP trends <ArrowRight className="w-4 h-4" />
    </Link>
  </div>
);

export default MascotSection;

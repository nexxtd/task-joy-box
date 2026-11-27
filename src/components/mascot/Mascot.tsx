import React from 'react';
import MascotFigure, { type MascotProps } from './MascotFigure';
import FocusMascot from './FocusMascot';
import { useXpSummary } from './useXp';

export type { MascotProps } from './MascotFigure';

interface SlotProps extends MascotProps {
  /** Where the mascot is shown. 'deep-focus' renders the focus companion with messages. */
  context?: 'dashboard' | 'deep-focus' | 'notification' | string;
  running?: boolean;
  timeLeft?: number;
  totalSecs?: number;
  level?: number;
}

/**
 * Drop-in mascot for other features' slots (e.g. Deep Focus loads this file).
 * Without an explicit config it uses the user's saved mascot.
 */
const Mascot: React.FC<SlotProps> = ({ context, running, timeLeft, totalSecs, level: _level, config, ...rest }) => {
  const { summary } = useXpSummary();
  if (context === 'deep-focus') {
    return <FocusMascot isRunning={!!running} timeLeft={Number(timeLeft) || 0} totalSecs={Number(totalSecs) || 0} />;
  }
  return <MascotFigure config={config ?? summary?.mascot} {...rest} />;
};

export { Mascot };
export default Mascot;

import React from 'react';
import type { MascotConfig, MascotMood } from '../../../shared/mascots';
import { DEFAULT_MASCOT, mascotName } from '../../../shared/mascots';
import Mascot3D from './Mascot3D';
import { getXpSnapshot } from './useXp';
import './mascot.css';

export interface MascotProps {
  config?: Partial<MascotConfig> | null;
  size?: number;
  /** Overrides the mood for a moment (e.g. 'cheer' after a completion). */
  mood?: MascotMood;
  /** Level drives the character's growth stage; defaults to the user's level. */
  level?: number;
  /** Drag to rotate (big views only). */
  interactive?: boolean;
  className?: string;
  title?: string;
}

/** Planora: the user's planner-themed 3D character (small, non-interactive by default). */
export const Mascot: React.FC<MascotProps> = ({ config, size = 72, mood, level, interactive = false, className = '', title }) => {
  const c = { ...DEFAULT_MASCOT, ...(config || {}) } as MascotConfig;
  const lvl = level ?? getXpSnapshot().summary?.level ?? 1;
  return (
    <span className={'mascot ' + className} style={{ width: size, height: size }} title={title || mascotName(c)}>
      <Mascot3D config={c} level={lvl} size={size} mood={mood || 'happy'} interactive={interactive} animate={size >= 40} floor={size >= 64} />
    </span>
  );
};

export default Mascot;

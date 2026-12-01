import React from 'react';
import type { MascotConfig, MascotMood } from '../../../shared/mascots';
import { DEFAULT_MASCOT, mascotName, mascotStage } from '../../../shared/mascots';
import { useXpSummary } from './useXp';
import { MascotLive, MascotSnapshotImg } from './mascotRender';
import './mascot.css';

export interface MascotProps {
  config?: Partial<MascotConfig> | null;
  size?: number;
  /** Overrides the mood for a moment (e.g. 'cheer' after a completion). */
  mood?: MascotMood;
  /** Level drives the character's growth stage; defaults to the user's level. */
  level?: number;
  /** Live WebGL view with drag to rotate (big views only). */
  interactive?: boolean;
  /** Live animated WebGL view without controls (e.g. the level-up popup). */
  live?: boolean;
  /** Keep jumping and waving (live only). */
  celebrate?: boolean;
  className?: string;
  title?: string;
}

/**
 * The user's 3D animal mascot. Small views show a snapshot rendered by one
 * shared offscreen WebGL renderer (cheap, no extra contexts); interactive/live
 * views mount a lazy-loaded react-three-fiber canvas.
 */
export const Mascot: React.FC<MascotProps> = ({ config, size = 72, mood, level, interactive = false, live = false, celebrate = false, className = '', title }) => {
  // Without an explicit config, show the user's own character (live: updates the moment it changes).
  const { summary } = useXpSummary();
  const c = { ...DEFAULT_MASCOT, ...(config || summary?.mascot || {}) } as MascotConfig;
  const lvl = level ?? summary?.level ?? 1;
  const m = mood || 'happy';
  const label = title || mascotName(c);
  if (interactive || live) {
    return (
      <span className={'mascot ' + className} style={{ width: size, height: size }} title={label}>
        <MascotLive config={c} level={lvl} mood={m} interactive={interactive} celebrate={celebrate} size={size} />
      </span>
    );
  }
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  return (
    <span className={'mascot mascot-still ' + (m === 'cheer' ? 'mascot-cheer ' : '') + className} style={{ width: size, height: size }} title={label}>
      <MascotSnapshotImg size={size} px={size * dpr} config={c} stage={mascotStage(lvl).stage} mood={m} fit="auto" angle={-0.3} alt={label} />
    </span>
  );
};

export default Mascot;

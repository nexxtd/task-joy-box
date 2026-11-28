import React, { useEffect, useRef, useState } from 'react';
import Mascot from './MascotFigure';
import { useXpSummary, XP_AWARDED_EVENT } from './useXp';
import './mascot.css';

interface Props {
  isRunning: boolean;
  timeLeft: number;
  totalSecs: number;
  className?: string;
}

/** Deep Focus companion: "Halfway there." mid-session, "Nice. +35 XP." at the end. */
export const FocusMascot: React.FC<Props> = ({ isRunning, timeLeft, totalSecs, className = '' }) => {
  const { summary } = useXpSummary();
  const [message, setMessage] = useState<string | null>(null);
  const [mood, setMood] = useState<'focus' | 'cheer' | 'calm'>('calm');
  const halfShown = useRef(false);

  useEffect(() => {
    if (!isRunning) return;
    if (timeLeft >= totalSecs - 1) { halfShown.current = false; setMessage("Let's focus. I'll keep you company."); setMood('focus'); return; }
    if (!halfShown.current && totalSecs > 0 && timeLeft <= totalSecs / 2) {
      halfShown.current = true;
      setMessage('Halfway there.');
      setMood('cheer');
    }
  }, [isRunning, timeLeft, totalSecs]);

  useEffect(() => {
    const onAward = (e: Event) => {
      const amount = Number((e as CustomEvent).detail?.amount) || 0;
      setMessage(amount > 0 ? 'Nice. +' + amount + ' XP.' : 'Nice. Sessions of 5+ minutes earn XP.');
      setMood('cheer');
    };
    window.addEventListener(XP_AWARDED_EVENT, onAward);
    return () => window.removeEventListener(XP_AWARDED_EVENT, onAward);
  }, []);

  const text = message || (summary?.sessionsToday ? 'Ready for another round?' : 'Time for Deep Focus?');
  return (
    <div className={'flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-3 min-w-0 ' + className}>
      <Mascot config={summary?.mascot} level={summary?.level} size={64} mood={isRunning && mood === 'calm' ? 'focus' : mood} />
      <div className="mascot-bubble flex-1 min-w-0" key={text} aria-live="polite">{text}</div>
    </div>
  );
};

export default FocusMascot;

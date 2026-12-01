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
  const shown = useRef<Set<string>>(new Set());
  const wasRunning = useRef(false);

  // Cheers at each milestone of the session, plus a word when you pause.
  useEffect(() => {
    const say = (id: string, text: string, m: 'focus' | 'cheer' | 'calm') => {
      if (shown.current.has(id)) return;
      shown.current.add(id);
      setMessage(text);
      setMood(m);
    };
    if (!isRunning) {
      if (wasRunning.current && timeLeft > 0) { setMessage('Paused. Take a breath, I will wait.'); setMood('calm'); }
      wasRunning.current = false;
      return;
    }
    if (timeLeft >= totalSecs - 1) shown.current = new Set();
    if (!wasRunning.current) {
      wasRunning.current = true;
      const fresh = timeLeft >= totalSecs - 1;
      const starts = ["Let's focus. I'll keep you company.", 'Phones down, focus up. You got this.', 'One thing at a time. I am right here.'];
      setMessage(fresh ? starts[Math.floor(Math.random() * starts.length)] : 'Back at it. Nice.');
      setMood('focus');
      return;
    }
    if (totalSecs <= 0) return;
    const done = 1 - timeLeft / totalSecs;
    if (timeLeft <= 60 && totalSecs > 180) say('last', 'Last minute. Finish strong!', 'cheer');
    else if (done >= 0.75) say('q3', 'Three quarters done. Almost there.', 'cheer');
    else if (done >= 0.5) say('half', 'Halfway there. Keep going.', 'cheer');
    else if (done >= 0.25 && totalSecs >= 600) say('q1', 'Good rhythm. A quarter done.', 'focus');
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
    <div className={'flex items-center gap-3 rounded-xl border border-border/60 bg-card p-3 min-w-0 ' + className}>
      <Mascot config={summary?.mascot} level={summary?.level} size={64} mood={isRunning && mood === 'calm' ? 'focus' : mood} />
      <div className="mascot-bubble flex-1 min-w-0" key={text} aria-live="polite">{text}</div>
    </div>
  );
};

export default FocusMascot;

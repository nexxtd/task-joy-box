import { useLayoutEffect, useState, type RefObject } from 'react';

// The sidebar and split view can change the usable width without a window resize.
// Update React only when the pane crosses the breakpoint, not on every drag frame.
export function useCompactPane(ref: RefObject<HTMLElement | null>, breakpoint = 960) {
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.innerWidth <= breakpoint);

  useLayoutEffect(() => {
    const pane = ref.current;
    if (!pane) return;
    const measure = () => setCompact(pane.clientWidth <= breakpoint);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [ref, breakpoint]);

  return compact;
}

import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';

/** How far a finger may wobble before it counts as a change of direction. */
const THRESHOLD = 12;

/** True while the page is being scrolled down; false at the top and as soon as it moves back up. */
export function useScrollingDown(): boolean {
  const { pathname } = useLocation();
  // Kept with the page it belongs to, so a new page never starts with the answer of the last one.
  const [hiddenOn, setHiddenOn] = useState<string | null>(null);

  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (y <= THRESHOLD) setHiddenOn(null);
      else if (Math.abs(y - last) < THRESHOLD) return;
      else setHiddenOn(y > last ? pathname : null);
      last = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [pathname]);

  return hiddenOn === pathname;
}

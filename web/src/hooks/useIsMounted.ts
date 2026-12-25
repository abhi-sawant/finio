import { useCallback, useEffect, useRef } from 'react';

/** Whether the screen is still up, for a reply that may arrive after the user has left it. */
export function useIsMounted(): () => boolean {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return useCallback(() => mounted.current, []);
}

import { useCallback, useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { useConfirm } from '@/components/ui/use-confirm';

/**
 * Ask before leaving a form that has something typed in it, whichever way the user leaves: the back
 * button, the browser's Back, the sidebar, or closing the tab. Call the returned function right
 * before navigating away after a save or a delete.
 */
export function useUnsavedGuard(dirty: boolean): () => void {
  const confirm = useConfirm();
  const leaving = useRef(false);
  const asking = useRef(false);

  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname,
      [dirty],
    ),
  );

  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return;
    asking.current = true;
    void confirm({
      title: 'Discard what you entered?',
      description: 'It has not been saved.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
    }).then((discard) => {
      asking.current = false;
      if (discard) blocker.proceed();
      else blocker.reset();
    });
  }, [blocker, confirm]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!leaving.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  return useCallback(() => {
    leaving.current = true;
  }, []);
}

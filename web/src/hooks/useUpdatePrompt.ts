import { useEffect } from 'react';
import { toast } from 'sonner';

/**
 * Offer a reload once a new version has taken over this tab. The worker activates straight away
 * (`skipWaiting`), and activating drops the old version's files, so a page this tab hasn't opened
 * yet may no longer load. `reloadOnMissingChunk` covers anyone who ignores this. Never reloads by
 * itself: a half-typed form may be on screen.
 */
export function useUpdatePrompt(): void {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    // The very first install also changes the controller; that is not an update.
    let controlled = !!navigator.serviceWorker.controller;
    const onChange = () => {
      if (!controlled) {
        controlled = true;
        return;
      }
      toast('Finio has been updated', {
        id: 'app-update',
        description: 'Reload to use the new version.',
        duration: Infinity,
        action: { label: 'Reload', onClick: () => window.location.reload() },
      });
    };
    navigator.serviceWorker.addEventListener('controllerchange', onChange);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onChange);
  }, []);
}

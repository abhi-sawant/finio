import { useEffect } from 'react';
import { rereadSignIn, syncController } from '@/services/sync';
import { useSyncStore } from '@/store/useSyncStore';
import { useCloudConflictStore } from '@/store/useCloudConflictStore';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { ledgerChanged } from '@/sync/changes';
import { isRenewedToken } from '@/utils/session';

/**
 * Runs sync: on start, after changes, while visible, on return and when the network comes back.
 * Call from `App()`, which never suspends and stays up on every screen.
 */
export function useSync(): void {
  useEffect(() => {
    const unsubscribeLedger = useFinanceStore.subscribe((state, previous) => {
      if (!previous.isHydrated || state.settings.onboardedAt !== previous.settings.onboardedAt) {
        syncController.wake();
      }
      if (previous.isHydrated && ledgerChanged(state, previous)) syncController.changed();
      // Turned on or off, here or in another tab.
      if (state.syncLink?.linkId !== previous.syncLink?.linkId) void syncController.refresh();
    });
    const unsubscribeAuth = useAuthStore.subscribe((state, previous) => {
      if (state.user?.id !== previous.user?.id) {
        // Whatever a dialog was asking was about the other account.
        useSyncStore.getState().close();
        if (previous.user) useCloudConflictStore.getState().close();
        syncController.account();
      } else if (state.token !== previous.token && !isRenewedToken(previous, state)) {
        // A sign-in, not the same session renewed.
        void syncController.syncNow();
      }
    });
    const onVisibility = () => syncController.visibility();
    const onOnline = () => syncController.online();
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'finio-auth' && useSyncStore.getState().linked) rereadSignIn();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('storage', onStorage);
    syncController.start();
    return () => {
      unsubscribeLedger();
      unsubscribeAuth();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('storage', onStorage);
      syncController.stop();
    };
  }, []);
}

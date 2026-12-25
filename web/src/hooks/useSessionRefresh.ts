import { useEffect } from 'react';
import { refreshSessionIfDue } from '@/services/session';
import { rereadStoredSession } from '@/store/useAuthStore';

/**
 * Renews the cloud session when the app is opened, returned to or back online, and takes up a
 * token another window renewed, so this one never writes its older copy back. Call from `App()`.
 */
export function useSessionRefresh(): void {
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void refreshSessionIfDue();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'finio-auth') rereadStoredSession();
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
}

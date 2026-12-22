import { useEffect } from 'react';
import { FINANCE_STORAGE_KEY, syncFromOtherWindows } from '@/store/financeStorage';

/**
 * Keeps this window's data in step with Finio open in another tab or the installed app. The
 * `storage` event covers the normal case; the focus and visibility checks cover a tab the browser
 * had frozen. Call from `App()`, which never suspends (see `useAutoLock`).
 */
export function useStoreSync(): void {
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === FINANCE_STORAGE_KEY) syncFromOtherWindows();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', syncFromOtherWindows);
    document.addEventListener('visibilitychange', syncFromOtherWindows);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', syncFromOtherWindows);
      document.removeEventListener('visibilitychange', syncFromOtherWindows);
    };
  }, []);
}

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAuthStore } from '@/store/useAuthStore';
import { useSyncStore } from '@/store/useSyncStore';
import { statusView, type StatusView } from '@/sync/status';

function watchNetwork(changed: () => void) {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

/** The sync status line as it reads now; refreshed each minute. */
export function useSyncStatus(): StatusView {
  const running = useSyncStore((s) => s.running);
  const unsupported = useSyncStore((s) => s.available === 'no');
  const last = useSyncStore((s) => s.last);
  const pending = useSyncStore((s) => s.pending);
  const syncedAt = useSyncStore((s) => s.syncedAt);
  const expired = useAuthStore((s) => s.sessionExpired);
  const online = useSyncExternalStore(watchNetwork, () => navigator.onLine);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  // A run that has just finished must not read "-1 min ago" against an older clock.
  const synced = syncedAt ? new Date(syncedAt) : now;

  return statusView({
    running,
    online,
    unsupported,
    expired,
    last,
    pending,
    syncedAt,
    now: synced > now ? synced : now,
  });
}

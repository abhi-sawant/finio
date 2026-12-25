/** Before something that replaces the ledger: this device only, or every device? */
import { useSyncStore, type SyncScope } from '@/store/useSyncStore';
import { isSyncOn, turnOffSync } from './sync';

/**
 * Runs `action`, asking first while sync is on (spec/sync-ui.md section 5.8). False when the user
 * cancelled. With sync off it just runs.
 */
export async function withSyncScope(action: () => unknown): Promise<boolean> {
  if (isSyncOn()) {
    const scope = await new Promise<SyncScope>((resolve) =>
      useSyncStore.getState().open({ kind: 'scope', resolve }),
    );
    // Not the dialog that took the question's place.
    if (useSyncStore.getState().dialog?.kind === 'scope') useSyncStore.getState().close();
    if (scope === 'cancel') return false;
    if (scope === 'device') await turnOffSync();
  }
  await action();
  return true;
}

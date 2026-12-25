/**
 * What opens when the backup passphrase was changed on another device, in place of anything that
 * would ask for the old one (spec/sync-ui.md section 6).
 */
import { toast } from 'sonner';
import { useSyncStore } from '@/store/useSyncStore';
import { syncErrorMessage } from '@/sync/errors';
import { fetchSyncState, isSyncOn } from './sync';

export async function openPassphraseEntry(): Promise<void> {
  const on = isSyncOn();
  const { open } = useSyncStore.getState();
  try {
    if (!(await fetchSyncState())) open({ kind: 'newBackupPassphrase' });
    else open({ kind: 'passphrase', renew: true, ...(on ? {} : { checkOnly: true }) });
  } catch (err) {
    // With sync on the dialog can still open, and says what is wrong when submitted.
    if (on) open({ kind: 'passphrase', renew: true });
    else toast.error(syncErrorMessage(err));
  }
}

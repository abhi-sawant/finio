/** Entering the sync passphrase: dialog 3 and the onboarding step share it. */
import { useState } from 'react';
import { WrongPassphraseError, type SyncResult } from '@/sync/engine';
import { syncErrorMessage } from '@/sync/errors';
import { checkSyncPassphrase, syncNow, unlockSync } from '@/services/sync';
import { followSyncPassphrase } from '@/services/backupPassphrase';

export type EntryStage = 'idle' | 'checking' | 'syncing';

export const ENTRY_BUTTON: Record<EntryStage, string> = {
  idle: 'Continue',
  checking: 'Checking…',
  syncing: 'Syncing…',
};

export function usePassphraseEntry() {
  const [passphrase, setPassphrase] = useState('');
  const [stage, setStage] = useState<EntryStage>('idle');
  const [error, setError] = useState<string | null>(null);

  const type = (value: string) => {
    setPassphrase(value);
    setError(null);
  };

  /**
   * Checks the passphrase, then syncs with it. Resolves to null when there is nothing more to do
   * here: an error is showing.
   */
  const submit = async (): Promise<SyncResult | { status: 'removed' } | null> => {
    if (stage !== 'idle' || !passphrase) return null;
    setError(null);
    setStage('checking');
    try {
      if (!(await checkSyncPassphrase(passphrase))) {
        // A linked device finds out for itself and says so.
        void syncNow();
        return { status: 'removed' };
      }
      setStage('syncing');
      // The passphrase opened the key, so it holds whatever becomes of the sync.
      await followSyncPassphrase(passphrase);
      return await unlockSync(passphrase);
    } catch (err) {
      if (err instanceof WrongPassphraseError) setPassphrase('');
      setError(syncErrorMessage(err));
      return null;
    } finally {
      setStage('idle');
    }
  };

  return { passphrase, type, stage, busy: stage !== 'idle', error, setError, submit };
}

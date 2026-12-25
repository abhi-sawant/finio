import { useState } from 'react';
import { toast } from 'sonner';
import { useAppLockStore } from '@/store/useAppLockStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useCloudConflictStore } from '@/store/useCloudConflictStore';
import {
  adoptCloudEncryption,
  CloudConflictError,
  declineCloudEncryption,
  fetchCloudBackup,
  hasBackupData,
  PassphraseRequiredError,
  uploadBackup,
} from '@/services/backup';
import { SecretDialogShell, SecretDialogError } from '@/components/settings/SecretDialogShell';
import { ImportPreviewDialog, type ImportPreview } from '@/components/settings/ImportPreviewDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getErrorMessage } from '@/utils/errors';

/**
 * Asks before a cloud upload that could cost the user something: a new device's first backup over
 * one the account already holds, or a readable backup where the others are encrypted. Opened by
 * `uploadBackup`; nothing is sent until the user chooses.
 *
 * Mounted from `App()` outside the route gates, so it gates itself against the lock screen.
 */
export function CloudConflictDialog() {
  const { kind, replaceCloud, close } = useCloudConflictStore();
  const isLocked = useAppLockStore((s) => s.isLocked);

  // Restoring turned out to need the passphrase of an encrypted backup.
  const [restoreLocked, setRestoreLocked] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);

  const askPassphrase = kind === 'encrypted' || restoreLocked;
  const hasData = hasBackupData();

  const dismiss = () => {
    close();
    setRestoreLocked(false);
    setPassphrase('');
    setError(null);
  };

  /** Runs one choice. A `CloudConflictError` means the next question is already showing. */
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      if (err instanceof PassphraseRequiredError) setRestoreLocked(true);
      else if (!(err instanceof CloudConflictError)) {
        setError(getErrorMessage(err, 'Something went wrong. Please try again.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const restore = () =>
    run(async () => {
      const backup = await fetchCloudBackup(null, passphrase || undefined);
      dismiss();
      setPreview({ backup, source: 'Latest cloud backup', fromCloud: true });
    });

  const upload = async (replace: boolean) => {
    await uploadBackup({ replaceCloud: replace });
    dismiss();
    toast.success('Cloud backup complete');
  };

  const keepDevice = () =>
    run(async () => {
      if (hasData) return upload(true);
      // Nothing to upload yet; later backups may go ahead without asking again.
      const { user, markCloudLinked } = useAuthStore.getState();
      markCloudLinked(user?.id);
      dismiss();
    });

  const submitPassphrase = () => {
    if (passphrase.length === 0) return;
    if (restoreLocked) return restore();
    return run(async () => {
      await adoptCloudEncryption(passphrase);
      await upload(replaceCloud);
    });
  };

  const uploadReadable = () =>
    run(async () => {
      await declineCloudEncryption();
      await upload(replaceCloud);
    });

  return (
    <>
      <SecretDialogShell
        open={kind !== null && !isLocked}
        onOpenChange={(open) => !open && !busy && dismiss()}
        title={
          restoreLocked
            ? 'Enter backup passphrase'
            : kind === 'encrypted'
              ? 'Your cloud backups are encrypted'
              : 'This account already has a backup'
        }
        description={
          restoreLocked
            ? 'This backup is encrypted. Enter the passphrase it was encrypted with to restore it.'
            : kind === 'encrypted'
              ? 'Enter the passphrase you set on your other device, so backups from this one are encrypted too. Nothing has been uploaded yet.'
              : hasData
                ? 'Nothing has been uploaded from this device yet. Restore the backup, or keep what is on this device and back that up instead. If a backup was already made today, it will be replaced; earlier days stay in Backup history.'
                : 'Restore it to this device, or start fresh here. The backup stays in Backup history.'
        }
      >
        <div className="space-y-4">
          {askPassphrase && (
            <Input
              type="password"
              autoFocus
              aria-label="Backup passphrase"
              placeholder="Passphrase"
              value={passphrase}
              onChange={(e) => {
                setError(null);
                setPassphrase(e.target.value);
              }}
              onKeyDown={(e) => e.key === 'Enter' && submitPassphrase()}
              disabled={busy}
              aria-invalid={!!error}
            />
          )}
          <SecretDialogError message={error} />
          <div className="flex flex-col gap-2">
            {askPassphrase ? (
              <Button
                size="lg"
                disabled={busy || passphrase.length === 0}
                onClick={submitPassphrase}
              >
                {busy ? 'Checking…' : restoreLocked ? 'Continue' : 'Encrypt & back up'}
              </Button>
            ) : (
              <>
                <Button size="lg" disabled={busy} onClick={restore}>
                  {busy ? 'Please wait…' : 'Restore the backup'}
                </Button>
                <Button size="lg" variant="secondary" disabled={busy} onClick={keepDevice}>
                  {hasData ? 'Keep this device’s data' : 'Start fresh'}
                </Button>
              </>
            )}
            {kind === 'encrypted' && !restoreLocked && (
              <Button size="lg" variant="secondary" disabled={busy} onClick={uploadReadable}>
                Back up without encryption
              </Button>
            )}
            <Button variant="ghost" disabled={busy} onClick={dismiss}>
              Not now
            </Button>
          </div>
        </div>
      </SecretDialogShell>
      <ImportPreviewDialog preview={isLocked ? null : preview} onClose={() => setPreview(null)} />
    </>
  );
}

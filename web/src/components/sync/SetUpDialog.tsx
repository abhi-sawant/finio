import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { SecretDialogShell, SecretDialogError } from '@/components/settings/SecretDialogShell';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useConfirm } from '@/components/ui/use-confirm';
import type { ConfirmFn } from '@/components/ui/use-confirm';
import {
  CloudConflictError,
  deleteCloudBackup,
  hasBackupData,
  isLatestBackupEncrypted,
  readableBackupDates,
  uploadBackup,
} from '@/services/backup';
import { keepBackupChoice, moveBackupsTo, setBackupPassphrase } from '@/services/backupPassphrase';
import { setUpSync, syncStatus } from '@/services/sync';
import { useBackupCryptoStore } from '@/store/useBackupCryptoStore';
import { useSyncStore } from '@/store/useSyncStore';
import { newPassphraseError, syncErrorMessage } from '@/sync/errors';
import { count } from '@/sync/status';
import { deriveEncryptionKey, verifyPassphraseAgainstConfig } from '@/utils/backupCrypto';
import { getErrorMessage } from '@/utils/errors';
import { PassphraseField } from './PassphraseFields';

/** After sync is on with the box ticked: encrypt backups, upload one, offer to delete the rest. */
async function encryptBackups(passphrase: string, confirm: ConfirmFn) {
  await setBackupPassphrase(passphrase);
  if (!hasBackupData()) return;
  try {
    await uploadBackup();
  } catch (err) {
    // `CloudConflictDialog` is asking; the rest can wait.
    if (!(err instanceof CloudConflictError)) toast.error(getErrorMessage(err, 'Backup failed'));
    return;
  }
  try {
    const readable = await readableBackupDates();
    if (!readable.length) return;
    const one = readable.length === 1;
    const remove = await confirm({
      title: 'Delete readable backups?',
      description: `${count(readable.length, 'older backup')} on the server ${one ? 'is' : 'are'} not encrypted. Delete ${one ? 'it' : 'them'}?`,
      confirmLabel: 'Delete',
      cancelLabel: 'Keep',
    });
    if (!remove) return;
    for (const date of readable) await deleteCloudBackup(date);
  } catch {
    toast.error("Couldn't delete the readable backups");
  }
}

export function SetUpDialog({ open }: { open: boolean }) {
  const confirm = useConfirm();
  const config = useBackupCryptoStore((s) => s.config);
  const stale = useBackupCryptoStore((s) => s.passphraseStale);
  // Decided once: entering the passphrase changes what these are read from.
  const [useBackups] = useState(() => !!config?.enabled && !stale);
  const [passphrase, setPassphrase] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [alsoBackups, setAlsoBackups] = useState(true);
  const [encryptedAlready, setEncryptedAlready] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (useBackups) return;
    isLatestBackupEncrypted()
      .then(setEncryptedAlready)
      .catch(() => {});
  }, [useBackups]);

  const close = () => useSyncStore.getState().close();

  const submit = async () => {
    if (busy || !passphrase) return;
    setError(null);
    if (!useBackups) {
      const problem = newPassphraseError(passphrase, confirmation);
      if (problem) return setError(problem);
    }
    setBusy(true);
    const encrypt = !useBackups && alsoBackups;
    const keepChoice = async () => {
      if (!(await keepBackupChoice(passphrase, encrypt))) {
        toast.error("Couldn't encrypt your cloud backups");
      }
    };
    try {
      if (useBackups && config) {
        const key = await deriveEncryptionKey(passphrase, config.salt, config.iterations);
        if (!(await verifyPassphraseAgainstConfig(key, config))) {
          setPassphrase('');
          setError('Incorrect passphrase');
          return;
        }
      }
      const result = await setUpSync(passphrase);
      if (result.status === 'exists') {
        useSyncStore.getState().open({ kind: 'passphrase', exists: true });
        return;
      }
      if (result.status === 'ok') {
        close();
        toast.success('Sync is on');
        // One passphrase: backups that are already encrypted move to this one.
        if (!encrypt) await moveBackupsTo(passphrase);
        else {
          await encryptBackups(passphrase, confirm).catch(() =>
            toast.error("Couldn't encrypt your cloud backups"),
          );
        }
        return;
      }
      if ((await syncStatus()).on) await keepChoice();
      else if (result.status === 'storage') return setError("Couldn't save on this device");
      close();
    } catch (err) {
      // The device may already be linked, and then the section says where things stand.
      if ((await syncStatus().catch(() => null))?.on) {
        await keepChoice();
        close();
      } else setError(syncErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SecretDialogShell
      open={open}
      onOpenChange={(next) => !next && !busy && close()}
      title="Turn on sync"
      description={
        useBackups
          ? 'Sync uses your backup passphrase. It is never sent to the server.'
          : "Choose a passphrase. You need it on every device, and it can't be recovered if you forget it."
      }
    >
      <div className="space-y-4">
        {!useBackups && encryptedAlready && (
          <p className="text-muted-foreground text-sm">
            Your cloud backups are encrypted. Use the same passphrase to have one for both.
          </p>
        )}
        <PassphraseField
          label={useBackups ? 'Backup passphrase' : 'Passphrase'}
          autoComplete={useBackups ? 'off' : 'new-password'}
          autoFocus
          value={passphrase}
          onChange={(v) => {
            setPassphrase(v);
            setError(null);
          }}
          onEnter={submit}
          disabled={busy}
          invalid={!!error}
        />
        {!useBackups && (
          <>
            <PassphraseField
              label="Confirm passphrase"
              autoComplete="new-password"
              value={confirmation}
              onChange={(v) => {
                setConfirmation(v);
                setError(null);
              }}
              onEnter={submit}
              disabled={busy}
              invalid={!!error}
            />
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <Checkbox
                checked={alsoBackups}
                onCheckedChange={(checked) => setAlsoBackups(checked === true)}
                disabled={busy}
              />
              Also encrypt cloud backups with it
            </label>
          </>
        )}
        <SecretDialogError message={error} />
        <Button size="lg" className="w-full" disabled={busy || !passphrase} onClick={submit}>
          {busy ? 'Turning on…' : 'Turn on sync'}
        </Button>
      </div>
    </SecretDialogShell>
  );
}

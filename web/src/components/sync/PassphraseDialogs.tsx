/** Entering, changing, resetting and newly setting a passphrase (spec/sync-ui.md section 5). */
import { useState } from 'react';
import { toast } from 'sonner';
import { SecretDialogShell, SecretDialogError } from '@/components/settings/SecretDialogShell';
import { Button } from '@/components/ui/button';
import { moveBackupsTo, setBackupPassphrase } from '@/services/backupPassphrase';
import {
  changeSyncPassphrase,
  checkSyncPassphrase,
  fetchSyncState,
  linkedKeyId,
  resetSyncData,
  syncStatus,
} from '@/services/sync';
import { useSyncStore, type SyncDialog } from '@/store/useSyncStore';
import { WrongPassphraseError } from '@/sync/engine';
import { newPassphraseError, syncErrorMessage } from '@/sync/errors';
import { ForgotPassphrase, PassphraseField } from './PassphraseFields';
import { ENTRY_BUTTON, usePassphraseEntry } from './usePassphraseEntry';

const close = () => useSyncStore.getState().close();

export function PassphraseDialog({
  open,
  dialog,
}: {
  open: boolean;
  dialog: Extract<SyncDialog, { kind: 'passphrase' }>;
}) {
  const { passphrase, type, stage, busy, error, setError, submit } = usePassphraseEntry();
  const [checking, setChecking] = useState(false);
  const working = busy || checking;

  /** Sync is off here: only check it and set the backup passphrase. Never `unlock()`. */
  const checkOnly = async () => {
    if (checking || !passphrase) return;
    setChecking(true);
    setError(null);
    try {
      if (!(await checkSyncPassphrase(passphrase))) {
        useSyncStore.getState().open({ kind: 'newBackupPassphrase' });
        return;
      }
      await setBackupPassphrase(passphrase);
      close();
      toast.success('Cloud backup unlocked for this session');
    } catch (err) {
      if (err instanceof WrongPassphraseError) type('');
      setError(syncErrorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  const enter = async () => {
    if (dialog.checkOnly) return checkOnly();
    const result = await submit();
    if (!result) return;
    if (result.status === 'join') {
      useSyncStore.getState().open({ kind: 'join', preview: result.preview });
      return;
    }
    close();
    if (result.status === 'ok') toast.success('Sync is on');
  };

  return (
    <SecretDialogShell
      open={open}
      onOpenChange={(next) => !next && !working && close()}
      title="Enter your passphrase"
      description={
        dialog.exists
          ? 'Sync is already set up for this account. Enter its passphrase.'
          : dialog.renew
            ? 'Enter the new passphrase.'
            : 'Enter the passphrase you chose when you turned on sync.'
      }
    >
      <div className="space-y-4">
        <PassphraseField
          label="Passphrase"
          autoFocus
          value={passphrase}
          onChange={type}
          onEnter={enter}
          disabled={working}
          invalid={!!error}
        />
        <ForgotPassphrase />
        <SecretDialogError message={error} />
        <Button size="lg" className="w-full" disabled={working || !passphrase} onClick={enter}>
          {checking ? 'Checking…' : ENTRY_BUTTON[stage]}
        </Button>
      </div>
    </SecretDialogShell>
  );
}

export function ChangePassphraseDialog({ open }: { open: boolean }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const field = (set: (v: string) => void) => (v: string) => {
    set(v);
    setError(null);
  };
  const ready = !!current && !!next && !!confirmation;

  const submit = async () => {
    if (busy || !ready) return;
    const problem = newPassphraseError(next, confirmation);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await changeSyncPassphrase(current, next);
      await moveBackupsTo(next);
      close();
      toast.success('Passphrase changed');
    } catch (err) {
      const { name, status } = err as { name?: string; status?: number };
      if (status === 409) {
        setError('The passphrase was just changed on another device. Try again with that one.');
      } else if (name === 'NoAnswerError') {
        setError(
          "Couldn't confirm the change. If the current passphrase stops working, use the new one.",
        );
      } else setError(syncErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SecretDialogShell
      open={open}
      onOpenChange={(o) => !o && !busy && close()}
      title="Change passphrase"
      description="Your other devices will ask for the new passphrase before they back up again. Devices already syncing keep syncing. To stop them, use Reset sync."
    >
      <div className="space-y-4">
        <PassphraseField
          label="Current passphrase"
          autoFocus
          value={current}
          onChange={field(setCurrent)}
          onEnter={submit}
          disabled={busy}
          invalid={!!error}
        />
        <PassphraseField
          label="New passphrase"
          autoComplete="new-password"
          value={next}
          onChange={field(setNext)}
          onEnter={submit}
          disabled={busy}
        />
        <PassphraseField
          label="Confirm new passphrase"
          autoComplete="new-password"
          value={confirmation}
          onChange={field(setConfirmation)}
          onEnter={submit}
          disabled={busy}
        />
        <SecretDialogError message={error} />
        <Button size="lg" className="w-full" disabled={busy || !ready} onClick={submit}>
          {busy ? 'Changing…' : 'Change passphrase'}
        </Button>
      </div>
    </SecretDialogShell>
  );
}

/** Two fields, for Reset sync and for a new backup passphrase. */
function NewPassphraseForm({
  busy,
  error,
  setError,
  button,
  destructive,
  onSubmit,
}: {
  busy: boolean;
  error: string | null;
  setError: (error: string | null) => void;
  button: string;
  destructive?: boolean;
  onSubmit: (passphrase: string) => void;
}) {
  const [passphrase, setPassphrase] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const ready = !!passphrase && !!confirmation;

  const submit = () => {
    if (busy || !ready) return;
    const problem = newPassphraseError(passphrase, confirmation);
    if (problem) return setError(problem);
    onSubmit(passphrase);
  };

  return (
    <div className="space-y-4">
      <PassphraseField
        label={destructive ? 'New passphrase' : 'Passphrase'}
        autoComplete="new-password"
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
      <SecretDialogError message={error} />
      <Button
        size="lg"
        className="w-full"
        variant={destructive ? 'destructive' : 'default'}
        disabled={busy || !ready}
        onClick={submit}
      >
        {button}
      </Button>
    </div>
  );
}

const RESET_UNFINISHED =
  "The old synced data was deleted, but sync couldn't be turned on again. Turn on sync to finish.";

export function ResetSyncDialog({ open }: { open: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = async (passphrase: string) => {
    setBusy(true);
    setError(null);
    const before = await linkedKeyId();
    try {
      const result = await resetSyncData(passphrase);
      const { open: show } = useSyncStore.getState();
      // Nothing was deleted in these.
      if (result.status === 'join') return show({ kind: 'join', preview: result.preview });
      if (['keyChanged', 'locked', 'update', 'off', 'aborted'].includes(result.status)) {
        return close();
      }
      if (result.status === 'exists') return show({ kind: 'passphrase', exists: true });
      if (!(await syncStatus()).on) return setError(RESET_UNFINISHED);
      if (result.status !== 'storage') await moveBackupsTo(passphrase);
      close();
      if (result.status === 'ok') toast.success('Sync was reset');
    } catch (err) {
      if (!(await syncStatus().catch(() => null))?.on) return setError(RESET_UNFINISHED);
      // Linked to the new copy already, if there is one under another key that this passphrase
      // opens. The old copy may open with it too, and then nothing was reset.
      const state = await fetchSyncState().catch(() => null);
      if (
        state &&
        state.keyId !== before &&
        (await checkSyncPassphrase(passphrase).catch(() => false))
      ) {
        await moveBackupsTo(passphrase);
        return close();
      }
      setError(syncErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SecretDialogShell
      open={open}
      onOpenChange={(o) => !o && !busy && close()}
      title="Reset sync"
      description="The synced data is deleted and made again from this device, with a new passphrase. Your other devices stop syncing until you enter it on them. Use this if you forgot your passphrase, or to shut out a device."
    >
      <NewPassphraseForm
        busy={busy}
        error={error}
        setError={setError}
        button={busy ? 'Resetting…' : 'Reset sync'}
        destructive
        onSubmit={reset}
      />
    </SecretDialogShell>
  );
}

export function NewBackupPassphraseDialog({ open }: { open: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (passphrase: string) => {
    setBusy(true);
    try {
      await setBackupPassphrase(passphrase);
      close();
      toast.success('Cloud backups are now encrypted');
    } catch (err) {
      setError(syncErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SecretDialogShell
      open={open}
      onOpenChange={(o) => !o && !busy && close()}
      title="Set a backup passphrase"
      description="Choose a passphrase you'll remember — it's separate from your account password and can't be recovered if lost."
    >
      <NewPassphraseForm
        busy={busy}
        error={error}
        setError={setError}
        button="Continue"
        onSubmit={save}
      />
    </SecretDialogShell>
  );
}

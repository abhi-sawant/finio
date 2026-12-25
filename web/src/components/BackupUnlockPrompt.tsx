import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useAppLockStore } from '@/store/useAppLockStore';
import { useBackupCryptoStore } from '@/store/useBackupCryptoStore';
import { SecretDialogShell, SecretDialogError } from '@/components/settings/SecretDialogShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { backupAfterUnlock, CloudConflictError, hasBackupData } from '@/services/backup';
import { isSessionExpiredError } from '@/services/api';
import { deriveEncryptionKey, verifyPassphraseAgainstConfig } from '@/utils/backupCrypto';
import { shouldPromptForBackupUnlock } from '@/utils/backupPrompt';
import { getErrorMessage } from '@/utils/errors';
import { todayKey } from '@/utils/formatters';
import { useSyncStore } from '@/store/useSyncStore';
import { openPassphraseEntry } from '@/services/passphraseEntry';

/**
 * Greets the user with the backup-passphrase prompt on the first app open of each day, then
 * uploads the cloud backup the moment they unlock — no second tap.
 *
 * Why this exists: the derived key is memory-only (never persisted, see `useBackupCryptoStore`),
 * so every launch starts locked and the silent daily upload in `Layout` skips. Without a prompt
 * nothing ever asks, and encrypted users silently stop backing up unless they happen to visit
 * Settings. Dismissing is fine — the Settings "Cloud backup locked" banner remains, and the
 * prompt will not return until tomorrow.
 *
 * Mounted from `App()` *outside* the route gates so it works on any entry route, which means it
 * must gate itself: never over the lock screen or the onboarding wizard.
 */
export function BackupUnlockPrompt() {
  const navigate = useNavigate();
  const isHydrated = useFinanceStore((s) => s.isHydrated);
  const onboarded = useFinanceStore((s) => !!s.settings.onboardedAt);
  const isAuthLoaded = useAuthStore((s) => s.isLoaded);
  const isLockReady = useAppLockStore((s) => s.isReady);
  const isLocked = useAppLockStore((s) => s.isLocked);

  // In the store rather than local state, like `UnhidePinDialogs`: the effect below decides
  // from external state and may only write to external state.
  // Never over a sync dialog, and not for a passphrase that has since been changed.
  const syncDialog = useSyncStore((s) => s.dialog !== null);
  const stale = useBackupCryptoStore((s) => s.passphraseStale);
  // Nor once a sync dialog has unlocked backups in the meantime.
  const unlocked = useBackupCryptoStore(
    (s) => !!s.sessionKey && s.sessionKeySalt === s.config?.salt,
  );
  const open =
    useBackupCryptoStore((s) => s.unlockPromptOpen) && !syncDialog && !stale && !unlocked;
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const decided = useRef(false);

  const ready = isHydrated && isAuthLoaded && isLockReady && !isLocked && onboarded;

  useEffect(() => {
    if (!ready || decided.current) return;
    decided.current = true;

    const { token, lastBackupAt, sessionExpired } = useAuthStore.getState();
    const { config, sessionKey, sessionKeySalt, lastUnlockPromptDate } =
      useBackupCryptoStore.getState();

    const show = shouldPromptForBackupUnlock({
      hasToken: !!token,
      sessionExpired,
      cryptoEnabled: !!config?.enabled,
      hasSessionKey: !!sessionKey && sessionKeySalt === config?.salt,
      hasData: hasBackupData(),
      lastBackupAt,
      lastPromptDate: lastUnlockPromptDate,
    });
    if (!show) return;

    // Stamped when shown, not when answered: a reload or a dismissal must not bring it back
    // until tomorrow.
    useBackupCryptoStore.getState().setLastUnlockPromptDate(todayKey());
    if (useBackupCryptoStore.getState().passphraseStale) void openPassphraseEntry();
    else useBackupCryptoStore.getState().setUnlockPromptOpen(true);
  }, [ready]);

  const close = () => {
    useBackupCryptoStore.getState().setUnlockPromptOpen(false);
    setPassphrase('');
    setError(null);
    setBusy(false);
  };

  const submit = async () => {
    if (busy || passphrase.length === 0) return;
    const { config } = useBackupCryptoStore.getState();
    if (!config?.enabled) {
      close();
      return;
    }

    setError(null);
    setBusy(true);
    let key: CryptoKey;
    try {
      key = await deriveEncryptionKey(passphrase, config.salt, config.iterations);
      if (!(await verifyPassphraseAgainstConfig(key, config))) {
        setError('Incorrect passphrase');
        setPassphrase('');
        setBusy(false);
        return;
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Could not check the passphrase'));
      setBusy(false);
      return;
    }

    useBackupCryptoStore.getState().setSessionKey(key, config.salt);
    close();

    // Unlocked — back up right away. The key stays cached whatever happens to the upload.
    const toastId = toast.loading('Backing up to the cloud…');
    backupAfterUnlock()
      .then(() => toast.success('Cloud backup complete', { id: toastId }))
      .catch((err) => {
        if (err instanceof CloudConflictError) {
          // `CloudConflictDialog` has taken over.
          toast.dismiss(toastId);
        } else if (isSessionExpiredError(err)) {
          // Same toast Layout shows, replacing the loading one.
          toast.error('Cloud backup stopped — your session expired', {
            id: toastId,
            description: 'Sign in again to resume automatic backups.',
            duration: Infinity,
            action: { label: 'Sign in', onClick: () => navigate('/login') },
          });
        } else {
          toast.error(getErrorMessage(err, 'Cloud backup failed'), { id: toastId });
        }
      });
  };

  return (
    <SecretDialogShell
      open={open}
      onOpenChange={(next) => !next && !busy && close()}
      title="Back up to the cloud"
      description="Enter your backup passphrase to unlock encrypted backups. Finio will back up your data as soon as you do."
    >
      <div className="space-y-4">
        <Input
          type="password"
          autoFocus
          value={passphrase}
          onChange={(e) => {
            if (error) setError(null);
            setPassphrase(e.target.value);
          }}
          placeholder="Passphrase"
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          disabled={busy}
          aria-invalid={!!error}
        />
        <SecretDialogError message={error} />
        <Button
          size="lg"
          className="w-full"
          disabled={busy || passphrase.length === 0}
          onClick={submit}
        >
          {busy ? 'Unlocking…' : 'Unlock & back up'}
        </Button>
        <Button variant="ghost" className="w-full" disabled={busy} onClick={close}>
          Not now
        </Button>
      </div>
    </SecretDialogShell>
  );
}

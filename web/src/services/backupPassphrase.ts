/** Setting the backup passphrase, shared by Backup & sync and the sync dialogs (one passphrase). */
import { useBackupCryptoStore } from '@/store/useBackupCryptoStore';
import {
  BACKUP_KEY_ITERATIONS,
  createVerifier,
  deriveEncryptionKey,
  generateBackupSalt,
  verifyPassphraseAgainstConfig,
} from '@/utils/backupCrypto';
import { isLatestBackupEncrypted } from './backup';

/** Encrypts backups with `passphrase` from now on. Keeps the salt when it is already the one. */
export async function setBackupPassphrase(passphrase: string): Promise<void> {
  const { config } = useBackupCryptoStore.getState();
  if (config?.enabled) {
    const key = await deriveEncryptionKey(passphrase, config.salt, config.iterations);
    if (await verifyPassphraseAgainstConfig(key, config)) {
      useBackupCryptoStore.getState().setConfig(config);
      useBackupCryptoStore.getState().setSessionKey(key, config.salt);
      return;
    }
  }
  const salt = generateBackupSalt();
  const key = await deriveEncryptionKey(passphrase, salt, BACKUP_KEY_ITERATIONS);
  const verifier = await createVerifier(key);
  useBackupCryptoStore.getState().setConfig({
    enabled: true,
    salt,
    iterations: BACKUP_KEY_ITERATIONS,
    verifierIv: verifier.iv,
    verifierCiphertext: verifier.ciphertext,
    createdAt: new Date().toISOString(),
  });
  useBackupCryptoStore.getState().setSessionKey(key, salt);
}

/**
 * After sync's passphrase was set or changed: backups that are encrypted here move to it. This
 * never turns that on. If it can't be saved, backups stop until the passphrase is entered again,
 * rather than carrying on under the old one; sync itself has already changed, so nothing throws.
 */
export async function moveBackupsTo(passphrase: string): Promise<void> {
  if (!useBackupCryptoStore.getState().config?.enabled) return;
  try {
    await setBackupPassphrase(passphrase);
  } catch {
    try {
      useBackupCryptoStore.getState().markPassphraseStale();
    } catch {
      /* the flag is set in memory even when it can't be stored */
    }
  }
}

/**
 * Sync is on but set-up did not finish, so there is no upload to make yet. The ticked "Also encrypt
 * cloud backups" still holds: the next backup must not go up readable. False when it couldn't be
 * saved.
 */
export async function keepBackupChoice(passphrase: string, encrypt: boolean): Promise<boolean> {
  if (!encrypt) {
    await moveBackupsTo(passphrase);
    return true;
  }
  try {
    await setBackupPassphrase(passphrase);
    return true;
  } catch {
    return false;
  }
}

/**
 * After a passphrase has opened the sync key: backups use it too, if they are encrypted here or the
 * account's latest one is.
 */
export async function followSyncPassphrase(passphrase: string): Promise<void> {
  const enabled = useBackupCryptoStore.getState().config?.enabled;
  if (enabled || (await isLatestBackupEncrypted().catch(() => false))) {
    await setBackupPassphrase(passphrase);
  }
}

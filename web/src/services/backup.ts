import { useFinanceStore } from '@/store/useFinanceStore';
import { isSignedInAs, useAuthStore } from '@/store/useAuthStore';
import { useBackupCryptoStore } from '@/store/useBackupCryptoStore';
import { api, ApiError } from './api';
import {
  getSavedDirectoryHandle,
  hasWritePermission,
  isFolderPickerSupported,
  writeBackupAndRotate,
} from './backupFolder';
import { todayKey } from '@/utils/formatters';
import { validateBackup, type ValidatedBackup } from '@/utils/importValidation';
import { downloadBlob } from './download';
import {
  createVerifier,
  decryptJson,
  deriveEncryptionKey,
  encryptJson,
  isEncryptedEnvelope,
  packEnvelope,
} from '@/utils/backupCrypto';
import type { FinanceStore, ImportMode, ImportPayload } from '@/types';
import { useCloudConflictStore, type CloudConflictKind } from '@/store/useCloudConflictStore';
import { refreshNotificationSchedule } from './notifications';
import { readSafetyCopy, writeSafetyCopy } from './safetyCopy';
import { withBackupMeta } from '@/utils/backupMeta';

/** Thrown when a cloud restore hits an encrypted backup and no usable key is cached — the
 *  caller (Settings UI) catches this specifically to prompt for the passphrase and retry,
 *  rather than reporting it as a generic failure. */
export class PassphraseRequiredError extends Error {
  constructor() {
    super('This backup is encrypted. Enter your passphrase to restore it.');
    this.name = 'PassphraseRequiredError';
  }
}

/** An upload stopped before sending anything because the user has to decide first. The dialog is
 *  already open by the time this is thrown, so callers have nothing to report. */
export class CloudConflictError extends Error {
  kind: CloudConflictKind;
  constructor(kind: CloudConflictKind) {
    super(
      kind === 'exists'
        ? 'This account already has a backup. Choose what to keep first.'
        : "This account's backups are encrypted. Enter the passphrase first.",
    );
    this.name = 'CloudConflictError';
    this.kind = kind;
  }
}

export type BackupPayload = Pick<
  FinanceStore,
  | 'accounts'
  | 'transactions'
  | 'categories'
  | 'labels'
  | 'budgets'
  | 'recurring'
  | 'templates'
  | 'goals'
  | 'goalContributions'
  | 'people'
  | 'debtEntries'
  | 'netWorthSnapshots'
  | 'loans'
  | 'loanPrepayments'
  | 'settings'
>;

/**
 * Single source of truth for "what's in a backup". uploadBackup, autoLocalBackupIfNeeded and
 * the manual JSON export in Settings all call this rather than each maintaining their own copy
 * of the entity list — the return type annotation makes a key missing from the object literal
 * a compile error, so a new FinanceStore collection can't silently drop out of every backup.
 */
export function collectBackupPayload(): BackupPayload {
  const {
    accounts,
    transactions,
    categories,
    labels,
    budgets,
    recurring,
    templates,
    goals,
    goalContributions,
    people,
    debtEntries,
    netWorthSnapshots,
    loans,
    loanPrepayments,
    settings,
  } = useFinanceStore.getState();
  return {
    accounts,
    transactions,
    categories,
    labels,
    budgets,
    recurring,
    templates,
    goals,
    goalContributions,
    people,
    debtEntries,
    netWorthSnapshots,
    loans,
    loanPrepayments,
    settings,
  };
}

let backupInProgress = false;
const MAX_LOCAL_BACKUPS = 10;

/**
 * Saves a local backup file. If a Finio backup folder is connected (Chromium-only File
 * System Access API) and permission is available, writes into it and rotates old backups
 * beyond MAX_LOCAL_BACKUPS. Otherwise falls back to a plain browser download.
 */
export async function saveLocalBackup(
  filename: string,
  contents: string,
  { allowPrompt }: { allowPrompt: boolean },
): Promise<void> {
  if (isFolderPickerSupported()) {
    const handle = await getSavedDirectoryHandle();
    if (handle && (await hasWritePermission(handle, { prompt: allowPrompt }))) {
      await writeBackupAndRotate(handle, filename, contents, MAX_LOCAL_BACKUPS);
      return;
    }
  }

  downloadBlob(filename, contents, 'application/json');
}

/** Exports the current state as a local backup file, with today's date in the filename —
 *  used both by the Data section's "Export Data" button and the app-lock PIN setup dialog's
 *  "export a backup first" safety net. */
export async function exportLocalBackup(): Promise<void> {
  const data = withBackupMeta(collectBackupPayload());
  const filename = `finio-backup-${todayKey()}.json`;
  await saveLocalBackup(filename, JSON.stringify(data, null, 2), { allowPrompt: true });
}

function isPassphraseStale(): boolean {
  const { config, passphraseStale } = useBackupCryptoStore.getState();
  return !!config?.enabled && passphraseStale;
}

/** True when the cached session key can encrypt/decrypt for the currently configured salt. */
function hasUsableSessionKey(salt: string): CryptoKey | null {
  const { sessionKey, sessionKeySalt } = useBackupCryptoStore.getState();
  return sessionKey && sessionKeySalt === salt ? sessionKey : null;
}

/** The account's newest backup as stored, or null when it has none. */
async function fetchLatestRaw(token: string): Promise<unknown> {
  try {
    return await api.getLatestBackup(token);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** An upload that outlived its sign-in must not send, or ask about, anything. */
function assertSameAccount(userId: number | undefined): void {
  if (!isSignedInAs(userId)) {
    throw new Error('The signed-in account changed. Nothing was uploaded.');
  }
}

/**
 * Two uploads must never happen silently: a device's first one over a backup it has never seen
 * (a new phone would replace the real data with an almost empty app), and a readable one to an
 * account whose backups another device encrypts. Any failure to check also stops the upload.
 */
async function assertUploadIsSafe(token: string, replaceCloud: boolean): Promise<void> {
  const { user, cloudLinked, lastBackupAt } = useAuthStore.getState();
  const { config, plaintextOverSalt } = useBackupCryptoStore.getState();
  // `lastBackupAt` alone means a device that was backing up before `cloudLinked` existed.
  const firstUpload = !replaceCloud && !cloudLinked && !lastBackupAt;
  const plaintext = !config?.enabled;
  if (!firstUpload && !plaintext) return;

  const latest = await fetchLatestRaw(token);
  if (latest === null) return;

  let kind: CloudConflictKind | null = null;
  if (firstUpload) kind = 'exists';
  else if (plaintext && isEncryptedEnvelope(latest) && latest.salt !== plaintextOverSalt) {
    kind = 'encrypted';
  }
  if (!kind) return;
  assertSameAccount(user?.id);
  useCloudConflictStore.setState({ kind, replaceCloud });
  throw new CloudConflictError(kind);
}

const STALE_PASSPHRASE =
  'Cloud backup is locked — your passphrase was changed on another device. Enter the new one.';

/** `replaceCloud`: the user has seen that the account holds a backup and chose this device's data. */
export async function uploadBackup({ replaceCloud = false } = {}): Promise<string> {
  const { token, user } = useAuthStore.getState();
  if (!token) throw new Error('Not signed in');
  if (isPassphraseStale()) throw new Error(STALE_PASSPHRASE);

  await assertUploadIsSafe(token, replaceCloud);

  const payload = collectBackupPayload();

  const { config } = useBackupCryptoStore.getState();
  if (config?.enabled) {
    const key = hasUsableSessionKey(config.salt);
    if (!key) throw new Error('Cloud backup is locked — enter your passphrase to continue.');
    const { iv, ciphertext } = await encryptJson(key, payload);
    const envelope = packEnvelope({
      salt: config.salt,
      iterations: config.iterations,
      iv,
      ciphertext,
    });
    assertSameAccount(user?.id);
    await api.uploadBackup(token, envelope);
  } else {
    assertSameAccount(user?.id);
    await api.uploadBackup(token, payload);
  }

  const now = new Date().toISOString();
  useAuthStore.getState().setLastBackupAt(user?.id, now);
  return now;
}

/**
 * Decodes a fetched backup response, decrypting it first if it's an encrypted envelope.
 * Legacy plaintext backups (no `enc` field) pass straight through unchanged.
 *
 * On a successful decrypt with a passphrase that doesn't match the locally cached session key —
 * a fresh session, a rotated passphrase, or a brand-new device with no local config at all — the
 * derived key is adopted as the session key, and local config is seeded/updated from the
 * envelope's own salt/iterations if it doesn't already match. That's what makes cross-device
 * restore self-healing: a new device has nothing local to go on but the passphrase and the
 * envelope it just fetched.
 */
async function decodeBackupResponse(
  raw: unknown,
  owner: number | undefined,
  passphrase?: string,
  adopt = false,
): Promise<unknown> {
  if (!isEncryptedEnvelope(raw)) return raw;

  const cached = hasUsableSessionKey(raw.salt);
  let key: CryptoKey;
  if (cached) {
    key = cached;
  } else {
    if (!passphrase) throw new PassphraseRequiredError();
    key = await deriveEncryptionKey(passphrase, raw.salt, raw.iterations);
  }

  let plaintext: unknown;
  try {
    plaintext = await decryptJson(key, raw.iv, raw.ciphertext);
  } catch {
    throw new Error('Incorrect passphrase');
  }

  const current = useBackupCryptoStore.getState().config;
  // With sync on there is one passphrase, and an old backup may still be under an earlier one:
  // restoring it must not switch this device's backups back to that.
  const takeOn = adopt || (useFinanceStore.getState().syncLink === null && !isPassphraseStale());
  if (!cached && (takeOn || current?.salt === raw.salt)) {
    const verifier = current?.salt === raw.salt ? null : await createVerifier(key);
    // Another account may have signed in while this was decrypting: not its passphrase.
    if (!isSignedInAs(owner)) throw new Error('The signed-in account changed. Try again.');
    useBackupCryptoStore.getState().setSessionKey(key, raw.salt);
    if (verifier) {
      useBackupCryptoStore.getState().setConfig({
        enabled: true,
        salt: raw.salt,
        iterations: raw.iterations,
        verifierIv: verifier.iv,
        verifierCiphertext: verifier.ciphertext,
        createdAt: new Date().toISOString(),
      });
    }
  }

  return plaintext;
}

/** The account the last fetched cloud backup belongs to. */
let fetchedFor: number | undefined;

/**
 * Downloads, decrypts and validates a cloud backup without applying it: the caller shows the
 * same preview as for a file, then calls `applyImport`. `date` null means the latest.
 */
export async function fetchCloudBackup(
  date: string | null,
  passphrase?: string,
): Promise<ValidatedBackup> {
  const { token, user } = useAuthStore.getState();
  if (!token) throw new Error('Not signed in');
  fetchedFor = user?.id;
  const res = await (date === null ? api.getLatestBackup(token) : api.getBackup(token, date));
  return validateBackup(await decodeBackupResponse(res, user?.id, passphrase));
}

/** Takes on the account's encryption (passphrase, salt, key) without touching local data. */
export async function adoptCloudEncryption(passphrase: string): Promise<void> {
  const { token, user } = useAuthStore.getState();
  if (!token) throw new Error('Not signed in');
  await decodeBackupResponse(await fetchLatestRaw(token), user?.id, passphrase, true);
}

/** True when the account's newest backup is an encrypted one. */
export async function isLatestBackupEncrypted(): Promise<boolean> {
  const { token } = useAuthStore.getState();
  if (!token) return false;
  return isEncryptedEnvelope(await fetchLatestRaw(token));
}

/** The dates of the stored backups anyone with the server could read. */
export async function readableBackupDates(): Promise<string[]> {
  const { token } = useAuthStore.getState();
  if (!token) return [];
  const { backups } = await api.listBackups(token);
  const dates: string[] = [];
  for (const { backup_date } of backups) {
    const raw = await api.getBackup(token, backup_date);
    if (!isEncryptedEnvelope(raw)) dates.push(backup_date);
  }
  return dates;
}

/** Records that readable uploads are fine although the account's latest backup is encrypted. */
export async function declineCloudEncryption(): Promise<void> {
  const { token } = useAuthStore.getState();
  if (!token) throw new Error('Not signed in');
  const latest = await fetchLatestRaw(token);
  if (isEncryptedEnvelope(latest)) {
    useBackupCryptoStore.getState().allowPlaintextOver(latest.salt);
  }
}

/**
 * Applies a previewed backup, keeping a copy of the current data first so it can be undone. If
 * that copy cannot be stored, the data is downloaded as a normal backup file instead.
 */
export async function applyImport(
  data: ImportPayload,
  mode: ImportMode,
  { fromCloud = false } = {},
): Promise<void> {
  if (hasBackupData()) {
    const payload = collectBackupPayload();
    try {
      await writeSafetyCopy({ savedAt: new Date().toISOString(), payload });
    } catch {
      downloadBlob(
        `finio-before-import-${todayKey()}.json`,
        JSON.stringify(withBackupMeta(payload), null, 2),
        'application/json',
      );
    }
  }
  useFinanceStore.getState().importData(data, { mode });
  if (fromCloud) useAuthStore.getState().markCloudLinked(fetchedFor);
  // The pending schedule points at the budgets and rules that were just replaced.
  void refreshNotificationSchedule();
}

/** Puts back the data from before the last import. Itself undoable: the two copies swap. */
export async function undoLastImport(): Promise<void> {
  const copy = await readSafetyCopy();
  if (!copy) throw new Error('There is nothing to undo');
  await applyImport(copy.payload, 'replace');
}

export async function listCloudBackups() {
  const { token } = useAuthStore.getState();
  if (!token) throw new Error('Not signed in');
  const { backups } = await api.listBackups(token);
  return backups;
}

export async function deleteCloudBackup(date: string): Promise<void> {
  const { token } = useAuthStore.getState();
  if (!token) throw new Error('Not signed in');
  await api.deleteBackup(token, date);
}

export async function autoLocalBackupIfNeeded(): Promise<void> {
  const {
    accounts,
    transactions,
    budgets,
    recurring,
    goals,
    people,
    settings,
    lastLocalBackupAt,
    setLastLocalBackupAt,
  } = useFinanceStore.getState();

  if (!settings.autoLocalBackup) return;

  if (
    accounts.length === 0 &&
    transactions.length === 0 &&
    budgets.length === 0 &&
    recurring.length === 0 &&
    goals.length === 0 &&
    people.length === 0
  )
    return;

  const today = todayKey();
  if (lastLocalBackupAt === today) return;

  try {
    const data = withBackupMeta(collectBackupPayload());
    // No user gesture here (runs from a mount effect), so never prompt for folder permission.
    await saveLocalBackup(`finio-backup-${today}.json`, JSON.stringify(data, null, 2), {
      allowPrompt: false,
    });
    setLastLocalBackupAt(today);
  } catch {
    /* silent failure — backup is best-effort */
  }
}

/** False for a brand-new, empty app — there is nothing worth uploading yet. */
export function hasBackupData(): boolean {
  const { accounts, transactions, budgets, recurring, goals, people } = useFinanceStore.getState();
  return (
    accounts.length > 0 ||
    transactions.length > 0 ||
    budgets.length > 0 ||
    recurring.length > 0 ||
    goals.length > 0 ||
    people.length > 0
  );
}

/**
 * The upload that follows the daily unlock prompt: the user just typed their passphrase, so run
 * the backup now rather than leaving it for the next launch. Shares `backupInProgress` with
 * `autoBackupIfNeeded` so the two can never upload concurrently.
 */
export async function backupAfterUnlock(): Promise<void> {
  if (backupInProgress) return;
  backupInProgress = true;
  try {
    await uploadBackup();
  } finally {
    backupInProgress = false;
  }
}

export async function autoBackupIfNeeded(): Promise<void> {
  if (backupInProgress) return;

  const { token, lastBackupAt, cloudLinked, sessionExpired } = useAuthStore.getState();
  if (!token) return;
  // The server already rejected this login — don't keep hitting it, but do let the caller
  // surface it: a backup that quietly never runs is the worst failure mode.
  if (sessionExpired) throw new ApiError('Session expired', 401);

  // Encryption is on but no session key is cached (e.g. a fresh app launch) — there's no user
  // present to prompt for the passphrase, so skip silently and let the Settings "locked" banner
  // pick this back up. Same best-effort spirit as autoLocalBackupIfNeeded's catch-all below.
  const { config: cryptoConfig } = useBackupCryptoStore.getState();
  if (cryptoConfig?.enabled && !hasUsableSessionKey(cryptoConfig.salt)) return;
  if (isPassphraseStale()) return;

  if (!hasBackupData()) {
    // Nothing to upload, but a new device that just signed in should be offered its backup.
    if (!lastBackupAt && !cloudLinked) await assertUploadIsSafe(token, false);
    return;
  }

  if (!lastBackupAt) {
    backupInProgress = true;
    try {
      await uploadBackup();
    } finally {
      backupInProgress = false;
    }
    return;
  }

  const hoursSinceLast = (Date.now() - new Date(lastBackupAt).getTime()) / (1000 * 60 * 60);
  if (hoursSinceLast >= 24) {
    backupInProgress = true;
    try {
      await uploadBackup();
    } finally {
      backupInProgress = false;
    }
  }
}

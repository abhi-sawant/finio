/**
 * The one sync engine and controller of this tab, wired to the real server, storage and ledger.
 * Screens call these; `useSync` feeds the controller its triggers.
 */
import { createSyncEngine, WrongPassphraseError, type SyncResult } from '@/sync/engine';
import { createSyncController, type Outcome } from '@/sync/controller';
import { storeLedger } from '@/sync/storeLedger';
import { deriveUserKey, unwrapSyncKey } from '@/sync/crypto';
import { useAuthStore } from '@/store/useAuthStore';
import { useFinanceStore } from '@/store/useFinanceStore';
import { FINANCE_STORAGE_KEY, useStorageStatus } from '@/store/financeStorage';
import { useAppLockStore } from '@/store/useAppLockStore';
import { useBackupCryptoStore } from '@/store/useBackupCryptoStore';
import { useCloudConflictStore } from '@/store/useCloudConflictStore';
import { useSyncStore } from '@/store/useSyncStore';
import { BASE_URL } from './api';
import { collectBackupPayload } from './backup';
import { writeSafetyCopy } from './safetyCopy';
import { syncDb } from './syncDb';
import { createSyncTransport, type Availability } from './syncTransport';
import { runDueWork } from './dueWork';

/** The safety copy could not be written, so nothing was replaced. */
export class SafetyCopyError extends Error {
  constructor() {
    super("Couldn't keep a copy of your data, so nothing was replaced.");
    this.name = 'SafetyCopyError';
  }
}

/** The account as another window may have left it. */
function storedAuth(): { token: string; userId: number } | null {
  try {
    const { token, user } = JSON.parse(localStorage.getItem('finio-auth') ?? 'null').state;
    return token && user ? { token, userId: user.id } : null;
  } catch {
    return null;
  }
}

function rereadAuth() {
  const stored = storedAuth();
  const { token } = useAuthStore.getState();
  if ((stored?.token ?? null) !== token) void useAuthStore.persist.rehydrate();
}

const storedGen = (linkId: string): number | null => {
  try {
    const { syncLink } = JSON.parse(localStorage.getItem(FINANCE_STORAGE_KEY) ?? 'null').state;
    return syncLink?.linkId === linkId ? syncLink.gen : null;
  } catch {
    return null;
  }
};

/**
 * Another tab's ledger write can show up a moment after its lock is released, and a ledger that
 * looks older than the sync file would make this device join again. So wait a little for it.
 */
async function otherTabsWrites(): Promise<void> {
  const file = await syncDb.load().catch(() => null);
  for (let tries = 0; file && tries < 10; tries += 1) {
    const gen = storedGen(file.linkId);
    if (gen === null || gen >= file.gen) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const transport = createSyncTransport({
  baseUrl: BASE_URL,
  token: () => storedAuth()?.token ?? null,
  unauthorized: (token) => {
    rereadAuth();
    if (useAuthStore.getState().token === token) useAuthStore.getState().markSessionExpired();
  },
});

const ledger = storeLedger(async () => {
  try {
    await writeSafetyCopy({ savedAt: new Date().toISOString(), payload: collectBackupPayload() });
  } catch {
    throw new SafetyCopyError();
  }
});

const engine = createSyncEngine({
  transport,
  storage: syncDb,
  ledger: {
    ...ledger,
    // A change that could not be saved is written again, so freeing space is enough.
    save: () => {
      if (useStorageStatus.getState().unsaved) useFinanceStore.setState({});
      return ledger.save();
    },
  },
  userId: () => storedAuth()?.userId ?? null,
  now: () => new Date(),
  appVersion: __APP_VERSION__,
  ...(navigator.locks
    ? {
        lock: <T>(run: () => Promise<T>) =>
          navigator.locks.request('finio-sync', async () => {
            rereadAuth();
            await otherTabsWrites();
            return run();
          }) as Promise<T>,
      }
    : {}),
  passphraseChanged: () => useBackupCryptoStore.getState().markPassphraseStale(),
});

/** Asks the server whether it has sync; no answer keeps what was known. */
export async function checkSyncAvailability(): Promise<Availability> {
  useSyncStore.getState().setAvailable(await transport.capabilities());
  return useSyncStore.getState().available;
}

async function review(outcome: Outcome): Promise<Outcome> {
  if (outcome.status === 'keyChanged') useBackupCryptoStore.getState().markPassphraseStale();
  if (outcome.status === 'ok') useSyncStore.getState().setAvailable('yes');
  // A request still carrying the token from before a password change: the next one will do.
  if (outcome.status === 'expired' && !useAuthStore.getState().sessionExpired) {
    return { status: 'aborted' };
  }
  // A server rolled back to an older version answers 404 too.
  if (outcome.status === 'removed' && (await checkSyncAvailability()) === 'no') {
    return { status: 'unsupported' };
  }
  return outcome;
}

export const syncController = createSyncController({
  sync: engine.sync,
  turnOff: () => engine.turnOff(),
  status: () => engine.status(),
  linked: async () =>
    storedAuth() !== null && !!((await syncDb.load()) ?? (await syncDb.loadKeys())),
  ready: () => {
    const { isHydrated, settings } = useFinanceStore.getState();
    const { token, sessionExpired } = useAuthStore.getState();
    return isHydrated && !!settings.onboardedAt && !!token && !sessionExpired;
  },
  visible: () => document.visibilityState === 'visible',
  abort: () => transport.abort(),
  publish: (state) => useSyncStore.setState(state),
  review,
  attention: (status) => useSyncStore.setState({ attention: status }),
  afterChange: () => {
    // Only the focused window, and never behind the lock: it posts and says so.
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
    const onboarded = !!useFinanceStore.getState().settings.onboardedAt;
    if (onboarded && !useAppLockStore.getState().isLocked) runDueWork();
  },
});

/** Sync is on for this device, or waiting for its owner. */
export const isSyncOn = () =>
  useSyncStore.getState().linked || useFinanceStore.getState().syncLink !== null;

export const syncStatus = () => engine.status();

export const fetchSyncState = () => transport.getState();

/** Re-reads the sign-in another tab changed, so a session renewed there resumes sync here. */
export const rereadSignIn = () => rereadAuth();

/** The key of the server copy this device syncs with. */
export const linkedKeyId = async () => (await syncDb.load().catch(() => null))?.keyId;

/** False when there is no synced data; throws `WrongPassphraseError`. Changes nothing. */
export async function checkSyncPassphrase(passphrase: string): Promise<boolean> {
  const state = await transport.getState();
  const userId = storedAuth()?.userId;
  if (!state || userId === undefined) return false;
  const userKey = await deriveUserKey(passphrase, state.salt, state.iterations);
  try {
    await unwrapSyncKey(userKey, state.wrappedKey, userId, state.keyId);
  } catch {
    throw new WrongPassphraseError();
  }
  return true;
}

/** After a join the account's cloud backup is no stranger to this device. */
function markJoined(userId: number | undefined) {
  useAuthStore.getState().markCloudLinked(userId);
  if (useCloudConflictStore.getState().kind === 'exists') useCloudConflictStore.getState().close();
}

export const setUpSync = (passphrase: string) =>
  syncController.perform(() => engine.setUp(passphrase));

export async function unlockSync(passphrase: string): Promise<SyncResult> {
  const userId = storedAuth()?.userId;
  const result = await syncController.perform(() => engine.unlock(passphrase));
  if (result.status === 'ok') markJoined(userId);
  return result;
}

/** The choice has taken effect: this device is linked and the synced data is in its ledger. */
export async function hasJoined(): Promise<boolean> {
  const status = await engine.status().catch(() => null);
  return !!status?.on && !status.joining;
}

export async function joinSync(mode: 'use' | 'combine'): Promise<SyncResult> {
  const userId = storedAuth()?.userId;
  try {
    return await syncController.perform(async () => {
      const first = await engine.join(mode);
      // A join that died half-way asks once more before it can be answered.
      return first.status === 'join' ? engine.join(mode) : first;
    });
  } finally {
    // Also when the push after it failed.
    if (await hasJoined()) markJoined(userId);
  }
}

export const confirmSyncDeletions = (answer: 'delete' | 'restore', keys: string[]) =>
  syncController.perform(() => engine.confirmDeletions(answer, keys));

export const changeSyncPassphrase = (current: string, next: string) =>
  syncController.perform(() => engine.changePassphrase(current, next));

export const resetSyncData = (passphrase: string) =>
  syncController.perform(() => engine.resetSync(passphrase));

export const turnOffSync = () => syncController.turnOff();

export const syncNow = () => syncController.syncNow();

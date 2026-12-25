import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBackupCryptoStore } from '@/store/useBackupCryptoStore';
import { useSyncStore } from '@/store/useSyncStore';
import { keepBackupChoice, moveBackupsTo } from './backupPassphrase';
import { openPassphraseEntry } from './passphraseEntry';

const sync = vi.hoisted(() => {
  // The stores look for it as they are imported.
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  } as unknown as Storage;
  return { fetchSyncState: vi.fn(), isSyncOn: vi.fn() };
});
vi.mock('./sync', () => sync);
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

beforeEach(() => {
  useSyncStore.setState({ dialog: null });
  useBackupCryptoStore.setState({ config: null, passphraseStale: false });
});

describe('after the passphrase was changed elsewhere', () => {
  it.each([
    [true, {}, { kind: 'passphrase', renew: true }],
    [false, {}, { kind: 'passphrase', renew: true, checkOnly: true }],
    [true, null, { kind: 'newBackupPassphrase' }],
    [false, null, { kind: 'newBackupPassphrase' }],
  ])('sync on %s, synced data %o', async (on, state, dialog) => {
    sync.isSyncOn.mockReturnValue(on);
    sync.fetchSyncState.mockResolvedValue(state);
    await openPassphraseEntry();
    expect(useSyncStore.getState().dialog).toEqual(dialog);
  });

  it('with no answer, still asks while sync is on', async () => {
    sync.isSyncOn.mockReturnValue(true);
    sync.fetchSyncState.mockRejectedValue(new Error('offline'));
    await openPassphraseEntry();
    expect(useSyncStore.getState().dialog).toEqual({ kind: 'passphrase', renew: true });
  });
});

describe('moving backups to the sync passphrase', () => {
  it('never turns encryption on', async () => {
    await moveBackupsTo('a new passphrase');
    expect(useBackupCryptoStore.getState().config).toBeNull();
  });

  it('stops backups when the new one cannot be used, and throws nothing', async () => {
    useBackupCryptoStore.setState({
      config: {
        enabled: true,
        salt: 'not base64url !!',
        iterations: 1,
        verifierIv: 'x',
        verifierCiphertext: 'x',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    });
    await expect(moveBackupsTo('a new passphrase')).resolves.toBeUndefined();
    expect(useBackupCryptoStore.getState().passphraseStale).toBe(true);
  });
});

describe('set-up that did not finish', () => {
  it('still encrypts backups when the box was ticked', async () => {
    expect(await keepBackupChoice('a new passphrase', true)).toBe(true);
    expect(useBackupCryptoStore.getState().config?.enabled).toBe(true);
  });

  it('leaves them alone when it was not', async () => {
    await keepBackupChoice('a new passphrase', false);
    expect(useBackupCryptoStore.getState().config).toBeNull();
  });
});

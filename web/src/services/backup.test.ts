import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '@/types';
import type { SafetyCopy } from './safetyCopy';

const backing = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => backing.get(key) ?? null,
  setItem: (key: string, value: string) => void backing.set(key, value),
  removeItem: (key: string) => void backing.delete(key),
} as Storage;

const { ApiError, api } = await import('./api');
const safety = vi.hoisted(() => ({ copy: null as SafetyCopy | null }));
vi.mock('./safetyCopy', () => ({
  writeSafetyCopy: async (copy: SafetyCopy) => void (safety.copy = copy),
  readSafetyCopy: async () => safety.copy,
}));

const { useFinanceStore } = await import('@/store/useFinanceStore');
const { useAuthStore } = await import('@/store/useAuthStore');
const { useBackupCryptoStore } = await import('@/store/useBackupCryptoStore');
const { useCloudConflictStore } = await import('@/store/useCloudConflictStore');
const { createVerifier, deriveEncryptionKey, encryptJson, generateBackupSalt, packEnvelope } =
  await import('@/utils/backupCrypto');
const backup = await import('./backup');

const account = (id: string): Account => ({
  id,
  name: id,
  type: 'cash',
  color: '#000',
  icon: 'wallet',
  balance: 0,
  openingBalance: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
});

/** What the server holds; null answers 404 like the real one. */
let stored: unknown = null;
const upload = vi.fn(async (_token: string, data: unknown) => {
  stored = data;
  return {};
});
vi.spyOn(api, 'uploadBackup').mockImplementation(upload as never);
vi.spyOn(api, 'getLatestBackup').mockImplementation((async () => {
  if (stored === null) throw new ApiError('No backups', 404);
  return stored;
}) as never);

const ITERATIONS = 1000;
async function encrypted(passphrase: string, data: unknown) {
  const salt = generateBackupSalt();
  const key = await deriveEncryptionKey(passphrase, salt, ITERATIONS);
  return packEnvelope({ salt, iterations: ITERATIONS, ...(await encryptJson(key, data)) });
}

const accountIds = () => useFinanceStore.getState().accounts.map((a) => a.id);
const conflict = () => useCloudConflictStore.getState().kind;

beforeEach(() => {
  stored = null;
  safety.copy = null;
  upload.mockClear();
  useCloudConflictStore.getState().close();
  useAuthStore.getState().clearAuth();
  useAuthStore.getState().setAuth('jwt', { id: 1, name: 'T', email: 't@example.test' });
  useBackupCryptoStore.setState({
    config: null,
    sessionKey: null,
    sessionKeySalt: null,
    plaintextOverSalt: null,
  });
  useFinanceStore.getState().resetToDefaults();
  useFinanceStore.setState({ accounts: [account('here')] });
});

describe('first upload from a new device', () => {
  it('uploads when the account has no backup', async () => {
    await backup.autoBackupIfNeeded();
    expect(upload).toHaveBeenCalledOnce();
    expect(useAuthStore.getState().cloudLinked).toBe(true);
  });

  it('asks instead of replacing an existing backup', async () => {
    stored = { accounts: [account('cloud')] };
    await expect(backup.autoBackupIfNeeded()).rejects.toBeInstanceOf(backup.CloudConflictError);
    expect(upload).not.toHaveBeenCalled();
    expect(conflict()).toBe('exists');
  });

  it('offers the backup to an empty device without uploading', async () => {
    useFinanceStore.setState({ accounts: [] });
    await backup.autoBackupIfNeeded();
    expect(conflict()).toBeNull();
    stored = { accounts: [account('cloud')] };
    await expect(backup.autoBackupIfNeeded()).rejects.toBeInstanceOf(backup.CloudConflictError);
    expect(upload).not.toHaveBeenCalled();
  });

  it('does not upload when it cannot check', async () => {
    vi.mocked(api.getLatestBackup).mockRejectedValueOnce(new ApiError('down', 500));
    await expect(backup.uploadBackup()).rejects.toThrow('down');
    expect(upload).not.toHaveBeenCalled();
  });

  it('uploads once the user chose this device, or after a restore', async () => {
    stored = { accounts: [account('cloud')] };
    await backup.uploadBackup({ replaceCloud: true });
    expect(upload).toHaveBeenCalledOnce();

    useAuthStore.setState({ cloudLinked: false, lastBackupAt: null });
    const fetched = await backup.fetchCloudBackup(null);
    await backup.applyImport(fetched.data, 'replace', { fromCloud: true });
    await backup.uploadBackup();
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('forgets the link when someone else signs in', () => {
    useAuthStore.getState().setLastBackupAt(1, '2026-01-01T00:00:00.000Z');
    useAuthStore.getState().setAuth('jwt2', { id: 1, name: 'T', email: 't@example.test' });
    expect(useAuthStore.getState().cloudLinked).toBe(true);
    useAuthStore.getState().setAuth('jwt3', { id: 2, name: 'U', email: 'u@example.test' });
    expect(useAuthStore.getState()).toMatchObject({ cloudLinked: false, lastBackupAt: null });
  });
});

describe('uploading to an account with encrypted backups', () => {
  beforeEach(async () => {
    useAuthStore.getState().markCloudLinked(1);
    stored = await encrypted('correct horse', { accounts: [account('cloud')] });
  });

  it('asks instead of uploading readable data, and encrypts once given the passphrase', async () => {
    await expect(backup.uploadBackup()).rejects.toMatchObject({ kind: 'encrypted' });
    expect(upload).not.toHaveBeenCalled();

    await expect(backup.adoptCloudEncryption('wrong')).rejects.toThrow('Incorrect passphrase');
    await backup.adoptCloudEncryption('correct horse');
    expect(accountIds()).toEqual(['here']);
    await backup.uploadBackup();
    expect(stored).toMatchObject({ enc: expect.anything(), ciphertext: expect.any(String) });
  });

  it('allows it after the user declines encryption, until another passphrase appears', async () => {
    await backup.declineCloudEncryption();
    await backup.uploadBackup();
    expect(upload).toHaveBeenCalledOnce();
    stored = await encrypted('new one', {});
    await expect(backup.uploadBackup()).rejects.toMatchObject({ kind: 'encrypted' });
  });

  it('allows it after encryption was turned off on this device', async () => {
    const { salt } = stored as { salt: string };
    const key = await deriveEncryptionKey('correct horse', salt, ITERATIONS);
    const verifier = await createVerifier(key);
    useBackupCryptoStore.getState().setConfig({
      enabled: true,
      salt,
      iterations: ITERATIONS,
      verifierIv: verifier.iv,
      verifierCiphertext: verifier.ciphertext,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    useBackupCryptoStore.getState().clearConfig();
    await backup.uploadBackup();
    expect(upload).toHaveBeenCalledOnce();
  });
});

describe('a reply that outlives its sign-in', () => {
  const other = { id: 2, name: 'U', email: 'u@example.test' };
  const signOut = () => useAuthStore.getState().clearAuth();
  const switchAccount = () => useAuthStore.getState().setAuth('theirs', other);
  const untouched = { cloudLinked: false, lastBackupAt: null };

  it.each([
    ['signing out', signOut],
    ['another sign-in', switchAccount],
  ])('an upload finishing after %s links nothing', async (_name, change) => {
    upload.mockImplementationOnce(async () => {
      change();
      return {};
    });
    await backup.uploadBackup();
    expect(useAuthStore.getState()).toMatchObject(untouched);
    // So the next account to sign in is still asked about its own backup.
    useAuthStore.getState().setAuth('theirs', other);
    stored = { accounts: [account('cloud')] };
    await expect(backup.uploadBackup()).rejects.toMatchObject({ kind: 'exists' });
  });

  it('a restore still decrypting takes on no key once another account is signed in', async () => {
    stored = await encrypted('correct horse', { accounts: [account('cloud')] });
    const answer = stored;
    vi.mocked(api.getLatestBackup).mockImplementationOnce((async () => {
      switchAccount();
      return answer;
    }) as never);
    await expect(backup.fetchCloudBackup(null, 'correct horse')).rejects.toThrow('account changed');
    expect(useBackupCryptoStore.getState()).toMatchObject({ config: null, sessionKey: null });
  });

  it('nothing is sent or asked when the account changes during the check', async () => {
    for (const latest of [null, { accounts: [account('cloud')] }]) {
      useAuthStore.getState().setAuth('jwt', { id: 1, name: 'T', email: 't@example.test' });
      vi.mocked(api.getLatestBackup).mockImplementationOnce((async () => {
        switchAccount();
        if (latest === null) throw new ApiError('No backups', 404);
        return latest;
      }) as never);
      await expect(backup.uploadBackup()).rejects.toThrow('account changed');
    }
    expect(upload).not.toHaveBeenCalled();
    expect(conflict()).toBeNull();
  });

  it('a restore links only the account the backup came from', async () => {
    stored = { accounts: [account('cloud')] };
    const fetched = await backup.fetchCloudBackup(null);
    switchAccount();
    await backup.applyImport(fetched.data, 'replace', { fromCloud: true });
    expect(useAuthStore.getState()).toMatchObject(untouched);
  });
});

describe('restoring', () => {
  it('reports skipped rows and changes nothing until applied', async () => {
    stored = { accounts: [account('cloud'), { id: 'broken' }] };
    const { report } = await backup.fetchCloudBackup(null);
    expect(report.counts.accounts).toMatchObject({ accepted: 1, rejected: 1 });
    expect(accountIds()).toEqual(['here']);
  });

  it('can be undone, and the undo can be undone', async () => {
    await backup.applyImport({ accounts: [account('cloud')] }, 'replace');
    expect(accountIds()).toEqual(['cloud']);
    await backup.undoLastImport();
    expect(accountIds()).toEqual(['here']);
    await backup.undoLastImport();
    expect(accountIds()).toEqual(['cloud']);
  });
});

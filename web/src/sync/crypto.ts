/**
 * Sync keys and row encryption (spec/sync.md section 6). WebCrypto only; the IVs are parameters so
 * the golden fixtures can pin them.
 */
import { fromBase64Url, toBase64Url } from '@/utils/pinCrypto';
import { deriveEncryptionKey } from '@/utils/backupCrypto';

export interface SyncKeys {
  encKey: CryptoKey;
  macKey: CryptoKey;
}

/** The plaintext of one row. */
export interface SyncPlainRow {
  s: number;
  c: string;
  id: string;
  d: unknown;
  with?: string;
}

/** One row as the server holds it. */
export interface SealedRow {
  rowKey: string;
  iv: string;
  ciphertext: string;
  deleted: boolean;
}

const utf8 = (text: string) => new TextEncoder().encode(text);
const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** The key that wraps the sync key: the same PBKDF2 as backups. */
export const deriveUserKey = deriveEncryptionKey;

export function generateSyncKey(): { syncKey: Uint8Array<ArrayBuffer>; keyId: string } {
  return { syncKey: randomBytes(32), keyId: toBase64Url(randomBytes(16)) };
}

async function seal(key: CryptoKey, iv: Uint8Array<ArrayBuffer>, data: BufferSource, aad: string) {
  const params = { name: 'AES-GCM', iv, additionalData: utf8(aad) };
  return new Uint8Array(await crypto.subtle.encrypt(params, key, data));
}

async function open(key: CryptoKey, iv: string, ciphertext: string, aad: string) {
  const params = { name: 'AES-GCM', iv: fromBase64Url(iv), additionalData: utf8(aad) };
  return new Uint8Array(await crypto.subtle.decrypt(params, key, fromBase64Url(ciphertext)));
}

const wrapAad = (userId: string | number, keyId: string) => `finio-sync-key:v1:${userId}:${keyId}`;

export async function wrapSyncKey(
  userKey: CryptoKey,
  syncKey: Uint8Array<ArrayBuffer>,
  userId: string | number,
  keyId: string,
  iv = randomBytes(12),
): Promise<string> {
  const sealed = await seal(userKey, iv, syncKey, wrapAad(userId, keyId));
  return `${toBase64Url(iv)}.${toBase64Url(sealed)}`;
}

/** Throws for a wrong passphrase, another user or another `keyId`. */
export async function unwrapSyncKey(
  userKey: CryptoKey,
  wrappedKey: string,
  userId: string | number,
  keyId: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const [iv, ciphertext] = wrappedKey.split('.');
  return open(userKey, iv, ciphertext, wrapAad(userId, keyId));
}

/** HKDF-SHA256 with a zero salt. */
export async function deriveKeyBytes(
  syncKey: Uint8Array<ArrayBuffer>,
  info: 'finio-sync-enc-v1' | 'finio-sync-mac-v1',
): Promise<Uint8Array<ArrayBuffer>> {
  const ikm = await crypto.subtle.importKey('raw', syncKey, 'HKDF', false, ['deriveBits']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: utf8(info) };
  return new Uint8Array(await crypto.subtle.deriveBits(params, ikm, 256));
}

/** Non-extractable, so they can be kept in IndexedDB. */
export async function deriveSyncKeys(syncKey: Uint8Array<ArrayBuffer>): Promise<SyncKeys> {
  const encKey = await crypto.subtle.importKey(
    'raw',
    await deriveKeyBytes(syncKey, 'finio-sync-enc-v1'),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  );
  const macKey = await crypto.subtle.importKey(
    'raw',
    await deriveKeyBytes(syncKey, 'finio-sync-mac-v1'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return { encKey, macKey };
}

export async function syncRowKey(macKey: CryptoKey, c: string, id: string): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', macKey, utf8(`${c}:${id}`));
  return toBase64Url(new Uint8Array(mac));
}

const rowAad = (userId: string | number, rowKey: string, deleted: boolean) =>
  `finio-sync-row:v1:${userId}:${rowKey}:${deleted ? 1 : 0}`;

export async function sealRow(
  keys: SyncKeys,
  userId: string | number,
  row: SyncPlainRow,
  deleted: boolean,
  iv = randomBytes(12),
): Promise<SealedRow> {
  const rowKey = await syncRowKey(keys.macKey, row.c, row.id);
  const { s, c, id, d } = row;
  const plain = JSON.stringify({ s, c, id, d, ...(row.with ? { with: row.with } : {}) });
  const sealed = await seal(keys.encKey, iv, utf8(plain), rowAad(userId, rowKey, deleted));
  return { rowKey, iv: toBase64Url(iv), ciphertext: toBase64Url(sealed), deleted };
}

/** Throws when the row was tampered with, moved to another key, or isn't this user's. */
export async function openRow(
  keys: SyncKeys,
  userId: string | number,
  row: SealedRow,
): Promise<SyncPlainRow> {
  const aad = rowAad(userId, row.rowKey, row.deleted);
  const plain = await open(keys.encKey, row.iv, row.ciphertext, aad);
  const parsed = JSON.parse(new TextDecoder().decode(plain)) as SyncPlainRow;
  if ((await syncRowKey(keys.macKey, parsed.c, parsed.id)) !== row.rowKey) {
    throw new Error('Sync row is filed under the wrong key');
  }
  return parsed;
}

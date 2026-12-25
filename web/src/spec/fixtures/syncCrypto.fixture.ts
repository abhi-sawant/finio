import {
  deriveKeyBytes,
  deriveSyncKeys,
  deriveUserKey,
  openRow,
  sealRow,
  syncRowKey,
  unwrapSyncKey,
  wrapSyncKey,
  type SyncPlainRow,
} from '@/sync/crypto';
import { toBase64Url } from '@/utils/pinCrypto';
import { gc, type GoldenCase } from '../golden';

/** Sync keys and rows with fixed salts and IVs, for the Kotlin port to reproduce and open. */

const SALT = 'q83vASNFZ4mrze8BI0VniQ';
const KEY_ID = 'AAECAwQFBgcICQoLDA0ODw';
const iv = () => new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
const syncKey = () => new Uint8Array(Array.from({ length: 32 }, (_, i) => i * 7));

async function attempt<T>(fn: () => Promise<T>): Promise<T | { threw: true }> {
  try {
    return await fn();
  } catch {
    return { threw: true };
  }
}

export default async function cases(): Promise<GoldenCase[]> {
  const out: GoldenCase[] = [];
  const bytes = [...syncKey()];

  for (const info of ['finio-sync-enc-v1', 'finio-sync-mac-v1'] as const) {
    out.push(
      gc('deriveKeyBytes', [bytes, info], toBase64Url(await deriveKeyBytes(syncKey(), info))),
    );
  }

  for (const [passphrase, iterations] of [
    ['correct horse', 1000],
    ['पासवर्ड 🔐', 1000],
    ['correct horse', 600_000],
  ] as const) {
    const userKey = await deriveUserKey(passphrase, SALT, iterations);
    const wrapped = await wrapSyncKey(userKey, syncKey(), 7, KEY_ID, iv());
    const args = [passphrase, SALT, iterations, bytes, 7, KEY_ID, [...iv()]];
    out.push(gc('wrapSyncKey', args, wrapped));
    for (const userId of [7, 8]) {
      out.push(
        gc(
          'unwrapSyncKey',
          [passphrase, SALT, iterations, wrapped, userId, KEY_ID],
          await attempt(async () => [...(await unwrapSyncKey(userKey, wrapped, userId, KEY_ID))]),
        ),
      );
    }
  }

  const keys = await deriveSyncKeys(syncKey());
  for (const [c, id] of [
    ['settings', 'shared'],
    ['budgets', 'category:'],
    ['transactions', 'f5000000-0000-4000-8000-000000000001'],
  ]) {
    out.push(gc('syncRowKey', [bytes, c, id], await syncRowKey(keys.macKey, c, id)));
  }

  const rows: [SyncPlainRow, boolean][] = [
    [{ s: 1, c: 'labels', id: 'l1', d: { id: 'l1', name: 'ñ 🎉', color: '#000' } }, false],
    [{ s: 1, c: 'transactions', id: 't1', d: null }, true],
    [{ s: 1, c: 'transactions', id: 't1', d: { id: 't1', amount: 0.1 }, with: 'a1' }, true],
  ];
  for (const [row, deleted] of rows) {
    const sealed = await sealRow(keys, 7, row, deleted, iv());
    out.push(gc('sealRow', [bytes, 7, row, deleted, [...iv()]], sealed));
    out.push(gc('openRow', [bytes, 7, sealed], await openRow(keys, 7, sealed)));
    // Another user, a flipped deleted flag and another row's key must all fail.
    for (const [userId, bad] of [
      [8, sealed],
      [7, { ...sealed, deleted: !deleted }],
      [7, { ...sealed, rowKey: await syncRowKey(keys.macKey, 'labels', 'zz') }],
    ] as const) {
      out.push(
        gc('openRow', [bytes, userId, bad], await attempt(() => openRow(keys, userId, bad))),
      );
    }
  }
  return out;
}

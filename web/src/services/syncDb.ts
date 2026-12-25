/**
 * The sync file and keys (spec/sync.md section 3), in IndexedDB `finio-sync`. Each call is one
 * transaction: a write that fails leaves what was there. The keys are non-extractable
 * `CryptoKey`s, which IndexedDB stores as they are.
 */
import type { StoredKeys, SyncFile, SyncStorage } from '@/sync/engine';

const DB_NAME = 'finio-sync';
const STORE_NAME = 'state';

function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE_NAME);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      let request: IDBRequest<T>;
      let tx: IDBTransaction;
      try {
        // On disk before the next step: the order of ledger and base writes matters.
        tx = db.transaction(STORE_NAME, mode, { durability: 'strict' });
        request = action(tx.objectStore(STORE_NAME));
      } catch (error) {
        db.close();
        reject(error);
        return;
      }
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error ?? request.error);
      };
    };
  });
}

const read = async <T>(key: string) =>
  (await run<T | undefined>('readonly', (store) => store.get(key))) ?? null;
const write = (key: string, value: unknown) =>
  run('readwrite', (store) => store.put(value, key)).then(() => undefined);

export const syncDb: SyncStorage = {
  load: () => read<SyncFile>('file'),
  save: (file) => write('file', file),
  loadKeys: () => read<StoredKeys>('keys'),
  saveKeys: (keys) => write('keys', keys),
  remove: () => run('readwrite', (store) => store.clear()).then(() => undefined),
};

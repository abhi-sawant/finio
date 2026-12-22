import type { ImportPayload } from '@/types';

/**
 * The data as it was just before the last import or restore, so either can be undone. One copy,
 * on this device only, in IndexedDB rather than localStorage: a second full copy there could use
 * up the space the live data needs.
 */
export interface SafetyCopy {
  savedAt: string;
  payload: ImportPayload;
}

const DB_NAME = 'finio-safety-copy';
const STORE_NAME = 'copies';
const KEY = 'before-import';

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
      const tx = db.transaction(STORE_NAME, mode);
      const request = action(tx.objectStore(STORE_NAME));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result);
      };
      tx.onabort = tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

export const writeSafetyCopy = (copy: SafetyCopy) =>
  run('readwrite', (store) => store.put(copy, KEY)).then(() => undefined);

export const readSafetyCopy = async (): Promise<SafetyCopy | null> =>
  (await run<SafetyCopy | undefined>('readonly', (store) => store.get(KEY))) ?? null;

export const clearSafetyCopy = () =>
  run('readwrite', (store) => store.delete(KEY)).then(() => undefined);

import { create } from 'zustand';
import type { StateStorage } from 'zustand/middleware';
import { recomputeAccountBalances } from '@/store/balance';
import type { Account, Transaction } from '@/types';

/** The localStorage key of the finance store. */
export const FINANCE_STORAGE_KEY = 'finio-storage';

interface StorageStatus {
  /** The latest state is only in memory: the last write failed (usually "storage full"). */
  unsaved: boolean;
  /** Counts failed writes, so a dismissed warning can return when another change is lost. */
  failures: number;
}

/** Whether the finance data is safely on disk. Drives `StorageFullDialog`. */
export const useStorageStatus = create<StorageStatus>()(() => ({ unsaved: false, failures: 0 }));

/**
 * The stored value this window's memory is based on: what it last read or wrote. If localStorage
 * holds anything else at write time, another window has saved since, and writing our state as-is
 * would erase its changes.
 */
let lastSynced: string | null = null;

/** Set by the store; reloads memory from localStorage after a merge or another window's save. */
let rehydrate: () => void = () => {};

type Row = { id: string };
type StateBlob = { state: Record<string, unknown>; version?: number };

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

const isRowArray = (value: unknown): value is Row[] =>
  Array.isArray(value) &&
  value.every((row) => typeof row === 'object' && row !== null && typeof row.id === 'string');

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whichever side changed since `base` wins; if both did, ours does (it is the newer action). */
function mergeValue(base: unknown, theirs: unknown, ours: unknown): unknown {
  return same(ours, base) ? theirs : ours;
}

/** Rows added, edited or deleted by either window all survive, matched by id. */
function mergeRows(base: Row[], theirs: Row[], ours: Row[]): Row[] {
  const baseById = new Map(base.map((row) => [row.id, row]));
  const theirsById = new Map(theirs.map((row) => [row.id, row]));
  const oursIds = new Set(ours.map((row) => row.id));

  const merged: Row[] = [];
  for (const row of ours) {
    const before = baseById.get(row.id);
    const other = theirsById.get(row.id);
    if (other) merged.push(mergeValue(before, other, row) as Row);
    // Missing over there: new here, or deleted there. An edit made here outlives that delete.
    else if (!before || !same(before, row)) merged.push(row);
  }
  for (const row of theirs) {
    if (oursIds.has(row.id)) continue;
    const before = baseById.get(row.id);
    if (!before || !same(before, row)) merged.push(row);
  }
  return merged;
}

/**
 * Three-way merge of two windows' persisted states against the last one they shared. Account
 * balances are a cache of the transactions, so they are rebuilt rather than picked from a side.
 */
export function mergeConcurrentState(baseRaw: string | null, theirsRaw: string, oursRaw: string) {
  try {
    const base = (baseRaw ? (JSON.parse(baseRaw) as StateBlob).state : {}) ?? {};
    const theirs = (JSON.parse(theirsRaw) as StateBlob).state;
    const blob = JSON.parse(oursRaw) as StateBlob;
    if (!isPlainObject(theirs)) return oursRaw;

    const state: Record<string, unknown> = { ...blob.state };
    for (const key of Object.keys(state)) {
      const [b, t, o] = [base[key], theirs[key], state[key]];
      if (t === undefined) continue;
      if (isRowArray(t) && isRowArray(o)) state[key] = mergeRows(isRowArray(b) ? b : [], t, o);
      else if (isPlainObject(t) && isPlainObject(o)) {
        const before = isPlainObject(b) ? b : {};
        const merged = { ...t, ...o };
        for (const field of Object.keys(merged)) {
          merged[field] = mergeValue(before[field], t[field], o[field]);
        }
        state[key] = merged;
      } else state[key] = mergeValue(b, t, o);
    }
    if (Array.isArray(state.accounts) && Array.isArray(state.transactions)) {
      state.accounts = recomputeAccountBalances(
        state.accounts as Account[],
        state.transactions as Transaction[],
      );
    }
    return JSON.stringify({ ...blob, state });
  } catch {
    // The other side is unreadable, so there is nothing in it to preserve.
    return oursRaw;
  }
}

/**
 * localStorage for the finance store, minus its two ways of losing data: overwriting another
 * window's save, and throwing out of `set()` when the quota is full (which used to leave Save
 * looking dead). A failed write is reported through `useStorageStatus`; memory keeps the change
 * and the next write tries again.
 */
export const financeStorage: StateStorage = {
  getItem: (name) => {
    lastSynced = localStorage.getItem(name);
    return lastSynced;
  },
  setItem: (name, value) => {
    const current = localStorage.getItem(name);
    const conflict = current !== null && current !== lastSynced;
    const next = conflict ? mergeConcurrentState(lastSynced, current, value) : value;

    if (next !== current) {
      try {
        localStorage.setItem(name, next);
      } catch {
        useStorageStatus.setState((s) => ({ unsaved: true, failures: s.failures + 1 }));
        return;
      }
    }
    // `value`, not `next`: after a merge, memory lacks the other window's half until it reloads. A
    // second write before then must see the difference and merge again.
    lastSynced = value;
    if (useStorageStatus.getState().unsaved) useStorageStatus.setState({ unsaved: false });
    // After the current `set()` finishes, not inside it.
    if (next !== value) queueMicrotask(() => rehydrate());
  },
  removeItem: (name) => {
    lastSynced = null;
    localStorage.removeItem(name);
  },
};

/** Picks up what another window saved. Skipped while this one holds unsaved changes — those are
 *  merged in by the next successful write instead of being thrown away. */
export function syncFromOtherWindows(): void {
  if (useStorageStatus.getState().unsaved) return;
  const current = localStorage.getItem(FINANCE_STORAGE_KEY);
  if (current !== null && current !== lastSynced) rehydrate();
}

export function setFinanceRehydrator(fn: () => void): void {
  rehydrate = fn;
}

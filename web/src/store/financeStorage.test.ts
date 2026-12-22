import { beforeEach, describe, expect, it, vi } from 'vitest';

const backing = new Map<string, string>();
let full = false;
globalThis.localStorage = {
  getItem: (key: string) => backing.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (full) throw new DOMException('full', 'QuotaExceededError');
    backing.set(key, value);
  },
  removeItem: (key: string) => void backing.delete(key),
} as Storage;

const {
  FINANCE_STORAGE_KEY: KEY,
  financeStorage,
  mergeConcurrentState,
  setFinanceRehydrator,
  syncFromOtherWindows,
  useStorageStatus,
} = await import('./financeStorage');

const raw = (state: object) => JSON.stringify({ state, version: 19 });
const rows = (...ids: string[]) => ids.map((id) => ({ id }));
const goalIds = (value: string | undefined) =>
  JSON.parse(value!).state.goals.map((g: { id: string }) => g.id);

describe('mergeConcurrentState', () => {
  const merge = (base: object, theirs: object, ours: object) =>
    JSON.parse(mergeConcurrentState(raw(base), raw(theirs), raw(ours))).state;

  it('keeps rows added in either window and drops rows deleted in either', () => {
    const { goals } = merge(
      { goals: rows('a', 'b', 'c') },
      { goals: rows('b', 'c', 'theirs') },
      { goals: rows('a', 'c', 'ours') },
    );
    expect(goals.map((g: { id: string }) => g.id)).toEqual(['c', 'ours', 'theirs']);
  });

  it('takes the edited side, and ours when both edited', () => {
    const { goals } = merge(
      {
        goals: [
          { id: 'x', n: 1 },
          { id: 'y', n: 1 },
        ],
      },
      {
        goals: [
          { id: 'x', n: 2 },
          { id: 'y', n: 2 },
        ],
      },
      {
        goals: [
          { id: 'x', n: 1 },
          { id: 'y', n: 3 },
        ],
      },
    );
    expect(goals).toEqual([
      { id: 'x', n: 2 },
      { id: 'y', n: 3 },
    ]);
  });

  it('does not let a delete in one window discard an edit in the other', () => {
    const base = { goals: [{ id: 'x', n: 1 }] };
    const edited = { goals: [{ id: 'x', n: 2 }] };
    expect(merge(base, { goals: [] }, edited)).toEqual(edited);
    expect(merge(base, edited, { goals: [] })).toEqual(edited);
  });

  it('merges settings field by field', () => {
    const { settings } = merge(
      { settings: { theme: 'light', userName: 'A' } },
      { settings: { theme: 'dark', userName: 'A' } },
      { settings: { theme: 'light', userName: 'B' } },
    );
    expect(settings).toEqual({ theme: 'dark', userName: 'B' });
  });

  it('rebuilds balances from both windows’ transactions', () => {
    const at = (balance: number) => [{ id: 'acc', type: 'cash', openingBalance: 100, balance }];
    const spend = (id: string, amount: number) => ({
      id,
      type: 'expense',
      amount,
      accountId: 'acc',
    });
    const { accounts } = merge(
      { accounts: at(100), transactions: [] },
      { accounts: at(90), transactions: [spend('t', 10)] },
      { accounts: at(80), transactions: [spend('o', 20)] },
    );
    expect(accounts[0].balance).toBe(70);
  });
});

describe('financeStorage', () => {
  const rehydrate = vi.fn(() => void financeStorage.getItem(KEY));

  beforeEach(() => {
    full = false;
    backing.clear();
    backing.set(KEY, raw({ goals: rows('a') }));
    useStorageStatus.setState({ unsaved: false, failures: 0 });
    setFinanceRehydrator(rehydrate);
    financeStorage.getItem(KEY);
    rehydrate.mockClear();
  });

  it('merges instead of overwriting what another window saved, then reloads', async () => {
    backing.set(KEY, raw({ goals: rows('a', 'theirs') }));
    financeStorage.setItem(KEY, raw({ goals: rows('a', 'ours') }));
    expect(goalIds(backing.get(KEY))).toEqual(['a', 'ours', 'theirs']);
    await Promise.resolve();
    expect(rehydrate).toHaveBeenCalledOnce();
  });

  it('keeps the other window’s rows across several writes before the reload', () => {
    backing.set(KEY, raw({ goals: rows('a', 'theirs') }));
    financeStorage.setItem(KEY, raw({ goals: rows('a', 'one') }));
    financeStorage.setItem(KEY, raw({ goals: rows('a', 'one', 'two') }));
    expect(goalIds(backing.get(KEY))).toEqual(['a', 'one', 'two', 'theirs']);
  });

  it('reports a full disk instead of throwing, and recovers on the next write', () => {
    full = true;
    expect(() => financeStorage.setItem(KEY, raw({ goals: rows('a', 'b') }))).not.toThrow();
    expect(useStorageStatus.getState()).toEqual({ unsaved: true, failures: 1 });

    // Another window's save must not replace the change that only exists in memory.
    full = false;
    backing.set(KEY, raw({ goals: rows('a', 'theirs') }));
    syncFromOtherWindows();
    expect(rehydrate).not.toHaveBeenCalled();

    financeStorage.setItem(KEY, raw({ goals: rows('a', 'b') }));
    expect(useStorageStatus.getState().unsaved).toBe(false);
    expect(goalIds(backing.get(KEY))).toEqual(['a', 'b', 'theirs']);
  });

  it('reloads for another window’s save but not for its own', () => {
    financeStorage.setItem(KEY, raw({ goals: rows('a', 'b') }));
    syncFromOtherWindows();
    expect(rehydrate).not.toHaveBeenCalled();
    backing.set(KEY, raw({ goals: rows('z') }));
    syncFromOtherWindows();
    expect(rehydrate).toHaveBeenCalledOnce();
  });
});

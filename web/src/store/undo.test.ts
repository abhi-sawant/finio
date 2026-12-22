import { beforeEach, describe, expect, it } from 'vitest';

// The store's persist middleware needs localStorage before the module is loaded.
const backing = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => backing.get(key) ?? null,
  setItem: (key: string, value: string) => void backing.set(key, value),
  removeItem: (key: string) => void backing.delete(key),
  clear: () => backing.clear(),
  key: (index: number) => Array.from(backing.keys())[index] ?? null,
  get length() {
    return backing.size;
  },
} as Storage;

const { useFinanceStore } = await import('./useFinanceStore');
const { withUndo } = await import('./withUndo');

const store = () => useFinanceStore.getState();
const lists = () => {
  const { accounts, transactions, recurring, templates, loans, loanPrepayments, goals, budgets } =
    store();
  return structuredClone({
    accounts,
    transactions,
    recurring,
    templates,
    loans,
    loanPrepayments,
    goals,
    budgets,
  });
};
const balance = (name: string) => store().accounts.find((a) => a.name === name)?.balance;

function account(name: string, balance: number): string {
  store().addAccount({ name, type: 'savings', color: '#000000', icon: 'landmark', balance });
  return store().accounts.find((a) => a.name === name)!.id;
}
const spend = (accountId: string, amount: number, categoryId = 'cat-1') =>
  store().addTransaction({
    type: 'expense',
    amount,
    accountId,
    categoryId,
    date: '2026-06-01T10:00:00.000Z',
    note: '',
    labels: [],
  });

let a: string;
let b: string;
beforeEach(() => {
  backing.clear();
  store().resetToDefaults();
  a = account('A', 1000);
  b = account('B', 500);
});

describe('withUndo', () => {
  it('brings back everything an account took with it', () => {
    spend(a, 100);
    store().addTransaction({
      type: 'transfer',
      amount: 200,
      accountId: a,
      toAccountId: b,
      categoryId: 'cat-13',
      date: '2026-06-02T10:00:00.000Z',
      note: '',
      labels: [],
    });
    store().addTemplate({
      name: 'Tea',
      type: 'expense',
      amount: 10,
      accountId: a,
      categoryId: 'cat-1',
      note: '',
      labels: [],
    });
    store().addRecurring({
      type: 'expense',
      amount: 99,
      accountId: a,
      categoryId: 'cat-1',
      note: 'Rent',
      labels: [],
      frequency: 'monthly',
      startDate: '2030-01-01T00:00:00.000Z',
    });
    const before = lists();

    const undo = withUndo(() => store().deleteAccount(a));
    expect(store().templates).toEqual([]);
    expect(store().recurring).toEqual([]);
    expect(balance('B')).toBe(500);

    undo!();
    expect(lists()).toEqual(before);
  });

  it('keeps what was recorded since, with balances that add up', () => {
    store().addTransaction({
      type: 'transfer',
      amount: 200,
      accountId: a,
      toAccountId: b,
      categoryId: 'cat-13',
      date: '2026-06-02T10:00:00.000Z',
      note: '',
      labels: [],
    });
    const undo = withUndo(() => store().deleteAccount(a));
    spend(b, 50);
    undo!();
    expect(store().transactions).toHaveLength(2);
    expect(balance('A')).toBe(800);
    expect(balance('B')).toBe(650);

    undo!();
    expect(store().transactions).toHaveLength(2);
    expect(balance('A')).toBe(800);
  });

  it('reverts a bulk change, but not a row edited since', () => {
    const one = spend(a, 10);
    const two = spend(a, 20);
    const other = store().categories.find((c) => c.type === 'expense' && c.id !== 'cat-1')!.id;
    const undo = withUndo(() => store().bulkRecategorize([one, two], other));
    store().updateTransaction(two, { note: 'edited' });
    undo!();
    const category = (id: string) => store().transactions.find((t) => t.id === id)?.categoryId;
    expect(category(one)).toBe('cat-1');
    expect(category(two)).toBe(other);
  });

  it('does not restore a budget over its replacement', () => {
    const budget = (amount: number) =>
      store().addBudget({ categoryId: '', amount, period: 'monthly', rollover: false });
    budget(100);
    const undo = withUndo(() => store().deleteBudget(store().budgets[0].id));
    budget(200);
    undo!();
    expect(store().budgets.map((x) => x.amount)).toEqual([200]);
  });

  it('is null when nothing changed', () => {
    expect(withUndo(() => store().deleteBudget('nope'))).toBeNull();
  });
});

describe('merchant', () => {
  it('travels from a rule to the transactions it posts', () => {
    store().addRecurring({
      type: 'expense',
      amount: 99,
      accountId: a,
      categoryId: 'cat-1',
      note: '',
      merchant: 'Blue Tokai',
      labels: [],
      frequency: 'monthly',
      startDate: new Date().toISOString(),
    });
    expect(store().processRecurring()[0].merchant).toBe('Blue Tokai');
  });
});

describe('templates', () => {
  it('follow a deleted category and label', () => {
    store().addLabel({ name: 'Trip', color: '#000000' });
    const label = store().labels.find((l) => l.name === 'Trip')!.id;
    store().addCategory({ name: 'Tea', icon: 'x', color: '#000000', type: 'expense' });
    const category = store().categories.find((c) => c.name === 'Tea')!.id;
    const id = store().addTemplate({
      name: 'Tea',
      type: 'expense',
      amount: 10,
      accountId: a,
      categoryId: category,
      note: '',
      labels: [label],
    });
    store().updateTemplate(id, { amount: 12 });
    store().deleteCategory(category);
    store().deleteLabel(label);
    const template = store().templates[0];
    expect(template.amount).toBe(12);
    expect(template.labels).toEqual([]);
    expect(store().categories.some((c) => c.id === template.categoryId)).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { generateSampleData, loadSampleData, type SampleDataActions } from './sampleData';
import { defaultCategories, defaultLabels } from './defaultData';

const NOW = new Date('2026-06-15T12:00:00.000Z');

describe('generateSampleData', () => {
  it('only references categories and labels that actually exist', () => {
    const data = generateSampleData(NOW);
    const categoryIds = new Set(defaultCategories.map((c) => c.id));
    const labelIds = new Set(defaultLabels.map((l) => l.id));

    for (const t of data.transactions) {
      const used = t.splits ? t.splits.map((s) => s.categoryId) : [t.categoryId];
      for (const id of used) expect(categoryIds.has(id)).toBe(true);
      for (const labelId of t.labels) expect(labelIds.has(labelId)).toBe(true);
    }
    for (const b of data.budgets) {
      if (b.categoryId !== '') expect(categoryIds.has(b.categoryId)).toBe(true);
    }
    for (const r of data.recurring) expect(categoryIds.has(r.categoryId)).toBe(true);
  });

  it('only references account, goal and person keys it actually defines', () => {
    const data = generateSampleData(NOW);
    const accountKeys = new Set(data.accounts.map((a) => a.key));
    const goalKeys = new Set(data.goals.map((g) => g.key));
    const personKeys = new Set(data.people.map((p) => p.key));

    for (const t of data.transactions) {
      expect(accountKeys.has(t.accountKey)).toBe(true);
      if (t.toAccountKey) expect(accountKeys.has(t.toAccountKey)).toBe(true);
    }
    for (const r of data.recurring) {
      expect(accountKeys.has(r.accountKey)).toBe(true);
      if (r.toAccountKey) expect(accountKeys.has(r.toAccountKey)).toBe(true);
      if (r.goalKey) expect(goalKeys.has(r.goalKey)).toBe(true);
    }
    for (const c of data.contributions) expect(goalKeys.has(c.goalKey)).toBe(true);
    for (const d of data.debtEntries) expect(personKeys.has(d.personKey)).toBe(true);
  });

  it('produces only positive amounts and parseable dates', () => {
    const data = generateSampleData(NOW);
    for (const t of data.transactions) {
      expect(t.amount).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(t.date))).toBe(false);
    }
  });

  it('never leaves the credit card holding money', () => {
    for (let day = 0; day < 31; day += 1) {
      const now = new Date(2026, 6, 1 + day, 9);
      const data = generateSampleData(now);
      let balance = data.accounts.find((a) => a.key === 'card')!.balance;
      const rows = [...data.transactions].sort((a, b) => a.date.localeCompare(b.date));
      for (const t of rows) {
        if (t.accountKey === 'card') balance -= t.amount;
        if (t.toAccountKey === 'card') balance += t.amount;
        expect(balance).toBeLessThanOrEqual(0);
      }
      const month = new Date(2026, 6, 1).toISOString();
      const current = data.transactions.filter(
        (t) => t.date >= month && t.date <= now.toISOString(),
      );
      expect(current.some((t) => t.type === 'income')).toBe(true);
      expect(current.some((t) => t.type === 'expense')).toBe(true);
    }
  });

  it('is deterministic for a given `now`', () => {
    expect(generateSampleData(NOW)).toEqual(generateSampleData(NOW));
  });
});

describe('loadSampleData', () => {
  function fakeActions() {
    let nextId = 0;
    const calls: Record<string, unknown[]> = {
      addAccount: [],
      addGoal: [],
      addPerson: [],
      addBudget: [],
      addRecurring: [],
      addContribution: [],
      addDebtEntry: [],
      bulkAddTransactions: [],
    };
    const actions: SampleDataActions = {
      addAccount: vi.fn((a) => {
        calls.addAccount.push(a);
        return `acc-${nextId++}`;
      }),
      addGoal: vi.fn((g) => {
        calls.addGoal.push(g);
        return `goal-${nextId++}`;
      }),
      addPerson: vi.fn((p) => {
        calls.addPerson.push(p);
        return `person-${nextId++}`;
      }),
      addBudget: vi.fn((b) => {
        calls.addBudget.push(b);
      }),
      addRecurring: vi.fn((r) => {
        calls.addRecurring.push(r);
        return `recurring-${nextId++}`;
      }),
      addContribution: vi.fn((c) => {
        calls.addContribution.push(c);
        return `contribution-${nextId++}`;
      }),
      addDebtEntry: vi.fn((d) => {
        calls.addDebtEntry.push(d);
        return `debt-${nextId++}`;
      }),
      bulkAddTransactions: vi.fn((t) => {
        calls.bulkAddTransactions.push(t);
        return t.length;
      }),
      addDeposit: vi.fn(() => `deposit-${nextId++}`),
      addLoan: vi.fn(() => `loan-${nextId++}`),
      addTemplate: vi.fn(() => `template-${nextId++}`),
    };
    return { actions, calls };
  }

  it('creates every account once and resolves transactions to real account ids', () => {
    const { actions, calls } = fakeActions();
    loadSampleData(actions, NOW);

    const data = generateSampleData(NOW);
    expect(calls.addAccount).toHaveLength(data.accounts.length);

    const txns = calls.bulkAddTransactions[0] as Array<{ accountId: string; toAccountId?: string }>;
    expect(txns).toHaveLength(data.transactions.length);
    for (const t of txns) {
      expect(t.accountId).toMatch(/^acc-\d+$/);
      if (t.toAccountId) expect(t.toAccountId).toMatch(/^acc-\d+$/);
    }
  });

  it('links the goal-funding recurring rule to the real goal id, not the spec key', () => {
    const { actions, calls } = fakeActions();
    loadSampleData(actions, NOW);

    const rules = calls.addRecurring as Array<{ goalId?: string; toAccountId?: string }>;
    const goalFundingRule = rules.find((r) => r.goalId !== undefined);

    expect(goalFundingRule).toBeDefined();
    expect(goalFundingRule?.goalId).toMatch(/^goal-\d+$/);
    expect(goalFundingRule?.toAccountId).toMatch(/^acc-\d+$/);
  });

  it('resolves the debt entry to the real person id', () => {
    const { actions, calls } = fakeActions();
    loadSampleData(actions, NOW);

    expect(calls.addDebtEntry).toHaveLength(2);
    for (const entry of calls.addDebtEntry as { personId: string }[]) {
      expect(entry.personId).toMatch(/^person-\d+$/);
    }
  });

  it('resolves the manual contribution to the real goal id', () => {
    const { actions, calls } = fakeActions();
    loadSampleData(actions, NOW);

    expect(calls.addContribution).toHaveLength(3);
    for (const entry of calls.addContribution as { goalId: string }[]) {
      expect(entry.goalId).toMatch(/^goal-\d+$/);
    }
  });
});

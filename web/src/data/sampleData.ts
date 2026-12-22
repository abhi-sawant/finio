import { addDays, startOfDay, subMonths } from 'date-fns';
import type {
  AccountType,
  Budget,
  BudgetPeriod,
  DebtEntry,
  DepositCompounding,
  Goal,
  GoalContribution,
  Loan,
  NewDeposit,
  Person,
  RecurrenceFrequency,
  RecurringTransaction,
  Transaction,
  TransactionSplit,
  TransactionTemplate,
  TransactionType,
} from '@/types';

/**
 * A hand-designed sample dataset offered in onboarding, so a new install doesn't start on a
 * totally empty screen — and doubles as a fixture for manual QA. Everything here is a plain,
 * cross-referenced spec rather than a real entity: accounts, goals and people don't have ids
 * yet (the store mints those), so transactions/budgets/recurring rules/contributions reference
 * them by a local `key` that `loadSampleData` resolves once each is actually created.
 *
 * Deliberately deterministic — no `Math.random()` — so the same `now` always produces the same
 * dataset, which is what makes this testable and makes a screenshot reproducible.
 */

export interface SampleAccountSpec {
  key: string;
  name: string;
  type: AccountType;
  color: string;
  icon: string;
  balance: number;
  creditLimit?: number;
  statementCloseDay?: number;
  paymentDueDays?: number;
}

export interface SampleTransactionSpec {
  type: TransactionType;
  amount: number;
  accountKey: string;
  toAccountKey?: string;
  categoryId: string;
  date: string;
  note: string;
  merchant?: string;
  labels: string[];
  splits?: TransactionSplit[];
}

export interface SampleBudgetSpec {
  categoryId: string;
  labelId?: string;
  amount: number;
  period: BudgetPeriod;
  rollover: boolean;
}

export interface SampleRecurringSpec {
  type: TransactionType;
  amount: number;
  accountKey: string;
  toAccountKey?: string;
  categoryId: string;
  note: string;
  merchant?: string;
  labels: string[];
  frequency: RecurrenceFrequency;
  interval?: number;
  startDate: string;
  goalKey?: string;
}

export interface SampleGoalSpec {
  key: string;
  name: string;
  icon: string;
  color: string;
  targetAmount: number;
  targetDate?: string;
}

export interface SampleContributionSpec {
  goalKey: string;
  amount: number;
  date: string;
  note: string;
}

export interface SamplePersonSpec {
  key: string;
  name: string;
  icon: string;
  color: string;
}

export interface SampleDebtEntrySpec {
  personKey: string;
  amount: number;
  date: string;
  note: string;
}

export interface SampleDepositSpec {
  type: 'fd' | 'rd';
  name: string;
  color: string;
  amount: number;
  interestRate: number;
  startDate: string;
  maturityDate?: string;
  tenureMonths?: number;
  compounding?: DepositCompounding;
  linkedAccountKey: string;
  deductPast: boolean;
}

export interface SampleLoanSpec {
  name: string;
  principal: number;
  interestRate: number;
  tenureMonths: number;
  startDate: string;
  accountKey: string;
  categoryId: string;
  logPastEmis: boolean;
}

export interface SampleTemplateSpec {
  name: string;
  type: TransactionType;
  amount: number;
  accountKey: string;
  categoryId: string;
  note: string;
  merchant?: string;
  labels: string[];
}

export interface SampleData {
  accounts: SampleAccountSpec[];
  transactions: SampleTransactionSpec[];
  budgets: SampleBudgetSpec[];
  recurring: SampleRecurringSpec[];
  goals: SampleGoalSpec[];
  contributions: SampleContributionSpec[];
  people: SamplePersonSpec[];
  debtEntries: SampleDebtEntrySpec[];
  deposits: SampleDepositSpec[];
  loans: SampleLoanSpec[];
  templates: SampleTemplateSpec[];
}

const PRIMARY = 'primary';
const SAVINGS = 'savings';
const CARD = 'card';
const WALLET = 'wallet';
const VACATION_GOAL = 'vacation';
const EMERGENCY_GOAL = 'emergency';
const RAHUL = 'rahul';
const PRIYA = 'priya';

/** Full months before the current one. */
const MONTHS_OF_HISTORY = 3;

/** Day-of-month offsets used to spread a category's charges across a sample month. */
const GROCERY_DAYS = [3, 10, 17, 24];
const FOOD_DAYS = [2, 6, 13, 20, 27];
const GROCERY_AMOUNTS = [1800, 2200, 1500, 2000];
const FOOD_AMOUNTS = [350, 620, 480, 900, 275];
/** Everything one sample month puts on the card. */
const CARD_MONTH_TOTAL = 499 + 1400 + 800;

function at(now: Date, monthsAgo: number, day: number, hour = 12): string {
  const base = subMonths(now, monthsAgo);
  return new Date(base.getFullYear(), base.getMonth(), day, hour).toISOString();
}

export function generateSampleData(now = new Date()): SampleData {
  const accounts: SampleAccountSpec[] = [
    {
      key: PRIMARY,
      name: 'HDFC Savings',
      type: 'savings',
      color: '#146b54',
      icon: 'landmark',
      balance: 28000,
    },
    {
      key: SAVINGS,
      name: 'SBI Savings',
      type: 'savings',
      color: '#22c55e',
      icon: 'piggy-bank',
      balance: 40000,
    },
    {
      key: CARD,
      name: 'Credit Card',
      type: 'credit',
      color: '#ef4444',
      icon: 'credit-card',
      // Owed from before the sample starts, and cleared by its first payment.
      balance: -4200,
      creditLimit: 100000,
      statementCloseDay: 28,
      paymentDueDays: 18,
    },
    {
      key: WALLET,
      name: 'Cash',
      type: 'cash',
      color: '#f59e0b',
      icon: 'banknote',
      balance: 2500,
    },
  ];

  const transactions: SampleTransactionSpec[] = [];
  // Three full months, then the current one up to now: nothing here has a date still to come.
  const add = (transaction: SampleTransactionSpec) => {
    if (new Date(transaction.date).getTime() <= now.getTime()) transactions.push(transaction);
  };

  for (let m = MONTHS_OF_HISTORY; m >= 0; m -= 1) {
    // Midnight on the 1st, so even a first look on that day has income.
    add({
      type: 'income',
      amount: 65000,
      accountKey: PRIMARY,
      categoryId: 'cat-9',
      date: at(now, m, 1, 0),
      note: 'Monthly salary',
      merchant: 'Acme Technologies',
      labels: [],
    });
    // The current month's rent comes from the recurring rule below.
    if (m > 0) {
      add({
        type: 'expense',
        amount: 15000,
        accountKey: PRIMARY,
        categoryId: 'cat-8',
        date: at(now, m, 2),
        note: 'Monthly rent',
        labels: ['lbl-1'],
      });
    }
    GROCERY_DAYS.forEach((day, i) => {
      add({
        type: 'expense',
        amount: GROCERY_AMOUNTS[i],
        accountKey: PRIMARY,
        categoryId: 'cat-1',
        date: at(now, m, day),
        note: 'Groceries',
        merchant: 'BigBasket',
        labels: ['lbl-1'],
      });
    });
    FOOD_DAYS.forEach((day, i) => {
      const order = i % 2 !== 0;
      add({
        type: 'expense',
        amount: FOOD_AMOUNTS[i],
        accountKey: order ? PRIMARY : WALLET,
        categoryId: 'cat-1',
        date: at(now, m, day),
        note: order ? 'Dinner order' : 'Lunch with friends',
        ...(order ? { merchant: 'Zomato' } : {}),
        labels: ['lbl-2'],
      });
    });
    add({
      type: 'transfer',
      amount: 2000,
      accountKey: PRIMARY,
      toAccountKey: WALLET,
      categoryId: 'cat-13',
      date: at(now, m, 4),
      note: 'ATM withdrawal',
      labels: [],
    });
    add({
      type: 'expense',
      amount: 1200,
      accountKey: PRIMARY,
      categoryId: 'cat-2',
      date: at(now, m, 8),
      note: 'Fuel',
      merchant: 'Indian Oil',
      labels: [],
    });
    add({
      type: 'expense',
      amount: 450,
      accountKey: PRIMARY,
      categoryId: 'cat-2',
      date: at(now, m, 22),
      note: 'Cab rides',
      merchant: 'Uber',
      labels: [],
    });
    // A recognisable subscription (same note, same amount, monthly), left uncovered by any
    // recurring rule on purpose, so the Insights feed offers to turn it into one.
    add({
      type: 'expense',
      amount: 499,
      accountKey: CARD,
      categoryId: 'cat-18',
      date: at(now, m, 5),
      note: 'Netflix',
      labels: ['lbl-3'],
    });
    // Last month's card spending, paid in full: the card never holds more than was put on it.
    add({
      type: 'transfer',
      amount: m === MONTHS_OF_HISTORY ? 4200 : CARD_MONTH_TOTAL,
      accountKey: PRIMARY,
      toAccountKey: CARD,
      categoryId: 'cat-13',
      date: at(now, m, 10),
      note: 'Credit card payment',
      labels: [],
    });
    // One receipt, two categories.
    add({
      type: 'expense',
      amount: 1400,
      accountKey: CARD,
      categoryId: '',
      splits: [
        { categoryId: 'cat-3', amount: 950 },
        { categoryId: 'cat-17', amount: 450 },
      ],
      date: at(now, m, 14),
      note: 'Clothes and toiletries',
      merchant: 'D-Mart',
      labels: ['lbl-2'],
    });
    add({
      type: 'expense',
      amount: 800,
      accountKey: CARD,
      categoryId: 'cat-4',
      date: at(now, m, 19),
      note: 'Movie night',
      merchant: 'PVR',
      labels: ['lbl-2'],
    });
    add({
      type: 'expense',
      amount: 2200,
      accountKey: PRIMARY,
      categoryId: 'cat-5',
      date: at(now, m, 12),
      note: 'Electricity bill',
      labels: ['lbl-1'],
    });
  }

  add({
    type: 'income',
    amount: 12000,
    accountKey: PRIMARY,
    categoryId: 'cat-10',
    date: at(now, 2, 15),
    note: 'Freelance project',
    labels: ['lbl-11'],
  });
  add({
    type: 'expense',
    amount: 40,
    accountKey: WALLET,
    categoryId: 'cat-1',
    date: startOfDay(now).toISOString(),
    note: 'Morning chai',
    labels: [],
  });
  // Entered ahead of time, so the list has something under "Upcoming".
  transactions.push({
    type: 'expense',
    amount: 1800,
    accountKey: PRIMARY,
    categoryId: 'cat-16',
    date: addDays(now, 5).toISOString(),
    note: 'Birthday gift',
    labels: ['lbl-13'],
  });

  const budgets: SampleBudgetSpec[] = [
    { categoryId: '', amount: 45000, period: 'monthly', rollover: false },
    { categoryId: 'cat-1', amount: 11000, period: 'monthly', rollover: false },
    { categoryId: 'cat-3', amount: 3000, period: 'monthly', rollover: true },
    { categoryId: '', labelId: 'lbl-2', amount: 5000, period: 'monthly', rollover: false },
  ];

  const goals: SampleGoalSpec[] = [
    {
      key: VACATION_GOAL,
      name: 'Vacation Fund',
      icon: 'plane',
      color: '#f59e0b',
      targetAmount: 60000,
      targetDate: addDays(now, 240).toISOString(),
    },
    {
      key: EMERGENCY_GOAL,
      name: 'Emergency Fund',
      icon: 'target',
      color: '#146b54',
      targetAmount: 100000,
    },
  ];

  const contributions: SampleContributionSpec[] = [
    { goalKey: EMERGENCY_GOAL, amount: 20000, date: at(now, 3, 5), note: 'Starting balance' },
    { goalKey: EMERGENCY_GOAL, amount: 5000, date: at(now, 1, 6), note: 'Top-up' },
    { goalKey: VACATION_GOAL, amount: 8000, date: at(now, 3, 20), note: 'Starting balance' },
  ];

  // Rent going forward as a real rule (the last three rent transactions above are its
  // backfilled history), a goal-linked transfer that auto-funds the Vacation Fund, and a
  // quarterly premium. What they already owe is posted by `processRecurring`.
  const recurring: SampleRecurringSpec[] = [
    {
      type: 'expense',
      amount: 15000,
      accountKey: PRIMARY,
      categoryId: 'cat-8',
      note: 'Monthly rent',
      labels: ['lbl-1'],
      frequency: 'monthly',
      startDate: at(now, 0, 2),
    },
    {
      type: 'transfer',
      amount: 3000,
      accountKey: PRIMARY,
      toAccountKey: SAVINGS,
      categoryId: 'cat-13',
      note: 'Vacation savings',
      labels: [],
      frequency: 'monthly',
      startDate: at(now, 3, 25),
      goalKey: VACATION_GOAL,
    },
    {
      type: 'expense',
      amount: 3600,
      accountKey: PRIMARY,
      categoryId: 'cat-26',
      note: 'Health insurance',
      merchant: 'Star Health',
      labels: ['lbl-1', 'lbl-4'],
      frequency: 'monthly',
      interval: 3,
      startDate: at(now, 2, 7),
    },
  ];

  const people: SamplePersonSpec[] = [
    { key: RAHUL, name: 'Rahul', icon: 'user', color: '#06b6d4' },
    { key: PRIYA, name: 'Priya', icon: 'user', color: '#ec4899' },
  ];

  const debtEntries: SampleDebtEntrySpec[] = [
    { personKey: RAHUL, amount: 1500, date: at(now, 1, 16), note: 'Lent for dinner' },
    { personKey: PRIYA, amount: -800, date: at(now, 1, 21), note: 'Concert ticket' },
  ];

  const deposits: SampleDepositSpec[] = [
    {
      type: 'fd',
      name: 'SBI Fixed Deposit',
      color: '#eab308',
      amount: 50000,
      interestRate: 7.1,
      startDate: at(now, 5, 12),
      maturityDate: at(now, -7, 12),
      compounding: 'quarterly',
      linkedAccountKey: SAVINGS,
      deductPast: false,
    },
    {
      type: 'rd',
      name: 'HDFC Recurring Deposit',
      color: '#f97316',
      amount: 2000,
      interestRate: 6.8,
      startDate: at(now, 3, 11),
      tenureMonths: 12,
      linkedAccountKey: PRIMARY,
      deductPast: true,
    },
  ];

  const loans: SampleLoanSpec[] = [
    {
      name: 'Bike loan',
      principal: 90000,
      interestRate: 10.5,
      tenureMonths: 24,
      startDate: at(now, 3, 6),
      accountKey: PRIMARY,
      categoryId: 'cat-27',
      logPastEmis: true,
    },
  ];

  const templates: SampleTemplateSpec[] = [
    {
      name: 'Auto to office',
      type: 'expense',
      amount: 120,
      accountKey: WALLET,
      categoryId: 'cat-2',
      note: 'Auto to office',
      labels: [],
    },
    {
      name: 'Weekly groceries',
      type: 'expense',
      amount: 1800,
      accountKey: PRIMARY,
      categoryId: 'cat-1',
      note: 'Groceries',
      merchant: 'BigBasket',
      labels: ['lbl-1'],
    },
  ];

  return {
    accounts,
    transactions,
    budgets,
    recurring,
    goals,
    contributions,
    people,
    debtEntries,
    deposits,
    loans,
    templates,
  };
}

/** The store actions `loadSampleData` needs — matches (a subset of) `FinanceStore`. */
export interface SampleDataActions {
  addAccount: (account: {
    name: string;
    type: AccountType;
    color: string;
    icon: string;
    balance: number;
    creditLimit?: number;
    statementCloseDay?: number;
    paymentDueDays?: number;
  }) => string;
  addGoal: (goal: Omit<Goal, 'id' | 'createdAt'>) => string;
  addPerson: (person: Omit<Person, 'id' | 'createdAt'>) => string;
  addBudget: (budget: Omit<Budget, 'id' | 'createdAt'>) => void;
  addRecurring: (
    rule: Omit<RecurringTransaction, 'id' | 'createdAt' | 'occurrenceCount' | 'lastRunDate'>,
  ) => string;
  addContribution: (contribution: Omit<GoalContribution, 'id' | 'createdAt'>) => string;
  addDebtEntry: (entry: Omit<DebtEntry, 'id' | 'createdAt'>) => string;
  bulkAddTransactions: (transactions: Omit<Transaction, 'id' | 'createdAt'>[]) => unknown;
  addDeposit: (input: NewDeposit) => string;
  addLoan: (
    loan: Omit<Loan, 'id' | 'createdAt' | 'recurringId'>,
    options?: { logPastEmis?: boolean },
  ) => string;
  addTemplate: (template: Omit<TransactionTemplate, 'id' | 'createdAt'>) => string;
}

/**
 * Applies `generateSampleData()` through the store's own actions — same code path a manual
 * entry would go through, so balances, budgets and the recurring schedule all end up exactly
 * as consistent as if a user had typed all of this in by hand.
 */
export function loadSampleData(actions: SampleDataActions, now = new Date()): void {
  const data = generateSampleData(now);

  const accountIds = new Map(
    data.accounts.map((a) => [
      a.key,
      actions.addAccount({
        name: a.name,
        type: a.type,
        color: a.color,
        icon: a.icon,
        balance: a.balance,
        ...(a.creditLimit !== undefined ? { creditLimit: a.creditLimit } : {}),
        ...(a.statementCloseDay !== undefined ? { statementCloseDay: a.statementCloseDay } : {}),
        ...(a.paymentDueDays !== undefined ? { paymentDueDays: a.paymentDueDays } : {}),
      }),
    ]),
  );
  const resolveAccount = (key: string): string => {
    const id = accountIds.get(key);
    if (!id) throw new Error(`Sample data referenced an unknown account key "${key}"`);
    return id;
  };

  const goalIds = new Map(
    data.goals.map((g) => [
      g.key,
      actions.addGoal({
        name: g.name,
        icon: g.icon,
        color: g.color,
        targetAmount: g.targetAmount,
        ...(g.targetDate ? { targetDate: g.targetDate } : {}),
      }),
    ]),
  );

  const personIds = new Map(
    data.people.map((p) => [
      p.key,
      actions.addPerson({ name: p.name, icon: p.icon, color: p.color }),
    ]),
  );

  for (const budget of data.budgets) actions.addBudget(budget);

  for (const rule of data.recurring) {
    actions.addRecurring({
      type: rule.type,
      amount: rule.amount,
      accountId: resolveAccount(rule.accountKey),
      categoryId: rule.categoryId,
      note: rule.note,
      labels: rule.labels,
      frequency: rule.frequency,
      ...(rule.interval ? { interval: rule.interval } : {}),
      ...(rule.merchant ? { merchant: rule.merchant } : {}),
      startDate: rule.startDate,
      ...(rule.toAccountKey ? { toAccountId: resolveAccount(rule.toAccountKey) } : {}),
      ...(rule.goalKey ? { goalId: goalIds.get(rule.goalKey) } : {}),
    });
  }

  for (const contribution of data.contributions) {
    const goalId = goalIds.get(contribution.goalKey);
    if (!goalId) continue;
    actions.addContribution({
      goalId,
      amount: contribution.amount,
      date: contribution.date,
      note: contribution.note,
    });
  }

  for (const entry of data.debtEntries) {
    const personId = personIds.get(entry.personKey);
    if (!personId) continue;
    actions.addDebtEntry({
      personId,
      amount: entry.amount,
      date: entry.date,
      note: entry.note,
    });
  }

  actions.bulkAddTransactions(
    data.transactions.map((t) => ({
      type: t.type,
      amount: t.amount,
      accountId: resolveAccount(t.accountKey),
      categoryId: t.categoryId,
      date: t.date,
      note: t.note,
      labels: t.labels,
      ...(t.toAccountKey ? { toAccountId: resolveAccount(t.toAccountKey) } : {}),
      ...(t.merchant ? { merchant: t.merchant } : {}),
      ...(t.splits ? { splits: t.splits } : {}),
    })),
  );

  for (const deposit of data.deposits) {
    actions.addDeposit({
      type: deposit.type,
      name: deposit.name,
      color: deposit.color,
      terms: {
        amount: deposit.amount,
        interestRate: deposit.interestRate,
        startDate: deposit.startDate,
        ...(deposit.maturityDate ? { maturityDate: deposit.maturityDate } : {}),
        ...(deposit.tenureMonths ? { tenureMonths: deposit.tenureMonths } : {}),
        ...(deposit.compounding ? { compounding: deposit.compounding } : {}),
        linkedAccountId: resolveAccount(deposit.linkedAccountKey),
      },
      deductPast: deposit.deductPast,
    });
  }

  for (const loan of data.loans) {
    actions.addLoan(
      {
        name: loan.name,
        principal: loan.principal,
        interestRate: loan.interestRate,
        tenureMonths: loan.tenureMonths,
        startDate: loan.startDate,
        accountId: resolveAccount(loan.accountKey),
        categoryId: loan.categoryId,
      },
      { logPastEmis: loan.logPastEmis },
    );
  }

  for (const template of data.templates) {
    actions.addTemplate({
      name: template.name,
      type: template.type,
      amount: template.amount,
      accountId: resolveAccount(template.accountKey),
      categoryId: template.categoryId,
      note: template.note,
      labels: template.labels,
      ...(template.merchant ? { merchant: template.merchant } : {}),
    });
  }
}

import { addDays, addMonths, differenceInCalendarDays, endOfDay, parseISO } from 'date-fns';
import { roundMoney, sumTransactionDeltas } from '@/store/balance';
import {
  DEFAULT_MONTH_START_DAY,
  daysElapsedInPeriod,
  daysInPeriod,
  isWithinPeriod,
  normalizeMonthStartDay,
  periodRange,
  periodStart,
  shiftPeriod,
  type PeriodRange,
  type WeekStartsOn,
} from './period';
import { MISC_CATEGORY_ID } from '@/data/defaultData';
import { localDayKey } from './formatters';
import { depositCurrentValue, isDepositAccount } from './deposit';
import { investmentValueAt, isInvestmentAccount } from './investment';
import type {
  Transaction,
  TransactionType,
  Account,
  Budget,
  Category,
  Label,
  Goal,
  GoalContribution,
  Person,
  DebtEntry,
} from '@/types';

/** Stable reorder that keeps "Miscellaneous" at the bottom of any category listing. */
export function miscLast<T extends { id: string }>(categories: T[]): T[] {
  return [
    ...categories.filter((c) => c.id !== MISC_CATEGORY_ID),
    ...categories.filter((c) => c.id === MISC_CATEGORY_ID),
  ];
}

/**
 * Whether a category may be filed under a transaction of `type`. Transfers only take the
 * neutral `both` categories. The category picker and the save guard must share this rule, or a
 * category picked before a type switch lingers in state, invisible but still saved.
 */
export function isCategoryValidForType(category: Category, type: TransactionType): boolean {
  if (type === 'transfer') return category.type === 'both';
  // "Transfer" is a neutral category for transfers only; it must never be offered for an
  // expense or income.
  if (category.id === TRANSFER_CATEGORY_ID) return false;
  return category.type === type || category.type === 'both';
}

/** The default "Transfer" category (`defaultData.ts`). Transfers file under it. */
export const TRANSFER_CATEGORY_ID = 'cat-13';

/** The category a transfer is filed under: the Transfer category, else the first neutral one. */
export function findTransferCategory(categories: Category[]): Category | undefined {
  return (
    categories.find((c) => c.id === TRANSFER_CATEGORY_ID) ??
    categories.find((c) => c.type === 'both')
  );
}

/**
 * The category/amount pairs a transaction counts against — its `splits` if it has any,
 * otherwise its own `categoryId`/`amount` as a single entry. The one place every category
 * aggregation should go through, so a split expense is never mistaken for a single-category one.
 */
export function transactionCategoryAmounts(
  t: Pick<Transaction, 'categoryId' | 'amount' | 'splits'>,
): Array<{ categoryId: string; amount: number }> {
  return t.splits && t.splits.length > 0
    ? t.splits
    : [{ categoryId: t.categoryId, amount: t.amount }];
}

/** "No transactions" / "1 transaction" / "12 transactions". */
export const formatTransactionCount = (n: number) =>
  n === 0 ? 'No transactions' : `${n} ${n === 1 ? 'transaction' : 'transactions'}`;

/** How many transactions use each category (a split counts once per distinct category). */
export function categoryUsageCounts(
  transactions: Pick<Transaction, 'categoryId' | 'amount' | 'splits'>[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of transactions) {
    for (const id of new Set(transactionCategoryAmounts(t).map((s) => s.categoryId))) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

/** How many transactions carry each label. */
export function labelUsageCounts(transactions: Pick<Transaction, 'labels'>[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const t of transactions) {
    for (const id of new Set(t.labels)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export function getTotalIncome(transactions: Transaction[]): number {
  return transactions.filter((t) => t.type === 'income').reduce((sum, t) => sum + t.amount, 0);
}

export function getTotalExpenses(transactions: Transaction[]): number {
  return transactions.filter((t) => t.type === 'expense').reduce((sum, t) => sum + t.amount, 0);
}

/**
 * Accounts still in use. Archived (closed) accounts keep their history but are excluded from
 * every running total and picker — filtering here keeps that rule in one place.
 */
export function activeAccounts(accounts: Account[]): Account[] {
  return accounts.filter((a) => !a.archivedAt);
}

/**
 * Money that can actually be spent: not a credit line (a liability), not a fixed or recurring
 * deposit (locked until maturity) and not an investment (worth something only once sold).
 */
export function isLiquidAccount(account: Pick<Account, 'type'>): boolean {
  return account.type === 'savings' || account.type === 'cash';
}

/** Accounts bills are paid from and income arrives in: everything but deposits and investments. */
export function isPaymentAccount(account: Pick<Account, 'type'>): boolean {
  return isLiquidAccount(account) || account.type === 'credit';
}

export function getTotalAccountBalance(accounts: Account[]): number {
  return activeAccounts(accounts)
    .filter(isLiquidAccount)
    .reduce((sum, a) => sum + a.balance, 0);
}

/** Today's accrued value across every open deposit — not their book balance. */
export function getTotalDepositValue(accounts: Account[], now: Date = new Date()): number {
  return activeAccounts(accounts)
    .filter(isDepositAccount)
    .reduce((sum, a) => sum + depositCurrentValue(a, now), 0);
}

/** What every open investment is worth today, from its last valuation. */
export function getTotalInvestmentValue(
  accounts: Account[],
  transactions: Transaction[],
  now: Date = new Date(),
): number {
  return roundMoney(
    activeAccounts(accounts)
      .filter(isInvestmentAccount)
      .reduce((sum, a) => sum + investmentValueAt(a, transactions, now), 0),
  );
}

export function getNetWorth(accounts: Account[]): number {
  // Includes credit (negative balances reduce net worth)
  return activeAccounts(accounts).reduce((sum, a) => sum + a.balance, 0);
}

export function getTotalCreditOutstanding(accounts: Account[]): number {
  return activeAccounts(accounts)
    .filter((a) => a.type === 'credit')
    .reduce((sum, a) => sum + Math.abs(Math.min(a.balance, 0)), 0);
}

/** Fraction of `creditLimit` currently drawn, 0 for non-credit or limit-less accounts. */
export function getCreditUtilization(account: Account): number {
  if (account.type !== 'credit' || !account.creditLimit) return 0;
  return Math.abs(Math.min(account.balance, 0)) / account.creditLimit;
}

const DEFAULT_MINIMUM_DUE_PERCENT = 5;

export interface CreditCardDueInfo {
  /** Still to pay on the last statement — not the card's whole balance. */
  outstanding: number;
  /** What is left of the statement's minimum payment; 0 once that much has been paid. */
  minimumDue: number;
  dueDate: Date;
  /** Negative once the due date has passed. */
  daysUntilDue: number;
  isOverdue: boolean;
}

/**
 * The bill from a credit account's most recently closed statement: due date, minimum
 * payment, and days remaining. The statement balance is worked out by reversing everything
 * dated after the close, and whatever was paid in since then comes off it — so a purchase made
 * after the close belongs to the next bill and never makes this one look unpaid.
 *
 * Null when the account isn't credit, has no statement cycle configured
 * (`statementCloseDay`/`paymentDueDays`), or has nothing left to pay on that statement.
 * `account.balance` and `transactions` must describe the same set of transactions.
 */
export function getCreditCardDueInfo(
  account: Account,
  transactions: Transaction[],
  now = new Date(),
): CreditCardDueInfo | null {
  if (account.type !== 'credit' || account.archivedAt) return null;
  if (!account.statementCloseDay || account.paymentDueDays === undefined) return null;

  const closeDay = normalizeMonthStartDay(account.statementCloseDay);
  const paymentDueDays = Math.max(0, Math.trunc(account.paymentDueDays));
  const closeThisMonth = new Date(now.getFullYear(), now.getMonth(), closeDay);
  // The cycle that produced the current outstanding balance is whichever close date most
  // recently passed — this month's if we're past it, last month's otherwise.
  const recentClose = now.getDate() >= closeDay ? closeThisMonth : addMonths(closeThisMonth, -1);
  const dueDate = addDays(recentClose, paymentDueDays);

  const cutoff = endOfDay(recentClose).getTime();
  const later = transactions.filter(
    (t) =>
      (t.accountId === account.id || t.toAccountId === account.id) &&
      parseISO(t.date).getTime() > cutoff,
  );
  const change = sumTransactionDeltas(later).get(account.id) ?? 0;
  const statement = Math.max(0, roundMoney(change - account.balance));
  const today = endOfDay(now).getTime();
  const paid = later
    .filter(
      (t) =>
        parseISO(t.date).getTime() <= today &&
        (t.toAccountId === account.id || (t.type === 'income' && t.accountId === account.id)),
    )
    .reduce((sum, t) => sum + t.amount, 0);
  const outstanding = roundMoney(statement - paid);
  if (outstanding <= 0) return null;

  const daysUntilDue = differenceInCalendarDays(dueDate, now);
  const minimumDuePercent = account.minimumDuePercent ?? DEFAULT_MINIMUM_DUE_PERCENT;

  return {
    outstanding,
    minimumDue: Math.min(
      outstanding,
      Math.max(0, roundMoney((statement * minimumDuePercent) / 100 - paid)),
    ),
    dueDate,
    daysUntilDue,
    isOverdue: daysUntilDue < 0,
  };
}

export function transactionsInPeriod(
  transactions: Transaction[],
  range: PeriodRange,
): Transaction[] {
  return transactions.filter((t) => {
    const date = parseISO(t.date);
    return !Number.isNaN(date.getTime()) && isWithinPeriod(date, range);
  });
}

/**
 * "This month" everywhere in the app. With a `monthStartDay` other than 1 the window is the
 * user's salary cycle rather than the calendar month.
 */
export function getCurrentMonthTransactions(
  transactions: Transaction[],
  monthStartDay = DEFAULT_MONTH_START_DAY,
): Transaction[] {
  return transactionsInPeriod(transactions, periodRange('monthly', new Date(), monthStartDay));
}

export function getMonthTransactions(
  transactions: Transaction[],
  monthDate: Date,
  monthStartDay = DEFAULT_MONTH_START_DAY,
): Transaction[] {
  return transactionsInPeriod(transactions, periodRange('monthly', monthDate, monthStartDay));
}

export function groupTransactionsByDate(
  transactions: Transaction[],
): Array<{ date: string; transactions: Transaction[] }> {
  const sorted = [...transactions].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );

  const map = new Map<string, Transaction[]>();

  for (const t of sorted) {
    const dateKey = localDayKey(t.date);
    const existing = map.get(dateKey);
    if (existing) {
      existing.push(t);
    } else {
      map.set(dateKey, [t]);
    }
  }

  return Array.from(map.entries()).map(([date, txs]) => ({ date, transactions: txs }));
}

/**
 * Lookup tables for `transactionMatchesQuery`, built once per search rather than per row.
 * Every name is pre-lowercased so matching is a plain `includes`.
 */
export interface SearchIndex {
  categoryNames: Map<string, string>;
  accountNames: Map<string, string>;
  labelNames: Map<string, string>;
}

export function buildSearchIndex(
  categories: Category[],
  accounts: Account[],
  labels: Label[],
): SearchIndex {
  return {
    categoryNames: new Map(categories.map((c) => [c.id, c.name.toLowerCase()])),
    accountNames: new Map(accounts.map((a) => [a.id, a.name.toLowerCase()])),
    labelNames: new Map(labels.map((l) => [l.id, l.name.toLowerCase()])),
  };
}

/**
 * Match a transaction against a free-text query across note, category, account (both
 * sides of a transfer), labels, and amount.
 *
 * Amounts are compared digit-wise against the raw number, so a query typed with
 * grouping or a currency symbol ("₹1,200") still finds `1200`.
 */
export function transactionMatchesQuery(
  transaction: Transaction,
  rawQuery: string,
  index: SearchIndex,
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  if (transaction.note.toLowerCase().includes(q)) return true;
  if (transaction.merchant?.toLowerCase().includes(q)) return true;
  if (index.categoryNames.get(transaction.categoryId)?.includes(q)) return true;
  for (const split of transaction.splits ?? []) {
    if (index.categoryNames.get(split.categoryId)?.includes(q)) return true;
  }
  if (index.accountNames.get(transaction.accountId)?.includes(q)) return true;
  if (transaction.toAccountId && index.accountNames.get(transaction.toAccountId)?.includes(q)) {
    return true;
  }
  for (const labelId of transaction.labels) {
    if (index.labelNames.get(labelId)?.includes(q)) return true;
  }

  const numeric = q.replace(/[^\d.]/g, '');
  if (numeric && numeric !== '.' && transaction.amount.toString().includes(numeric)) return true;

  return false;
}

/** Sort copy of transactions by date desc. */
export function sortTransactionsDateDesc(transactions: Transaction[]): Transaction[] {
  return [...transactions].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

/** How many past periods a rollover chain is allowed to accumulate over. */
export const MAX_ROLLOVER_LOOKBACK = 12;

export interface BudgetPeriodOptions {
  monthStartDay?: number;
  weekStartsOn?: WeekStartsOn;
  /** Overridable for tests and for previewing a period other than the live one. */
  now?: Date;
}

/** Identifies what a budget is a limit *for*. Two budgets may not share one scope. */
export function budgetScopeKey(budget: Pick<Budget, 'categoryId' | 'labelId'>): string {
  return budget.labelId ? `label:${budget.labelId}` : `category:${budget.categoryId}`;
}

/**
 * How much of this transaction counts against the budget. Income and transfers never count.
 * A label budget or an overall budget counts the transaction's full amount (a label is
 * transaction-level, and an overall budget doesn't care how an expense is split across
 * categories); a category-scoped budget counts only the matching portion of a split expense.
 */
export function budgetMatchedAmount(
  budget: Pick<Budget, 'categoryId' | 'labelId'>,
  transaction: Transaction,
): number {
  if (transaction.type !== 'expense') return 0;
  if (budget.labelId) return transaction.labels.includes(budget.labelId) ? transaction.amount : 0;
  if (budget.categoryId === '') return transaction.amount;
  return transactionCategoryAmounts(transaction)
    .filter((s) => s.categoryId === budget.categoryId)
    .reduce((sum, s) => sum + s.amount, 0);
}

export interface BudgetPeriodResult {
  range: PeriodRange;
  spent: number;
  /** `budget.amount`, plus any rollover carried into this period. */
  limit: number;
  isOver: boolean;
}

export interface BudgetStatus extends BudgetPeriodResult {
  budget: Budget;
  /** Unspent (or, when negative, overspent) amount carried in. Always 0 without rollover. */
  carryover: number;
  remaining: number;
  percent: number;
}

/**
 * The periods before `currentRange` that a rollover chain runs through, oldest first — never
 * reaching back past the period the budget was created in.
 */
function priorPeriods(
  budget: Budget,
  transactions: Transaction[],
  currentRange: PeriodRange,
  monthStartDay: number,
  weekStartsOn: WeekStartsOn | undefined,
  lookback: number,
): BudgetPeriodResult[] {
  const created = parseISO(budget.createdAt);
  const createdStart = Number.isNaN(created.getTime())
    ? currentRange.start
    : periodStart(budget.period, created, monthStartDay, weekStartsOn);

  const ranges: PeriodRange[] = [];
  let cursor = shiftPeriod(currentRange, -1);
  while (ranges.length < lookback && cursor.start.getTime() >= createdStart.getTime()) {
    ranges.push(cursor);
    cursor = shiftPeriod(cursor, -1);
  }
  ranges.reverse();

  let carry = 0;
  return ranges.map((range) => {
    const limit = budget.amount + (budget.rollover ? carry : 0);
    const spent = sumBudgetMatched(budget, transactionsInPeriod(transactions, range));
    if (budget.rollover) carry = limit - spent;
    return { range, spent, limit, isOver: spent > limit };
  });
}

function sumBudgetMatched(budget: Budget, transactions: Transaction[]): number {
  return transactions.reduce((sum, t) => sum + budgetMatchedAmount(budget, t), 0);
}

/**
 * Status of every budget in its *own* current period — weekly, monthly (aligned to
 * `monthStartDay`) or yearly. Takes the full transaction list rather than a pre-filtered
 * month, because each budget now defines its own window.
 */
export function computeBudgetStatuses(
  budgets: Budget[],
  transactions: Transaction[],
  options: BudgetPeriodOptions = {},
): BudgetStatus[] {
  const now = options.now ?? new Date();
  const monthStartDay = options.monthStartDay ?? DEFAULT_MONTH_START_DAY;

  return budgets.map((budget) => {
    const range = periodRange(budget.period, now, monthStartDay, options.weekStartsOn);
    const spent = sumBudgetMatched(budget, transactionsInPeriod(transactions, range));

    let carryover = 0;
    if (budget.rollover) {
      const priors = priorPeriods(
        budget,
        transactions,
        range,
        monthStartDay,
        options.weekStartsOn,
        MAX_ROLLOVER_LOOKBACK,
      );
      const previous = priors[priors.length - 1];
      if (previous) carryover = previous.limit - previous.spent;
    }

    const limit = budget.amount + carryover;
    const remaining = limit - spent;
    return {
      budget,
      range,
      spent,
      carryover,
      limit,
      remaining,
      percent: limit > 0 ? (spent / limit) * 100 : 0,
      isOver: spent > limit,
    };
  });
}

/**
 * A budget this close to its limit is worth warning about. Shared by the Dashboard's
 * "Budget Alert" card and the Budgets page, so the two can't disagree about what counts
 * as near the limit.
 */
export const BUDGET_NEAR_LIMIT_PERCENT = 85;

export type BudgetHealth = 'over' | 'near' | 'ok';

/**
 * Where a budget sits against its limit, as a value the UI can *name* — the status was
 * previously carried by bar colour alone, which says nothing to a screen reader or to
 * anyone who can't separate rose from emerald.
 */
export function budgetHealth(status: Pick<BudgetStatus, 'isOver' | 'percent'>): BudgetHealth {
  if (status.isOver) return 'over';
  return status.percent >= BUDGET_NEAR_LIMIT_PERCENT ? 'near' : 'ok';
}

/**
 * How this budget did over its recent completed periods — "did I hit it last month?" —
 * most recent first.
 */
export function computeBudgetHistory(
  budget: Budget,
  transactions: Transaction[],
  options: BudgetPeriodOptions = {},
  count = 6,
): BudgetPeriodResult[] {
  const now = options.now ?? new Date();
  const monthStartDay = options.monthStartDay ?? DEFAULT_MONTH_START_DAY;
  const range = periodRange(budget.period, now, monthStartDay, options.weekStartsOn);
  // Walk the full rollover window so carried-over limits are right, then show the tail.
  const lookback = Math.max(count, budget.rollover ? MAX_ROLLOVER_LOOKBACK : count);
  const priors = priorPeriods(
    budget,
    transactions,
    range,
    monthStartDay,
    options.weekStartsOn,
    lookback,
  );
  return priors.slice(-count).reverse();
}

export interface DashboardQuickStats {
  dailyAverage: number;
  projectedMonth: number;
  biggestExpense: Transaction | null;
  topCategory: { category: Category; amount: number } | null;
  monthOverMonthChange: number; // -1..+inf, e.g. 0.12 = +12%
  /** (income - expense) / income. Negative when overspending; 0 when income == 0. */
  savingsRate: number;
  /**
   * Percentage-point change in savings rate vs the previous month. Null when the previous
   * month had no income to divide by, so the two months aren't comparable.
   */
  savingsRateChange: number | null;
}

export function getDashboardStats(
  monthTxns: Transaction[],
  previousMonthTxns: Transaction[],
  categories: Category[],
  options: BudgetPeriodOptions = {},
): DashboardQuickStats {
  const expenses = monthTxns.filter((t) => t.type === 'expense');
  const income = monthTxns.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const expensesTotal = expenses.reduce((s, t) => s + t.amount, 0);

  const now = options.now ?? new Date();
  // Pace the average against the *cycle* the totals cover, not the calendar month, or a
  // 25th-to-24th cycle reads as a fresh month every 1st.
  const range = periodRange('monthly', now, options.monthStartDay ?? DEFAULT_MONTH_START_DAY);
  const elapsed = daysElapsedInPeriod(range, now);
  const dailyAverage = elapsed > 0 ? expensesTotal / elapsed : 0;
  const projectedMonth = dailyAverage * daysInPeriod(range);

  let biggestExpense: Transaction | null = null;
  for (const t of expenses) {
    if (!biggestExpense || t.amount > biggestExpense.amount) biggestExpense = t;
  }

  const byCat = new Map<string, number>();
  for (const t of expenses) {
    for (const { categoryId, amount: splitAmount } of transactionCategoryAmounts(t)) {
      byCat.set(categoryId, (byCat.get(categoryId) ?? 0) + splitAmount);
    }
  }
  let topCategory: { category: Category; amount: number } | null = null;
  for (const [catId, amount] of byCat) {
    const category = categories.find((c) => c.id === catId);
    if (!category) continue;
    if (!topCategory || amount > topCategory.amount) topCategory = { category, amount };
  }

  const prevExpenses = previousMonthTxns
    .filter((t) => t.type === 'expense')
    .reduce((s, t) => s + t.amount, 0);
  const monthOverMonthChange = prevExpenses > 0 ? (expensesTotal - prevExpenses) / prevExpenses : 0;

  // Deliberately not clamped: a month where spending exceeds income should read as
  // negative, not as a flat 0%.
  const savingsRate = income > 0 ? (income - expensesTotal) / income : 0;

  const prevIncome = previousMonthTxns
    .filter((t) => t.type === 'income')
    .reduce((s, t) => s + t.amount, 0);
  const prevSavingsRate = prevIncome > 0 ? (prevIncome - prevExpenses) / prevIncome : null;
  const savingsRateChange = prevSavingsRate === null ? null : savingsRate - prevSavingsRate;

  return {
    dailyAverage,
    projectedMonth,
    biggestExpense,
    topCategory,
    monthOverMonthChange,
    savingsRate,
    savingsRateChange,
  };
}

export function getPreviousMonthTransactions(
  transactions: Transaction[],
  monthStartDay = DEFAULT_MONTH_START_DAY,
): Transaction[] {
  const previous = shiftPeriod(periodRange('monthly', new Date(), monthStartDay), -1);
  return transactionsInPeriod(transactions, previous);
}

export interface GoalStatus {
  goal: Goal;
  /** Sum of every contribution logged against this goal (withdrawals subtract). */
  current: number;
  /** `targetAmount - current`. Negative once the goal has been overshot. */
  remaining: number;
  /** Unclamped — can exceed 100 once the goal is overshot. */
  percent: number;
  isComplete: boolean;
  /**
   * Projected completion date, paced by the average daily contribution since the goal's
   * earliest contribution (its creation date if it somehow has none). Null when already complete, or when there's no positive pace to extrapolate
   * from (no contributions yet, or net withdrawals so far).
   */
  projectedDate: Date | null;
}

/** Progress toward a savings goal, from its own contribution ledger. */
export function computeGoalStatus(
  goal: Goal,
  contributions: GoalContribution[],
  now = new Date(),
): GoalStatus {
  const own = contributions.filter((c) => c.goalId === goal.id);
  const current = own.reduce((sum, c) => sum + c.amount, 0);
  const remaining = goal.targetAmount - current;
  const percent = goal.targetAmount > 0 ? (current / goal.targetAmount) * 100 : 0;
  const isComplete = current >= goal.targetAmount;

  let projectedDate: Date | null = null;
  if (!isComplete && current > 0) {
    // Not `goal.createdAt`: a goal created today with a back-dated opening contribution would
    // read as "saved all of it in one day" and project completion within days.
    const start = own.reduce((min, c) => (c.date < min ? c.date : min), goal.createdAt);
    const daysElapsed = Math.max(1, differenceInCalendarDays(now, parseISO(start)));
    const dailyRate = current / daysElapsed;
    if (dailyRate > 0) {
      projectedDate = addDays(now, Math.ceil(remaining / dailyRate));
    }
  }

  return { goal, current, remaining, percent, isComplete, projectedDate };
}

export interface PersonBalance {
  person: Person;
  /** Positive = they owe you; negative = you owe them; zero = settled up. */
  balance: number;
  /** ISO date of the most recent entry against this person, or null if there are none. */
  lastActivity: string | null;
}

/** Net balance owed to/by a person, from their own debt-entry ledger. */
export function computePersonBalance(person: Person, entries: DebtEntry[]): PersonBalance {
  const own = entries.filter((e) => e.personId === person.id);
  const balance = own.reduce((sum, e) => sum + e.amount, 0);
  const lastActivity = own.reduce<string | null>(
    (latest, e) => (!latest || e.date > latest ? e.date : latest),
    null,
  );
  return { person, balance, lastActivity };
}

/** Sum of every positive per-person balance — the total other people owe you. */
export function getTotalOwedToYou(people: Person[], entries: DebtEntry[]): number {
  return people.reduce((sum, p) => {
    const { balance } = computePersonBalance(p, entries);
    return balance > 0 ? sum + balance : sum;
  }, 0);
}

/** Sum of every negative per-person balance, as a positive number — the total you owe others. */
export function getTotalYouOwe(people: Person[], entries: DebtEntry[]): number {
  return people.reduce((sum, p) => {
    const { balance } = computePersonBalance(p, entries);
    return balance < 0 ? sum - balance : sum;
  }, 0);
}

/** Convert transactions to CSV string. */
export function transactionsToCsv(
  transactions: Transaction[],
  categories: Category[],
  accounts: Account[],
  labels: Label[],
): string {
  const labelMap = new Map(labels.map((l) => [l.id, l.name]));
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  // A cell opening with = + - @ tab or CR is run as a formula by Excel/Sheets; a leading `'`
  // makes it plain text (OWASP CSV-injection guidance).
  const escape = (v: string) => {
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = [
    'Date',
    'Type',
    'Amount',
    'Account',
    'To Account',
    'Category',
    'Note',
    'Split Detail',
    // Last, so the columns before it keep their positions in sheets people already have.
    'Merchant',
    'Labels',
  ].join(',');
  const rows = transactions.map((t) => {
    const isSplit = !!t.splits && t.splits.length > 0;
    const splitDetail = isSplit
      ? t
          .splits!.map((s) => `${catMap.get(s.categoryId) ?? 'Unknown'}: ${s.amount.toFixed(2)}`)
          .join(' | ')
      : '';
    return [
      t.date,
      t.type,
      t.amount.toString(),
      escape(accMap.get(t.accountId) ?? ''),
      escape(t.toAccountId ? (accMap.get(t.toAccountId) ?? '') : ''),
      escape(isSplit ? `Split (${t.splits!.length})` : (catMap.get(t.categoryId) ?? '')),
      escape(t.note ?? ''),
      escape(splitDetail),
      escape(t.merchant ?? ''),
      escape(t.labels.flatMap((id) => labelMap.get(id) ?? []).join(' | ')),
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

/**
 * Reassign a transaction off a deleted category to `fallbackId` — including inside `splits`,
 * where reassigning two entries onto the same fallback category merges them (summing their
 * amounts) so a split never lists the same category twice. If the merge collapses `splits`
 * down to a single entry, drop it entirely and fold back into a plain `categoryId` — a
 * length-1 "split" is just a normal category.
 */
export function reassignTransactionCategory<T extends Pick<Transaction, 'categoryId' | 'splits'>>(
  t: T,
  deletedId: string,
  fallbackId: string,
): T {
  if (t.splits && t.splits.length > 0) {
    const merged = new Map<string, number>();
    for (const split of t.splits) {
      const categoryId = split.categoryId === deletedId ? fallbackId : split.categoryId;
      merged.set(categoryId, (merged.get(categoryId) ?? 0) + split.amount);
    }
    const splits = Array.from(merged, ([categoryId, amount]) => ({ categoryId, amount }));
    if (splits.length === 1) {
      return { ...t, categoryId: splits[0].categoryId, splits: undefined };
    }
    return { ...t, splits };
  }
  return t.categoryId === deletedId ? { ...t, categoryId: fallbackId } : t;
}

/** Where the app files the interest a deposit earns. */
export const INTEREST_CATEGORY_ID = 'cat-23';

/** The category a transfer the app posts carries. */
export function transferCategoryId(categories: Category[]): string {
  return categories.find((c) => c.type === 'both')?.id ?? MISC_CATEGORY_ID;
}

export function interestCategoryId(categories: Category[]): string {
  if (categories.some((c) => c.id === INTEREST_CATEGORY_ID)) return INTEREST_CATEGORY_ID;
  return categories.find((c) => c.type === 'income')?.id ?? MISC_CATEGORY_ID;
}

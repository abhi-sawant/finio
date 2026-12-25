import { useUnhidePinStore } from '@/store/useUnhidePinStore';
import { useAppLockStore } from '@/store/useAppLockStore';
import { isUnhideProtected } from '@/utils/unhidePin';
import { parseISO, startOfDay } from 'date-fns';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  MISC_CATEGORY_ID,
  NEW_DEFAULT_CATEGORY_IDS,
  defaultCategories,
  defaultLabels,
  defaultSettings,
} from '@/data/defaultData';
import {
  applyBalanceDelta as applyBalanceDeltaToAccounts,
  backfillOpeningBalances,
  diffBalances,
  recomputeAccountBalances,
  roundMoney,
  sumTransactionDeltas,
} from './balance';
import {
  lastOccurrenceOnOrBefore,
  planRecurring,
  previewBackfill,
  skipMissedOccurrences,
  withoutPause,
} from './recurring';
import { FINANCE_STORAGE_KEY, financeStorage, setFinanceRehydrator } from './financeStorage';
import {
  TRANSFER_CATEGORY_ID,
  budgetScopeKey,
  interestCategoryId,
  isCategoryValidForType,
  reassignTransactionCategory,
  transferCategoryId,
} from '@/utils/calculations';
import { indiaDate, sharedId } from '@/utils/sharedId';
import { mergeSync, type MergeResult } from '@/sync/merge';
import { applyToLedger, arrangeByPosition, ledgerToRecords, positionOf } from '@/sync/records';
import {
  accountDeleteBlockers,
  depositMaturityAmount,
  depositMaturityDate,
  depositInvested,
  planMaturities,
  rdInstallmentsOnOrBefore,
} from '@/utils/deposit';
import { isUpcoming } from '@/utils/ledger';
import {
  buildAmortizationSchedule,
  loanInstallmentAmount,
  loanRuleAmount,
  loanScheduleInput,
  loanTermsOn,
  maxPrepayment,
  syncLoanRules,
} from '@/utils/loan';
import { withValuation } from '@/utils/investment';
import { planNetWorthSnapshots } from '@/utils/netWorth';
import { withCleared } from '@/utils/statementMatch';
import { normalizeMonthStartDay } from '@/utils/period';
import { MAX_NAME_LENGTH, MAX_NOTE_LENGTH, cleanText } from '@/utils/validation';
import type {
  Account,
  Budget,
  Category,
  DebtEntry,
  FinanceStore,
  Goal,
  GoalContribution,
  ImportedAccount,
  Label,
  Loan,
  LoanPrepayment,
  NetWorthSnapshot,
  Person,
  RecurringTransaction,
  Settings,
  Transaction,
  TransactionTemplate,
} from '@/types';

/** Default category for interest a deposit pays out — the built-in "Interest". */

/** The category a system-posted transfer carries — the same pick `AddTransaction` makes. */
/**
 * Multi-currency was removed in v4 (the app is INR-only). Persisted state and older
 * backup files still carry `currency` on settings and accounts — drop it on the way in
 * so it does not linger in storage or get re-uploaded on the next backup.
 */
function dropLegacyCurrency<T extends object>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  const next = { ...value } as Record<string, unknown>;
  delete next.currency;
  return next as T;
}

/** Every collection as it is in a new ledger. */
const emptyCollections = () => ({
  accounts: [],
  transactions: [],
  categories: defaultCategories,
  labels: defaultLabels,
  budgets: [],
  recurring: [],
  templates: [],
  goals: [],
  goalContributions: [],
  people: [],
  debtEntries: [],
  netWorthSnapshots: [],
  loans: [],
  loanPrepayments: [],
});

/**
 * Categories the app cannot work without: Transfer (what every transfer is filed under) and
 * Miscellaneous (the catch-all a deleted category's rows are reassigned to).
 */
export function isProtectedCategory(id: string): boolean {
  return id === TRANSFER_CATEGORY_ID || id === MISC_CATEGORY_ID;
}

/**
 * Transactions removed alongside a deleted "Settle up" debt entry, keyed by entry id, so
 * `restoreDebtEntry` (the undo) can put both back. In-memory only: an undo never outlives the
 * session that offered it.
 */
const removedSettlementTransactions = new Map<string, Transaction>();

/** Rows in other ledgers that exist because a transaction does. */
interface LinkedRows {
  debtEntries: DebtEntry[];
  goalContributions: GoalContribution[];
  loanPrepayments: LoanPrepayment[];
}

/**
 * The reverse direction, for every kind of linked row: a "Settled up" entry, the contribution a
 * goal-funding rule posted, and a loan prepayment. Kept by transaction id when that transaction is
 * deleted, so restoring it (Undo) brings them back too. In-memory only, like the map above.
 */
const removedLinks = new Map<string, LinkedRows>();

type LinkedState = Pick<
  FinanceStore,
  'debtEntries' | 'goalContributions' | 'loanPrepayments' | 'loans' | 'recurring'
>;

/** Marks a loan paid off and stops its EMI rule, stamping both with the same moment. */
function closeLoan<T extends Pick<LinkedState, 'loans' | 'recurring'>>(
  state: T,
  loanId: string,
  at: string,
): Pick<LinkedState, 'loans' | 'recurring'> {
  const ruleId = state.loans.find((l) => l.id === loanId)?.recurringId;
  return {
    loans: state.loans.map((l) => (l.id === loanId ? { ...l, closedAt: at } : l)),
    recurring: state.recurring.map((r) => (r.id === ruleId ? { ...r, pausedAt: at } : r)),
  };
}

/**
 * Reopens a loan. EMIs that fell due while it was closed are treated as paid outside Finio, as when
 * a loan is first added — resuming must not charge them all at once.
 */
function reopenLoan<T extends Pick<LinkedState, 'loans' | 'recurring'>>(
  state: T,
  loanId: string,
): Pick<LinkedState, 'loans' | 'recurring'> {
  const ruleId = state.loans.find((l) => l.id === loanId)?.recurringId;
  return {
    loans: state.loans.map((l) => {
      if (l.id !== loanId || !l.closedAt) return l;
      const reopened = { ...l };
      delete reopened.closedAt;
      return reopened;
    }),
    recurring: state.recurring.map((r) =>
      r.id === ruleId && r.pausedAt ? skipMissedOccurrences(withoutPause(r), new Date(), true) : r,
    ),
  };
}

/** Everything a deleted transaction takes with it, stashed for undo. */
function removeLinkedRows(state: LinkedState, transactionIds: Set<string>): Partial<LinkedState> {
  const linked = (id: string | undefined): id is string => !!id && transactionIds.has(id);
  const stash = (id: string): LinkedRows => {
    const rows = removedLinks.get(id) ?? {
      debtEntries: [],
      goalContributions: [],
      loanPrepayments: [],
    };
    removedLinks.set(id, rows);
    return rows;
  };
  for (const id of transactionIds) removedLinks.delete(id);

  const debtEntries = state.debtEntries.filter((e) => {
    if (!linked(e.settledTransactionId)) return true;
    stash(e.settledTransactionId).debtEntries.push(e);
    return false;
  });
  const goalContributions = state.goalContributions.filter((c) => {
    if (!linked(c.transactionId)) return true;
    stash(c.transactionId).goalContributions.push(c);
    return false;
  });
  const removedPrepayments: LoanPrepayment[] = [];
  const loanPrepayments = state.loanPrepayments.filter((p) => {
    if (!linked(p.transactionId)) return true;
    stash(p.transactionId).loanPrepayments.push(p);
    removedPrepayments.push(p);
    return false;
  });

  return {
    ...(debtEntries.length !== state.debtEntries.length && { debtEntries }),
    ...(goalContributions.length !== state.goalContributions.length && { goalContributions }),
    ...(removedPrepayments.length > 0 && {
      loanPrepayments,
      ...afterPrepaymentsRemoved(state, loanPrepayments, removedPrepayments),
    }),
  };
}

/** Lengthens each loan's rule again, and reopens a loan that one of these prepayments had closed. */
function afterPrepaymentsRemoved(
  state: LinkedState,
  remaining: LoanPrepayment[],
  removed: LoanPrepayment[],
): Pick<LinkedState, 'loans' | 'recurring'> {
  let next = { loans: state.loans, recurring: state.recurring };
  for (const p of removed) {
    // `addLoanPrepayment` closes with the prepayment's own timestamp, so a loan the user closed by
    // hand is left closed.
    if (next.loans.some((l) => l.id === p.loanId && l.closedAt === p.createdAt)) {
      next = reopenLoan(next, p.loanId);
    }
  }
  return { ...next, recurring: syncLoanRules(next.recurring, next.loans, remaining) };
}

/** Shortens each loan's rule to match, and closes a loan these prepayments clear. */
function afterPrepaymentsAdded(
  state: LinkedState,
  all: LoanPrepayment[],
  added: LoanPrepayment[],
): Pick<LinkedState, 'loans' | 'recurring'> {
  let next = { loans: state.loans, recurring: state.recurring };
  for (const p of added) {
    const loan = next.loans.find((l) => l.id === p.loanId);
    if (loan && !loan.closedAt && maxPrepayment(loanScheduleInput(loan, all)) <= 0) {
      next = closeLoan(next, loan.id, p.createdAt);
    }
  }
  return { ...next, recurring: syncLoanRules(next.recurring, next.loans, all) };
}

/** Puts back the rows stashed for these transaction ids (never duplicates). */
function restoreLinkedRows(state: LinkedState, transactionIds: string[]): Partial<LinkedState> {
  const back: LinkedRows = { debtEntries: [], goalContributions: [], loanPrepayments: [] };
  for (const id of transactionIds) {
    const rows = removedLinks.get(id);
    removedLinks.delete(id);
    if (!rows) continue;
    back.debtEntries.push(...missingFrom(state.debtEntries, rows.debtEntries));
    back.goalContributions.push(...missingFrom(state.goalContributions, rows.goalContributions));
    back.loanPrepayments.push(...missingFrom(state.loanPrepayments, rows.loanPrepayments));
  }
  const loanPrepayments = [...back.loanPrepayments, ...state.loanPrepayments];
  return {
    ...(back.debtEntries.length > 0 && {
      debtEntries: [...back.debtEntries, ...state.debtEntries],
    }),
    ...(back.goalContributions.length > 0 && {
      goalContributions: [...back.goalContributions, ...state.goalContributions],
    }),
    ...(back.loanPrepayments.length > 0 && {
      loanPrepayments,
      ...afterPrepaymentsAdded(state, loanPrepayments, back.loanPrepayments),
    }),
  };
}

/** Carries an edited transaction's amount and date over to its contribution or prepayment. */
function syncLinkedRows(state: LinkedState, tx: Transaction): Partial<LinkedState> {
  const follow = <T extends { transactionId?: string; amount: number; date: string }>(row: T): T =>
    row.transactionId === tx.id ? { ...row, amount: tx.amount, date: tx.date } : row;
  const hasContribution = state.goalContributions.some((c) => c.transactionId === tx.id);
  const hasPrepayment = state.loanPrepayments.some((p) => p.transactionId === tx.id);
  const loanPrepayments = hasPrepayment ? state.loanPrepayments.map(follow) : [];
  return {
    ...(hasContribution && { goalContributions: state.goalContributions.map(follow) }),
    ...(hasPrepayment && {
      loanPrepayments,
      recurring: syncLoanRules(state.recurring, state.loans, loanPrepayments),
    }),
  };
}

function missingFrom<T extends { id: string }>(existing: T[], rows: T[]): T[] {
  return rows.filter((row) => !existing.some((e) => e.id === row.id));
}

/** The transaction removed together with a deleted prepayment, by prepayment id, for undo. */
const removedPrepaymentTransactions = new Map<string, Transaction>();

/** Whether the app is in transactions-only mode, where no account balance is maintained. */
function isExpenseTracker(): boolean {
  return useFinanceStore.getState().settings.trackingMode === 'transactions';
}

/**
 * `applyBalanceDelta` that stands down in transactions-only mode. Every balance write in the store
 * goes through this, so the mode is one check rather than one per action. The balances left
 * behind are stale, not wrong: `updateSettings` recomputes them from the transactions when the
 * user returns to full mode.
 */
function applyBalanceDelta(
  accounts: Account[],
  tx: Parameters<typeof applyBalanceDeltaToAccounts>[1],
  direction: 1 | -1,
): Account[] {
  return isExpenseTracker() ? accounts : applyBalanceDeltaToAccounts(accounts, tx, direction);
}

/** An edit that changes what happened takes the links with it that were only true of the old row. */
function withoutStaleLinks(original: Transaction, updated: Transaction): Transaction {
  const next = { ...updated };
  const moved =
    next.amount !== original.amount ||
    next.type !== original.type ||
    next.accountId !== original.accountId ||
    next.toAccountId !== original.toAccountId;
  // It no longer says what the bank's line said, so it has to be checked again.
  if (moved) delete next.clearedFor;
  if (next.type !== 'income' || next.refundOf === undefined) delete next.refundOf;
  return next;
}

/**
 * Swap one transaction for an edited copy, reversing the original's balance delta and applying
 * the edit's. The single balance-safe edit path — shared by `updateTransaction` and the settled
 * branch of `updateDebtEntry`.
 */
function replaceTransaction(
  state: { transactions: Transaction[]; accounts: Account[] },
  original: Transaction,
  updated: Transaction,
): { transactions: Transaction[]; accounts: Account[] } {
  const afterReverse = applyBalanceDelta(state.accounts, original, -1);
  const next = withoutStaleLinks(original, updated);
  return {
    transactions: state.transactions.map((t) => (t.id === original.id ? next : t)),
    accounts: applyBalanceDelta(afterReverse, next, 1),
  };
}

function generateUUID(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  // RFC4122 v4 fallback
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Adds the incoming rows this device does not have. On a shared id the row here stays: rows carry no
 * edit time, and a backup is by nature the older copy.
 */
function mergeById<T extends { id: string }>(existing: T[], incoming: T[] | undefined): T[] {
  if (!incoming) return existing;
  const byId = new Map(existing.map((row) => [row.id, row]));
  for (const row of incoming) if (!byId.has(row.id)) byId.set(row.id, row);
  return Array.from(byId.values());
}

/** `addBudget` allows one budget per scope, so a merge must not bring in a second one. */
function mergeBudgets(existing: Budget[], incoming: Budget[] | undefined): Budget[] {
  const scopes = new Set(existing.map(budgetScopeKey));
  return mergeById(
    existing,
    incoming?.filter((b) => !scopes.has(budgetScopeKey(b))),
  );
}

/**
 * One snapshot per financial month. Merging two devices' backups can bring in a second
 * snapshot for a month that already has one; the later capture wins, since it was taken with
 * more of that month's transactions actually recorded.
 */
function dedupeSnapshotsByPeriod(snapshots: NetWorthSnapshot[]): NetWorthSnapshot[] {
  const byPeriod = new Map<string, NetWorthSnapshot>();
  for (const snapshot of snapshots) {
    const existing = byPeriod.get(snapshot.periodKey);
    if (!existing || snapshot.createdAt > existing.createdAt) {
      byPeriod.set(snapshot.periodKey, snapshot);
    }
  }
  return Array.from(byPeriod.values()).sort((a, b) => a.periodKey.localeCompare(b.periodKey));
}

const defaultState = {
  accounts: [] as Account[],
  transactions: [] as Transaction[],
  categories: defaultCategories,
  labels: defaultLabels,
  budgets: [] as Budget[],
  recurring: [] as RecurringTransaction[],
  templates: [] as TransactionTemplate[],
  goals: [] as Goal[],
  goalContributions: [] as GoalContribution[],
  people: [] as Person[],
  debtEntries: [] as DebtEntry[],
  netWorthSnapshots: [] as NetWorthSnapshot[],
  loans: [] as Loan[],
  loanPrepayments: [] as LoanPrepayment[],
  settings: defaultSettings,
  isHydrated: false,
  lastLocalBackupAt: null as string | null,
  // `null`, not absent: the merge between two windows only looks at keys that are there.
  syncLink: null as FinanceStore['syncLink'],
};

export const useFinanceStore = create<FinanceStore>()(
  persist(
    (set, get) => ({
      ...defaultState,

      setHydrated: (hydrated) => set({ isHydrated: hydrated }),

      setLastLocalBackupAt: (date) => set({ lastLocalBackupAt: date }),

      addAccount: (accountData) => {
        const account: Account = {
          ...accountData,
          name: cleanText(accountData.name, MAX_NAME_LENGTH),
          // A brand-new account has no transactions, so the balance the user typed *is*
          // the opening balance.
          openingBalance: accountData.balance,
          id: generateUUID(),
          createdAt: new Date().toISOString(),
        };
        set((state) => ({ accounts: [...state.accounts, account] }));
        return account.id;
      },

      updateAccount: (id, updates) => {
        set((state) => {
          const target = state.accounts.find((a) => a.id === id);
          if (!target) return state;

          const next = { ...target, ...updates };

          // Editing the balance is a statement about the *current* balance, so shift the
          // opening balance by the same amount to keep
          // `balance === openingBalance + Σ deltas` true.
          if (
            updates.balance !== undefined &&
            updates.openingBalance === undefined &&
            updates.balance !== target.balance
          ) {
            const delta = sumTransactionDeltas(state.transactions).get(id) ?? 0;
            next.openingBalance = roundMoney(updates.balance - delta);
          }

          return { accounts: state.accounts.map((a) => (a.id === id ? next : a)) };
        });
      },

      setAccountArchived: (id, archived) => {
        set((state) => ({
          accounts: state.accounts.map((a) => {
            if (a.id !== id) return a;
            if (archived) return { ...a, archivedAt: new Date().toISOString() };
            if (!a.archivedAt) return a;
            // Drop the key rather than setting it undefined, so a reopened account
            // serializes identically to one that was never archived.
            const reopened = { ...a };
            delete reopened.archivedAt;
            return reopened;
          }),
        }));
      },

      deleteAccount: (id) => {
        // An open deposit has to pay out somewhere — refuse rather than orphan its maturity.
        if (accountDeleteBlockers(get().accounts, id).length > 0) return false;
        set((state) => {
          const removed = state.transactions.filter(
            (t) => t.accountId === id || t.toAccountId === id,
          );

          // Reverse each removed transaction before dropping it, otherwise the *other*
          // side of a transfer keeps a balance it no longer has any transaction for.
          let accounts = state.accounts;
          for (const tx of removed) accounts = applyBalanceDelta(accounts, tx, -1);

          // A loan's EMI has nowhere to be paid from without this account — same fate as the
          // recurring rule below, which it is paired with.
          const orphanedLoanIds = new Set(
            state.loans.filter((l) => l.accountId === id).map((l) => l.id),
          );

          return {
            accounts: accounts.filter((a) => a.id !== id),
            transactions: state.transactions.filter(
              (t) => t.accountId !== id && t.toAccountId !== id,
            ),
            // A transfer rule pointing at the deleted account can never fire again either.
            recurring: state.recurring.filter((r) => r.accountId !== id && r.toAccountId !== id),
            // A template needs its account to add anything.
            templates: state.templates.filter((t) => t.accountId !== id && t.toAccountId !== id),
            loans: state.loans.filter((l) => l.accountId !== id),
            loanPrepayments: state.loanPrepayments.filter((p) => !orphanedLoanIds.has(p.loanId)),
            // The link is informational only — drop it rather than leave a goal pointing at
            // an account that no longer exists.
            goals: state.goals.map((g) => {
              if (g.linkedAccountId !== id) return g;
              const next = { ...g };
              delete next.linkedAccountId;
              return next;
            }),
          };
        });
        return true;
      },

      addDeposit: ({ type, name, color, terms, deductPast }) => {
        const now = new Date();
        const createdAt = now.toISOString();
        const accountId = generateUUID();
        const state = get();

        if (type === 'fd') {
          // An FD that started before today was funded in the past: either post the funding
          // transfer from the linked account, or treat the money as already sitting in the FD.
          const startedInPast = new Date(terms.startDate) < startOfDay(now);
          const alreadyFunded = startedInPast && !deductPast;
          const account: Account = {
            id: accountId,
            name,
            type,
            color,
            icon: 'vault',
            balance: alreadyFunded ? terms.amount : 0,
            // Otherwise the money arrives through the funding transfer below, so the deposit
            // starts empty and its balance stays derivable.
            openingBalance: alreadyFunded ? terms.amount : 0,
            createdAt,
            deposit: { ...terms, compounding: terms.compounding ?? 'quarterly' },
          };
          if (alreadyFunded) {
            set((s) => ({ accounts: [...s.accounts, account] }));
            return accountId;
          }
          const funding: Transaction = {
            id: generateUUID(),
            type: 'transfer',
            amount: terms.amount,
            accountId: terms.linkedAccountId,
            toAccountId: accountId,
            categoryId: transferCategoryId(state.categories),
            date: terms.startDate,
            note: `Fixed deposit — ${name}`,
            labels: [],
            createdAt,
          };
          set((s) => ({
            accounts: applyBalanceDelta([...s.accounts, account], funding, 1),
            transactions: [funding, ...s.transactions],
          }));
          return accountId;
        }

        const recurring: RecurringTransaction = {
          id: generateUUID(),
          type: 'transfer',
          amount: terms.amount,
          accountId: terms.linkedAccountId,
          toAccountId: accountId,
          categoryId: transferCategoryId(state.categories),
          note: `RD installment — ${name}`,
          labels: [],
          frequency: 'monthly',
          startDate: terms.startDate,
          maxOccurrences: terms.tenureMonths,
          occurrenceCount: 0,
          lastRunDate: null,
          createdAt,
        };

        // Installments already paid before the RD was entered: either let `processRecurring`
        // post them from the linked account, or treat them as money already sitting in the RD.
        let openingBalance = 0;
        if (!deductPast) {
          const paid = rdInstallmentsOnOrBefore({ ...terms }, now);
          if (paid > 0) {
            openingBalance = roundMoney(terms.amount * paid);
            recurring.occurrenceCount = paid;
            recurring.lastRunDate = lastOccurrenceOnOrBefore(recurring, now)?.toISOString() ?? null;
          }
        }

        const account: Account = {
          id: accountId,
          name,
          type,
          color,
          icon: 'calendar-clock',
          balance: openingBalance,
          openingBalance,
          createdAt,
          deposit: { ...terms, recurringId: recurring.id },
        };
        set((s) => ({
          accounts: [...s.accounts, account],
          recurring: [...s.recurring, recurring],
        }));
        return accountId;
      },

      updateDeposit: (id, { name, color, ...termUpdates }) => {
        set((state) => {
          const target = state.accounts.find((a) => a.id === id);
          if (!target?.deposit) return state;
          const next: Account = {
            ...target,
            ...(name !== undefined ? { name } : {}),
            ...(color !== undefined ? { color } : {}),
            deposit: {
              ...target.deposit,
              ...(termUpdates.interestRate !== undefined
                ? { interestRate: termUpdates.interestRate }
                : {}),
              ...(target.type === 'fd' && termUpdates.compounding
                ? { compounding: termUpdates.compounding }
                : {}),
              ...(target.type === 'fd' && termUpdates.maturityDate
                ? { maturityDate: termUpdates.maturityDate }
                : {}),
            },
          };
          const ruleId = target.deposit.recurringId;
          return {
            accounts: state.accounts.map((a) => (a.id === id ? next : a)),
            // Keep the installment rule's note in step with a rename.
            recurring:
              ruleId && name !== undefined
                ? state.recurring.map((r) =>
                    r.id === ruleId ? { ...r, note: `RD installment — ${name}` } : r,
                  )
                : state.recurring,
          };
        });
      },

      processMaturities: () => {
        const state = get();
        const due = planMaturities(state.accounts, new Date());
        if (due.length === 0) return [];

        const createdAt = new Date().toISOString();
        const interestCat = interestCategoryId(state.categories);
        const transferCat = transferCategoryId(state.categories);
        const posted: Transaction[] = [];
        const matured = new Map<string, Account>();
        const pausedRuleIds = new Set<string>();
        // Another device may have posted these already (sync, or a merged backup).
        const existingIds = new Set(state.transactions.map((t) => t.id));

        for (const account of due) {
          const terms = account.deposit!;
          const maturedAt = depositMaturityDate(account)!.toISOString();
          const interestId = sharedId(`maturity:${account.id}:interest`);
          const payoutId = sharedId(`maturity:${account.id}:payout`);
          // Pay out whatever the deposit holds once interest lands — the maturity amount when
          // every installment was made, and never leaving a stray balance behind if not.
          // The book balance isn't maintained in transactions-only mode, so derive what the deposit
          // holds from its opening balance and transactions — the same figure, by definition.
          const held = isExpenseTracker()
            ? roundMoney(
                account.openingBalance +
                  (sumTransactionDeltas(state.transactions).get(account.id) ?? 0),
              )
            : account.balance;
          // With sync on, archived with nothing left in it was closed by hand: nothing to earn or pay,
          // or a device that had not heard would pay it again. A ledger that never syncs is as before.
          // Interest already in the ledger is already part of what the deposit holds.
          const closed = !!state.syncLink && !!account.archivedAt && held <= 0;
          const interest =
            existingIds.has(interestId) || closed
              ? 0
              : roundMoney(depositMaturityAmount(account) - depositInvested(account));
          if (interest > 0) {
            posted.push({
              id: interestId,
              type: 'income',
              amount: interest,
              accountId: account.id,
              categoryId: interestCat,
              date: maturedAt,
              note: `Interest — ${account.name}`,
              labels: [],
              createdAt,
            });
          }
          const payout = roundMoney(held + Math.max(0, interest));
          if (payout > 0 && !existingIds.has(payoutId)) {
            posted.push({
              id: payoutId,
              type: 'transfer',
              amount: payout,
              accountId: account.id,
              toAccountId: terms.linkedAccountId,
              categoryId: transferCat,
              date: maturedAt,
              note: `Maturity — ${account.name}`,
              labels: [],
              createdAt,
            });
          }
          if (terms.recurringId) pausedRuleIds.add(terms.recurringId);
          matured.set(account.id, {
            ...account,
            archivedAt: maturedAt,
            deposit: { ...terms, maturedAt },
          });
        }

        set((s) => {
          let accounts = s.accounts.map((a) => {
            const done = matured.get(a.id);
            // Carry over the live balance — `matured` holds a snapshot from before this set.
            return done ? { ...done, balance: a.balance } : a;
          });
          for (const tx of posted) accounts = applyBalanceDelta(accounts, tx, 1);
          return {
            accounts,
            transactions: [...posted, ...s.transactions],
            recurring: s.recurring.map((r) =>
              pausedRuleIds.has(r.id) && !r.pausedAt ? { ...r, pausedAt: createdAt } : r,
            ),
          };
        });

        return posted;
      },

      recomputeBalances: () => {
        const before = get().accounts;
        const after = recomputeAccountBalances(before, get().transactions);
        const result = diffBalances(before, after);
        if (result.changed > 0) set({ accounts: after });
        return result;
      },

      addTransaction: (txData) => {
        const transaction: Transaction = {
          ...txData,
          note: cleanText(txData.note ?? '', MAX_NOTE_LENGTH),
          id: generateUUID(),
          createdAt: new Date().toISOString(),
        };

        set((state) => ({
          transactions: [transaction, ...state.transactions],
          accounts: applyBalanceDelta(state.accounts, transaction, 1),
        }));
        return transaction.id;
      },

      updateTransaction: (id, updates) => {
        set((state) => {
          const originalTx = state.transactions.find((t) => t.id === id);
          if (!originalTx) return state;

          const updatedTx = { ...originalTx, ...updates };
          // A settlement transaction and its "Settled up" entry are one event: an edited amount
          // or date carries over to the entry (keeping its direction) in this same `set`, so the
          // two can never disagree — and nothing here calls back into `updateDebtEntry`.
          const synced =
            updatedTx.amount !== originalTx.amount ||
            updatedTx.date !== originalTx.date ||
            updatedTx.type !== originalTx.type;
          const linked = synced
            ? state.debtEntries.some((e) => e.settledTransactionId === id)
            : false;

          return {
            ...replaceTransaction(state, originalTx, updatedTx),
            ...(linked && {
              debtEntries: state.debtEntries.map((e) =>
                e.settledTransactionId === id
                  ? {
                      ...e,
                      // The direction follows the money: receiving a settlement (income) closes
                      // what they owed you (entry < 0); paying one (expense) closes what you
                      // owed them (entry > 0). Anything else keeps the entry's own sign.
                      amount:
                        (updatedTx.type === 'income'
                          ? -1
                          : updatedTx.type === 'expense'
                            ? 1
                            : Math.sign(e.amount || 1)) * Math.abs(updatedTx.amount),
                      date: updatedTx.date,
                    }
                  : e,
              ),
            }),
            ...(synced && syncLinkedRows(state, updatedTx)),
          };
        });
      },

      deleteTransaction: (id) => {
        const tx = get().transactions.find((t) => t.id === id);
        if (!tx) return null;

        // A settlement and its "Settled up" entry, a prepayment and its loan, a goal-funding
        // charge and its contribution: each pair is one event, so deleting the money must not
        // leave the other half standing.
        set((state) => ({
          transactions: state.transactions.filter((t) => t.id !== id),
          accounts: applyBalanceDelta(state.accounts, tx, -1),
          ...removeLinkedRows(state, new Set([id])),
        }));
        return tx;
      },

      restoreTransaction: (transaction) => {
        set((state) => {
          // Guard against a double undo re-applying the delta twice.
          if (state.transactions.some((t) => t.id === transaction.id)) return state;

          return {
            transactions: [transaction, ...state.transactions],
            accounts: applyBalanceDelta(state.accounts, transaction, 1),
            ...restoreLinkedRows(state, [transaction.id]),
          };
        });
      },

      bulkDeleteTransactions: (ids) => {
        const idSet = new Set(ids);
        const removed = get().transactions.filter((t) => idSet.has(t.id));
        if (removed.length === 0) return [];

        set((state) => {
          let accounts = state.accounts;
          for (const tx of removed) accounts = applyBalanceDelta(accounts, tx, -1);
          return {
            transactions: state.transactions.filter((t) => !idSet.has(t.id)),
            accounts,
            ...removeLinkedRows(state, idSet),
          };
        });
        return removed;
      },

      restoreTransactions: (transactions) => {
        set((state) => {
          const existingIds = new Set(state.transactions.map((t) => t.id));
          // Guard against a double undo re-applying deltas twice.
          const toRestore = transactions.filter((t) => !existingIds.has(t.id));
          if (toRestore.length === 0) return state;

          let accounts = state.accounts;
          for (const tx of toRestore) accounts = applyBalanceDelta(accounts, tx, 1);
          return {
            transactions: [...toRestore, ...state.transactions],
            accounts,
            ...restoreLinkedRows(
              state,
              toRestore.map((t) => t.id),
            ),
          };
        });
      },

      bulkRecategorize: (ids, categoryId) => {
        const idSet = new Set(ids);
        const category = get().categories.find((c) => c.id === categoryId);
        if (!category) return 0;
        let changed = 0;
        set((state) => ({
          transactions: state.transactions.map((t) => {
            // A transfer keeps its neutral category, and a category only lands on a row whose
            // type it is valid for — the same guard the transaction form's picker uses, so a
            // mixed selection can't file an income under "Groceries" or a transfer under
            // "Food". Unlike the rule engine, an explicit bulk move does flatten a split row
            // onto the chosen category — the user picked it for exactly those rows.
            if (!idSet.has(t.id) || t.type === 'transfer') return t;
            if (!isCategoryValidForType(category, t.type)) return t;
            if (t.categoryId === categoryId && !t.splits) return t;
            changed += 1;
            return { ...t, categoryId, splits: undefined };
          }),
        }));
        return changed;
      },

      bulkAddLabel: (ids, labelId) => {
        const idSet = new Set(ids);
        set((state) => ({
          transactions: state.transactions.map((t) =>
            idSet.has(t.id) && !t.labels.includes(labelId)
              ? { ...t, labels: [...t.labels, labelId] }
              : t,
          ),
        }));
      },

      bulkAddTransactions: (rows) => {
        if (rows.length === 0) return [];
        const createdAt = new Date().toISOString();
        const newTxns: Transaction[] = rows.map((row) => ({
          ...row,
          id: generateUUID(),
          createdAt,
        }));
        set((state) => {
          let accounts = state.accounts;
          for (const tx of newTxns) accounts = applyBalanceDelta(accounts, tx, 1);
          return {
            transactions: [...newTxns, ...state.transactions],
            accounts,
          };
        });
        return newTxns.map((t) => t.id);
      },

      setCleared: (ids, accountId, cleared) => {
        const idSet = new Set(ids);
        set((state) => ({
          transactions: state.transactions.map((t) =>
            idSet.has(t.id) && (t.accountId === accountId || t.toAccountId === accountId)
              ? withCleared(t, accountId, cleared)
              : t,
          ),
        }));
      },

      addValuation: (accountId, valuation) => {
        set((state) => ({
          accounts: state.accounts.map((a) =>
            a.id === accountId && a.type === 'investment'
              ? {
                  ...a,
                  investment: {
                    kind: a.investment?.kind ?? 'other',
                    valuations: withValuation(a.investment?.valuations ?? [], valuation),
                  },
                }
              : a,
          ),
        }));
      },

      deleteValuation: (accountId, date) => {
        set((state) => ({
          accounts: state.accounts.map((a) =>
            a.id === accountId && a.investment
              ? {
                  ...a,
                  investment: {
                    ...a.investment,
                    valuations: a.investment.valuations.filter((v) => v.date !== date),
                  },
                }
              : a,
          ),
        }));
      },

      addCategory: (categoryData) => {
        const category: Category = {
          ...categoryData,
          id: generateUUID(),
        };
        set((state) => ({ categories: [...state.categories, category] }));
      },

      updateCategory: (id, updates) => {
        set((state) => ({
          categories: state.categories.map((c) => (c.id === id ? { ...c, ...updates } : c)),
        }));
      },

      deleteCategory: (id) => {
        // Transfer is what every transfer is filed under, and Miscellaneous is the catch-all
        // every deleted category's rows fall back to — losing either leaves nowhere safe to
        // put them, so both are permanent.
        if (isProtectedCategory(id)) return;
        set((state) => {
          const remaining = state.categories.filter((c) => c.id !== id);

          // Rows pointing at a deleted category would otherwise render as "Unknown" and
          // silently vanish from the spending charts. Reassign them to the catch-all — never
          // to Transfer, which is valid for transfers only.
          const fallbackId =
            remaining.find((c) => c.id === MISC_CATEGORY_ID)?.id ??
            remaining.find((c) => c.type === 'both' && c.id !== TRANSFER_CATEGORY_ID)?.id ??
            MISC_CATEGORY_ID;

          return {
            categories: remaining,
            budgets: state.budgets.filter((b) => b.categoryId !== id),
            transactions: state.transactions.map((t) =>
              reassignTransactionCategory(t, id, fallbackId),
            ),
            recurring: state.recurring.map((r) =>
              r.categoryId === id ? { ...r, categoryId: fallbackId } : r,
            ),
            loans: state.loans.map((l) =>
              l.categoryId === id ? { ...l, categoryId: fallbackId } : l,
            ),
            templates: state.templates.map((t) => reassignTransactionCategory(t, id, fallbackId)),
          };
        });
      },

      addLabel: (labelData) => {
        const label: Label = {
          ...labelData,
          id: generateUUID(),
        };
        set((state) => ({ labels: [...state.labels, label] }));
      },

      updateLabel: (id, updates) => {
        set((state) => ({
          labels: state.labels.map((l) => (l.id === id ? { ...l, ...updates } : l)),
        }));
      },

      deleteLabel: (id) => {
        set((state) => {
          const anyHasLabel = state.transactions.some((t) => t.labels.includes(id));
          return {
            labels: state.labels.filter((l) => l.id !== id),
            transactions: anyHasLabel
              ? state.transactions.map((t) =>
                  t.labels.includes(id)
                    ? { ...t, labels: t.labels.filter((lId) => lId !== id) }
                    : t,
                )
              : state.transactions,
            templates: state.templates.map((t) =>
              t.labels.includes(id) ? { ...t, labels: t.labels.filter((lId) => lId !== id) } : t,
            ),
            // A label-scoped budget has nothing left to measure once its label is gone — it
            // would otherwise linger as an "Unknown label" card. Same cascade as categories.
            budgets: state.budgets.filter((b) => b.labelId !== id),
          };
        });
      },

      addBudget: (budgetData) => {
        const budget: Budget = {
          ...budgetData,
          id: generateUUID(),
          createdAt: new Date().toISOString(),
        };
        const scope = budgetScopeKey(budget);
        set((state) => ({
          // One limit per scope — a second budget for the same category, label, or "overall"
          // would double-count the same spending.
          budgets: [...state.budgets.filter((b) => budgetScopeKey(b) !== scope), budget],
        }));
      },

      updateBudget: (id, updates) => {
        set((state) => ({
          budgets: state.budgets.map((b) => (b.id === id ? { ...b, ...updates } : b)),
        }));
      },

      deleteBudget: (id) => {
        set((state) => ({ budgets: state.budgets.filter((b) => b.id !== id) }));
      },

      addRecurring: (ruleData) => {
        const rule: RecurringTransaction = {
          ...ruleData,
          lastRunDate: ruleData.lastRunDate ?? null,
          occurrenceCount: 0,
          id: generateUUID(),
          createdAt: new Date().toISOString(),
        };
        set((state) => ({ recurring: [...state.recurring, rule] }));
        return rule.id;
      },

      updateRecurring: (id, updates) => {
        set((state) => ({
          recurring: state.recurring.map((r) => (r.id === id ? { ...r, ...updates } : r)),
        }));
      },

      setRecurringPaused: (id, paused, { skipMissed = false } = {}) => {
        set((state) => ({
          recurring: state.recurring.map((r) => {
            if (r.id !== id) return r;
            if (paused) return { ...r, pausedAt: new Date().toISOString() };
            const resumed = withoutPause(r);
            if (!skipMissed) return resumed;
            const isLoanRule = state.loans.some((l) => l.recurringId === id);
            return skipMissedOccurrences(resumed, new Date(), isLoanRule);
          }),
        }));
      },

      deleteRecurring: (id) => {
        set((state) => ({ recurring: state.recurring.filter((r) => r.id !== id) }));
      },

      processRecurring: () => {
        const state = get();
        // Loans changed before rules followed their prepayments still have over-long ones.
        const rules = syncLoanRules(state.recurring, state.loans, state.loanPrepayments);
        const plan = planRecurring(
          rules,
          state.accounts.map((a) => a.id),
          new Date(),
        );
        if (plan.occurrences.length === 0) {
          if (rules !== state.recurring) set({ recurring: rules });
          return [];
        }

        const generatedByRule = new Map<string, number>();
        const amountOf = (rule: RecurringTransaction): number => {
          const nth = (generatedByRule.get(rule.id) ?? 0) + 1;
          generatedByRule.set(rule.id, nth);
          const loan = state.loans.find((l) => l.recurringId === rule.id);
          return loan
            ? loanInstallmentAmount(
                loan,
                state.loanPrepayments,
                rule.occurrenceCount + nth,
                rule.amount,
              )
            : rule.amount;
        };

        const createdAt = new Date().toISOString();
        const planned: Transaction[] = plan.occurrences.map(({ rule, date }) => ({
          id: sharedId(`rule:${rule.id}:${indiaDate(date)}`),
          type: rule.type,
          amount: amountOf(rule),
          accountId: rule.accountId,
          categoryId: rule.categoryId,
          date: date.toISOString(),
          note: rule.note,
          labels: [...rule.labels],
          createdAt,
          recurringId: rule.id,
          ...(rule.merchant ? { merchant: rule.merchant } : {}),
          ...(rule.type === 'transfer' && rule.toAccountId
            ? { toAccountId: rule.toAccountId }
            : {}),
        }));
        // An occurrence another device already posted is not posted again; the rule still advances.
        const existingIds = new Set(state.transactions.map((t) => t.id));
        const newTxns = planned.filter((t) => {
          if (existingIds.has(t.id)) return false;
          existingIds.add(t.id);
          return true;
        });
        const added = new Set(newTxns);

        set((s) => {
          let accounts = s.accounts;
          for (const tx of newTxns) accounts = applyBalanceDelta(accounts, tx, 1);

          // Auto-funding: a rule linked to a goal posts a matching contribution alongside its
          // transaction, so the goal's own ledger stays current without a manual entry each
          // time. Skipped if the goal has since been deleted — `deleteGoal` clears the link,
          // but a stale one from a backup restore must not resurrect a contribution to nothing.
          const goalIds = new Set(s.goals.map((g) => g.id));
          const contributionIds = new Set(s.goalContributions.map((c) => c.id));
          const newContributions: GoalContribution[] = plan.occurrences.flatMap(
            ({ rule, date }, i) => {
              const id = sharedId(`rule-contribution:${rule.id}:${indiaDate(date)}`);
              if (!rule.goalId || !goalIds.has(rule.goalId)) return [];
              if (!added.has(planned[i]) || contributionIds.has(id)) return [];
              return [
                {
                  id,
                  goalId: rule.goalId,
                  amount: rule.amount,
                  date: date.toISOString(),
                  note: rule.note,
                  transactionId: planned[i].id,
                  createdAt,
                },
              ];
            },
          );

          // A loan whose last installment was just posted is paid off.
          let loanState = { loans: s.loans, recurring: plan.rules };
          for (const loan of s.loans) {
            const rule = plan.rules.find((r) => r.id === loan.recurringId);
            if (
              !loan.closedAt &&
              rule?.maxOccurrences !== undefined &&
              generatedByRule.has(rule.id) &&
              rule.occurrenceCount >= rule.maxOccurrences
            ) {
              loanState = closeLoan(loanState, loan.id, createdAt);
            }
          }

          return {
            transactions: [...newTxns, ...s.transactions],
            accounts,
            ...loanState,
            ...(newContributions.length > 0
              ? { goalContributions: [...newContributions, ...s.goalContributions] }
              : {}),
          };
        });

        return newTxns;
      },

      addTemplate: (templateData) => {
        const template: TransactionTemplate = {
          ...templateData,
          id: generateUUID(),
          createdAt: new Date().toISOString(),
        };
        set((state) => ({ templates: [...state.templates, template] }));
        return template.id;
      },

      updateTemplate: (id, updates) => {
        set((state) => ({
          templates: state.templates.map((t) => (t.id === id ? { ...t, ...updates } : t)),
        }));
      },

      deleteTemplate: (id) => {
        set((state) => ({ templates: state.templates.filter((t) => t.id !== id) }));
      },

      addGoal: (goalData) => {
        const goal: Goal = {
          ...goalData,
          name: cleanText(goalData.name, MAX_NAME_LENGTH),
          id: generateUUID(),
          createdAt: new Date().toISOString(),
        };
        set((state) => ({ goals: [...state.goals, goal] }));
        return goal.id;
      },

      updateGoal: (id, updates) => {
        set((state) => ({
          goals: state.goals.map((g) => (g.id === id ? { ...g, ...updates } : g)),
        }));
      },

      deleteGoal: (id) => {
        set((state) => ({
          goals: state.goals.filter((g) => g.id !== id),
          goalContributions: state.goalContributions.filter((c) => c.goalId !== id),
          // The rule itself is still useful without the goal — drop the link rather than the
          // rule, same convention as clearing `Goal.linkedAccountId` when an account is deleted.
          recurring: state.recurring.map((r) => {
            if (r.goalId !== id) return r;
            const next = { ...r };
            delete next.goalId;
            return next;
          }),
        }));
      },

      addContribution: (contributionData) => {
        // A withdrawal can't take out more than the goal holds — it would leave a negative balance.
        let amount = contributionData.amount;
        if (amount < 0) {
          const saved = get()
            .goalContributions.filter((c) => c.goalId === contributionData.goalId)
            .reduce((sum, c) => sum + c.amount, 0);
          amount = Math.max(amount, -Math.max(0, saved));
        }
        const contribution: GoalContribution = {
          ...contributionData,
          amount,
          id: generateUUID(),
          createdAt: new Date().toISOString(),
        };
        set((state) => ({ goalContributions: [contribution, ...state.goalContributions] }));
        return contribution.id;
      },

      updateContribution: (id, updates) => {
        set((state) => {
          const entry = state.goalContributions.find((c) => c.id === id);
          if (!entry) return state;
          const next = { ...entry };
          if (updates.note !== undefined) next.note = cleanText(updates.note, MAX_NOTE_LENGTH);
          // One a rule posted takes its amount and date from its transaction.
          const own = !entry.transactionId;
          if (own && updates.date) next.date = updates.date;
          if (own && updates.amount !== undefined && Number.isFinite(updates.amount)) {
            const others = state.goalContributions
              .filter((c) => c.goalId === entry.goalId && c.id !== id)
              .reduce((sum, c) => sum + c.amount, 0);
            // Neither a withdrawal nor a smaller contribution may leave the goal below zero.
            const amount = roundMoney(Math.max(updates.amount, -others));
            if (amount !== 0) next.amount = amount;
          }
          return {
            goalContributions: state.goalContributions.map((c) => (c.id === id ? next : c)),
          };
        });
      },

      deleteContribution: (id) => {
        const contribution = get().goalContributions.find((c) => c.id === id);
        if (!contribution) return null;
        set((state) => ({
          goalContributions: state.goalContributions.filter((c) => c.id !== id),
        }));
        return contribution;
      },

      restoreContribution: (contribution) => {
        set((state) => {
          // Guard against a double undo re-inserting the same row twice.
          if (state.goalContributions.some((c) => c.id === contribution.id)) return state;
          return { goalContributions: [contribution, ...state.goalContributions] };
        });
      },

      addPerson: (personData) => {
        const person: Person = {
          ...personData,
          id: generateUUID(),
          createdAt: new Date().toISOString(),
        };
        set((state) => ({ people: [...state.people, person] }));
        return person.id;
      },

      updatePerson: (id, updates) => {
        set((state) => ({
          people: state.people.map((p) => (p.id === id ? { ...p, ...updates } : p)),
        }));
      },

      deletePerson: (id) => {
        set((state) => ({
          people: state.people.filter((p) => p.id !== id),
          debtEntries: state.debtEntries.filter((e) => e.personId !== id),
        }));
      },

      captureNetWorthSnapshots: () => {
        const state = get();
        // No maintained balances means no net worth to freeze.
        if (state.settings.trackingMode === 'transactions') return 0;
        const planned = planNetWorthSnapshots({
          accounts: state.accounts,
          transactions: state.transactions,
          snapshots: state.netWorthSnapshots,
          monthStartDay: normalizeMonthStartDay(state.settings.monthStartDay),
        });
        if (planned.length === 0) return 0;

        const createdAt = new Date().toISOString();
        const existingIds = new Set(state.netWorthSnapshots.map((s) => s.id));
        const snapshots: NetWorthSnapshot[] = planned
          .map((snapshot) => ({
            ...snapshot,
            id: sharedId(`snapshot:${snapshot.periodKey}`),
            createdAt,
          }))
          .filter((snapshot) => !existingIds.has(snapshot.id));
        set((s) => ({
          netWorthSnapshots: dedupeSnapshotsByPeriod([...s.netWorthSnapshots, ...snapshots]),
        }));
        return snapshots.length;
      },

      addDebtEntry: (entryData) => {
        const entry: DebtEntry = {
          ...entryData,
          id: generateUUID(),
          createdAt: new Date().toISOString(),
        };
        set((state) => ({ debtEntries: [entry, ...state.debtEntries] }));
        return entry.id;
      },

      deleteDebtEntry: (id) => {
        const entry = get().debtEntries.find((e) => e.id === id);
        if (!entry) return null;
        set((state) => {
          // A "Settle up" entry and the real transaction it created are one event: deleting
          // only the entry would leave the money moved but the debt re-opened, counting it
          // twice. Remove both atomically, and stash the transaction so undo restores both.
          const linked = entry.settledTransactionId
            ? state.transactions.find((t) => t.id === entry.settledTransactionId)
            : undefined;
          if (!linked) {
            return { debtEntries: state.debtEntries.filter((e) => e.id !== id) };
          }
          removedSettlementTransactions.set(entry.id, linked);
          return {
            debtEntries: state.debtEntries.filter((e) => e.id !== id),
            transactions: state.transactions.filter((t) => t.id !== linked.id),
            accounts: applyBalanceDelta(state.accounts, linked, -1),
          };
        });
        return entry;
      },

      updateDebtEntry: (id, updates) => {
        let changed = false;
        set((state) => {
          const entry = state.debtEntries.find((e) => e.id === id);
          if (!entry) return state;

          const next: DebtEntry = { ...entry };
          if (updates.note !== undefined) next.note = cleanText(updates.note, MAX_NOTE_LENGTH);
          if (updates.date !== undefined && updates.date) next.date = updates.date;
          if (
            updates.amount !== undefined &&
            Number.isFinite(updates.amount) &&
            roundMoney(updates.amount) !== 0
          ) {
            const amount = roundMoney(updates.amount);
            // A settled entry's direction is fixed by its transaction (income vs expense), so
            // only its magnitude can change; a plain entry may flip between owed and owing.
            next.amount = entry.settledTransactionId
              ? Math.sign(entry.amount || 1) * Math.abs(amount)
              : amount;
          }
          changed = true;

          const linked = entry.settledTransactionId
            ? state.transactions.find((t) => t.id === entry.settledTransactionId)
            : undefined;
          if (!linked) {
            return { debtEntries: state.debtEntries.map((e) => (e.id === id ? next : e)) };
          }
          // The entry and its real transaction are one event — move the money in the same `set`
          // through the same balance-safe path `updateTransaction` uses. The note stays on the
          // entry: the transaction's note is the user's to edit on its own screen.
          const updatedTx: Transaction = {
            ...linked,
            amount: Math.abs(next.amount),
            date: next.date,
          };
          return {
            debtEntries: state.debtEntries.map((e) => (e.id === id ? next : e)),
            ...replaceTransaction(state, linked, updatedTx),
          };
        });
        return changed;
      },

      restoreDebtEntry: (entry) => {
        set((state) => {
          // Guard against a double undo re-inserting the same row twice.
          if (state.debtEntries.some((e) => e.id === entry.id)) return state;
          const linked = removedSettlementTransactions.get(entry.id);
          removedSettlementTransactions.delete(entry.id);
          if (!linked || state.transactions.some((t) => t.id === linked.id)) {
            return { debtEntries: [entry, ...state.debtEntries] };
          }
          return {
            debtEntries: [entry, ...state.debtEntries],
            transactions: [linked, ...state.transactions],
            accounts: applyBalanceDelta(state.accounts, linked, 1),
          };
        });
      },

      addLoan: (loanData, { logPastEmis = false } = {}) => {
        const now = new Date();
        const createdAt = now.toISOString();
        const schedule = buildAmortizationSchedule({ ...loanData, prepayments: [] });
        const recurring: RecurringTransaction = {
          id: generateUUID(),
          type: 'expense',
          amount: loanTermsOn(loanData, parseISO(loanData.startDate)).emi,
          accountId: loanData.accountId,
          categoryId: loanData.categoryId,
          note: `EMI — ${loanData.name}`,
          labels: [],
          frequency: 'monthly',
          startDate: loanData.startDate,
          // The term itself caps the EMI at origination; early payoff instead pauses it via
          // `setLoanClosed`, since prepayments aren't something a recurring rule knows about.
          maxOccurrences: schedule.length || loanData.tenureMonths,
          occurrenceCount: 0,
          lastRunDate: null,
          createdAt,
        };
        // EMIs that already fell due before the loan was entered. By default they were paid
        // outside Finio: advance the rule past them (the RD "fold" pattern) so nothing is ever
        // back-posted. With `logPastEmis`, leave the rule's history empty and let
        // `processRecurring` post them as real transactions from the paying account.
        if (!logPastEmis) {
          const past = previewBackfill(recurring, [loanData.accountId], now).count;
          if (past > 0) {
            recurring.occurrenceCount = past;
            recurring.lastRunDate = lastOccurrenceOnOrBefore(recurring, now)?.toISOString() ?? null;
          }
        }
        const loan: Loan = {
          ...loanData,
          id: generateUUID(),
          recurringId: recurring.id,
          createdAt,
        };
        set((state) => ({
          loans: [...state.loans, loan],
          // Charges the EMI in force now, which a rate change may already have moved.
          recurring: [...state.recurring, ...syncLoanRules([recurring], [loan], [])],
        }));
        return loan.id;
      },

      updateLoan: (id, updates) => {
        set((state) => {
          const target = state.loans.find((l) => l.id === id);
          if (!target) return state;
          const next = { ...target, ...updates };

          // The EMI is derived from principal/rate/tenure, never stored — keep the linked
          // recurring rule's amount and destination in step with whatever changed.
          const recurring = next.recurringId
            ? state.recurring.map((r) =>
                r.id === next.recurringId
                  ? {
                      ...r,
                      amount: loanRuleAmount(next, r.occurrenceCount + 1),
                      accountId: next.accountId,
                      categoryId: next.categoryId,
                      startDate: next.startDate,
                      note: `EMI — ${next.name}`,
                      maxOccurrences: next.tenureMonths,
                    }
                  : r,
              )
            : state.recurring;

          const loans = state.loans.map((l) => (l.id === id ? next : l));
          return { loans, recurring: syncLoanRules(recurring, loans, state.loanPrepayments) };
        });
      },

      setLoanClosed: (id, closed) => {
        set((state) => {
          if (!state.loans.some((l) => l.id === id)) return state;
          if (closed) return closeLoan(state, id, new Date().toISOString());
          const reopened = reopenLoan(state, id);
          return {
            ...reopened,
            recurring: syncLoanRules(reopened.recurring, reopened.loans, state.loanPrepayments),
          };
        });
      },

      deleteLoan: (id) => {
        set((state) => {
          const target = state.loans.find((l) => l.id === id);
          return {
            loans: state.loans.filter((l) => l.id !== id),
            loanPrepayments: state.loanPrepayments.filter((p) => p.loanId !== id),
            recurring: target?.recurringId
              ? state.recurring.filter((r) => r.id !== target.recurringId)
              : state.recurring,
          };
        });
      },

      addLoanPrepayment: (prepaymentData) => {
        const loan = get().loans.find((l) => l.id === prepaymentData.loanId);
        if (!loan) return null;
        const owed = maxPrepayment(loanScheduleInput(loan, get().loanPrepayments));
        const amount = roundMoney(Math.min(prepaymentData.amount, owed));
        if (amount <= 0) return null;
        const createdAt = new Date().toISOString();
        const transaction: Transaction = {
          id: generateUUID(),
          type: 'expense',
          amount,
          accountId: loan.accountId,
          categoryId: loan.categoryId,
          date: prepaymentData.date,
          note: prepaymentData.note.trim() || `Prepayment — ${loan.name}`,
          labels: [],
          createdAt,
        };
        const prepayment: LoanPrepayment = {
          ...prepaymentData,
          amount,
          id: generateUUID(),
          transactionId: transaction.id,
          createdAt,
        };
        set((state) => {
          const loanPrepayments = [prepayment, ...state.loanPrepayments];
          return {
            transactions: [transaction, ...state.transactions],
            accounts: applyBalanceDelta(state.accounts, transaction, 1),
            loanPrepayments,
            // Clearing the whole balance finishes the loan, same as closing it by hand.
            ...afterPrepaymentsAdded(state, loanPrepayments, [prepayment]),
          };
        });
        return prepayment.id;
      },

      deleteLoanPrepayment: (id) => {
        const prepayment = get().loanPrepayments.find((p) => p.id === id);
        if (!prepayment) return null;
        // The prepayment and the money that left the account are one event, so both go. Deleting
        // the transaction takes the prepayment with it.
        const transaction = prepayment.transactionId
          ? get().deleteTransaction(prepayment.transactionId)
          : null;
        if (transaction) {
          removedPrepaymentTransactions.set(id, transaction);
          return prepayment;
        }
        set((state) => {
          const loanPrepayments = state.loanPrepayments.filter((p) => p.id !== id);
          return {
            loanPrepayments,
            ...afterPrepaymentsRemoved(state, loanPrepayments, [prepayment]),
          };
        });
        return prepayment;
      },

      restoreLoanPrepayment: (prepayment) => {
        const transaction = removedPrepaymentTransactions.get(prepayment.id);
        removedPrepaymentTransactions.delete(prepayment.id);
        if (transaction) get().restoreTransaction(transaction);
        set((state) => {
          // Restoring the transaction brings the prepayment back; also guards a double undo.
          if (state.loanPrepayments.some((p) => p.id === prepayment.id)) return state;
          const loanPrepayments = [prepayment, ...state.loanPrepayments];
          return {
            loanPrepayments,
            ...afterPrepaymentsAdded(state, loanPrepayments, [prepayment]),
          };
        });
      },

      updateSettings: (updates) => {
        const returningToFull =
          updates.trackingMode === 'full' && get().settings.trackingMode === 'transactions';
        set((state) => ({
          settings: { ...state.settings, ...updates },
        }));
        // Balances were left alone while tracking only expenses — rebuild them now.
        if (returningToFull) get().recomputeBalances();
      },

      switchToFullMode: (currentBalances) => {
        set((state) => {
          // What the user typed is the balance today, so upcoming transactions are not in it yet.
          const now = new Date();
          const deltas = sumTransactionDeltas(
            state.transactions.filter((t) => !isUpcoming(t, now)),
          );
          const accounts = state.accounts.map((a) => {
            const entered = currentBalances[a.id];
            if (entered === undefined) return a;
            return { ...a, openingBalance: roundMoney(entered - (deltas.get(a.id) ?? 0)) };
          });
          return {
            settings: { ...state.settings, trackingMode: 'full' as const },
            accounts: recomputeAccountBalances(accounts, state.transactions),
          };
        });
      },

      setSyncLink: (syncLink) => set({ syncLink }),

      bumpSyncGen: () =>
        set((state) =>
          state.syncLink ? { syncLink: { ...state.syncLink, gen: state.syncLink.gen + 1 } } : state,
        ),

      applySync: (pulled, base, options) => {
        let merged!: MergeResult;
        let changed = false;
        // One `set`, so nothing can be recorded between reading the ledger and writing it.
        set((state) => {
          // Emptied and refilled in one write: if it can't be saved, the old ledger is still
          // the one on disk.
          const emptied = options?.replace ? emptyCollections() : null;
          const from = { ...state, ...emptied };
          merged = mergeSync(ledgerToRecords(from), base, pulled);
          let patch = applyToLedger(from, merged.upserts, merged.removals);
          // A device joining shows categories and labels as the ledger they came from does.
          if (options?.joining) {
            const next = { ...from, ...patch };
            const at = (key: string) => positionOf(merged.base[key]?.data);
            const categories = arrangeByPosition('categories', next.categories, at);
            const labels = arrangeByPosition('labels', next.labels, at);
            const moved = <T>(a: T[], b: T[]) => a.some((row, i) => row !== b[i]);
            if (moved(categories, next.categories)) patch = { ...patch, categories };
            if (moved(labels, next.labels)) patch = { ...patch, labels };
          }
          if (!patch && !emptied) return state;
          changed = true;
          const next = { ...from, ...patch };
          return {
            ...emptied,
            ...patch,
            recurring: syncLoanRules(next.recurring, next.loans, next.loanPrepayments),
            accounts:
              next.settings.trackingMode === 'transactions'
                ? next.accounts
                : recomputeAccountBalances(next.accounts, next.transactions),
            syncLink: state.syncLink && { ...state.syncLink, gen: state.syncLink.gen + 1 },
          };
        });
        return { base: merged.base, conflicts: merged.conflicts, changed };
      },

      resetToDefaults: () => {
        // `syncLink` stays: with sync on, a reset is a change like any other. "This device only"
        // turns sync off first.
        // Finance data only. Settings are preferences, not data — and wiping `onboardedAt`
        // would throw an existing user back into the first-run wizard with a blank name.
        set(emptyCollections());
      },

      importData: (data, options) => {
        const mode = options?.mode ?? 'merge';

        set((state) => {
          const incomingAccounts = data.accounts?.map(dropLegacyCurrency);

          const next =
            mode === 'merge'
              ? {
                  accounts: mergeById<ImportedAccount>(state.accounts, incomingAccounts),
                  transactions: mergeById(state.transactions, data.transactions),
                  categories: mergeById(state.categories, data.categories),
                  labels: mergeById(state.labels, data.labels),
                  budgets: mergeBudgets(state.budgets, data.budgets),
                  recurring: mergeById(state.recurring, data.recurring),
                  templates: mergeById(state.templates, data.templates),
                  goals: mergeById(state.goals, data.goals),
                  goalContributions: mergeById(state.goalContributions, data.goalContributions),
                  people: mergeById(state.people, data.people),
                  debtEntries: mergeById(state.debtEntries, data.debtEntries),
                  netWorthSnapshots: mergeById(state.netWorthSnapshots, data.netWorthSnapshots),
                  loans: mergeById(state.loans, data.loans),
                  loanPrepayments: mergeById(state.loanPrepayments, data.loanPrepayments),
                }
              : {
                  // Replace means replace: a collection the file doesn't carry becomes empty,
                  // or the old device's goals, loans or net-worth snapshots would survive and
                  // silently blend into the restored data (a stale snapshot rewrites the
                  // net-worth chart). Categories and labels are the exception — they are the
                  // reference vocabulary every row points at (default ids are stable), so a
                  // file without them keeps the current set rather than leaving every
                  // transaction "Unknown".
                  accounts: (incomingAccounts ?? []) as ImportedAccount[],
                  transactions: data.transactions ?? [],
                  categories: data.categories ?? state.categories,
                  labels: data.labels ?? state.labels,
                  budgets: data.budgets ?? [],
                  recurring: data.recurring ?? [],
                  templates: data.templates ?? [],
                  goals: data.goals ?? [],
                  goalContributions: data.goalContributions ?? [],
                  people: data.people ?? [],
                  debtEntries: data.debtEntries ?? [],
                  netWorthSnapshots: data.netWorthSnapshots ?? [],
                  loans: data.loans ?? [],
                  loanPrepayments: data.loanPrepayments ?? [],
                };

          return {
            ...next,
            // Ids are unique but period keys are the real identity — a merge of two devices'
            // backups can otherwise leave two competing snapshots for the same month.
            netWorthSnapshots: dedupeSnapshotsByPeriod(next.netWorthSnapshots),
            // Imported accounts may predate `openingBalance`, or carry a `balance` that no
            // longer matches the transaction set they arrived with. Derive what is missing,
            // then rebuild every balance from it.
            accounts: recomputeAccountBalances(
              backfillOpeningBalances(next.accounts, next.transactions),
              next.transactions,
            ),
            // A merge only adds what is missing, so this device's settings stay.
            settings:
              data.settings && mode === 'replace'
                ? {
                    ...dropLegacyCurrency({ ...state.settings, ...data.settings }),
                    // A backup must not be a way round the unhide PIN: while one protects this
                    // device, restoring cannot flip amounts back to visible.
                    ...(isUnhideProtected(
                      useUnhidePinStore.getState().config,
                      useAppLockStore.getState().config,
                    )
                      ? { hideAmounts: state.settings.hideAmounts || data.settings.hideAmounts }
                      : {}),
                  }
                : state.settings,
          };
        });
      },
    }),
    {
      name: FINANCE_STORAGE_KEY,
      version: 19,
      storage: createJSONStorage(() => financeStorage),
      // Steps are cumulative: a v1 state falls through every branch in order.
      migrate: (persistedState, version) => {
        let s = (persistedState ?? {}) as Partial<FinanceStore>;

        if (version < 2) {
          s = {
            ...s,
            budgets: Array.isArray(s.budgets) ? s.budgets : [],
            recurring: Array.isArray(s.recurring) ? s.recurring : [],
          };
        }

        if (version < 3) {
          s = {
            ...s,
            lastLocalBackupAt: null,
            settings: {
              ...defaultSettings,
              ...(s.settings ?? {}),
              autoLocalBackup: false,
            },
          };
        }

        if (version < 4) {
          // Multi-currency removed — the app is INR-only.
          s = {
            ...s,
            settings: dropLegacyCurrency({
              ...defaultSettings,
              ...(s.settings ?? {}),
            } as Settings),
            accounts: Array.isArray(s.accounts) ? s.accounts.map(dropLegacyCurrency) : s.accounts,
          };
        }

        if (version < 5) {
          // Seed `openingBalance` from the stored balance minus the transactions that
          // produced it, so existing balances are preserved exactly and become
          // recomputable from here on.
          s = {
            ...s,
            accounts: Array.isArray(s.accounts)
              ? backfillOpeningBalances(
                  s.accounts,
                  Array.isArray(s.transactions) ? s.transactions : [],
                )
              : s.accounts,
          };
        }

        if (version < 6) {
          // Anyone with persisted state has already been using the app, so the first-run
          // wizard must not appear for them — backdate it to their earliest known activity.
          const settings = (s.settings ?? {}) as Partial<Settings>;
          s = {
            ...s,
            settings: {
              ...defaultSettings,
              ...settings,
              onboardedAt: settings.onboardedAt ?? new Date().toISOString(),
            },
          };
        }

        if (version < 7) {
          // Budgets gained a period and rollover; recurring rules gained a lifecycle. Existing
          // rows keep behaving exactly as they did: monthly, no rollover, never paused, and a
          // zeroed occurrence tally (no limit was ever set, so nothing is counted against it).
          const settings = (s.settings ?? {}) as Partial<Settings>;
          s = {
            ...s,
            settings: {
              ...defaultSettings,
              ...settings,
              monthStartDay: normalizeMonthStartDay(settings.monthStartDay),
            },
            budgets: Array.isArray(s.budgets)
              ? s.budgets.map((b) => ({
                  ...b,
                  period: b.period ?? 'monthly',
                  rollover: b.rollover ?? false,
                }))
              : s.budgets,
            recurring: Array.isArray(s.recurring)
              ? s.recurring.map((r) => ({ ...r, occurrenceCount: r.occurrenceCount ?? 0 }))
              : s.recurring,
          };
        }

        if (version < 8) {
          // Templates are new; hideAmounts defaults to off so nobody's amounts vanish
          // out from under them on upgrade.
          const settings = (s.settings ?? {}) as Partial<Settings>;
          s = {
            ...s,
            settings: {
              ...defaultSettings,
              ...settings,
              hideAmounts: settings.hideAmounts ?? false,
            },
            templates: Array.isArray(s.templates) ? s.templates : [],
          };
        }

        if (version < 9) {
          // Savings goals are new.
          s = {
            ...s,
            goals: Array.isArray(s.goals) ? s.goals : [],
            goalContributions: Array.isArray(s.goalContributions) ? s.goalContributions : [],
          };
        }

        if (version < 10) {
          // Debt/lending tracker is new.
          s = {
            ...s,
            people: Array.isArray(s.people) ? s.people : [],
            debtEntries: Array.isArray(s.debtEntries) ? s.debtEntries : [],
          };
        }

        if (version < 12) {
          // Net-worth snapshots are new. Nothing is backfilled here: the first app start after
          // the upgrade calls `captureNetWorthSnapshots`, which reconstructs the recent months
          // from the transactions that are already stored.
          s = {
            ...s,
            netWorthSnapshots: Array.isArray(s.netWorthSnapshots) ? s.netWorthSnapshots : [],
          };
        }

        if (version < 13) {
          // Local reminders are new, and off: notification permission has to be asked for
          // behind a tap, so an upgrade cannot opt anyone in. The per-trigger switches default
          // on, so flipping the master switch alone gives useful reminders.
          const settings = (s.settings ?? {}) as Partial<Settings>;
          s = {
            ...s,
            settings: {
              ...defaultSettings,
              ...settings,
              notificationsEnabled: settings.notificationsEnabled ?? false,
              notifyBills: settings.notifyBills ?? true,
              notifyBudgets: settings.notifyBudgets ?? true,
              notifyCreditDue: settings.notifyCreditDue ?? true,
              notifyLeadDays: settings.notifyLeadDays ?? 2,
            },
          };
        }

        if (version < 14) {
          // Ten new default categories (Groceries, Insurance, Loan/EMI, Rent, Fitness &
          // Wellness, Pets, Childcare, Home Maintenance, Bonus, Dividends) were added after
          // the original set. Append the ones missing rather than reseeding the whole list,
          // so a user who deleted a v1 default doesn't get it silently restored.
          const existingIds = new Set(
            Array.isArray(s.categories) ? s.categories.map((c) => c.id) : [],
          );
          const missing = defaultCategories.filter(
            (c) => NEW_DEFAULT_CATEGORY_IDS.includes(c.id) && !existingIds.has(c.id),
          );
          s = {
            ...s,
            categories: Array.isArray(s.categories) ? [...s.categories, ...missing] : s.categories,
          };
        }

        if (version < 15) {
          // Loan/EMI tracking is new.
          s = {
            ...s,
            loans: Array.isArray(s.loans) ? s.loans : [],
            loanPrepayments: Array.isArray(s.loanPrepayments) ? s.loanPrepayments : [],
          };
        }

        if (version < 16) {
          // Lending categories (expense + income) were added; append only the missing ones.
          const existingIds = new Set(
            Array.isArray(s.categories) ? s.categories.map((c) => c.id) : [],
          );
          const missing = defaultCategories.filter(
            (c) => ['cat-35', 'cat-36'].includes(c.id) && !existingIds.has(c.id),
          );
          s = {
            ...s,
            categories: Array.isArray(s.categories) ? [...s.categories, ...missing] : s.categories,
          };
        }

        if (version < 17) {
          // AMOLED dark mode is new and off — an upgrade never changes how dark mode looks.
          const settings = (s.settings ?? {}) as Partial<Settings>;
          s = {
            ...s,
            settings: { ...defaultSettings, ...settings, amoledDark: settings.amoledDark ?? false },
          };
        }

        if (version < 18) {
          // Transactions-only mode is opt-in — an upgrade stays in full balance tracking.
          const settings = (s.settings ?? {}) as Partial<Settings>;
          s = {
            ...s,
            settings: { ...defaultSettings, ...settings, trackingMode: 'full' },
          };
        }

        if (version < 19) {
          // Categorization rules were removed. Drop whatever a device still carries.
          s = { ...s };
          delete (s as { rules?: unknown }).rules;
        }

        return s as FinanceStore;
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.setHydrated(true);
        }
      },
    },
  ),
);

setFinanceRehydrator(() => void useFinanceStore.persist.rehydrate());

// ─── Granular selectors (prevent unnecessary re-renders) ─────────────
export const useAccounts = () => useFinanceStore((s) => s.accounts);
export const useTransactions = () => useFinanceStore((s) => s.transactions);
export const useCategories = () => useFinanceStore((s) => s.categories);
export const useLabels = () => useFinanceStore((s) => s.labels);
export const useBudgets = () => useFinanceStore((s) => s.budgets);
export const useRecurring = () => useFinanceStore((s) => s.recurring);
export const useTemplates = () => useFinanceStore((s) => s.templates);
export const useGoals = () => useFinanceStore((s) => s.goals);
export const useGoalContributions = () => useFinanceStore((s) => s.goalContributions);
export const usePeople = () => useFinanceStore((s) => s.people);
export const useDebtEntries = () => useFinanceStore((s) => s.debtEntries);
export const useNetWorthSnapshots = () => useFinanceStore((s) => s.netWorthSnapshots);
export const useLoans = () => useFinanceStore((s) => s.loans);
export const useLoanPrepayments = () => useFinanceStore((s) => s.loanPrepayments);
export const useSettings = () => useFinanceStore((s) => s.settings);

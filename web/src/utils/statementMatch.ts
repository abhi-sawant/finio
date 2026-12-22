import { parseISO } from 'date-fns';
import { roundMoney, sumTransactionDeltas } from '@/store/balance';
import type { Account, Transaction } from '@/types';

/**
 * Ticking an account's rows off against the bank's statement. The opening balance plus every ticked
 * row should come to the balance the bank prints; whatever is left over is a missing, extra or
 * mistyped transaction.
 */

export interface StatementRow {
  transaction: Transaction;
  /** What it did to this account: negative when money left it. */
  delta: number;
  cleared: boolean;
}

export interface StatementMatch {
  /** Every row of the account up to the statement's date, newest first. */
  rows: StatementRow[];
  /** Opening balance plus the ticked rows. */
  clearedBalance: number;
  /** Statement balance minus the ticked balance; 0 means everything matches. */
  difference: number;
  unclearedCount: number;
}

export function isCleared(
  transaction: Pick<Transaction, 'clearedFor'>,
  accountId: string,
): boolean {
  return transaction.clearedFor?.includes(accountId) ?? false;
}

export function matchStatement(
  account: Pick<Account, 'id' | 'openingBalance'>,
  transactions: Transaction[],
  /** The last instant the statement covers. */
  until: Date,
  statementBalance: number,
): StatementMatch {
  const rows = transactions
    .filter(
      (t) =>
        (t.accountId === account.id || t.toAccountId === account.id) &&
        parseISO(t.date).getTime() <= until.getTime(),
    )
    .sort(
      (a, b) =>
        parseISO(b.date).getTime() - parseISO(a.date).getTime() ||
        b.createdAt.localeCompare(a.createdAt),
    )
    .map((transaction) => ({
      transaction,
      delta: roundMoney(sumTransactionDeltas([transaction]).get(account.id) ?? 0),
      cleared: isCleared(transaction, account.id),
    }));
  const cleared = rows.filter((r) => r.cleared);
  const clearedBalance = roundMoney(
    account.openingBalance + cleared.reduce((sum, r) => sum + r.delta, 0),
  );
  return {
    rows,
    clearedBalance,
    difference: roundMoney(statementBalance - clearedBalance),
    unclearedCount: rows.length - cleared.length,
  };
}

/** The transaction ticked or unticked for one account. The field is dropped when it ends up empty. */
export function withCleared(
  transaction: Transaction,
  accountId: string,
  cleared: boolean,
): Transaction {
  if (isCleared(transaction, accountId) === cleared) return transaction;
  const others = (transaction.clearedFor ?? []).filter((id) => id !== accountId);
  const next = { ...transaction, clearedFor: cleared ? [...others, accountId] : others };
  if (next.clearedFor.length === 0) delete (next as Partial<Transaction>).clearedFor;
  return next;
}

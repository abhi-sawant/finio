import { endOfDay, parseISO } from 'date-fns';
import { roundMoney, sumTransactionDeltas } from '@/store/balance';
import { applyRefunds } from './refunds';
import type { Account, DebtEntry, Transaction } from '@/types';

/**
 * What counts today.
 *
 * `Account.balance` is the book balance: opening balance plus every recorded transaction, whatever
 * its date. Screens show something narrower. A transaction dated after today hasn't happened yet,
 * and settling a personal debt moves money without earning or spending any. Both rules live here,
 * and every screen goes through `useLedger`, so no two screens can disagree about them.
 */

/** Dated after today — recorded, but not counted until its day comes. */
export function isUpcoming(transaction: Pick<Transaction, 'date'>, now: Date): boolean {
  const date = parseISO(transaction.date);
  return !Number.isNaN(date.getTime()) && date.getTime() > endOfDay(now).getTime();
}

/** Accounts with their balance as of the end of today: upcoming transactions taken back off. */
export function currentAccounts(
  accounts: Account[],
  transactions: Transaction[],
  now: Date,
): Account[] {
  const deltas = sumTransactionDeltas(transactions.filter((t) => isUpcoming(t, now)));
  if (deltas.size === 0) return accounts;
  return accounts.map((account) => {
    const delta = deltas.get(account.id);
    return delta ? { ...account, balance: roundMoney(account.balance - delta) } : account;
  });
}

/**
 * The transactions that count as income or spending: dated today or earlier, and not the money side
 * of a settled personal debt. A refund comes off the expense it belongs to (see `refunds.ts`), so a
 * row here can carry a smaller amount than the recorded one. Balances must still be worked out from
 * the full list.
 */
export function reportableTransactions(
  transactions: Transaction[],
  debtEntries: DebtEntry[],
  now: Date,
): Transaction[] {
  const settlements = new Set(
    debtEntries.flatMap((e) => (e.settledTransactionId ? [e.settledTransactionId] : [])),
  );
  return applyRefunds(transactions.filter((t) => !settlements.has(t.id) && !isUpcoming(t, now)));
}

/**
 * Spending already entered for a later day, up to `until`. It isn't counted yet, but the money is
 * spoken for, so "safe to spend" holds it back alongside the bills recurring rules will post.
 */
export function upcomingExpenseTotal(
  transactions: Transaction[],
  debtEntries: DebtEntry[],
  now: Date,
  until: Date,
): number {
  const settlements = new Set(debtEntries.map((e) => e.settledTransactionId));
  const total = transactions
    .filter(
      (t) =>
        t.type === 'expense' &&
        !settlements.has(t.id) &&
        isUpcoming(t, now) &&
        parseISO(t.date).getTime() <= until.getTime(),
    )
    .reduce((sum, t) => sum + t.amount, 0);
  return roundMoney(total);
}

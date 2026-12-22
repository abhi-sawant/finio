import { roundMoney, sumTransactionDeltas } from '@/store/balance';
import type { Account, Transaction } from '@/types';

export interface AccountHistoryRow {
  transaction: Transaction;
  /** What it did to this account: negative when money left it. */
  delta: number;
  /** The account's balance right after it. */
  balanceAfter: number;
}

/**
 * Every transaction that touched `account`, newest first, with the balance it left behind. The
 * newest row's balance is the account's book balance, upcoming transactions included.
 */
export function accountHistory(
  account: Pick<Account, 'id' | 'openingBalance'>,
  transactions: Transaction[],
): AccountHistoryRow[] {
  const own = transactions
    .filter((t) => t.accountId === account.id || t.toAccountId === account.id)
    .sort(
      (a, b) =>
        new Date(a.date).getTime() - new Date(b.date).getTime() ||
        a.createdAt.localeCompare(b.createdAt),
    );
  let balance = account.openingBalance;
  const rows = own.map((transaction) => {
    const delta = roundMoney(sumTransactionDeltas([transaction]).get(account.id) ?? 0);
    balance = roundMoney(balance + delta);
    return { transaction, delta, balanceAfter: balance };
  });
  return rows.reverse();
}

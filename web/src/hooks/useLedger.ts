import { useMemo } from 'react';
import { useFinanceStore } from '@/store/useFinanceStore';
import { currentAccounts, isUpcoming, reportableTransactions } from '@/utils/ledger';
import type { Account, Transaction } from '@/types';
import { useToday } from './useToday';

export interface Ledger {
  /** Every account, with its balance as of today. */
  accounts: Account[];
  /** Every transaction dated today or earlier. Matches the balances in `accounts`. */
  posted: Transaction[];
  /** `posted` without settled debts — what income, spending and budgets are worked out from. */
  reportable: Transaction[];
  /** Dated after today: recorded, not counted yet. */
  upcoming: Transaction[];
}

/**
 * The accounts and transactions a screen should show figures from, as opposed to the raw store
 * lists (which editing still uses). Rebuilt when the day changes, so memos built on these refresh.
 */
export function useLedger(): Ledger {
  const accounts = useFinanceStore((s) => s.accounts);
  const transactions = useFinanceStore((s) => s.transactions);
  const debtEntries = useFinanceStore((s) => s.debtEntries);
  const today = useToday();

  return useMemo(() => {
    const now = new Date(today);
    return {
      accounts: [...currentAccounts(accounts, transactions, now)],
      posted: transactions.filter((t) => !isUpcoming(t, now)),
      reportable: reportableTransactions(transactions, debtEntries, now),
      upcoming: transactions.filter((t) => isUpcoming(t, now)),
    };
  }, [accounts, transactions, debtEntries, today]);
}

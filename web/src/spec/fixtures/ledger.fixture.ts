import type { Account, DebtEntry, Transaction } from '@/types';
import {
  currentAccounts,
  isUpcoming,
  reportableTransactions,
  upcomingExpenseTotal,
} from '@/utils/ledger';
import { at, gc, type GoldenCase } from '../golden';

// Which transactions count today: nothing dated ahead, and no settled debts in the reports.

function row(id: string, type: Transaction['type'], amount: number, date: string): Transaction {
  return {
    id,
    type,
    amount,
    accountId: 'bank',
    ...(type === 'transfer' ? { toAccountId: 'cash' } : {}),
    categoryId: 'cat-1',
    date,
    note: '',
    labels: [],
    createdAt: '2026-06-01T00:00:00.000Z',
  };
}

const account = (id: string, balance: number): Account => ({
  id,
  name: id,
  type: 'savings',
  color: '#000',
  icon: 'landmark',
  balance,
  openingBalance: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
});

export default function cases(): GoldenCase[] {
  const out: GoldenCase[] = [];
  const accounts = [account('bank', 1000.1), account('cash', 50), account('idle', 7)];
  const rows = [
    row('past', 'expense', 100, at(2026, 6, 10, 9).toISOString()),
    row('tonight', 'expense', 20, at(2026, 6, 15, 23, 59, 59).toISOString()),
    row('tomorrow', 'expense', 300.05, at(2026, 6, 16, 0, 0).toISOString()),
    row('later-in', 'income', 5000, at(2026, 6, 25, 9).toISOString()),
    row('later-move', 'transfer', 40, at(2026, 6, 28, 9).toISOString()),
    row('next-month', 'expense', 999, at(2026, 7, 2, 9).toISOString()),
    row('settled', 'income', 500, at(2026, 6, 9, 9).toISOString()),
    row('settling', 'expense', 60, at(2026, 6, 20, 9).toISOString()),
    { ...row('bought', 'expense', 800, at(2026, 5, 9, 9).toISOString()) },
    { ...row('refund', 'income', 300, at(2026, 6, 9, 9).toISOString()), refundOf: 'bought' },
    { ...row('refund-later', 'income', 100, at(2026, 6, 29).toISOString()), refundOf: 'bought' },
    row('junk', 'expense', 1, 'not a date'),
  ];
  const entry = (id: string, settledTransactionId?: string): DebtEntry => ({
    id,
    personId: 'p',
    amount: -500,
    date: at(2026, 6, 9).toISOString(),
    note: '',
    createdAt: at(2026, 6, 9).toISOString(),
    ...(settledTransactionId ? { settledTransactionId } : {}),
  });
  const debts = [entry('d1', 'settled'), entry('d2', 'settling'), entry('d3')];

  for (const now of [at(2026, 6, 15, 12), at(2026, 6, 16, 0, 0), at(2026, 7, 30)]) {
    for (const t of rows) out.push(gc('isUpcoming', [t, now], isUpcoming(t, now), t.id));
    out.push(gc('currentAccounts', [accounts, rows, now], currentAccounts(accounts, rows, now)));
    out.push(
      gc('reportableTransactions', [rows, debts, now], reportableTransactions(rows, debts, now)),
    );
    for (const until of [at(2026, 6, 30, 23, 59, 59, 999), at(2026, 7, 31)]) {
      out.push(
        gc(
          'upcomingExpenseTotal',
          [rows, debts, now, until],
          upcomingExpenseTotal(rows, debts, now, until),
        ),
      );
    }
  }
  return out;
}

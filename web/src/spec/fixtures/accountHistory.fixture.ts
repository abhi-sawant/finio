import { accountHistory } from '@/utils/accountHistory';
import type { Transaction } from '@/types';
import { gc, type GoldenCase } from '../golden';

let next = 0;
function row(partial: Partial<Transaction>): Transaction {
  next += 1;
  return {
    id: `t${next}`,
    type: 'expense',
    amount: 100,
    accountId: 'bank',
    categoryId: 'food',
    date: '2026-06-01T06:00:00.000Z',
    note: '',
    labels: [],
    createdAt: `2026-06-01T06:00:${String(next).padStart(2, '0')}.000Z`,
    ...partial,
  };
}

export default function cases(): GoldenCase[] {
  next = 0;
  const rows = [
    row({ amount: 0.1, date: '2026-06-05T06:00:00.000Z' }),
    row({ amount: 0.2, date: '2026-06-05T06:00:00.000Z' }),
    row({ type: 'income', amount: 1000, date: '2026-06-01T06:00:00.000Z' }),
    row({ type: 'transfer', amount: 300, toAccountId: 'cash', date: '2026-06-03T06:00:00.000Z' }),
    row({ type: 'transfer', amount: 40, accountId: 'cash', toAccountId: 'bank' }),
    row({ amount: 5, accountId: 'other' }),
  ];
  return [
    { id: 'bank', openingBalance: 250.5 },
    { id: 'cash', openingBalance: 0 },
    { id: 'idle', openingBalance: 9 },
  ].map((account) =>
    gc(
      'accountHistory',
      [account, rows],
      accountHistory(account, rows).map((r) => ({
        id: r.transaction.id,
        delta: r.delta,
        balanceAfter: r.balanceAfter,
      })),
      account.id,
    ),
  );
}

import {
  QUICK_RANGES,
  TRANSACTION_SORTS,
  TRANSACTION_SORT_LABELS,
  dateRangeLabel,
  isAmountInRange,
  isAmountSort,
  quickRangeDays,
  sortTransactions,
} from '@/utils/transactionFilters';
import type { Transaction } from '@/types';
import { at, gc, type GoldenCase } from '../golden';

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
  const out: GoldenCase[] = [];
  const rows = [
    row({ amount: 50 }),
    row({ amount: 500.5, date: '2026-05-01T06:00:00.000Z' }),
    row({ amount: 50, date: '2026-06-03T06:00:00.000Z' }),
    row({ amount: 50 }),
    row({ amount: 9, date: '2026-06-03T08:00:00.000Z' }),
  ];
  for (const sort of TRANSACTION_SORTS) {
    out.push(
      gc(
        'sortTransactions',
        [rows, sort],
        sortTransactions(rows, sort).map((t) => t.id),
      ),
    );
    out.push(gc('isAmountSort', [sort], isAmountSort(sort)));
    out.push(gc('TRANSACTION_SORT_LABELS', [sort], TRANSACTION_SORT_LABELS[sort]));
  }
  for (const [amount, min, max] of [
    [100, null, null],
    [100, 100, 100],
    [100, 100.01, null],
    [100, null, 99.99],
    [100, 200, 50],
  ] as [number, number | null, number | null][]) {
    out.push(gc('isAmountInRange', [amount, min, max], isAmountInRange(amount, min, max)));
  }
  for (const { id, label } of QUICK_RANGES) {
    out.push(gc('QUICK_RANGES', [id], label));
    for (const now of [at(2026, 6, 15, 12), at(2026, 1, 3, 1), at(2024, 3, 31, 23, 59)]) {
      for (const day of [1, 25]) {
        out.push(gc('quickRangeDays', [id, now, day], quickRangeDays(id, now, day)));
      }
    }
  }
  for (const [from, to] of [
    ['', ''],
    ['2026-06-01', ''],
    ['', '2026-06-30'],
    ['2026-06-01', '2026-06-30'],
    ['2026-06-01', '2026-06-01'],
  ]) {
    out.push(gc('dateRangeLabel', [from, to], dateRangeLabel(from, to)));
  }
  return out;
}

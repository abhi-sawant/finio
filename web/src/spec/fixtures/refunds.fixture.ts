import type { Transaction } from '@/types';
import { applyRefunds, refundCandidates, refundableAmount, refundsFor } from '@/utils/refunds';
import { at, gc, type GoldenCase } from '../golden';

function row(id: string, partial: Partial<Transaction> = {}): Transaction {
  return {
    id,
    type: 'expense',
    amount: 1000,
    accountId: 'bank',
    categoryId: 'shopping',
    date: at(2026, 5, 10, 9).toISOString(),
    note: '',
    labels: [],
    createdAt: at(2026, 5, 10, 9).toISOString(),
    ...partial,
  };
}
const refund = (id: string, refundOf: string, amount: number, day: number, extra = {}) =>
  row(id, {
    type: 'income',
    amount,
    refundOf,
    categoryId: 'misc',
    date: at(2026, 6, day, 9).toISOString(),
    ...extra,
  });

export default function cases(): GoldenCase[] {
  const out: GoldenCase[] = [];
  const split = row('split', {
    categoryId: '',
    amount: 1000,
    splits: [
      { categoryId: 'a', amount: 333.33 },
      { categoryId: 'b', amount: 333.33 },
      { categoryId: 'c', amount: 333.34 },
    ],
  });
  const lists: [string, Transaction[]][] = [
    ['no refunds', [row('e1'), row('i1', { type: 'income' })]],
    ['part', [row('e1'), refund('r1', 'e1', 250.5, 1)]],
    ['all of it', [row('e1'), refund('r1', 'e1', 1000, 1)]],
    ['more than it cost', [refund('r1', 'e1', 1200, 1), row('e1')]],
    [
      'three, the newest over',
      [
        refund('r3', 'e1', 500, 9),
        row('e1'),
        refund('r1', 'e1', 400, 1),
        refund('r2', 'e1', 400, 5),
      ],
    ],
    ['expense gone', [refund('r1', 'nope', 300, 1)]],
    ['points at an income', [row('i1', { type: 'income' }), refund('r1', 'i1', 300, 1)]],
    ['refundOf on an expense is ignored', [row('e1'), row('e2', { refundOf: 'e1' })]],
    ['split', [split, refund('r1', 'split', 100.01, 1)]],
    ['split to a paisa', [split, refund('r1', 'split', 999.99, 1)]],
    [
      'same day, by when it was recorded',
      [
        row('e1'),
        refund('late', 'e1', 700, 3, { createdAt: '2026-06-03T09:00:00.000Z' }),
        refund('early', 'e1', 700, 3, { createdAt: '2026-06-03T08:00:00.000Z' }),
      ],
    ],
  ];
  for (const [name, list] of lists) {
    out.push(gc('applyRefunds', [list], applyRefunds(list), name));
    for (const id of ['e1', 'split']) {
      out.push(
        gc(
          'refundsFor',
          [list, id],
          refundsFor(list, id).map((t) => t.id),
          name,
        ),
        gc(
          'refundableAmount',
          [list, { id, amount: 1000 }, 'r1'],
          refundableAmount(list, { id, amount: 1000 }, 'r1'),
          name,
        ),
        gc(
          'refundableAmount',
          [list, { id, amount: 1000 }],
          refundableAmount(list, { id, amount: 1000 }),
          name,
        ),
      );
    }
  }

  const day = (d: number) => at(2026, 5, d, 9).toISOString();
  const ledger = [
    row('shirt', { merchant: 'Myntra', amount: 1499, date: day(2) }),
    row('shoes', { note: 'Myntra 8841', amount: 2999, date: day(8) }),
    row('lunch', { note: 'Lunch with Asha', amount: 450.5, date: day(20) }),
    row('same-day-1', { note: 'A', date: day(5), createdAt: '2026-05-05T01:00:00.000Z' }),
    row('same-day-2', { note: 'B', date: day(5), createdAt: '2026-05-05T02:00:00.000Z' }),
    row('returned', { merchant: 'Myntra', amount: 500, date: day(3) }),
    refund('back', 'returned', 500, 1, { date: day(9) }),
    row('future', { merchant: 'Myntra', date: at(2026, 7, 1).toISOString() }),
    row('salary', { type: 'income', merchant: 'Myntra', date: day(1) }),
  ];
  const base = { date: at(2026, 6, 1).toISOString(), note: '' };
  for (const [r, query, limit] of [
    [base, '', 10],
    [{ ...base, merchant: 'MYNTRA' }, '', 10],
    [{ ...base, note: 'myntra 77' }, '', 2],
    [{ ...base, merchant: 'Myntra', id: 'back' }, '', 10],
    [base, ' asha ', 10],
    [base, '29', 10],
    [base, 'myn', 10],
    [{ ...base, date: day(5) }, '', 10],
    [base, 'zzz', 10],
  ] as [{ id?: string; date: string; merchant?: string; note: string }, string, number][]) {
    out.push(
      gc(
        'refundCandidates',
        [ledger, r, query, limit],
        refundCandidates(ledger, r, query, limit).map((t) => t.id),
      ),
    );
  }
  return out;
}

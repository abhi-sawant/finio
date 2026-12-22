import {
  categorySuggester,
  duplicateOf,
  frequentCategoryIds,
  frequentLabelIds,
  lastUsedAccounts,
  shortList,
  templateFieldsOf,
} from '@/utils/entryDefaults';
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
  const out: GoldenCase[] = [];
  const rows = [
    row({ categoryId: 'fuel', labels: ['b'] }),
    row({ categoryId: 'fuel', labels: ['b', 'a'] }),
    row({ categoryId: 'food', labels: ['a'] }),
    row({ categoryId: 'food', accountId: 'closed' }),
    row({
      categoryId: '',
      splits: [
        { categoryId: 'food', amount: 60 },
        { categoryId: 'gifts', amount: 40 },
      ],
    }),
    row({ type: 'income', categoryId: 'salary', accountId: 'savings' }),
    row({ type: 'transfer', categoryId: 'xfer', toAccountId: 'cash', merchant: 'ATM', note: 'n' }),
    row({ type: 'transfer', categoryId: 'xfer', toAccountId: 'closed' }),
    // Posted by a rule, and the newest: says nothing about what the user picks.
    row({ categoryId: 'rent', accountId: 'savings', recurringId: 'r1', labels: ['c'] }),
  ];
  const lists: [string, Transaction[]][] = [
    ['rows', rows],
    ['reversed', [...rows].reverse()],
    ['empty', []],
  ];
  const usable = ['bank', 'savings', 'cash'];
  for (const [name, list] of lists) {
    for (const type of ['expense', 'income', 'transfer'] as const) {
      out.push(
        gc(
          'lastUsedAccounts',
          [list, type, usable],
          lastUsedAccounts(list, type, new Set(usable)),
          name,
        ),
        gc(
          'lastUsedAccounts',
          [list, type, ['closed']],
          lastUsedAccounts(list, type, new Set(['closed'])),
          name,
        ),
        gc('frequentCategoryIds', [list, type], frequentCategoryIds(list, type), name),
      );
    }
    out.push(gc('frequentLabelIds', [list], frequentLabelIds(list), name));
  }
  // Only the last 100 entries count.
  const old = Array.from({ length: 60 }, () => row({ categoryId: 'old' }));
  const recent = Array.from({ length: 100 }, (_, i) =>
    row({
      categoryId: i % 2 ? 'x' : 'y',
      createdAt: `2026-07-01T06:00:00.${String(i).padStart(3, '0')}Z`,
    }),
  );
  const many = [...old, ...recent];
  out.push(
    gc('frequentCategoryIds', [many, 'expense'], frequentCategoryIds(many, 'expense'), 'many'),
  );

  const ids = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }));
  for (const [frequent, selected, limit] of [
    [[], [], 3],
    [['e', 'zzz', 'b'], [], 3],
    [['e', 'b'], ['f', 'e'], 3],
    [['e', 'b'], ['f'], 5],
    [['e', 'b'], ['f'], 4],
    [['f', 'e', 'd', 'c'], ['a'], 2],
  ] as [string[], string[], number][]) {
    out.push(
      gc(
        'shortList',
        [ids.map((r) => r.id), frequent, selected, limit],
        shortList(ids, frequent, selected, limit).map((r) => r.id),
      ),
    );
  }

  // ── categorySuggester ─────────────────────────────────────────────────────
  const shops = [
    row({ merchant: 'Swiggy', categoryId: 'food' }),
    row({ merchant: 'Swiggy Instamart', categoryId: 'groceries' }),
    row({ note: 'Uber 2291', categoryId: 'travel' }),
    row({ merchant: 'Amazon', categoryId: 'gone' }),
    row({ merchant: 'Amazon', categoryId: 'shopping' }),
    row({ merchant: 'Amazon', categoryId: 'gone' }),
    row({ merchant: 'Myntra', categoryId: 'shopping' }),
    row({ merchant: 'Myntra', categoryId: 'gifts' }),
    row({ merchant: 'KFC', categoryId: 'food' }),
    row({ merchant: 'Rent', categoryId: 'rent', recurringId: 'r1' }),
    row({ merchant: 'Acme', type: 'income', categoryId: 'salary' }),
    row({ merchant: 'Croma', type: 'income', categoryId: 'misc', refundOf: 't1' }),
    row({
      merchant: 'DMart',
      categoryId: '',
      splits: [
        { categoryId: 'food', amount: 60 },
        { categoryId: 'gifts', amount: 40 },
      ],
    }),
  ];
  const usableCategories = [
    'food',
    'groceries',
    'travel',
    'shopping',
    'gifts',
    'rent',
    'salary',
    'misc',
  ];
  for (const type of ['expense', 'income'] as const) {
    const suggest = categorySuggester(shops, type, new Set(usableCategories));
    for (const name of [
      'swiggy',
      'SWIGGY/9921',
      'UPI-SWIGGY-PAYMENT',
      'Order from Swiggy Instamart',
      'swiggys',
      'uber',
      'Amazon',
      'Myntra',
      'KFC outlet',
      'kfc',
      'Rent',
      'Acme',
      'Croma',
      'DMart',
      '',
      '1234',
      'unknown',
    ]) {
      out.push(
        gc('categorySuggester', [shops, type, usableCategories, name], suggest(name) ?? null, name),
      );
    }
  }

  const now = new Date('2026-06-15T12:00:00.000Z');
  for (const t of [
    rows[4],
    rows[6],
    rows[8],
    { ...rows[0], refundOf: 'x', clearedFor: ['bank'] },
  ]) {
    out.push(gc('duplicateOf', [t, now], duplicateOf(t, now)));
    out.push(gc('templateFieldsOf', [t], templateFieldsOf(t)));
  }
  return out;
}

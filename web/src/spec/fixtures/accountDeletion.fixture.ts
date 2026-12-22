import type { Loan, RecurringTransaction, Transaction, TransactionTemplate } from '@/types';
import {
  accountDeletionImpact,
  describeAccountDeletion,
  type AccountDeletionImpact,
} from '@/utils/accountDeletion';
import { gc, type GoldenCase } from '../golden';

const at = '2026-06-01T10:00:00.000Z';

const row = (id: string, accountId: string, toAccountId?: string): Transaction => ({
  id,
  type: toAccountId ? 'transfer' : 'expense',
  amount: 10,
  accountId,
  categoryId: 'cat-food',
  date: at,
  note: '',
  labels: [],
  createdAt: at,
  ...(toAccountId ? { toAccountId } : {}),
});
const rule = (id: string, accountId: string, toAccountId?: string): RecurringTransaction => {
  const { date, ...rest } = row(id, accountId, toAccountId);
  return { ...rest, frequency: 'monthly', startDate: date, occurrenceCount: 0, lastRunDate: null };
};
const template = (id: string, accountId: string, toAccountId?: string): TransactionTemplate => {
  const { date, ...rest } = row(id, accountId, toAccountId);
  return { ...rest, name: id, createdAt: date };
};
const loan = (id: string, name: string, accountId: string): Loan => ({
  id,
  name,
  principal: 1000,
  interestRate: 10,
  tenureMonths: 12,
  startDate: at,
  accountId,
  categoryId: 'cat-food',
  createdAt: at,
});

export default function cases(): GoldenCase[] {
  const data = {
    transactions: [row('t1', 'a'), row('t2', 'b', 'a'), row('t3', 'b')],
    recurring: [rule('r1', 'a'), rule('r2', 'b')],
    loans: [loan('l1', 'Car', 'a'), loan('l2', 'Home', 'a'), loan('l3', 'Gold', 'b')],
    templates: [template('p1', 'b', 'a'), template('p2', 'b')],
  };
  const out: GoldenCase[] = ['a', 'b', 'none'].map((id) =>
    gc('accountDeletionImpact', [id, data], accountDeletionImpact(id, data)),
  );

  const impacts: AccountDeletionImpact[] = [
    { transactions: 0, recurring: 0, loans: [], templates: 0 },
    { transactions: 1, recurring: 0, loans: [], templates: 0 },
    { transactions: 12, recurring: 1, loans: [], templates: 0 },
    { transactions: 12, recurring: 2, loans: ['Car'], templates: 1 },
    { transactions: 0, recurring: 0, loans: ['Car', 'Home'], templates: 3 },
  ];
  for (const impact of impacts) {
    out.push(gc('describeAccountDeletion', [impact], describeAccountDeletion(impact)));
  }
  return out;
}

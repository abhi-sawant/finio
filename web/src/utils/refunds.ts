import { parseISO } from 'date-fns';
import { roundMoney } from '@/store/balance';
import { merchantKey } from './merchants';
import type { Transaction } from '@/types';

/**
 * Refunds. An income row with `refundOf` gives back (part of) an earlier expense, so it takes that
 * much off the expense and its categories, in the month the money was spent, and is not income.
 * Whatever comes back beyond the expense's own amount is ordinary income.
 *
 * Only what is counted as income and spending changes. Balances use the rows as recorded.
 */

/** Every refund recorded against an expense, oldest first. */
export function refundsFor(transactions: Transaction[], expenseId: string): Transaction[] {
  return transactions
    .filter((t) => t.type === 'income' && t.refundOf === expenseId)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

/** How much of an expense has not been refunded yet, leaving out the refund being edited. */
export function refundableAmount(
  transactions: Transaction[],
  expense: Pick<Transaction, 'id' | 'amount'>,
  exceptId?: string,
): number {
  const refunded = refundsFor(transactions, expense.id)
    .filter((t) => t.id !== exceptId)
    .reduce((sum, t) => sum + t.amount, 0);
  return Math.max(0, roundMoney(expense.amount - refunded));
}

/** `amount` shared over the splits in proportion, exact to the paisa (the last one takes the rest). */
function scaleSplits(transaction: Transaction, amount: number): Transaction {
  if (!transaction.splits?.length) return { ...transaction, amount };
  let left = amount;
  const splits = transaction.splits.map((split, i, all) => {
    const share =
      i === all.length - 1
        ? roundMoney(left)
        : Math.min(left, roundMoney((split.amount * amount) / transaction.amount));
    left = roundMoney(left - share);
    return { ...split, amount: share };
  });
  return { ...transaction, amount, splits };
}

/**
 * The rows with every refund taken off the expense it belongs to. A fully refunded expense and a
 * used-up refund disappear; a refund whose expense isn't in the list stays as income.
 */
export function applyRefunds(transactions: Transaction[]): Transaction[] {
  const refunds = transactions.filter((t) => t.type === 'income' && t.refundOf);
  if (refunds.length === 0) return transactions;

  const wanted = new Set(refunds.map((t) => t.refundOf));
  const left = new Map<string, number>();
  for (const t of transactions) {
    if (t.type === 'expense' && wanted.has(t.id)) left.set(t.id, t.amount);
  }
  /** What stays income, per refund. Oldest refund first, so the newest one holds any excess. */
  const excess = new Map<string, number>();
  for (const expenseId of left.keys()) {
    for (const refund of refundsFor(refunds, expenseId)) {
      const open = left.get(expenseId) ?? 0;
      const used = Math.min(open, refund.amount);
      left.set(expenseId, roundMoney(open - used));
      excess.set(refund.id, roundMoney(refund.amount - used));
    }
  }

  return transactions.flatMap((t) => {
    const remaining = t.type === 'expense' ? left.get(t.id) : excess.get(t.id);
    if (remaining === undefined || remaining === t.amount) return [t];
    return remaining > 0 ? [scaleSplits(t, remaining)] : [];
  });
}

/**
 * Expenses a refund could belong to: not later than the refund and not fully refunded already. The
 * same merchant comes first, then the newest. `query` narrows by merchant, note or amount.
 */
export function refundCandidates(
  transactions: Transaction[],
  refund: { id?: string; date: string; merchant?: string; note: string },
  query: string,
  limit: number,
): Transaction[] {
  const key = merchantKey({ merchant: refund.merchant, note: refund.note });
  const needle = query.trim().toLowerCase();
  const until = parseISO(refund.date).getTime();
  const refunded = new Map<string, number>();
  for (const t of transactions) {
    if (t.type === 'income' && t.refundOf && t.id !== refund.id) {
      refunded.set(t.refundOf, (refunded.get(t.refundOf) ?? 0) + t.amount);
    }
  }
  const sameMerchant = (t: Transaction) => (key !== '' && merchantKey(t) === key ? 1 : 0);
  return transactions
    .filter(
      (t) =>
        t.type === 'expense' &&
        parseISO(t.date).getTime() <= until &&
        roundMoney(t.amount - (refunded.get(t.id) ?? 0)) > 0 &&
        (!needle ||
          t.note.toLowerCase().includes(needle) ||
          (t.merchant ?? '').toLowerCase().includes(needle) ||
          t.amount.toString().startsWith(needle)),
    )
    .sort(
      (a, b) =>
        sameMerchant(b) - sameMerchant(a) ||
        parseISO(b.date).getTime() - parseISO(a.date).getTime() ||
        b.createdAt.localeCompare(a.createdAt),
    )
    .slice(0, limit);
}

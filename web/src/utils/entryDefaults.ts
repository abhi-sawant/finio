import { merchantKey } from './merchants';
import type { Transaction, TransactionTemplate, TransactionType } from '@/types';

/**
 * What a new entry should start with, read from what was entered before. Nothing here is stored:
 * the ledger already says which account and categories someone uses.
 */

/** How many recent entries decide what counts as "used often". */
const RECENT_ENTRIES = 100;

/** Entered by hand, newest entry first. What a rule posts says nothing about habits. */
function recentEntries(transactions: Transaction[], type?: TransactionType): Transaction[] {
  return transactions
    .filter((t) => !t.recurringId && (type === undefined || t.type === type))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.date.localeCompare(a.date));
}

/** The accounts of the last entry of this type that can still be used, or null when there is none. */
export function lastUsedAccounts(
  transactions: Transaction[],
  type: TransactionType,
  usableAccountIds: ReadonlySet<string>,
): { accountId: string; toAccountId?: string } | null {
  const last = recentEntries(transactions, type).find(
    (t) =>
      usableAccountIds.has(t.accountId) &&
      (type !== 'transfer' || (!!t.toAccountId && usableAccountIds.has(t.toAccountId))),
  );
  if (!last) return null;
  return {
    accountId: last.accountId,
    ...(type === 'transfer' && last.toAccountId ? { toAccountId: last.toAccountId } : {}),
  };
}

/** Shorter names than this are too common inside other words to be looked for in a bank's text. */
const MIN_CONTAINED_KEY = 4;

/**
 * The category last chosen for this merchant (or note), or null. The name counts as the same when
 * it differs only in digits and punctuation; failing that, a merchant known from before that appears
 * as whole words inside `name` ("UPI-SWIGGY-PAYMENT") decides, the longest one first.
 *
 * The newest entry wins, so correcting a category once is enough. Split rows and refunds say nothing
 * about a single category and are skipped.
 */
export function categorySuggester(
  transactions: Transaction[],
  type: TransactionType,
  usableCategoryIds: ReadonlySet<string>,
): (name: string) => string | null {
  const byKey = new Map<string, string>();
  for (const t of recentEntries(transactions, type)) {
    if (t.splits?.length || t.refundOf || !usableCategoryIds.has(t.categoryId)) continue;
    const key = merchantKey(t);
    if (key && !byKey.has(key)) byKey.set(key, t.categoryId);
  }
  const contained = [...byKey.keys()]
    .filter((key) => key.length >= MIN_CONTAINED_KEY)
    .sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  return (name) => {
    const key = merchantKey({ merchant: name, note: '' });
    if (!key) return null;
    const exact = byKey.get(key);
    if (exact) return exact;
    const known = contained.find((k) => ` ${key} `.includes(` ${k} `));
    return known ? byKey.get(known)! : null;
  };
}

/** Ids by how often they appear, the more recently used first on a tie. */
function rankByUse(lists: string[][]): string[] {
  const counts = new Map<string, number>();
  for (const ids of lists) for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  // Map keeps first-seen order, which is newest first, and the sort is stable.
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

export function frequentCategoryIds(transactions: Transaction[], type: TransactionType): string[] {
  return rankByUse(
    recentEntries(transactions, type)
      .slice(0, RECENT_ENTRIES)
      .map((t) => (t.splits?.length ? t.splits.map((s) => s.categoryId) : [t.categoryId])),
  );
}

export function frequentLabelIds(transactions: Transaction[]): string[] {
  return rankByUse(
    recentEntries(transactions)
      .slice(0, RECENT_ENTRIES)
      .map((t) => t.labels),
  );
}

/**
 * The rows to show before "More": the most used, then the list's own order until `limit` is filled.
 * Whatever is already selected is always there. A list that would hide only one row shows it.
 */
export function shortList<T extends { id: string }>(
  rows: T[],
  frequentIds: string[],
  selectedIds: string[],
  limit: number,
): T[] {
  if (rows.length <= limit + 1) return rows;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ranked = frequentIds.flatMap((id) => byId.get(id) ?? []);
  const rest = rows.filter((row) => !frequentIds.includes(row.id));
  const shown = [...ranked, ...rest].slice(0, limit);
  const missing = rows.filter((row) => selectedIds.includes(row.id) && !shown.includes(row));
  // They take the places of the least used ones that aren't selected, so the list stays short.
  const dropped = shown
    .filter((row) => !selectedIds.includes(row.id))
    .reverse()
    .slice(0, missing.length);
  return [...shown.filter((row) => !dropped.includes(row)), ...missing];
}

/**
 * A new entry with everything the original has except its date and its links: to a rule, to the
 * expense it refunded, and to a bank statement.
 */
export function duplicateOf(
  transaction: Transaction,
  now: Date,
): Omit<Transaction, 'id' | 'createdAt'> {
  return { ...templateFieldsOf(transaction), date: now.toISOString() };
}

/** The part of a transaction a template keeps. */
export function templateFieldsOf(
  transaction: Transaction,
): Omit<TransactionTemplate, 'id' | 'createdAt' | 'name'> {
  return {
    type: transaction.type,
    amount: transaction.amount,
    accountId: transaction.accountId,
    ...(transaction.toAccountId ? { toAccountId: transaction.toAccountId } : {}),
    categoryId: transaction.categoryId,
    note: transaction.note,
    ...(transaction.merchant ? { merchant: transaction.merchant } : {}),
    labels: transaction.labels,
    ...(transaction.splits ? { splits: transaction.splits } : {}),
  };
}

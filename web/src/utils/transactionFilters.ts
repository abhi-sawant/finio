import { subDays } from 'date-fns';
import { formatShortDate, localDayKey } from './formatters';
import { periodRange, shiftPeriod } from './period';
import type { Transaction } from '@/types';

export type TransactionSort = 'newest' | 'oldest' | 'highest' | 'lowest';
export const TRANSACTION_SORTS: TransactionSort[] = ['newest', 'oldest', 'highest', 'lowest'];

export const TRANSACTION_SORT_LABELS: Record<TransactionSort, string> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  highest: 'Highest amount',
  lowest: 'Lowest amount',
};

/** Sorted by amount, days no longer mean anything, so the list isn't grouped by them. */
export function isAmountSort(sort: TransactionSort): boolean {
  return sort === 'highest' || sort === 'lowest';
}

/** A new, sorted list. Rows that tie are newest first. */
export function sortTransactions(
  transactions: Transaction[],
  sort: TransactionSort,
): Transaction[] {
  const time = (t: Transaction) => new Date(t.date).getTime();
  const newest = (a: Transaction, b: Transaction) =>
    time(b) - time(a) || b.createdAt.localeCompare(a.createdAt);
  return [...transactions].sort((a, b) => {
    switch (sort) {
      case 'newest':
        return newest(a, b);
      case 'oldest':
        return newest(b, a);
      case 'highest':
        return b.amount - a.amount || newest(a, b);
      case 'lowest':
        return a.amount - b.amount || newest(a, b);
    }
  });
}

/** Both ends are included; null leaves that end open. */
export function isAmountInRange(amount: number, min: number | null, max: number | null): boolean {
  return (min === null || amount >= min) && (max === null || amount <= max);
}

export type QuickRange = 'this-month' | 'last-month' | 'last-90-days' | 'this-year';
export const QUICK_RANGES: { id: QuickRange; label: string }[] = [
  { id: 'this-month', label: 'This month' },
  { id: 'last-month', label: 'Last month' },
  { id: 'last-90-days', label: 'Last 90 days' },
  { id: 'this-year', label: 'This year' },
];

/** The first and last day (`yyyy-MM-dd`) of a quick choice. Months and years are financial ones. */
export function quickRangeDays(
  range: QuickRange,
  now: Date,
  monthStartDay: number,
): { from: string; to: string } {
  const days = (start: Date, end: Date) => ({
    from: localDayKey(start.toISOString()),
    to: localDayKey(end.toISOString()),
  });
  const month = periodRange('monthly', now, monthStartDay);
  switch (range) {
    case 'this-month':
      return days(month.start, month.end);
    case 'last-month': {
      const last = shiftPeriod(month, -1);
      return days(last.start, last.end);
    }
    case 'last-90-days':
      return days(subDays(now, 89), now);
    case 'this-year': {
      const year = periodRange('yearly', now, monthStartDay);
      return days(year.start, year.end);
    }
  }
}

/** What a from/to pair covers: "All time", "Since 1 Dec 2026", "1 Dec 2026 – 31 Dec 2026". */
export function dateRangeLabel(from: string, to: string): string {
  const day = (key: string) => formatShortDate(`${key}T00:00:00`);
  if (from && to) return from === to ? day(from) : `${day(from)} – ${day(to)}`;
  if (from) return `Since ${day(from)}`;
  if (to) return `Until ${day(to)}`;
  return 'All time';
}

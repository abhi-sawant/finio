import {
  addDays,
  addMonths,
  endOfMonth,
  format,
  isSameMonth,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { roundMoney } from '@/store/balance';
import { futureOccurrences } from '@/store/recurring';
import { activeAccounts, getCreditCardDueInfo } from './calculations';
import { depositMaturityAmount, depositMaturityDate, isDepositAccount } from './deposit';
import { currentAccounts, isUpcoming } from './ledger';
import { loanInstallmentAmount } from './loan';
import { DEFAULT_WEEK_STARTS_ON, normalizeMonthStartDay, type WeekStartsOn } from './period';
import type {
  Account,
  Category,
  Loan,
  LoanPrepayment,
  RecurringTransaction,
  Transaction,
} from '@/types';

/**
 * Everything with a date on one month's page: card bills, EMIs, recurring rules, deposit maturities
 * and transactions entered ahead. Nothing is stored; each comes from the data that already exists.
 */

export type BillKind = 'emi' | 'bill' | 'income' | 'transfer' | 'card' | 'maturity';

export interface BillEvent {
  /** Unique within the month. */
  id: string;
  kind: BillKind;
  /** `yyyy-MM-dd`. */
  day: string;
  title: string;
  amount: number;
  /** `done`: already in the ledger. `overdue`: a card bill past its date. */
  state: 'due' | 'done' | 'overdue';
  /** The next card bill, whose statement hasn't closed yet: what is on it so far. */
  estimate?: true;
  /** Where tapping it leads. */
  url: string;
}

export interface BillDay {
  key: string;
  date: Date;
  /** False for the days that only fill up the first and last week. */
  inMonth: boolean;
  isToday: boolean;
  events: BillEvent[];
}

export interface BillCalendar {
  /** "June 2026". */
  label: string;
  weeks: BillDay[][];
  /** Every event of the month, earliest first. */
  events: BillEvent[];
  /** Still to be paid this month. Transfers between own accounts are not in it, card bills are. */
  toPay: number;
  /** Still to come in this month, maturities included. */
  toReceive: number;
}

export interface BillCalendarInput {
  /** Raw store lists; what isn't posted yet is worked out here. */
  accounts: Account[];
  transactions: Transaction[];
  recurring: RecurringTransaction[];
  loans: Loan[];
  loanPrepayments: LoanPrepayment[];
  categories: Category[];
  now: Date;
  /** 0 = this calendar month, 1 = next month, -1 = last month. */
  monthOffset?: number;
  weekStartsOn?: WeekStartsOn;
  /** Card bills need balances, which transactions-only mode doesn't keep. */
  includeCards?: boolean;
}

const dayKey = (date: Date) => format(date, 'yyyy-MM-dd');

/** By character code, so both apps order alike whatever the device's language. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const KIND_ORDER: BillKind[] = ['card', 'emi', 'bill', 'transfer', 'income', 'maturity'];

export function buildBillCalendar(input: BillCalendarInput): BillCalendar {
  const { now, recurring, transactions, loans, loanPrepayments } = input;
  const weekStartsOn = input.weekStartsOn ?? DEFAULT_WEEK_STARTS_ON;
  const start = startOfMonth(addMonths(startOfMonth(now), input.monthOffset ?? 0));
  const end = endOfMonth(start);
  const inMonth = (date: Date) =>
    date.getTime() >= start.getTime() && date.getTime() <= end.getTime();
  const categoryName = new Map(input.categories.map((c) => [c.id, c.name]));
  const titleOf = (row: { note: string; merchant?: string; categoryId: string }) =>
    row.note.trim() || row.merchant || categoryName.get(row.categoryId) || 'Recurring';
  const loanByRule = new Map(
    loans.flatMap((l) => (l.recurringId ? [[l.recurringId, l]] : [])) as [string, Loan][],
  );
  const kindOf = (type: Transaction['type'], ruleId: string | undefined): BillKind =>
    ruleId && loanByRule.has(ruleId) ? 'emi' : type === 'expense' ? 'bill' : type;

  const events: BillEvent[] = [];

  // Posted by a rule, or entered ahead of its day.
  for (const t of transactions) {
    const upcoming = isUpcoming(t, now);
    if (!t.recurringId && !upcoming) continue;
    const date = parseISO(t.date);
    if (!inMonth(date)) continue;
    events.push({
      id: `transaction:${t.id}`,
      kind: kindOf(t.type, t.recurringId),
      day: dayKey(date),
      title: loanByRule.get(t.recurringId ?? '')?.name ?? titleOf(t),
      amount: t.amount,
      state: upcoming ? 'due' : 'done',
      url: `/edit-transaction/${t.id}`,
    });
  }

  for (const rule of recurring) {
    const loan = loanByRule.get(rule.id);
    // Counted from now, so an installment's number says which one it is.
    futureOccurrences(rule, now, end).forEach((date, i) => {
      if (!inMonth(date)) return;
      const amount = loan
        ? loanInstallmentAmount(loan, loanPrepayments, rule.occurrenceCount + i + 1, rule.amount)
        : rule.amount;
      events.push({
        id: `rule:${rule.id}:${dayKey(date)}`,
        kind: kindOf(rule.type, rule.id),
        day: dayKey(date),
        title: loan?.name ?? titleOf(rule),
        amount,
        state: 'due',
        url: loan ? `/loan-schedule/${loan.id}` : '/recurring',
      });
    });
  }

  if (input.includeCards !== false) {
    const today = currentAccounts(input.accounts, transactions, now);
    const posted = transactions.filter((t) => !isUpcoming(t, now));
    for (const card of activeAccounts(today)) {
      if (card.type !== 'credit' || !card.statementCloseDay || card.paymentDueDays === undefined) {
        continue;
      }
      const due = getCreditCardDueInfo(card, posted, now);
      if (due && inMonth(due.dueDate)) {
        events.push({
          id: `card:${card.id}:${dayKey(due.dueDate)}`,
          kind: 'card',
          day: dayKey(due.dueDate),
          title: card.name,
          amount: due.outstanding,
          state: due.isOverdue ? 'overdue' : 'due',
          url: `/account/${card.id}`,
        });
      }
      const closeDay = normalizeMonthStartDay(card.statementCloseDay);
      const closeThisMonth = new Date(now.getFullYear(), now.getMonth(), closeDay);
      const nextClose = now.getDate() >= closeDay ? addMonths(closeThisMonth, 1) : closeThisMonth;
      const nextDue = addDays(nextClose, Math.max(0, Math.trunc(card.paymentDueDays)));
      const soFar = roundMoney(Math.max(0, -card.balance) - (due?.outstanding ?? 0));
      if (soFar > 0 && inMonth(nextDue)) {
        events.push({
          id: `card:${card.id}:${dayKey(nextDue)}`,
          kind: 'card',
          day: dayKey(nextDue),
          title: card.name,
          amount: soFar,
          state: 'due',
          estimate: true,
          url: `/account/${card.id}`,
        });
      }
    }
  }

  for (const account of input.accounts) {
    if (!isDepositAccount(account)) continue;
    const maturity = depositMaturityDate(account);
    if (!maturity || !inMonth(maturity)) continue;
    if (account.archivedAt && !account.deposit?.maturedAt) continue;
    events.push({
      id: `maturity:${account.id}`,
      kind: 'maturity',
      day: dayKey(maturity),
      title: account.name,
      amount: depositMaturityAmount(account),
      state: account.deposit?.maturedAt ? 'done' : 'due',
      url: `/account/${account.id}`,
    });
  }

  events.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      compare(a.title, b.title) ||
      compare(a.id, b.id),
  );

  const byDay = new Map<string, BillEvent[]>();
  for (const event of events) byDay.set(event.day, [...(byDay.get(event.day) ?? []), event]);

  const weeks: BillDay[][] = [];
  const todayKey = dayKey(now);
  for (
    let weekStart = startOfWeek(start, { weekStartsOn });
    weekStart.getTime() <= end.getTime();
    weekStart = addDays(weekStart, 7)
  ) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const date = startOfDay(addDays(weekStart, i));
        const key = dayKey(date);
        return {
          key,
          date,
          inMonth: isSameMonth(date, start),
          isToday: key === todayKey,
          events: byDay.get(key) ?? [],
        };
      }),
    );
  }

  const total = (kinds: BillKind[]) =>
    roundMoney(
      events
        .filter((e) => e.state !== 'done' && kinds.includes(e.kind))
        .reduce((sum, e) => sum + e.amount, 0),
    );
  return {
    label: format(start, 'MMMM yyyy'),
    weeks,
    events,
    toPay: total(['card', 'emi', 'bill']),
    toReceive: total(['income', 'maturity']),
  };
}

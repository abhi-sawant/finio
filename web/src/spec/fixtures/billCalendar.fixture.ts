import type { Account, Category, Loan, RecurringTransaction, Transaction } from '@/types';
import { buildBillCalendar, type BillCalendarInput } from '@/utils/billCalendar';
import { at, gc, type GoldenCase } from '../golden';

const iso = (y: number, m: number, d: number, h = 9) => at(y, m, d, h).toISOString();

const account = (id: string, extra: Partial<Account> = {}): Account => ({
  id,
  name: id,
  type: 'savings',
  color: '#000',
  icon: 'landmark',
  balance: 50000,
  openingBalance: 50000,
  createdAt: iso(2026, 1, 1),
  ...extra,
});
const rule = (id: string, extra: Partial<RecurringTransaction> = {}): RecurringTransaction => ({
  id,
  type: 'expense',
  amount: 499,
  accountId: 'bank',
  categoryId: 'fun',
  note: '',
  labels: [],
  frequency: 'monthly',
  startDate: iso(2026, 1, 31),
  lastRunDate: iso(2026, 5, 31),
  occurrenceCount: 5,
  createdAt: iso(2026, 1, 1),
  ...extra,
});
const row = (id: string, extra: Partial<Transaction>): Transaction => ({
  id,
  type: 'expense',
  amount: 800,
  accountId: 'bank',
  categoryId: 'fun',
  date: iso(2026, 6, 3),
  note: '',
  labels: [],
  createdAt: iso(2026, 6, 3),
  ...extra,
});

export default function cases(): GoldenCase[] {
  const loan: Loan = {
    id: 'loan',
    name: 'Bike loan',
    principal: 60000,
    interestRate: 9.5,
    tenureMonths: 8,
    startDate: iso(2026, 2, 12),
    accountId: 'bank',
    categoryId: 'emi',
    recurringId: 'emi-rule',
    createdAt: iso(2026, 1, 12),
  } as Loan;
  const card = {
    type: 'credit' as const,
    balance: -9000,
    openingBalance: 0,
    creditLimit: 100000,
    statementCloseDay: 10,
    paymentDueDays: 18,
  };
  const deposit = {
    amount: 20000,
    interestRate: 7,
    startDate: iso(2025, 6, 20, 0),
    maturityDate: iso(2026, 6, 20, 0),
    linkedAccountId: 'bank',
  };
  const input: BillCalendarInput = {
    accounts: [
      account('bank'),
      account('Card', card),
      account('No cycle', { ...card, statementCloseDay: undefined }),
      account('Closed card', { ...card, archivedAt: iso(2026, 5, 1) }),
      account('FD', { type: 'fd', deposit }),
      account('Matured', {
        type: 'fd',
        archivedAt: iso(2026, 6, 5),
        deposit: { ...deposit, maturityDate: iso(2026, 6, 5, 0), maturedAt: iso(2026, 6, 5) },
      }),
      account('Broken early', {
        type: 'fd',
        archivedAt: iso(2026, 4, 5),
        deposit: { ...deposit, maturityDate: iso(2026, 6, 25, 0) },
      }),
    ],
    transactions: [
      row('posted', { recurringId: 'gym', note: 'Gym', date: iso(2026, 6, 1) }),
      row('by hand', { note: 'Lunch' }),
      row('ahead', { note: '', merchant: 'Dentist', date: iso(2026, 6, 22), amount: 1500 }),
      row('ahead-in', { type: 'income', date: iso(2026, 7, 1), amount: 90000 }),
      row('on card', { accountId: 'Card', amount: 6000, date: iso(2026, 6, 4) }),
      row('on card later', { accountId: 'Card', amount: 3000, date: iso(2026, 6, 13) }),
      row('old emi', { recurringId: 'emi-rule', note: 'EMI', date: iso(2026, 5, 12) }),
    ],
    recurring: [
      rule('streaming'),
      rule('gym', { startDate: iso(2026, 1, 1), lastRunDate: iso(2026, 6, 1), note: 'Gym' }),
      rule('paused', { pausedAt: iso(2026, 6, 1) }),
      rule('salary', {
        type: 'income',
        amount: 85000,
        note: 'Salary',
        startDate: iso(2026, 1, 28),
        lastRunDate: iso(2026, 5, 28),
      }),
      rule('sip', {
        type: 'transfer',
        toAccountId: 'fund',
        frequency: 'weekly',
        interval: 2,
        note: 'SIP',
        startDate: iso(2026, 6, 2),
        lastRunDate: iso(2026, 6, 2),
        occurrenceCount: 1,
        maxOccurrences: 4,
      }),
      rule('emi-rule', {
        amount: 7770,
        startDate: iso(2026, 2, 12),
        lastRunDate: iso(2026, 5, 12),
        occurrenceCount: 4,
        maxOccurrences: 8,
        categoryId: 'emi',
      }),
    ],
    loans: [loan],
    loanPrepayments: [
      {
        id: 'p',
        loanId: 'loan',
        amount: 10000,
        date: iso(2026, 6, 1),
        note: '',
        createdAt: iso(2026, 6, 1),
      },
    ],
    categories: [
      { id: 'fun', name: 'Entertainment', icon: 'tv', color: '#000', type: 'expense' } as Category,
    ],
    now: at(2026, 6, 15, 12),
  };
  const inputs: [string, BillCalendarInput][] = [
    ['this month', input],
    ['next month', { ...input, monthOffset: 1 }],
    ['last month', { ...input, monthOffset: -1 }],
    ['the EMIs end', { ...input, monthOffset: 3 }],
    ['week starts on Sunday', { ...input, weekStartsOn: 0 }],
    ['without cards', { ...input, includeCards: false }],
    ['the bill is late', { ...input, now: at(2026, 6, 29, 12) }],
    ['the day it closes', { ...input, now: at(2026, 6, 10, 0) }],
    ['month end', { ...input, now: at(2026, 1, 31, 12), monthOffset: 1 }],
    ['empty', { ...input, accounts: [], transactions: [], recurring: [], loans: [] }],
  ];
  return inputs.map(([name, i]) => {
    const calendar = buildBillCalendar(i);
    return gc(
      'buildBillCalendar',
      [i],
      {
        ...calendar,
        weeks: calendar.weeks.map((week) =>
          week.map((d) => [d.key, d.inMonth, d.isToday, d.events.map((e) => e.id)]),
        ),
      },
      name,
    );
  });
}

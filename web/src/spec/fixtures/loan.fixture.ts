import {
  buildAmortizationSchedule,
  calculateEmi,
  emiCoversInterest,
  groupScheduleByYear,
  loanInstallmentAmount,
  loanRuleAmount,
  loanScheduleInput,
  loanStatus,
  loanTermsOn,
  loansOutstandingAt,
  maxPrepayment,
  monthlyRate,
  simulatePrepaymentImpact,
  syncLoanRules,
  tenureForEmi,
  type LoanScheduleInput,
} from '@/utils/loan';
import type { Loan, LoanPrepayment, RecurringTransaction } from '@/types';
import { at, gc, type GoldenCase } from '../golden';

const base: LoanScheduleInput = {
  principal: 100000,
  interestRate: 12,
  tenureMonths: 12,
  startDate: '2026-01-05T00:00:00.000Z',
};

const loans: [string, LoanScheduleInput][] = [
  ['textbook', base],
  // The bank rounds its EMI up, or down, or takes far less than the formula says.
  ['bank-emi-up', { ...base, emi: 8900 }],
  ['bank-emi-down', { ...base, emi: 8800 }],
  ['bank-emi-low', { ...base, emi: 5000 }],
  ['bank-emi-under-interest', { ...base, emi: 900 }],
  [
    'floating',
    {
      ...base,
      tenureMonths: 36,
      rateChanges: [
        { date: '2026-06-01T00:00:00.000Z', interestRate: 14 },
        { date: '2027-02-05T00:00:00.000Z', interestRate: 13.25, emi: 3500 },
      ],
    },
  ],
  [
    'floating-prepaid',
    {
      ...base,
      tenureMonths: 24,
      emi: 4750,
      rateChanges: [{ date: '2026-04-20T00:00:00.000Z', interestRate: 9 }],
      prepayments: [{ amount: 20000, date: '2026-08-20T00:00:00.000Z' }],
    },
  ],
  ['zero-rate', { ...base, interestRate: 0, tenureMonths: 10 }],
  [
    'zero-rate-uneven',
    { principal: 100000, interestRate: 0, tenureMonths: 7, startDate: base.startDate },
  ],
  [
    'home',
    {
      principal: 4_500_000,
      interestRate: 8.65,
      tenureMonths: 240,
      startDate: '2024-03-10T00:00:00.000Z',
    },
  ],
  [
    'car-paise',
    {
      principal: 612345.67,
      interestRate: 9.25,
      tenureMonths: 60,
      startDate: '2025-08-31T18:30:00.000Z',
    },
  ],
  [
    'month-end-local',
    {
      principal: 50000,
      interestRate: 14,
      tenureMonths: 24,
      startDate: at(2026, 1, 31).toISOString(),
    },
  ],
  ['date-only', { principal: 25000, interestRate: 10.5, tenureMonths: 6, startDate: '2026-02-28' }],
  ['tiny', { principal: 1, interestRate: 36, tenureMonths: 3, startDate: base.startDate }],
  ['zero-principal', { ...base, principal: 0 }],
  ['zero-tenure', { ...base, tenureMonths: 0 }],
  ['negative-principal', { ...base, principal: -5000 }],
  ['with-prepay', { ...base, prepayments: [{ amount: 20000, date: '2026-03-01T00:00:00.000Z' }] }],
  [
    'prepay-many',
    {
      ...base,
      tenureMonths: 36,
      prepayments: [
        { amount: 10000, date: '2026-01-05T00:00:00.000Z' },
        { amount: 5000.555, date: '2026-01-20T00:00:00.000Z' },
        { amount: 0, date: '2026-02-01T00:00:00.000Z' },
        { amount: -500, date: '2026-03-01T00:00:00.000Z' },
        { amount: 2500.25, date: '2025-11-01T00:00:00.000Z' }, // before the start → month 1
        { amount: 15000, date: '2027-06-15T00:00:00.000Z' },
      ],
    },
  ],
  ['prepay-huge', { ...base, prepayments: [{ amount: 1e7, date: '2026-02-10T00:00:00.000Z' }] }],
  [
    'prepay-past-end',
    { ...base, prepayments: [{ amount: 1000, date: '2031-01-01T00:00:00.000Z' }] },
  ],
  [
    'prepay-this-month',
    {
      ...base,
      interestRate: 0,
      tenureMonths: 10,
      prepayments: [{ amount: 20000, date: '2026-04-19T00:00:00.000Z' }],
    },
  ],
];

const nows = [
  new Date('2025-12-01T00:00:00.000Z'),
  new Date('2026-01-05T00:00:00.000Z'),
  new Date('2026-01-04T23:59:59.999Z'),
  new Date('2026-04-20T00:00:00.000Z'),
  new Date('2027-06-01T00:00:00.000Z'),
  new Date('2050-01-01T00:00:00.000Z'),
];

export default function cases(): GoldenCase[] {
  const out: GoldenCase[] = [];
  for (const r of [0, 1, 8.5, 12, 36, -6]) out.push(gc('monthlyRate', [r], monthlyRate(r)));
  for (const [p, r, n] of [
    [100000, 12, 12],
    [12000, 0, 12],
    [0, 10, 12],
    [10000, 10, 0],
    [-1, 10, 12],
    [10000, 10, -3],
    [4_500_000, 8.65, 240],
    [1, 36, 3],
    [100000, 0, 7],
    [999999.99, 7.35, 360],
    [100000, -6, 12],
    [250000, 24, 1],
  ]) {
    out.push(gc('calculateEmi', [p, r, n], calculateEmi(p, r, n)));
  }
  for (const [name, loan] of loans) {
    const schedule = buildAmortizationSchedule(loan);
    out.push(gc('buildAmortizationSchedule', [loan], schedule, name));
    // Args carry the loan, not the (already-asserted) schedule, to keep the fixture small.
    out.push(gc('groupScheduleByYear', [loan], groupScheduleByYear(schedule), name));
    for (const now of nows) {
      out.push(gc('loanStatus', [loan, now], loanStatus(loan, now), name));
      out.push(gc('maxPrepayment', [loan, now], maxPrepayment(loan, now), name));
    }
    for (const extra of [
      { amount: 20000, date: '2026-03-01T00:00:00.000Z' },
      { amount: 0, date: '2026-03-01T00:00:00.000Z' },
      { amount: 1e9, date: '2026-01-01T00:00:00.000Z' },
      { amount: 750.5, date: '2028-12-31T18:30:00.000Z' },
    ]) {
      out.push(
        gc('simulatePrepaymentImpact', [loan, extra], simulatePrepaymentImpact(loan, extra), name),
      );
    }
  }
  for (const [name, loan] of loans) {
    out.push(gc('emiCoversInterest', [loan], emiCoversInterest(loan), name));
    for (const date of [at(2026, 5, 31), at(2026, 6, 5), at(2027, 3, 1)]) {
      out.push(gc('loanTermsOn', [loan, date], loanTermsOn(loan, date), name));
    }
  }
  for (const [p, r, e] of [
    [100000, 12, 8884.88],
    [100000, 12, 8900],
    [100000, 12, 5000],
    [100000, 12, 1000],
    [100000, 12, 1000.5],
    [100000, 0, 9000],
    [400, 10, 5000],
    [0, 10, 5000],
    [100000, 10, 0],
    [2_317_450.5, 8.65, 39_469],
  ]) {
    out.push(gc('tenureForEmi', [p, r, e], tenureForEmi(p, r, e)));
  }
  out.push(gc('groupScheduleByYear', [[]], groupScheduleByYear([]), 'empty'));

  // Stored loans with their rules and prepayments.
  const stored = (id: string, extra: Partial<Loan> = {}): Loan => ({
    id,
    name: id,
    principal: 100000,
    interestRate: 12,
    tenureMonths: 12,
    startDate: '2026-01-05T00:00:00.000Z',
    accountId: 'bank',
    categoryId: 'cat-27',
    recurringId: `rule-${id}`,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  });
  const storedLoans = [
    stored('plain'),
    stored('prepaid'),
    stored('closed', { closedAt: '2026-05-01T00:00:00.000Z' }),
    stored('no-rule', { recurringId: undefined }),
  ];
  const prepayments: LoanPrepayment[] = [
    {
      id: 'p1',
      loanId: 'prepaid',
      amount: 40000,
      date: '2026-04-10T00:00:00.000Z',
      note: '',
      createdAt: '2026-04-10T00:00:00.000Z',
    },
  ];
  const ruleFor = (id: string): RecurringTransaction => ({
    id: `rule-${id}`,
    type: 'expense',
    amount: calculateEmi(100000, 12, 12),
    accountId: 'bank',
    categoryId: 'cat-27',
    note: '',
    labels: [],
    frequency: 'monthly',
    startDate: '2026-01-05T00:00:00.000Z',
    maxOccurrences: 12,
    occurrenceCount: 0,
    lastRunDate: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  const rules = ['plain', 'prepaid', 'closed', 'other'].map(ruleFor);
  // A bank EMI with a dated change: the rule follows it, unless the amount was typed by hand.
  const floating: Loan = {
    ...storedLoans[0],
    id: 'floating',
    recurringId: 'rule-floating',
    emi: 8900,
    rateChanges: [{ date: '2026-04-01T00:00:00.000Z', interestRate: 14, emi: 9100 }],
  };
  const floatingRules = [
    { ...ruleFor('floating'), amount: 8900, occurrenceCount: 2 },
    { ...ruleFor('floating'), amount: 8900, occurrenceCount: 3 },
    { ...ruleFor('floating'), amount: 7000, occurrenceCount: 3 },
  ];
  for (const rule of floatingRules) {
    out.push(gc('syncLoanRules', [[rule], [floating], []], syncLoanRules([rule], [floating], [])));
  }
  for (const n of [1, 3, 4, 12, 13]) {
    out.push(gc('loanRuleAmount', [floating, n], loanRuleAmount(floating, n)));
    for (const amount of [8900, 9100, 7000]) {
      out.push(
        gc(
          'loanInstallmentAmount',
          [floating, [], n, amount],
          loanInstallmentAmount(floating, [], n, amount),
          'floating',
        ),
      );
    }
  }
  out.push(gc('loanScheduleInput', [floating, []], loanScheduleInput(floating, []), 'floating'));
  for (const loan of storedLoans) {
    out.push(
      gc('loanScheduleInput', [loan, prepayments], loanScheduleInput(loan, prepayments), loan.id),
    );
    for (const n of [1, 7, 8, 12, 13]) {
      for (const amount of [rules[0].amount, 5000]) {
        out.push(
          gc(
            'loanInstallmentAmount',
            [loan, prepayments, n, amount],
            loanInstallmentAmount(loan, prepayments, n, amount),
            loan.id,
          ),
        );
      }
    }
  }
  out.push(
    gc(
      'syncLoanRules',
      [rules, storedLoans, prepayments],
      syncLoanRules(rules, storedLoans, prepayments),
    ),
    gc('syncLoanRules', [rules, storedLoans, []], syncLoanRules(rules, storedLoans, [])),
  );
  for (const asOf of [
    at(2025, 12, 1),
    at(2025, 12, 20),
    at(2026, 4, 9, 12),
    at(2026, 4, 11, 12),
    at(2026, 5, 2),
    at(2027, 6, 1),
  ]) {
    out.push(
      gc(
        'loansOutstandingAt',
        [storedLoans, prepayments, asOf],
        loansOutstandingAt(storedLoans, prepayments, asOf),
      ),
    );
  }
  return out;
}

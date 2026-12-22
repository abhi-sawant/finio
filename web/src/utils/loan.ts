import { addMonths, parseISO } from 'date-fns';
import { roundMoney } from '@/store/balance';
import type { Loan, LoanPrepayment, RecurringTransaction } from '@/types';

/**
 * Loan amortization — pure, so the EMI math and the "what if I prepay" calculator are testable
 * without a store or a browser. Nothing here reads or writes real transactions; it is purely a
 * plan derived from principal/rate/tenure plus whatever prepayments actually happened.
 */

export interface LoanPrepaymentInput {
  amount: number;
  /** ISO date the extra payment landed. */
  date: string;
}

export interface LoanScheduleInput {
  principal: number;
  /** Annual interest rate as a percent, e.g. 8.5 for 8.5%. */
  interestRate: number;
  /** Number of EMIs at origination. */
  tenureMonths: number;
  /** ISO date of the first EMI. */
  startDate: string;
  prepayments?: LoanPrepaymentInput[];
}

export interface AmortizationRow {
  /** 1-based installment number. */
  month: number;
  /** ISO date this installment is due. */
  date: string;
  openingBalance: number;
  interest: number;
  principal: number;
  /** `principal + interest` for this row — equal to the fixed EMI except possibly the last row. */
  emi: number;
  /** Extra principal applied this month from a dated prepayment, on top of the EMI. */
  prepayment: number;
  closingBalance: number;
}

export interface LoanStatus {
  emi: number;
  /** Interest over the full schedule, including any prepayments already on record. */
  totalInterest: number;
  /** Length of the schedule — at or below `tenureMonths`; prepayments only shorten it. */
  totalMonths: number;
  /** Balance right now, i.e. after every installment on or before `now`. */
  outstandingBalance: number;
  paidInstallments: number;
  totalInterestPaid: number;
  nextDueDate: string | null;
  /** Due date of the schedule's last installment. */
  payoffDate: string | null;
  isPaidOff: boolean;
}

export interface PrepaymentImpact {
  /** How many fewer installments the loan would take, this one included. */
  monthsSaved: number;
  interestSaved: number;
  newPayoffDate: string | null;
}

export function monthlyRate(annualRatePercent: number): number {
  return annualRatePercent / 12 / 100;
}

/** Standard EMI formula. Falls back to a flat split when the rate is 0. */
export function calculateEmi(
  principal: number,
  annualRatePercent: number,
  tenureMonths: number,
): number {
  if (principal <= 0 || tenureMonths <= 0) return 0;
  const r = monthlyRate(annualRatePercent);
  if (r === 0) return roundMoney(principal / tenureMonths);
  const factor = Math.pow(1 + r, tenureMonths);
  return roundMoney((principal * r * factor) / (factor - 1));
}

/** Whole calendar months from `startDate` to `date`, floored — which installment a date falls on. */
function monthsBetween(startDate: string, date: string): number {
  const start = parseISO(startDate);
  const target = parseISO(date);
  return (target.getFullYear() - start.getFullYear()) * 12 + (target.getMonth() - start.getMonth());
}

/**
 * Month-by-month amortization at a fixed EMI (computed once from the original principal, rate
 * and tenure — it never changes). Prepayments are applied as extra principal on the installment
 * they fall on or after, and the loan simply finishes early rather than the EMI shrinking. That
 * keeps `tenureMonths` a safe upper bound on the schedule's length in every case.
 */
export function buildAmortizationSchedule(loan: LoanScheduleInput): AmortizationRow[] {
  const emi = calculateEmi(loan.principal, loan.interestRate, loan.tenureMonths);
  const r = monthlyRate(loan.interestRate);

  const prepaymentsByMonth = new Map<number, number>();
  for (const p of loan.prepayments ?? []) {
    if (p.amount <= 0) continue;
    const month = Math.max(1, monthsBetween(loan.startDate, p.date) + 1);
    prepaymentsByMonth.set(month, roundMoney((prepaymentsByMonth.get(month) ?? 0) + p.amount));
  }

  const rows: AmortizationRow[] = [];
  let balance = loan.principal;
  let month = 0;

  while (balance > 0.005 && month < loan.tenureMonths) {
    month += 1;
    const openingBalance = balance;
    const interest = roundMoney(openingBalance * r);
    const principal = roundMoney(Math.min(emi - interest, openingBalance));
    let closingBalance = roundMoney(openingBalance - principal);

    const extra = Math.min(prepaymentsByMonth.get(month) ?? 0, closingBalance);
    closingBalance = roundMoney(closingBalance - extra);

    rows.push({
      month,
      date: addMonths(parseISO(loan.startDate), month - 1).toISOString(),
      openingBalance,
      interest,
      principal,
      emi: roundMoney(principal + interest),
      prepayment: extra,
      closingBalance,
    });

    balance = closingBalance;
  }

  return rows;
}

/** Where the loan actually stands `now`, from its schedule (including any real prepayments). */
export function loanStatus(loan: LoanScheduleInput, now = new Date()): LoanStatus {
  const schedule = buildAmortizationSchedule(loan);
  const emi = calculateEmi(loan.principal, loan.interestRate, loan.tenureMonths);
  const totalInterest = roundMoney(schedule.reduce((sum, row) => sum + row.interest, 0));

  const paidRows = schedule.filter((row) => parseISO(row.date) <= now);
  const remainingRows = schedule.slice(paidRows.length);
  const totalInterestPaid = roundMoney(paidRows.reduce((sum, row) => sum + row.interest, 0));
  const afterInstallments =
    paidRows.length > 0
      ? paidRows[paidRows.length - 1].closingBalance
      : (schedule[0]?.openingBalance ?? 0);
  // A prepayment dated on or before `now` has already left the account, but the schedule files
  // it under its installment's row — which may not be due yet (one made this month lands on the
  // next installment). Take it off here, or the balance ignores money that was really paid.
  const pendingPrepaid = (loan.prepayments ?? []).reduce((sum, p) => {
    if (p.amount <= 0 || parseISO(p.date) > now) return sum;
    const month = Math.max(1, monthsBetween(loan.startDate, p.date) + 1);
    return month > paidRows.length ? sum + p.amount : sum;
  }, 0);
  const outstandingBalance = roundMoney(Math.max(0, afterInstallments - pendingPrepaid));

  return {
    emi,
    totalInterest,
    totalMonths: schedule.length,
    outstandingBalance,
    paidInstallments: paidRows.length,
    totalInterestPaid,
    nextDueDate: remainingRows[0]?.date ?? null,
    payoffDate: schedule[schedule.length - 1]?.date ?? null,
    isPaidOff: schedule.length > 0 && remainingRows.length === 0,
  };
}

/**
 * The most a new prepayment can be: what is still owed right now. Anything above that would
 * pay the lender more than the loan is worth and drive the source account negative for nothing.
 */
export function maxPrepayment(loan: LoanScheduleInput, now = new Date()): number {
  return loanStatus(loan, now).outstandingBalance;
}

/**
 * "What if I paid an extra ₹X on this date?" — compares the schedule with and without one more
 * prepayment on top of whatever the loan already has on record.
 */
export function simulatePrepaymentImpact(
  loan: LoanScheduleInput,
  extra: LoanPrepaymentInput,
): PrepaymentImpact {
  const baseline = buildAmortizationSchedule(loan);
  const withExtra = buildAmortizationSchedule({
    ...loan,
    prepayments: [...(loan.prepayments ?? []), extra],
  });

  const interestOf = (schedule: AmortizationRow[]) =>
    roundMoney(schedule.reduce((sum, row) => sum + row.interest, 0));

  return {
    monthsSaved: baseline.length - withExtra.length,
    interestSaved: roundMoney(interestOf(baseline) - interestOf(withExtra)),
    newPayoffDate: withExtra[withExtra.length - 1]?.date ?? null,
  };
}

export interface ScheduleYearGroup {
  /** Calendar year (local time) of the installments' due dates. */
  year: number;
  rows: AmortizationRow[];
  /** Sum of every EMI plus any prepayment due in this year. */
  totalPaid: number;
  /** Sum of the interest portion of this year's EMIs. */
  totalInterest: number;
  /** Sum of the principal portion of this year's EMIs, prepayments included. */
  totalPrincipal: number;
}

/**
 * Groups an amortization schedule by the calendar year each installment falls due in, keeping
 * schedule order. Rows are assumed sorted by date (as `buildAmortizationSchedule` returns them).
 */
export function groupScheduleByYear(schedule: AmortizationRow[]): ScheduleYearGroup[] {
  const groups: ScheduleYearGroup[] = [];
  for (const row of schedule) {
    const year = parseISO(row.date).getFullYear();
    let group = groups[groups.length - 1];
    if (!group || group.year !== year) {
      group = { year, rows: [], totalPaid: 0, totalInterest: 0, totalPrincipal: 0 };
      groups.push(group);
    }
    group.rows.push(row);
    group.totalPaid = roundMoney(group.totalPaid + row.emi + row.prepayment);
    group.totalInterest = roundMoney(group.totalInterest + row.interest);
    group.totalPrincipal = roundMoney(group.totalPrincipal + row.principal + row.prepayment);
  }
  return groups;
}

/** A stored loan and the prepayments on record for it, as the schedule functions take them. */
export function loanScheduleInput(loan: Loan, prepayments: LoanPrepayment[]): LoanScheduleInput {
  return {
    principal: loan.principal,
    interestRate: loan.interestRate,
    tenureMonths: loan.tenureMonths,
    startDate: loan.startDate,
    prepayments: prepayments
      .filter((p) => p.loanId === loan.id)
      .map((p) => ({ amount: p.amount, date: p.date })),
  };
}

/**
 * Each open loan's EMI rule, stopped at the end of the loan's *current* schedule. Prepayments
 * shorten the schedule, and a rule still capped at the original tenure would keep charging after
 * the loan is finished. Returns the same array when nothing changes.
 */
export function syncLoanRules(
  recurring: RecurringTransaction[],
  loans: Loan[],
  prepayments: LoanPrepayment[],
): RecurringTransaction[] {
  const limits = new Map<string, number>();
  for (const loan of loans) {
    if (!loan.recurringId || loan.closedAt) continue;
    limits.set(
      loan.recurringId,
      buildAmortizationSchedule(loanScheduleInput(loan, prepayments)).length,
    );
  }
  let changed = false;
  const next = recurring.map((rule) => {
    const limit = limits.get(rule.id);
    if (!limit || rule.maxOccurrences === limit) return rule;
    changed = true;
    return { ...rule, maxOccurrences: limit };
  });
  return changed ? next : recurring;
}

/**
 * What installment `number` (1-based) really costs. Every EMI is the same except the last, which is
 * only what is left. A rule amount the user has changed by hand is left alone.
 */
export function loanInstallmentAmount(
  loan: Loan,
  prepayments: LoanPrepayment[],
  number: number,
  ruleAmount: number,
): number {
  const emi = calculateEmi(loan.principal, loan.interestRate, loan.tenureMonths);
  if (ruleAmount !== emi) return ruleAmount;
  const schedule = buildAmortizationSchedule(loanScheduleInput(loan, prepayments));
  return number === schedule.length ? schedule[number - 1].emi : ruleAmount;
}

/**
 * Everything owed across all loans at `asOf`, from their schedules. A loan counts from a month
 * before its first EMI (when the money was borrowed) until it is closed.
 */
export function loansOutstandingAt(
  loans: Loan[],
  prepayments: LoanPrepayment[],
  asOf: Date,
): number {
  const known = prepayments.filter((p) => parseISO(p.date) <= asOf);
  let total = 0;
  for (const loan of loans) {
    if (loan.closedAt && parseISO(loan.closedAt) <= asOf) continue;
    if (asOf < addMonths(parseISO(loan.startDate), -1)) continue;
    total += loanStatus(loanScheduleInput(loan, known), asOf).outstandingBalance;
  }
  return roundMoney(total);
}

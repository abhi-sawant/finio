import { addMonths, parseISO } from 'date-fns';
import { roundMoney } from '@/store/balance';
import type { Loan, LoanPrepayment, LoanRateChange, RecurringTransaction } from '@/types';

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
  /** The bank's own EMI, when it isn't the formula's. */
  emi?: number;
  /** Rate changes of a floating loan, oldest first. */
  rateChanges?: LoanRateChange[];
}

/** Longest schedule a loan with its own EMI or rate changes may have: fifty years. */
export const MAX_LOAN_MONTHS = 600;

export interface AmortizationRow {
  /** 1-based installment number. */
  month: number;
  /** ISO date this installment is due. */
  date: string;
  openingBalance: number;
  interest: number;
  principal: number;
  /** `principal + interest` for this row — the EMI in force, except possibly the last row. */
  emi: number;
  /** Extra principal applied this month from a dated prepayment, on top of the EMI. */
  prepayment: number;
  closingBalance: number;
}

export interface LoanStatus {
  /** The EMI of the next installment due (or of the last one, once all are). */
  emi: number;
  /** Interest over the full schedule, including any prepayments already on record. */
  totalInterest: number;
  /**
   * Length of the schedule. Prepayments shorten it; the bank's own EMI or a rate change can move it
   * either way.
   */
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

/** The rate, and the EMI, of the installment due on `date`. */
export function loanTermsOn(
  loan: Omit<LoanScheduleInput, 'startDate' | 'prepayments'>,
  date: Date,
): { interestRate: number; emi: number } {
  let interestRate = loan.interestRate;
  let emi = loan.emi ?? calculateEmi(loan.principal, loan.interestRate, loan.tenureMonths);
  for (const change of loan.rateChanges ?? []) {
    if (parseISO(change.date) > date) break;
    interestRate = change.interestRate;
    emi = change.emi ?? emi;
  }
  return { interestRate, emi };
}

/**
 * How many installments of `emi` clear `principal`, or null when it doesn't even cover the interest.
 * A remainder under half an EMI is added to the last one, as `buildAmortizationSchedule` does.
 */
export function tenureForEmi(
  principal: number,
  annualRatePercent: number,
  emi: number,
): number | null {
  if (principal <= 0 || emi <= 0) return null;
  const r = monthlyRate(annualRatePercent);
  if (emi <= principal * r) return null;
  const exact = r === 0 ? principal / emi : -Math.log(1 - (principal * r) / emi) / Math.log(1 + r);
  const months = Math.max(1, Math.round(exact));
  return months > MAX_LOAN_MONTHS ? null : months;
}

/** Whether every EMI in force really reduces the loan. False means the bank must have raised it. */
export function emiCoversInterest(loan: LoanScheduleInput): boolean {
  return buildAmortizationSchedule(loan).every((row) => {
    const { interestRate, emi } = loanTermsOn(loan, parseISO(row.date));
    return emi > row.openingBalance * monthlyRate(interestRate);
  });
}

/** Whole calendar months from `startDate` to `date`, floored — which installment a date falls on. */
function monthsBetween(startDate: string, date: string): number {
  const start = parseISO(startDate);
  const target = parseISO(date);
  return (target.getFullYear() - start.getFullYear()) * 12 + (target.getMonth() - start.getMonth());
}

/**
 * Month-by-month amortization. The EMI is computed once from the original principal, rate and
 * tenure, unless the loan has the bank's own. Prepayments are applied as extra principal on the
 * installment they fall on or after, and the loan simply finishes early rather than the EMI
 * shrinking.
 *
 * With the formula's EMI and a fixed rate, `tenureMonths` is the most installments there can be.
 * With the bank's EMI or a rate change the loan runs until it is cleared: a remainder under half an
 * EMI at the planned end joins the last installment, and an EMI that has fallen below the interest
 * is raised to one that still ends the loan on time.
 */
export function buildAmortizationSchedule(loan: LoanScheduleInput): AmortizationRow[] {
  const ownTerms = loan.emi !== undefined || (loan.rateChanges?.length ?? 0) > 0;
  const lastMonth = ownTerms ? Math.max(MAX_LOAN_MONTHS, loan.tenureMonths) : loan.tenureMonths;

  const prepaymentsByMonth = new Map<number, number>();
  for (const p of loan.prepayments ?? []) {
    if (p.amount <= 0) continue;
    const month = Math.max(1, monthsBetween(loan.startDate, p.date) + 1);
    prepaymentsByMonth.set(month, roundMoney((prepaymentsByMonth.get(month) ?? 0) + p.amount));
  }

  const rows: AmortizationRow[] = [];
  let balance = loan.principal;
  let month = 0;

  while (balance > 0.005 && month < lastMonth) {
    month += 1;
    const openingBalance = balance;
    const date = addMonths(parseISO(loan.startDate), month - 1);
    const terms = loanTermsOn(loan, date);
    const interest = roundMoney(openingBalance * monthlyRate(terms.interestRate));
    let emi = terms.emi;
    if (ownTerms && emi <= interest) {
      emi = calculateEmi(
        openingBalance,
        terms.interestRate,
        Math.max(1, loan.tenureMonths - month + 1),
      );
    }
    let principal = roundMoney(Math.min(emi - interest, openingBalance));
    if (ownTerms && month >= loan.tenureMonths) {
      const left = roundMoney(openingBalance - principal);
      if (left < emi / 2 || month === lastMonth) principal = openingBalance;
    }
    let closingBalance = roundMoney(openingBalance - principal);

    const extra = Math.min(prepaymentsByMonth.get(month) ?? 0, closingBalance);
    closingBalance = roundMoney(closingBalance - extra);

    rows.push({
      month,
      date: date.toISOString(),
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
  const totalInterest = roundMoney(schedule.reduce((sum, row) => sum + row.interest, 0));

  const paidRows = schedule.filter((row) => parseISO(row.date) <= now);
  const remainingRows = schedule.slice(paidRows.length);
  const nextRow = remainingRows[0] ?? schedule[schedule.length - 1];
  const { emi } = loanTermsOn(loan, nextRow ? parseISO(nextRow.date) : now);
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
    ...(loan.emi !== undefined ? { emi: loan.emi } : {}),
    ...(loan.rateChanges ? { rateChanges: loan.rateChanges } : {}),
    prepayments: prepayments
      .filter((p) => p.loanId === loan.id)
      .map((p) => ({ amount: p.amount, date: p.date })),
  };
}

/** Every EMI the loan has had. A rule charging anything else was changed by the user. */
function loanEmis(loan: Loan): number[] {
  return [
    loan.emi ?? calculateEmi(loan.principal, loan.interestRate, loan.tenureMonths),
    ...(loan.rateChanges ?? []).flatMap((c) => (c.emi !== undefined ? [c.emi] : [])),
  ];
}

/** What the loan's rule should charge for its installment number `number` (1-based). */
export function loanRuleAmount(loan: Loan, number: number): number {
  return loanTermsOn(loan, addMonths(parseISO(loan.startDate), number - 1)).emi;
}

/**
 * Each open loan's EMI rule, stopped at the end of the loan's *current* schedule and charging the
 * EMI now in force. Prepayments shorten the schedule, and a rule still capped at the original tenure
 * would keep charging after the loan is finished. Returns the same array when nothing changes.
 */
export function syncLoanRules(
  recurring: RecurringTransaction[],
  loans: Loan[],
  prepayments: LoanPrepayment[],
): RecurringTransaction[] {
  const byRule = new Map<string, { loan: Loan; limit: number }>();
  for (const loan of loans) {
    if (!loan.recurringId || loan.closedAt) continue;
    byRule.set(loan.recurringId, {
      loan,
      limit: buildAmortizationSchedule(loanScheduleInput(loan, prepayments)).length,
    });
  }
  let changed = false;
  const next = recurring.map((rule) => {
    const entry = byRule.get(rule.id);
    if (!entry || !entry.limit) return rule;
    const { loan, limit } = entry;
    const amount = loanEmis(loan).includes(rule.amount)
      ? loanRuleAmount(loan, rule.occurrenceCount + 1)
      : rule.amount;
    if (rule.maxOccurrences === limit && rule.amount === amount) return rule;
    changed = true;
    return { ...rule, maxOccurrences: limit, amount };
  });
  return changed ? next : recurring;
}

/**
 * What installment `number` (1-based) really costs: the EMI then in force, or for the last one only
 * what is left. A rule amount the user has changed by hand is left alone.
 */
export function loanInstallmentAmount(
  loan: Loan,
  prepayments: LoanPrepayment[],
  number: number,
  ruleAmount: number,
): number {
  if (!loanEmis(loan).includes(ruleAmount)) return ruleAmount;
  const schedule = buildAmortizationSchedule(loanScheduleInput(loan, prepayments));
  return schedule[number - 1]?.emi ?? ruleAmount;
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

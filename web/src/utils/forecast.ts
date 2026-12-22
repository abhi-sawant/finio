import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  format,
  parseISO,
  startOfDay,
} from 'date-fns';
import { roundMoney } from '@/store/balance';
import { futureOccurrences } from '@/store/recurring';
import { activeAccounts, isLiquidAccount, transactionCategoryAmounts } from './calculations';
import { isUpcoming } from './ledger';
import { amountsMatch, normalizeNote } from './insights';
import type { Account, RecurringTransaction, Transaction, TransactionType } from '@/types';

/**
 * Cash-flow forecast.
 *
 * Projects *liquid* cash — open, non-credit accounts — forward from what the app already has:
 * recurring rules and transactions dated ahead (known amounts on known dates), income that arrives
 * every month without a rule, and the recent per-category spending average (everything else). Spending on a credit card doesn't move liquid cash on the day it
 * happens, so it only appears here when the card payment transfer does; that keeps the two
 * halves of the projection consistent rather than double-counting card spend.
 */

/** How far ahead the projection runs by default. */
export const DEFAULT_FORECAST_DAYS = 90;

/** How much history the everyday-spend average is drawn from. */
export const DEFAULT_LOOKBACK_DAYS = 90;

/**
 * Open accounts that hold spendable cash. Credit lines are a liability, not a balance to draw
 * down, and a deposit is locked until maturity — so an RD installment is a real cash outflow.
 */
export function liquidAccountIds(accounts: Account[]): Set<string> {
  return new Set(
    activeAccounts(accounts)
      .filter(isLiquidAccount)
      .map((a) => a.id),
  );
}

/** Sum of the liquid accounts' current balances — where the projection starts from. */
export function liquidBalance(accounts: Account[]): number {
  return roundMoney(
    activeAccounts(accounts)
      .filter(isLiquidAccount)
      .reduce((sum, a) => sum + a.balance, 0),
  );
}

/**
 * Signed effect on total liquid cash. A transfer between two liquid accounts nets to zero;
 * one that crosses the boundary (paying a card off, moving money into an investment) doesn't.
 */
export function liquidDelta(
  item: { type: TransactionType; amount: number; accountId: string; toAccountId?: string },
  liquid: Set<string>,
): number {
  const fromLiquid = liquid.has(item.accountId);

  if (item.type === 'expense') return fromLiquid ? -item.amount : 0;
  if (item.type === 'income') return fromLiquid ? item.amount : 0;

  const toLiquid = item.toAccountId ? liquid.has(item.toAccountId) : false;
  if (fromLiquid === toLiquid) return 0;
  return fromLiquid ? -item.amount : item.amount;
}

/** How far back regular income is looked for: enough for three or four paydays. */
const INCOME_LOOKBACK_DAYS = 125;

/** How far one month's pay may sit from the typical one and still be the same income. */
const INCOME_TOLERANCE = 0.25;

/** Income that arrives about once a month but has no recurring rule — usually a salary. */
export interface RegularIncome {
  key: string;
  note: string;
  categoryId: string;
  accountId: string;
  /** The median of the payments seen. */
  amount: number;
  /** ISO date of the latest payment; the next is expected a month later. */
  lastDate: string;
}

/**
 * Finds monthly income nobody made a rule for. Without it the forecast has spending but no pay, and
 * always falls. Needs two payments 26–35 days apart, close in amount, with the latest still recent.
 */
export function detectRegularIncome(
  transactions: Transaction[],
  recurring: RecurringTransaction[],
  accounts: Account[],
  now = new Date(),
): RegularIncome[] {
  const liquid = liquidAccountIds(accounts);
  const from = startOfDay(addDays(now, -INCOME_LOOKBACK_DAYS));
  const rules = recurring.filter((rule) => rule.type === 'income');

  const groups = new Map<string, Transaction[]>();
  for (const t of transactions) {
    if (t.type !== 'income' || t.recurringId || !liquid.has(t.accountId)) continue;
    const date = parseISO(t.date);
    if (Number.isNaN(date.getTime()) || date < from || date > now) continue;
    const note = normalizeNote(t.note);
    const covered = rules.some(
      (rule) =>
        (rule.accountId === t.accountId && rule.categoryId === t.categoryId) ||
        (note !== '' && normalizeNote(rule.note) === note),
    );
    if (covered) continue;
    const key = `${t.accountId}|${note || t.categoryId}`;
    const group = groups.get(key);
    if (group) group.push(t);
    else groups.set(key, [t]);
  }

  const found: RegularIncome[] = [];
  for (const [key, rows] of groups) {
    if (rows.length < 2) continue;
    const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
    const regular = sorted.every((t, i) => {
      if (i === 0) return true;
      const gap = differenceInCalendarDays(parseISO(t.date), parseISO(sorted[i - 1].date));
      return gap >= 26 && gap <= 35;
    });
    if (!regular) continue;

    const amounts = sorted.map((t) => t.amount).sort((a, b) => a - b);
    const mid = Math.floor(amounts.length / 2);
    const typical = amounts.length % 2 === 0 ? (amounts[mid - 1] + amounts[mid]) / 2 : amounts[mid];
    if (amounts.some((amount) => Math.abs(amount - typical) > typical * INCOME_TOLERANCE)) continue;

    const latest = sorted[sorted.length - 1];
    if (differenceInCalendarDays(now, parseISO(latest.date)) > 40) continue;
    found.push({
      key,
      note: latest.note,
      categoryId: latest.categoryId,
      accountId: latest.accountId,
      amount: roundMoney(typical),
      lastDate: latest.date,
    });
  }
  return found.sort((a, b) => b.amount - a.amount);
}

export interface ScheduledFlow {
  /** The rule's id, `income:<key>` for detected income, or `tx:<id>` for a dated transaction. */
  ruleId: string;
  note: string;
  categoryId: string;
  date: Date;
  type: TransactionType;
  amount: number;
  /** Signed effect on liquid cash — negative for money leaving. */
  delta: number;
}

export interface CategoryAverage {
  categoryId: string;
  dailyAverage: number;
  monthlyAverage: number;
  /** This category's share of the estimated everyday spend, 0–1. */
  share: number;
}

export interface ForecastPoint {
  date: Date;
  /** `yyyy-MM-dd` — stable key for chart rows. */
  key: string;
  /** Projected liquid balance at the end of this day. */
  balance: number;
  scheduledIn: number;
  scheduledOut: number;
  /** Everyday spend estimated from category averages. */
  estimatedOut: number;
}

export interface CashFlowForecast {
  startBalance: number;
  endBalance: number;
  /** One point per day, starting with today at the current balance. */
  points: ForecastPoint[];
  /** Every projected dated flow in the window, chronologically. */
  scheduled: ScheduledFlow[];
  /** Monthly income that was detected rather than set up as a rule. */
  regularIncome: RegularIncome[];
  /** Whether any income at all is in the projection. */
  hasIncome: boolean;
  /** Per-category everyday spend, biggest first. */
  categoryAverages: CategoryAverage[];
  /** Estimated everyday (non-recurring) spend per day. */
  dailyEstimate: number;
  /** How many days of history the average was drawn from. */
  lookbackDays: number;
  totals: { scheduledIn: number; scheduledOut: number; estimatedOut: number };
  /** The lowest point of the projection. */
  low: { date: Date; balance: number } | null;
  /** First day the projection goes negative, if it ever does. */
  shortfallDate: Date | null;
  /** True when there is nothing to project from — no liquid accounts, no rules, no history. */
  isEmpty: boolean;
}

export interface ForecastInput {
  /** Balances as of today (see `currentAccounts`). */
  accounts: Account[];
  /** What counts as income and spending (see `reportableTransactions`). */
  transactions: Transaction[];
  /** Transactions dated after today, which `accounts` leaves out. */
  upcoming?: Transaction[];
  recurring: RecurringTransaction[];
  now?: Date;
  days?: number;
  lookbackDays?: number;
}

/**
 * Average everyday spend per category, per day. Transactions generated by a recurring rule are
 * left out: those are projected individually from the rules themselves, and counting them here
 * as well would bill every subscription twice. So are untagged expenses that look like an
 * active rule's charge (same account, category, note and amount) — e.g. a rent payment logged
 * by hand — otherwise the rule and the manual row would both be projected.
 */
export function categoryDailyAverages(
  transactions: Transaction[],
  accounts: Account[],
  options: { now?: Date; lookbackDays?: number; recurring?: RecurringTransaction[] } = {},
): { averages: CategoryAverage[]; dailyEstimate: number; lookbackDays: number } {
  const now = options.now ?? new Date();
  const window = Math.max(1, options.lookbackDays ?? DEFAULT_LOOKBACK_DAYS);
  const liquid = liquidAccountIds(accounts);
  const from = startOfDay(addDays(now, -(window - 1)));

  const rules = (options.recurring ?? [])
    .filter((rule) => !rule.pausedAt && rule.type === 'expense')
    .map((rule) => ({ rule, key: normalizeNote(rule.note) }));
  const matchesRule = (t: Transaction) => {
    const key = normalizeNote(t.note ?? '');
    return rules.some(
      (r) =>
        r.rule.accountId === t.accountId &&
        r.rule.categoryId === t.categoryId &&
        r.key === key &&
        amountsMatch(r.rule.amount, t.amount),
    );
  };

  const byCategory = new Map<string, number>();
  let earliest: Date | null = null;

  for (const t of transactions) {
    if (t.type !== 'expense' || t.recurringId) continue;
    if (!liquid.has(t.accountId)) continue;
    if (matchesRule(t)) continue;
    const date = parseISO(t.date);
    if (Number.isNaN(date.getTime()) || date < from || date > now) continue;

    if (!earliest || date < earliest) earliest = date;
    for (const { categoryId, amount } of transactionCategoryAmounts(t)) {
      byCategory.set(categoryId, (byCategory.get(categoryId) ?? 0) + amount);
    }
  }

  // Divide by the history that actually exists: a two-week-old install must not have its
  // spending spread across ninety days and read as a tenth of what it really is.
  const observedDays = earliest ? differenceInCalendarDays(now, earliest) + 1 : 0;
  const lookbackDays = Math.max(1, Math.min(window, observedDays));

  const total = Array.from(byCategory.values()).reduce((sum, amount) => sum + amount, 0);
  const dailyEstimate = roundMoney(total / lookbackDays);

  const averages = Array.from(byCategory, ([categoryId, amount]) => ({
    categoryId,
    dailyAverage: roundMoney(amount / lookbackDays),
    monthlyAverage: roundMoney((amount / lookbackDays) * 30),
    share: total > 0 ? amount / total : 0,
  }))
    .filter((a) => a.dailyAverage > 0)
    .sort((a, b) => b.dailyAverage - a.dailyAverage);

  return { averages, dailyEstimate, lookbackDays };
}

/** Project liquid cash forward day by day. */
export function buildCashFlowForecast(input: ForecastInput): CashFlowForecast {
  const now = input.now ?? new Date();
  const days = Math.max(1, input.days ?? DEFAULT_FORECAST_DAYS);
  const today = startOfDay(now);
  const horizon = addDays(today, days);

  const liquid = liquidAccountIds(input.accounts);
  const startBalance = liquidBalance(input.accounts);
  const { averages, dailyEstimate, lookbackDays } = categoryDailyAverages(
    input.transactions,
    input.accounts,
    { now, lookbackDays: input.lookbackDays, recurring: input.recurring },
  );

  const regularIncome = detectRegularIncome(
    input.transactions,
    input.recurring,
    input.accounts,
    now,
  );
  const incomeFlows = regularIncome.flatMap((income) => {
    const flows: ScheduledFlow[] = [];
    const last = parseISO(income.lastDate);
    for (let i = 1; ; i += 1) {
      const date = addMonths(last, i);
      if (date > horizon) break;
      if (startOfDay(date) <= today) continue;
      flows.push({
        ruleId: `income:${income.key}`,
        note: income.note,
        categoryId: income.categoryId,
        date,
        type: 'income',
        amount: income.amount,
        delta: income.amount,
      });
    }
    return flows;
  });
  const datedFlows = (input.upcoming ?? [])
    .filter((t) => isUpcoming(t, now) && parseISO(t.date) <= horizon)
    .map(
      (t): ScheduledFlow => ({
        ruleId: `tx:${t.id}`,
        note: t.note || t.merchant || '',
        categoryId: t.categoryId,
        date: parseISO(t.date),
        type: t.type,
        amount: t.amount,
        delta: roundMoney(liquidDelta(t, liquid)),
      }),
    );

  const scheduled: ScheduledFlow[] = input.recurring
    .flatMap((rule): ScheduledFlow[] =>
      futureOccurrences(rule, now, horizon).map((date) => ({
        ruleId: rule.id,
        note: rule.note || rule.merchant || '',
        categoryId: rule.categoryId,
        date,
        type: rule.type,
        amount: rule.amount,
        delta: roundMoney(liquidDelta(rule, liquid)),
      })),
    )
    .concat(incomeFlows, datedFlows)
    // A rule posting only to a credit card or moving cash between two liquid accounts has no
    // effect on the projection, and listing it would just be noise.
    .filter((flow) => flow.delta !== 0)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const scheduledByDay = new Map<string, ScheduledFlow[]>();
  for (const flow of scheduled) {
    const key = format(flow.date, 'yyyy-MM-dd');
    const bucket = scheduledByDay.get(key);
    if (bucket) bucket.push(flow);
    else scheduledByDay.set(key, [flow]);
  }

  const points: ForecastPoint[] = [
    {
      date: today,
      key: format(today, 'yyyy-MM-dd'),
      balance: startBalance,
      scheduledIn: 0,
      scheduledOut: 0,
      estimatedOut: 0,
    },
  ];

  let balance = startBalance;
  const totals = { scheduledIn: 0, scheduledOut: 0, estimatedOut: 0 };
  let low: { date: Date; balance: number } | null = null;
  let shortfallDate: Date | null = null;

  for (let offset = 1; offset <= days; offset += 1) {
    const date = addDays(today, offset);
    const key = format(date, 'yyyy-MM-dd');

    let scheduledIn = 0;
    let scheduledOut = 0;
    for (const flow of scheduledByDay.get(key) ?? []) {
      if (flow.delta > 0) scheduledIn = roundMoney(scheduledIn + flow.delta);
      else scheduledOut = roundMoney(scheduledOut - flow.delta);
    }

    balance = roundMoney(balance + scheduledIn - scheduledOut - dailyEstimate);
    totals.scheduledIn = roundMoney(totals.scheduledIn + scheduledIn);
    totals.scheduledOut = roundMoney(totals.scheduledOut + scheduledOut);
    totals.estimatedOut = roundMoney(totals.estimatedOut + dailyEstimate);

    points.push({ date, key, balance, scheduledIn, scheduledOut, estimatedOut: dailyEstimate });

    if (!low || balance < low.balance) low = { date, balance };
    if (shortfallDate === null && balance < 0) shortfallDate = date;
  }

  return {
    startBalance,
    endBalance: balance,
    points,
    scheduled,
    regularIncome,
    hasIncome: scheduled.some((flow) => flow.type === 'income'),
    categoryAverages: averages,
    dailyEstimate,
    lookbackDays,
    totals,
    low,
    shortfallDate,
    isEmpty: liquid.size === 0 || (scheduled.length === 0 && dailyEstimate === 0),
  };
}

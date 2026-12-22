import {
  addDays,
  addMonths,
  addWeeks,
  addYears,
  differenceInCalendarDays,
  isAfter,
  parseISO,
} from 'date-fns';
import { roundMoney } from './balance';
import type { RecurringTransaction } from '@/types';

/** Safety cap on how many occurrences a single rule may generate in one pass. */
export const MAX_OCCURRENCES_PER_RULE = 365;

/** Upper bound on the walk in `lastOccurrenceOnOrBefore` — ~55 years of a daily rule. */
const MAX_SCAN_STEPS = 20_000;

/** The largest "every N" a rule may have. */
export const MAX_RULE_INTERVAL = 99;

type Frequency = RecurringTransaction['frequency'];

/**
 * Occurrence `index` (0-based) of a schedule. Always counted from the start date, never from the
 * previous run: stepping from 28 February would leave a rule that starts on the 31st on the 28th
 * for good.
 */
export function occurrenceAt(start: Date, freq: Frequency, index: number, interval = 1): Date {
  const steps = index * interval;
  switch (freq) {
    case 'daily':
      return addDays(start, steps);
    case 'weekly':
      return addWeeks(start, steps);
    case 'monthly':
      return addMonths(start, steps);
    case 'yearly':
      return addYears(start, steps);
  }
}

/** A rule's "every N" as a usable whole number. Absent, zero or nonsense means every one. */
export function ruleInterval(rule: Pick<RecurringTransaction, 'interval'>): number {
  const n = Math.trunc(rule.interval ?? 1);
  return Number.isFinite(n) && n > 1 ? Math.min(n, MAX_RULE_INTERVAL) : 1;
}

const FREQUENCY_NAMES: Record<string, string> = {
  'daily:1': 'Daily',
  'weekly:1': 'Weekly',
  'monthly:1': 'Monthly',
  'monthly:3': 'Quarterly',
  'monthly:6': 'Half-yearly',
  'yearly:1': 'Yearly',
};
export const FREQUENCY_UNITS: Record<Frequency, string> = {
  daily: 'days',
  weekly: 'weeks',
  monthly: 'months',
  yearly: 'years',
};

/** The choices offered by name; anything else is "every N". */
export const FREQUENCY_PRESETS: { frequency: Frequency; interval: number }[] = [
  { frequency: 'daily', interval: 1 },
  { frequency: 'weekly', interval: 1 },
  { frequency: 'monthly', interval: 1 },
  { frequency: 'monthly', interval: 3 },
  { frequency: 'monthly', interval: 6 },
  { frequency: 'yearly', interval: 1 },
];

/** "Monthly", "Quarterly", "Every 2 weeks". */
export function frequencyLabel(freq: Frequency, interval = 1): string {
  return FREQUENCY_NAMES[`${freq}:${interval}`] ?? `Every ${interval} ${FREQUENCY_UNITS[freq]}`;
}

/**
 * The index of the period `date` falls in. Compared by calendar month or year rather than by exact
 * date, so a run recorded on the wrong day (a 28th from before this was anchored) still counts as
 * that month's run and is never charged twice.
 */
function occurrenceIndex(start: Date, freq: Frequency, date: Date, interval: number): number {
  return Math.floor(unitIndex(start, freq, date) / interval);
}

function unitIndex(start: Date, freq: Frequency, date: Date): number {
  switch (freq) {
    case 'daily':
      return differenceInCalendarDays(date, start);
    case 'weekly':
      return Math.floor(differenceInCalendarDays(date, start) / 7);
    case 'monthly':
      return (date.getFullYear() - start.getFullYear()) * 12 + (date.getMonth() - start.getMonth());
    case 'yearly':
      return date.getFullYear() - start.getFullYear();
  }
}

/** The index of the occurrence due after `last`: 0 when the rule never ran, or ran before `start`. */
function nextIndex(start: Date, freq: Frequency, last: Date | null, interval: number): number {
  if (!last || differenceInCalendarDays(last, start) < 0) return 0;
  return occurrenceIndex(start, freq, last, interval) + 1;
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = parseISO(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function isRulePaused(rule: RecurringTransaction): boolean {
  return Boolean(rule.pausedAt);
}

/** How many occurrences the rule may still generate before hitting `maxOccurrences`. */
export function remainingOccurrences(rule: RecurringTransaction): number {
  if (rule.maxOccurrences === undefined) return Number.POSITIVE_INFINITY;
  return Math.max(0, rule.maxOccurrences - rule.occurrenceCount);
}

/**
 * The next date this rule is scheduled to fire, or null when it never will again —
 * its occurrence count is used up, its end date has passed, or its dates don't parse.
 * Paused rules still report a date; pausing is a state the UI shows, not a schedule change.
 */
export function nextDueDate(rule: RecurringTransaction): Date | null {
  if (remainingOccurrences(rule) <= 0) return null;

  const start = parseDate(rule.startDate);
  if (!start) return null;
  const interval = ruleInterval(rule);
  const next = occurrenceAt(
    start,
    rule.frequency,
    nextIndex(start, rule.frequency, parseDate(rule.lastRunDate), interval),
    interval,
  );

  const end = parseDate(rule.endDate);
  if (end && isAfter(next, end)) return null;

  return next;
}

/** A rule that will never fire again — exhausted, ended, or with unusable dates. */
export function isRuleFinished(rule: RecurringTransaction): boolean {
  return nextDueDate(rule) === null;
}

/**
 * The most recent occurrence on or before `now`, following the rule's own cadence from its
 * start date. Used to start a rule "from today" without generating its history: the schedule
 * stays anchored to `startDate`, only the backfill is skipped.
 */
export function lastOccurrenceOnOrBefore(
  rule: Pick<RecurringTransaction, 'startDate' | 'frequency' | 'interval'>,
  now: Date,
): Date | null {
  const start = parseDate(rule.startDate);
  if (!start || isAfter(start, now)) return null;

  const interval = ruleInterval(rule);
  let last = start;
  for (let step = 1; step <= MAX_SCAN_STEPS; step += 1) {
    const next = occurrenceAt(start, rule.frequency, step, interval);
    if (isAfter(next, now)) return last;
    last = next;
  }
  return last;
}

/**
 * Every date this rule will fire strictly after `from` and no later than `to` — the
 * forward-looking counterpart to `planRecurring`, which looks backwards and actually generates.
 *
 * Nothing here is created or persisted; it is a projection. A paused rule yields nothing (it
 * won't fire while paused, so a forecast must not assume it will), and `endDate` /
 * `maxOccurrences` bound the walk exactly as they bound generation. Occurrences already due but
 * not yet generated are consumed against the rule's remaining allowance without being returned,
 * since `processRecurring` will have turned them into real transactions before any forecast is
 * drawn.
 */
export function futureOccurrences(
  rule: RecurringTransaction,
  from: Date,
  to: Date,
  cap = MAX_OCCURRENCES_PER_RULE,
): Date[] {
  if (isRulePaused(rule)) return [];

  const start = parseDate(rule.startDate);
  if (!start) return [];
  const end = parseDate(rule.endDate);
  const dates: Date[] = [];
  let remaining = remainingOccurrences(rule);
  const interval = ruleInterval(rule);
  const first = nextIndex(start, rule.frequency, parseDate(rule.lastRunDate), interval);

  for (let step = 0; step < MAX_SCAN_STEPS; step += 1) {
    if (remaining <= 0 || dates.length >= cap) break;
    const cursor = occurrenceAt(start, rule.frequency, first + step, interval);
    if (isAfter(cursor, to)) break;
    if (end && isAfter(cursor, end)) break;

    remaining -= 1;
    if (isAfter(cursor, from)) dates.push(cursor);
  }

  return dates;
}

export interface PlannedOccurrence {
  rule: RecurringTransaction;
  date: Date;
}

export interface RecurringPlan {
  /** Due occurrences, in rule order then chronological order within a rule. */
  occurrences: PlannedOccurrence[];
  /** The rule list with `lastRunDate` and `occurrenceCount` advanced for anything generated. */
  rules: RecurringTransaction[];
  /** Rule ids that hit MAX_OCCURRENCES_PER_RULE and will continue on the next pass. */
  cappedRuleIds: string[];
}

/**
 * Pure planner for `processRecurring`: works out which occurrences are due without
 * touching the store. Rules are skipped when paused, when their account (or a transfer's
 * destination account) no longer exists, past their end date, and once their occurrence
 * limit is used up.
 */
export function planRecurring(
  rules: RecurringTransaction[],
  knownAccountIds: Iterable<string>,
  now: Date,
): RecurringPlan {
  const accountIds = new Set(knownAccountIds);
  const occurrences: PlannedOccurrence[] = [];
  const cappedRuleIds: string[] = [];

  const nextRules = rules.map((rule) => {
    if (isRulePaused(rule)) return rule;
    if (!accountIds.has(rule.accountId)) return rule;
    if (rule.type === 'transfer' && (!rule.toAccountId || !accountIds.has(rule.toAccountId))) {
      return rule;
    }

    const allowance = Math.min(remainingOccurrences(rule), MAX_OCCURRENCES_PER_RULE);
    if (allowance <= 0) return rule;

    const start = parseDate(rule.startDate);
    if (!start) return rule;
    const interval = ruleInterval(rule);
    let index = nextIndex(start, rule.frequency, parseDate(rule.lastRunDate), interval);
    let next = occurrenceAt(start, rule.frequency, index, interval);

    const end = parseDate(rule.endDate);
    let lastRun: Date | null = null;
    let ruleGenerated = 0;

    // The cap is per rule: one long-overdue daily rule must not starve every other rule.
    while (!isAfter(next, now) && ruleGenerated < allowance && !(end && isAfter(next, end))) {
      occurrences.push({ rule, date: next });
      ruleGenerated += 1;
      lastRun = next;
      index += 1;
      next = occurrenceAt(start, rule.frequency, index, interval);
    }

    if (
      ruleGenerated === MAX_OCCURRENCES_PER_RULE &&
      !isAfter(next, now) &&
      !(end && isAfter(next, end))
    ) {
      cappedRuleIds.push(rule.id);
    }

    return lastRun
      ? {
          ...rule,
          lastRunDate: lastRun.toISOString(),
          occurrenceCount: rule.occurrenceCount + ruleGenerated,
        }
      : rule;
  });

  return { occurrences, rules: nextRules, cappedRuleIds };
}

/**
 * What creating (or editing) a rule would immediately generate. A rule dated in the past
 * injects transactions and moves balances, so the UI previews this before committing.
 */
export interface BackfillPreview {
  count: number;
  total: number;
  firstDate: Date | null;
  lastDate: Date | null;
  /** True when the cap was hit and a second pass would generate still more. */
  capped: boolean;
}

export function previewBackfill(
  rule: RecurringTransaction,
  knownAccountIds: Iterable<string>,
  now: Date,
): BackfillPreview {
  const plan = planRecurring([rule], knownAccountIds, now);
  const dates = plan.occurrences.map((o) => o.date);
  return {
    count: dates.length,
    total: dates.length * rule.amount,
    firstDate: dates[0] ?? null,
    lastDate: dates[dates.length - 1] ?? null,
    capped: plan.cappedRuleIds.length > 0,
  };
}

/** A paused rule with its pause lifted. The key is dropped, so it serializes as if never paused. */
export function withoutPause(rule: RecurringTransaction): RecurringTransaction {
  const resumed = { ...rule };
  delete resumed.pausedAt;
  return resumed;
}

/**
 * The rule as it should be when it starts again without its missed occurrences: parked on the last
 * one that already passed. `countMissed` also uses them up against `maxOccurrences` — right for a
 * loan, whose schedule moves on by date whether or not Finio posted the EMI.
 */
export function skipMissedOccurrences(
  rule: RecurringTransaction,
  now: Date,
  countMissed = false,
): RecurringTransaction {
  const missed = futureOccurrences(withoutPause(rule), new Date(0), now, MAX_SCAN_STEPS);
  if (missed.length === 0) return rule;
  return {
    ...rule,
    lastRunDate: missed[missed.length - 1].toISOString(),
    occurrenceCount: rule.occurrenceCount + (countMissed ? missed.length : 0),
  };
}

/**
 * What expense rules will still charge up to `until`, today included — the money a "safe to spend"
 * figure has to hold back. Counts every occurrence, so a weekly rule is reserved for each week left.
 */
export function upcomingRuleExpenses(
  rules: RecurringTransaction[],
  now: Date,
  until: Date,
): number {
  let total = 0;
  for (const rule of rules) {
    if (rule.type !== 'expense') continue;
    total += futureOccurrences(rule, now, until).length * rule.amount;
  }
  return roundMoney(total);
}

import { addDays, format, setHours, startOfDay, subDays } from 'date-fns';
import { futureOccurrences } from '@/store/recurring';
import {
  activeAccounts,
  budgetHealth,
  computeBudgetStatuses,
  getCreditCardDueInfo,
} from '@/utils/calculations';
import { formatCurrency } from '@/utils/formatters';
import { currentAccounts, isUpcoming, reportableTransactions } from '@/utils/ledger';
import {
  DAILY_LOG_HOUR,
  DUE_PLACEHOLDER,
  NOTIFICATION_HORIZON_DAYS,
  NOTIFY_HOUR,
  type NotificationPrefs,
  type ScheduledNotification,
} from '@/utils/notifications';
import type { WeekStartsOn } from './period';
import type {
  Account,
  Budget,
  Category,
  DebtEntry,
  Label,
  RecurringTransaction,
  Transaction,
} from '@/types';

/**
 * Turns the user's data into a flat list of dated reminders.
 *
 * Pure and `now`-taking, because the schedule is rebuilt from scratch on every app open and the
 * ids must come out identical each time — that stability *is* the dedupe contract (see
 * `ScheduledNotification.id`). Anything derived from "when we happened to rebuild" would let a
 * reminder fire twice.
 */

export interface NotificationScheduleInput {
  recurring: RecurringTransaction[];
  budgets: Budget[];
  transactions: Transaction[];
  accounts: Account[];
  /** So a settled personal debt is not counted as budget spending. */
  debtEntries?: DebtEntry[];
  categories: Category[];
  labels: Label[];
  monthStartDay: number;
  weekStartsOn?: WeekStartsOn;
  prefs: NotificationPrefs;
  /** Transactions-only mode: no balances, so no card dues, and no balance talk in the nudge. */
  trackerMode?: boolean;
}

/** `yyyy-MM-dd` in local time — the occurrence's identity, independent of the lead time. */
function dayKey(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

/**
 * When to actually show a reminder for something due on `dueDate`.
 *
 * Clamped forward to `now`: if the app went unopened through the whole lead window, the
 * reminder is late rather than lost. Clamping here (and never in the id) is what lets the lead
 * time change without re-firing anything already sent.
 */
function leadFireAt(dueDate: Date, leadDays: number, now: Date): number {
  const target = setHours(startOfDay(subDays(dueDate, leadDays)), NOTIFY_HOUR);
  return Math.max(now.getTime(), target.getTime());
}

function buildBillEntries(input: NotificationScheduleInput, now: Date): ScheduledNotification[] {
  const { prefs, recurring, categories } = input;
  if (!prefs.notifyBills) return [];

  const horizonEnd = addDays(now, NOTIFICATION_HORIZON_DAYS);
  const entries: ScheduledNotification[] = [];

  for (const rule of recurring) {
    // `from = now`, not the start of today: this runs after `processRecurring()`, so anything
    // due at or before now is already a real transaction. Reaching back to catch "today" would
    // resurrect an occurrence that was just generated.
    //
    // `futureOccurrences` already returns [] for a paused rule and honours endDate /
    // maxOccurrences, which is exactly why it beats `nextDueDate` here.
    for (const occurrence of futureOccurrences(rule, now, horizonEnd)) {
      const categoryName = categories.find((c) => c.id === rule.categoryId)?.name ?? 'Recurring';
      const name = rule.note?.trim() || rule.merchant || categoryName;

      entries.push({
        id: `bill:${rule.id}:${dayKey(occurrence)}`,
        kind: 'bill',
        fireAt: leadFireAt(occurrence, prefs.notifyLeadDays, now),
        expiresAt: startOfDay(addDays(occurrence, 1)).getTime(),
        title: `Bill due ${DUE_PLACEHOLDER}`,
        dueAt: occurrence.getTime(),
        body: `${name} · ${formatCurrency(rule.amount, false, prefs.hideAmounts)}`,
        url: '/recurring',
      });
    }
  }

  return entries;
}

function buildBudgetEntries(input: NotificationScheduleInput, now: Date): ScheduledNotification[] {
  const { prefs, budgets, categories, labels, monthStartDay, weekStartsOn } = input;
  if (!prefs.notifyBudgets) return [];

  const transactions = reportableTransactions(input.transactions, input.debtEntries ?? [], now);
  const statuses = computeBudgetStatuses(budgets, transactions, {
    monthStartDay,
    weekStartsOn,
    now,
  });
  const entries: ScheduledNotification[] = [];

  for (const status of statuses) {
    const health = budgetHealth(status);
    if (health === 'ok') continue;

    const { budget } = status;
    const scopeName = budget.labelId
      ? (labels.find((l) => l.id === budget.labelId)?.name ?? 'Budget')
      : budget.categoryId
        ? (categories.find((c) => c.id === budget.categoryId)?.name ?? 'Budget')
        : 'Overall';

    entries.push({
      // The period is keyed by its start, so the reminder re-arms by itself when the period
      // rolls and follows `monthStartDay`. Severity is in the key too: crossing from "near" to
      // "over" mid-period is news worth a second reminder, but each is still sent only once.
      id: `budget:${budget.id}:${status.range.start.toISOString()}:${health}`,
      kind: 'budget',
      // Budget breaches are already true when the schedule is built — there is nothing to wait
      // for. (They are also foreground-only in practice: they derive from transactions in
      // localStorage, which a service worker cannot read.)
      fireAt: now.getTime(),
      expiresAt: status.range.end.getTime() + 1,
      title: health === 'over' ? `${scopeName} is over budget` : `${scopeName} is near its limit`,
      body: `${formatCurrency(status.spent, false, prefs.hideAmounts)} of ${formatCurrency(
        status.limit,
        false,
        prefs.hideAmounts,
      )} spent`,
      url: '/budgets',
    });
  }

  return entries;
}

function buildCreditEntries(input: NotificationScheduleInput, now: Date): ScheduledNotification[] {
  const { prefs } = input;
  if (!prefs.notifyCreditDue || input.trackerMode) return [];

  const accounts = currentAccounts(input.accounts, input.transactions, now);
  const transactions = input.transactions.filter((t) => !isUpcoming(t, now));
  const entries: ScheduledNotification[] = [];

  for (const account of activeAccounts(accounts).filter((a) => a.type === 'credit')) {
    // Returns null unless the card has a statement cycle configured and something outstanding.
    const dueInfo = getCreditCardDueInfo(account, transactions, now);
    if (!dueInfo) continue;

    entries.push({
      id: `credit:${account.id}:${dayKey(dueInfo.dueDate)}`,
      kind: 'credit',
      fireAt: leadFireAt(dueInfo.dueDate, prefs.notifyLeadDays, now),
      // A day longer than a bill: an already-overdue card is still worth surfacing.
      expiresAt: startOfDay(addDays(dueInfo.dueDate, 2)).getTime(),
      title: `${account.name} payment due ${DUE_PLACEHOLDER}`,
      overdueTitle: `${account.name} payment is overdue`,
      dueAt: dueInfo.dueDate.getTime(),
      body: `${formatCurrency(dueInfo.outstanding, false, prefs.hideAmounts)} outstanding · min ${formatCurrency(
        dueInfo.minimumDue,
        false,
        prefs.hideAmounts,
      )}`,
      url: '/accounts',
    });
  }

  return entries;
}

/**
 * A once-daily evening nudge to log the day's transactions, skipped when one is already logged
 * today — the point is to catch a day that would otherwise go unrecorded, not to nag on top of
 * it.
 */
function buildDailyLogEntries(
  input: NotificationScheduleInput,
  now: Date,
): ScheduledNotification[] {
  const { prefs, transactions } = input;
  if (!prefs.notifyDailyLog) return [];

  const today = dayKey(now);
  const alreadyLogged = transactions.some((t) => dayKey(new Date(t.createdAt)) === today);
  if (alreadyLogged) return [];

  return [
    {
      id: `daily:log:${today}`,
      kind: 'daily',
      // Clamped forward to now, same as a bill's lead time: opening the app after 9pm should
      // show the nudge right away rather than wait for a target time already in the past.
      fireAt: Math.max(now.getTime(), setHours(startOfDay(now), DAILY_LOG_HOUR).getTime()),
      expiresAt: startOfDay(addDays(now, 1)).getTime(),
      title: "Log today's transactions",
      body: input.trackerMode
        ? 'A quick add keeps your spending record complete.'
        : 'A quick add keeps your balances accurate.',
      url: '/add-transaction',
    },
  ];
}

export function buildNotificationSchedule(
  input: NotificationScheduleInput,
  now: Date,
): ScheduledNotification[] {
  if (!input.prefs.notificationsEnabled) return [];

  return [
    ...buildBillEntries(input, now),
    ...buildBudgetEntries(input, now),
    ...buildCreditEntries(input, now),
    ...buildDailyLogEntries(input, now),
  ];
}

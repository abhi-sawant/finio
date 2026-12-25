/**
 * The ledger as sync records (spec/sync.md section 1). A record is one row of one collection.
 * Pure: no store, no storage, no network.
 */
import type { FinanceStore, Settings } from '@/types';
import { budgetScopeKey } from '@/utils/calculations';
import { ROW_PARSERS } from '@/utils/importValidation';
import { normalizeMonthStartDay, normalizeWeekStartsOn } from '@/utils/period';

export const SYNC_SCHEMA = 1;

/** In the order upserts are pushed. */
export const SYNC_COLLECTIONS = [
  'settings',
  'categories',
  'labels',
  'accounts',
  'people',
  'goals',
  'loans',
  'recurring',
  'transactions',
  'budgets',
  'templates',
  'goalContributions',
  'debtEntries',
  'loanPrepayments',
  'netWorthSnapshots',
] as const;

export type SyncCollection = (typeof SYNC_COLLECTIONS)[number];
export type SyncRow = Record<string, unknown>;

export interface SyncRecord {
  c: SyncCollection;
  id: string;
  data: SyncRow;
  /** On a merge's upserts: the row's place in the ledger that first pushed it. */
  pos?: number;
}

/** Keyed by `recordKey`. */
export type SyncRecords = Record<string, SyncRecord>;

export type LedgerData = Pick<FinanceStore, SyncCollection>;

export const SETTINGS_ID = 'shared';

/** Collections whose pushed rows carry `pos`, their place in that device's ledger (section 1). */
export const POSITIONED: SyncCollection[] = [
  'categories',
  'labels',
  'accounts',
  'people',
  'goals',
  'loans',
  'recurring',
  'budgets',
  'templates',
];

export function positionOf(data: unknown): number | undefined {
  const pos = (data as SyncRow | null | undefined)?.pos;
  return typeof pos === 'number' && Number.isFinite(pos) ? pos : undefined;
}

const byPosition = (a?: number, b?: number) =>
  (a ?? Number.MAX_SAFE_INTEGER) - (b ?? Number.MAX_SAFE_INTEGER);

const createdAt = (data: SyncRow) => Date.parse(String(data.createdAt ?? '')) || 0;

/**
 * Rows in the order of the ledger they were pushed from, as far as `positions` (by record key)
 * knows; the rest follow as they were. Nothing is added or dropped.
 */
export function arrangeByPosition<T extends { id: string }>(
  c: SyncCollection,
  rows: T[],
  positions: (key: string) => number | undefined,
): T[] {
  return [...rows].sort((a, b) =>
    byPosition(positions(recordKey(c, a.id)), positions(recordKey(c, b.id))),
  );
}

export const recordKey = (c: string, id: string) => `${c}:${id}`;

export function isSyncCollection(c: string): c is SyncCollection {
  return (SYNC_COLLECTIONS as readonly string[]).includes(c);
}

export function recordIdentity(c: SyncCollection, row: object): string {
  const r = row as { id: string; categoryId: string; labelId?: string; periodKey: string };
  if (c === 'settings') return SETTINGS_ID;
  if (c === 'budgets') return budgetScopeKey(r);
  if (c === 'netWorthSnapshots') return r.periodKey;
  return r.id;
}

const keys = (list: string) => list.split(' ');

/** Every top-level key this version knows. Anything else on a pulled row is kept as `extra`. */
export const KNOWN_KEYS: Record<SyncCollection, string[]> = {
  settings: keys('monthStartDay weekStartsOn trackingMode'),
  categories: keys('id name icon color type'),
  labels: keys('id name color'),
  accounts: keys(
    'id name type color icon balance openingBalance createdAt creditLimit statementCloseDay ' +
      'paymentDueDays minimumDuePercent archivedAt deposit investment',
  ),
  people: keys('id name icon color createdAt'),
  goals: keys('id name icon color targetAmount targetDate linkedAccountId createdAt'),
  loans: keys(
    'id name principal interestRate tenureMonths startDate emi rateChanges accountId categoryId ' +
      'recurringId closedAt createdAt',
  ),
  recurring: keys(
    'id type amount accountId toAccountId categoryId note merchant labels frequency interval ' +
      'startDate endDate maxOccurrences occurrenceCount pausedAt lastRunDate createdAt goalId',
  ),
  transactions: keys(
    'id type amount accountId toAccountId categoryId date note merchant labels createdAt ' +
      'recurringId splits refundOf clearedFor',
  ),
  budgets: keys('id categoryId labelId amount period rollover createdAt'),
  templates: keys(
    'id name type amount accountId toAccountId categoryId note merchant labels createdAt splits',
  ),
  goalContributions: keys('id goalId amount date note transactionId createdAt'),
  debtEntries: keys('id personId amount date note settledTransactionId createdAt'),
  loanPrepayments: keys('id loanId amount date note transactionId createdAt'),
  netWorthSnapshots: keys('id periodKey date assets liabilities createdAt'),
};

/** The top-level keys of a row that this version does not know. */
export function extraKeys(c: SyncCollection, data: unknown): SyncRow {
  if (!data || typeof data !== 'object') return {};
  return Object.fromEntries(Object.entries(data).filter(([k]) => !KNOWN_KEYS[c].includes(k)));
}

const isEmpty = (v: unknown) => v === undefined || v === null || (Array.isArray(v) && !v.length);

/** For comparing only: sorted keys at every level, no null or empty-array values. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const row = value as SyncRow;
    const fields = Object.keys(row)
      .filter((k) => !isEmpty(row[k]))
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(row[k])}`);
    return `{${fields.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** A row as it goes into a record: JSON-clean, and an account without its cached balance. */
function recordData(c: SyncCollection, row: object): SyncRow {
  const data = JSON.parse(JSON.stringify(row)) as SyncRow;
  if (c === 'accounts') delete data.balance;
  return data;
}

function sharedSettings({ monthStartDay, weekStartsOn, trackingMode }: Settings): SyncRow {
  return { monthStartDay, weekStartsOn, trackingMode };
}

/** Rows sharing an identity: the last one wins. */
export function ledgerToRecords(state: LedgerData): SyncRecords {
  const records: SyncRecords = {};
  for (const c of SYNC_COLLECTIONS) {
    const rows: object[] = c === 'settings' ? [sharedSettings(state.settings)] : state[c];
    for (const row of rows) {
      const id = recordIdentity(c, row);
      records[recordKey(c, id)] = { c, id, data: recordData(c, row) };
    }
  }
  return records;
}

/** Collections whose new rows the store puts first. */
const NEWEST_FIRST: SyncCollection[] = [
  'transactions',
  'goalContributions',
  'debtEntries',
  'loanPrepayments',
];

/**
 * The collections that change when `upserts` and `removals` are applied, or null when none do.
 * Balances are left for the caller to recompute.
 */
export function applyToLedger(
  state: LedgerData,
  upserts: SyncRecord[],
  removals: { c: SyncCollection; id: string }[],
): Partial<LedgerData> | null {
  const patch: Record<string, unknown> = {};
  for (const c of SYNC_COLLECTIONS) {
    const mine = upserts.filter((u) => u.c === c);
    const incoming = new Map(mine.map((u) => [u.id, u.data]));
    if (c === 'settings') {
      const data = incoming.get(SETTINGS_ID);
      if (data) patch.settings = { ...state.settings, ...data };
      continue;
    }
    const gone = new Set(removals.filter((r) => r.c === c).map((r) => r.id));
    const rows: object[] = state[c];
    const ids = rows.map((row) => recordIdentity(c, row));
    const last = new Map(ids.map((id, i) => [id, i]));
    const duplicates = last.size !== rows.length;
    if (!incoming.size && !gone.size && !duplicates) continue;

    const next = rows.flatMap((row, i) => {
      if (last.get(ids[i]) !== i || gone.has(ids[i])) return [];
      const data = incoming.get(ids[i]);
      if (!data) return [row];
      const balance = (row as { balance?: number }).balance;
      return [c === 'accounts' ? { ...data, balance } : data];
    });
    // New rows go in the order they were made, not the order of their ids.
    const newestFirst = NEWEST_FIRST.includes(c) ? -1 : 1;
    const added = mine
      .filter((u) => !last.has(u.id))
      .sort(
        (a, b) => newestFirst * (createdAt(a.data) - createdAt(b.data)) || byPosition(a.pos, b.pos),
      )
      .map(({ data }) => (c === 'accounts' ? { ...data, balance: data.openingBalance } : data));
    const all = NEWEST_FIRST.includes(c) ? [...added, ...next] : [...next, ...added];
    if (c === 'netWorthSnapshots') {
      (all as { periodKey: string }[]).sort((a, b) => a.periodKey.localeCompare(b.periodKey));
    }
    patch[c] = all;
  }
  return Object.keys(patch).length ? (patch as Partial<LedgerData>) : null;
}

/**
 * A pulled row checked with the same rules as an import, or null when it cannot be applied
 * (unknown collection, invalid, or filed under the wrong identity).
 */
export function validateRecord(c: string, id: string, data: unknown): SyncRow | null {
  if (!isSyncCollection(c) || !data || typeof data !== 'object' || Array.isArray(data)) return null;
  const row = data as SyncRow;
  if (c === 'settings') {
    if (id !== SETTINGS_ID) return null;
    return {
      monthStartDay: normalizeMonthStartDay(row.monthStartDay),
      weekStartsOn: normalizeWeekStartsOn(row.weekStartsOn),
      trackingMode: row.trackingMode === 'transactions' ? 'transactions' : 'full',
    };
  }
  // An import can derive a missing opening balance from `balance`; a record has no balance.
  if (c === 'accounts' && !Number.isFinite(row.openingBalance)) return null;
  const parsed = ROW_PARSERS[c](c === 'accounts' ? { ...row, balance: 0 } : row);
  if (typeof parsed === 'string' || recordIdentity(c, parsed) !== id) return null;
  return recordData(c, parsed);
}

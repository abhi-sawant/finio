/**
 * The merge (spec/sync.md sections 3 and 4). Pure: the Android app ports it function for function,
 * and `spec/fixtures/sync.json` keeps the two identical.
 */
import { MISC_CATEGORY_ID } from '@/data/defaultData';
import { sumTransactionDeltas, roundMoney } from '@/store/balance';
import {
  INTEREST_CATEGORY_ID,
  TRANSFER_CATEGORY_ID,
  interestCategoryId,
  reassignTransactionCategory,
  transferCategoryId,
} from '@/utils/calculations';
import { depositInvested, depositMaturityAmount } from '@/utils/deposit';
import { indiaDate, isSharedId, sharedId } from '@/utils/sharedId';
import type { Account, Category, Transaction } from '@/types';
import {
  POSITIONED,
  SYNC_COLLECTIONS,
  SYNC_SCHEMA,
  canonical,
  extraKeys,
  isSyncCollection,
  positionOf,
  recordKey,
  validateRecord,
  type SyncCollection,
  type SyncRecord,
  type SyncRecords,
  type SyncRow,
} from './records';

export interface BaseEntry {
  c: string;
  id: string;
  seq: number;
  deleted: boolean;
  /** As last agreed with the server, unknown keys included. Kept after a deletion. */
  data: unknown;
  /** Canonical form of that record as this app holds it after validation; '' when it never did. */
  local: string;
  /** On a tombstone: the parent this row was deleted together with. */
  with?: string;
  held?: boolean;
}

export type SyncBase = Record<string, BaseEntry>;

export interface PulledRecord {
  /** The schema the row was written with. */
  s: number;
  c: string;
  id: string;
  seq: number;
  deleted: boolean;
  data: unknown;
  with?: string;
}

export interface RecordRef {
  c: SyncCollection;
  id: string;
}

export interface MergeResult {
  upserts: SyncRecord[];
  removals: RecordRef[];
  base: SyncBase;
  /** Records changed on both devices, in the order they were met. */
  conflicts: RecordRef[];
}

export interface PendingChange {
  c: SyncCollection;
  id: string;
  deleted: boolean;
  /** What to send as `d`. */
  data: unknown;
  local: string;
  with?: string;
  baseSeq: number;
}

/** What was pushed and has no answer yet, by record key. */
export type Outbox = Record<
  string,
  { deleted: boolean; data: unknown; local: string; with?: string }
>;

export interface Conflict extends RecordRef {
  at: string;
}

const PARENTS = ['accounts', 'people', 'goals', 'loans'];

/** Deletions: rows first, parents and categories last. */
const DELETION_ORDER: SyncCollection[] = [
  'transactions',
  'budgets',
  'templates',
  'goalContributions',
  'debtEntries',
  'loanPrepayments',
  'netWorthSnapshots',
  'settings',
  'recurring',
  'labels',
  'accounts',
  'people',
  'goals',
  'loans',
  'categories',
];

/** The field of each linked row that names its transaction. */
const LINKS: Partial<Record<string, string>> = {
  debtEntries: 'settledTransactionId',
  goalContributions: 'transactionId',
  loanPrepayments: 'transactionId',
};

const FIELD_GROUPS: Partial<Record<SyncCollection, string[][]>> = {
  transactions: [
    ['type', 'amount', 'accountId', 'toAccountId', 'categoryId', 'splits', 'refundOf'],
  ],
  recurring: [['lastRunDate', 'occurrenceCount']],
  loans: [['principal', 'interestRate', 'tenureMonths', 'emi', 'rateChanges']],
};

const SET_FIELDS: Partial<Record<SyncCollection, string[]>> = {
  transactions: ['labels', 'clearedFor'],
  recurring: ['labels'],
  templates: ['labels'],
};

/** Fields a generator writes by itself: they don't save a record from being deleted. */
const GENERATED_FIELDS: Partial<Record<SyncCollection, string[]>> = {
  recurring: ['lastRunDate', 'occurrenceCount', 'pausedAt', 'maxOccurrences', 'amount'],
  loans: ['closedAt'],
  accounts: ['archivedAt'],
};

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const byRecord = (a: RecordRef, b: RecordRef) =>
  SYNC_COLLECTIONS.indexOf(a.c) - SYNC_COLLECTIONS.indexOf(b.c) || compareText(a.id, b.id);

/** Canonical form of one field; absent, null and empty arrays are all the same. */
function field(value: unknown): string {
  return canonical({ v: value });
}

const fields = (row: SyncRow, names: string[]) => canonical(names.map((n) => field(row[n])));

/** The parents a row refers to (4.4). A matured deposit no longer needs its linked account. */
export function parentRefs(c: string, data: unknown): RecordRef[] {
  const row = (data ?? {}) as SyncRow;
  const refs: RecordRef[] = [];
  const add = (parent: SyncCollection, id: unknown) => {
    if (typeof id === 'string' && id) refs.push({ c: parent, id });
  };
  if (['transactions', 'recurring', 'templates', 'loans'].includes(c)) {
    add('accounts', row.accountId);
    add('accounts', row.toAccountId);
  }
  if (c === 'accounts') {
    const deposit = row.deposit as SyncRow | undefined;
    if (deposit && !deposit.maturedAt) add('accounts', deposit.linkedAccountId);
  }
  if (c === 'debtEntries') add('people', row.personId);
  if (c === 'goalContributions') add('goals', row.goalId);
  if (c === 'loanPrepayments') add('loans', row.loanId);
  return refs;
}

/** For records being deleted together: which of them went with which parent, by record key. */
function deletedWith(deletions: BaseEntry[]): Map<string, string> {
  const gone = new Set(deletions.map((e) => recordKey(e.c, e.id)));
  const loanOfRule = new Map<string, string>();
  for (const e of deletions) {
    const ruleId = e.c === 'loans' ? (e.data as SyncRow | null)?.recurringId : undefined;
    if (typeof ruleId === 'string') loanOfRule.set(recordKey('recurring', ruleId), e.id);
  }
  const result = new Map<string, string>();
  for (const e of deletions) {
    const key = recordKey(e.c, e.id);
    const parent = parentRefs(e.c, e.data).find((r) => gone.has(recordKey(r.c, r.id)));
    const id = parent?.id ?? loanOfRule.get(key);
    if (id) result.set(key, id);
  }
  // The other half of a linked pair goes where its money goes, or reviving the parent would bring
  // back one without the other.
  for (const e of deletions) {
    const link = LINKS[e.c];
    const key = recordKey(e.c, e.id);
    if (!link || result.has(key)) continue;
    const txId = (e.data as SyncRow | null)?.[link];
    const id = result.get(recordKey('transactions', String(txId)));
    if (id) result.set(key, id);
  }
  return result;
}

/** The base entry a pulled record leaves behind. */
function entryFor(previous: BaseEntry | undefined, t: PulledRecord): BaseEntry {
  const row = t.s === SYNC_SCHEMA && t.data != null ? validateRecord(t.c, t.id, t.data) : null;
  const known = t.s === SYNC_SCHEMA && isSyncCollection(t.c) && (t.deleted || row !== null);
  const shared = { c: t.c, id: t.id, seq: t.seq };
  if (!known) {
    return {
      ...shared,
      deleted: previous?.deleted ?? false,
      data: t.data ?? previous?.data ?? null,
      local: previous?.local ?? '',
      held: true,
    };
  }
  return {
    ...shared,
    deleted: t.deleted,
    data: row ? t.data : (previous?.data ?? null),
    local: row ? canonical(row) : (previous?.local ?? ''),
    ...(t.deleted && t.with ? { with: t.with } : {}),
  };
}

/** Each record once, at its highest `seq`, in `seq` order. */
function latest(pulled: PulledRecord[]): PulledRecord[] {
  const byKey = new Map<string, PulledRecord>();
  for (const row of [...pulled].sort((a, b) => a.seq - b.seq)) {
    const key = recordKey(row.c, row.id);
    byKey.delete(key);
    byKey.set(key, row);
  }
  return [...byKey.values()];
}

/** The base after pulled rows were already applied to the ledger (folding `incoming`). */
export function foldPulled(base: SyncBase, pulled: PulledRecord[]): SyncBase {
  const next = { ...base };
  for (const t of latest(pulled)) {
    const key = recordKey(t.c, t.id);
    next[key] = entryFor(next[key], t);
  }
  return next;
}

/** Whether an id was made up on one device, so that nobody else can have a row under it unless they
 *  got it from there. */
function isOwnId(c: string, id: string): boolean {
  if (c === 'settings' || c === 'budgets' || c === 'netWorthSnapshots') return false;
  return !isSharedId(id) && !/^(cat|lbl)-\d+$/.test(id);
}

/**
 * A pulled record equal to what we pushed (the reply was lost) is already agreed. So is a tombstone
 * for a row we pushed as new (or back from the dead): it can only have been deleted by someone who
 * got it, and without this the row would come back.
 */
export function foldOutbox(base: SyncBase, outbox: Outbox, pulled: PulledRecord[]): SyncBase {
  const next = { ...base };
  for (const t of latest(pulled)) {
    const key = recordKey(t.c, t.id);
    const sent = outbox[key];
    if (!sent) continue;
    const before = next[key];
    const echo =
      sent.deleted === t.deleted && (t.deleted || canonical(sent.data) === canonical(t.data));
    const deletedSince =
      t.deleted &&
      !sent.deleted &&
      (!before || (before.deleted && t.seq > before.seq)) &&
      isOwnId(t.c, t.id);
    if (echo || deletedSince) {
      next[key] = acceptedEntry(before, { c: t.c, id: t.id, ...sent }, t.seq);
    }
  }
  return next;
}

/** The base entry of a pushed change the server accepted at `seq`. */
export function acceptedEntry(
  previous: BaseEntry | undefined,
  change: { c: string; id: string; deleted: boolean; data: unknown; local: string; with?: string },
  seq: number,
): BaseEntry {
  return {
    c: change.c,
    id: change.id,
    seq,
    deleted: change.deleted,
    data: change.data ?? previous?.data ?? null,
    local: change.local,
    ...(change.with ? { with: change.with } : {}),
  };
}

/** Ticks a side added to a row that no longer says what that side ticked. */
function dropStaleTicks(merged: SyncRow, sides: SyncRow[], before: SyncRow) {
  const ticks = (row: SyncRow) => (row.clearedFor ?? []) as string[];
  const added = (side: SyncRow) => ticks(side).filter((t) => !ticks(before).includes(t));
  const still = (side: SyncRow) => fields(side, MONEY) === fields(merged, MONEY);
  const valid = new Set(sides.filter(still).flatMap(added));
  const stale = new Set(sides.filter((s) => !still(s)).flatMap(added));
  merged.clearedFor = ticks(merged).filter((t) => valid.has(t) || !stale.has(t));
}

/** `(T ∪ added by O) − removed by O` */
function mergeSet(before: unknown, ours: unknown, theirs: unknown): unknown[] {
  const [b, o, t] = [before, ours, theirs].map((v) => (v ?? []) as unknown[]);
  const all = [...t, ...o.filter((v) => !b.includes(v) && !t.includes(v))];
  return all.filter((v) => o.includes(v) || !b.includes(v));
}

type Valuation = { date: string; value: number };

function mergeValuations(before: Valuation[], ours: Valuation[], theirs: Valuation[]): Valuation[] {
  const [b, o, t] = [before, ours, theirs].map((list) => new Map(list.map((v) => [v.date, v])));
  const merged: Valuation[] = [];
  for (const date of new Set([...t.keys(), ...o.keys()])) {
    const was = b.get(date);
    const mine = o.get(date);
    const their = t.get(date);
    if (was && !mine) continue;
    // Theirs, unless only this device changed it.
    const changedHere = mine && canonical(mine) !== canonical(was);
    const changedThere = their && canonical(their) !== canonical(was);
    if (mine && (!their || (changedHere && !changedThere))) {
      if (their || !was) merged.push(mine);
    } else if (their) merged.push(their);
  }
  return merged.sort((x, y) => Date.parse(x.date) - Date.parse(y.date));
}

/** The later of two rule positions: more occurrences, then the later last run. */
function isFurther(a: SyncRow, b: SyncRow): boolean {
  const count = (r: SyncRow) => Number(r.occurrenceCount ?? 0);
  const last = (r: SyncRow) => (typeof r.lastRunDate === 'string' ? Date.parse(r.lastRunDate) : 0);
  return count(a) !== count(b) ? count(a) > count(b) : last(a) > last(b);
}

/**
 * 4.1: a rule that comes back from a deletion is not wound back to where an older copy of it was,
 * or it would post again what it has posted, rows the user has since deleted included.
 */
function keepPosition(result: Map<string, SyncRecord>, key: string, known: unknown[]) {
  const record = result.get(key);
  if (!record) return;
  const further = (known.filter(Boolean) as SyncRow[]).reduce(
    (best, row) => (isFurther(row, best) ? row : best),
    record.data,
  );
  if (further === record.data) return;
  const data: SyncRow = { ...record.data, occurrenceCount: further.occurrenceCount };
  if (further.lastRunDate) data.lastRunDate = further.lastRunDate;
  result.set(key, { ...record, data });
}

/** 4.3: both sides changed. */
function mergeFields(c: SyncCollection, before: SyncRow, ours: SyncRow, theirs: SyncRow) {
  const merged: SyncRow = {};
  let conflict = false;
  const names = new Set([...Object.keys(theirs), ...Object.keys(ours), ...Object.keys(before)]);
  const groups = [...(FIELD_GROUPS[c] ?? [])];
  const grouped = new Set(groups.flat());
  for (const name of names) if (!grouped.has(name)) groups.push([name]);

  for (const group of groups) {
    const [name] = group;
    if (SET_FIELDS[c]?.includes(name)) {
      merged[name] = mergeSet(before[name], ours[name], theirs[name]);
      continue;
    }
    let from: SyncRow;
    if (c === 'accounts' && name === 'investment' && ours.investment && theirs.investment) {
      const [b, o, t] = [before, ours, theirs].map((r) => (r.investment ?? {}) as SyncRow);
      const oursKind = field(o.kind) !== field(b.kind);
      const theirsKind = field(t.kind) !== field(b.kind);
      if (oursKind && theirsKind && o.kind !== t.kind) conflict = true;
      merged.investment = {
        kind: oursKind && !theirsKind ? o.kind : t.kind,
        valuations: mergeValuations(
          (b.valuations ?? []) as Valuation[],
          (o.valuations ?? []) as Valuation[],
          (t.valuations ?? []) as Valuation[],
        ),
      };
      continue;
    } else if (fields(ours, group) === fields(before, group)) from = theirs;
    else if (fields(theirs, group) === fields(before, group)) from = ours;
    else if (c === 'recurring' && group.includes('occurrenceCount')) {
      from = isFurther(ours, theirs) ? ours : theirs;
    } else {
      if (fields(ours, group) !== fields(theirs, group)) conflict = true;
      from = theirs;
    }
    for (const key of group) if (from[key] !== undefined) merged[key] = from[key];
  }
  if (c === 'transactions') dropStaleTicks(merged, [ours, theirs], before);
  return { merged, conflict };
}

function withoutGenerated(c: SyncCollection, row: SyncRow): string {
  const next = { ...row };
  for (const name of GENERATED_FIELDS[c] ?? []) delete next[name];
  if (c === 'accounts' && next.deposit) {
    const deposit = { ...(next.deposit as SyncRow) };
    delete deposit.maturedAt;
    next.deposit = deposit;
  }
  return canonical(next);
}

/** The day in India a stored date falls on; '' without a readable one. */
const dayOf = (iso: unknown) =>
  typeof iso === 'string' && !Number.isNaN(Date.parse(iso)) ? indiaDate(new Date(iso)) : '';

const POSTED = [
  'type',
  'amount',
  'accountId',
  'toAccountId',
  'categoryId',
  'note',
  'merchant',
  'labels',
];

/** Whether a row is still exactly what one of these versions of its rule posts. */
function asPosted(row: SyncRow, rules: (SyncRow | undefined)[]): boolean {
  if (row.id !== sharedId(`rule:${row.recurringId}:${dayOf(row.date)}`)) return false;
  if (row.splits || row.refundOf || (row.clearedFor as unknown[] | undefined)?.length) return false;
  return rules.some(
    (rule) =>
      !!rule &&
      fields(row, POSTED) ===
        fields(
          { ...rule, toAccountId: rule.type === 'transfer' ? rule.toAccountId : undefined },
          POSTED,
        ),
  );
}

/** What a row was when this device and the server last agreed on it. */
function agreedRow(entry: BaseEntry | undefined): SyncRow | undefined {
  return entry && !entry.held && entry.local ? (JSON.parse(entry.local) as SyncRow) : undefined;
}

/**
 * 4.2 for rows a rule posts, where the generator's work must not overrule the user's:
 * `keep` are rows corrected here that the pulled, untouched posting must not overwrite;
 * `drop` are rows this device posted and then deleted before they were ever sent.
 */
function ownPosts(current: SyncRecords, base: SyncBase, pulled: PulledRecord[]) {
  const keep = new Set<string>();
  const drop = new Set<string>();
  const theirRules = new Map<string, SyncRow>();
  for (const t of pulled) {
    if (t.c !== 'recurring' || t.deleted || t.s !== SYNC_SCHEMA) continue;
    const row = validateRecord(t.c, t.id, t.data);
    if (row) theirRules.set(t.id, row);
  }
  for (const t of pulled) {
    const key = recordKey(t.c, t.id);
    if (t.c !== 'transactions' || t.deleted || t.s !== SYNC_SCHEMA || base[key]) continue;
    const theirs = validateRecord(t.c, t.id, t.data);
    if (!theirs || !theirs.recurringId) continue;
    const ruleKey = recordKey('recurring', String(theirs.recurringId));
    const rule = current[ruleKey]?.data;
    const before = agreedRow(base[ruleKey]);
    const versions = [rule, before, theirRules.get(String(theirs.recurringId))];
    const ours = current[key]?.data;
    if (ours) {
      if (!asPosted(ours, versions) && asPosted(theirs, versions)) keep.add(t.id);
      continue;
    }
    // Deleted here: this device's rule has moved past the day since it last agreed with the server,
    // and has fewer rows to show for it than it counted. (Skipped occurrences are not counted, so
    // skipping and then posting again leaves no row missing.)
    // Reopening a loan counts the EMIs that fell due as paid without posting them, so for a loan's
    // rule a count with no row behind it says nothing about a deletion.
    const ofLoan = Object.values(current).some(
      (r) => r.c === 'loans' && r.data.recurringId === theirs.recurringId,
    );
    if (
      !ofLoan &&
      rule &&
      before &&
      Number(rule.occurrenceCount) - Number(before.occurrenceCount) >
        postedSince(current, theirs.recurringId, before) &&
      dayOf(theirs.date) > dayOf(before.lastRunDate) &&
      dayOf(theirs.date) <= dayOf(rule.lastRunDate) &&
      asPosted(theirs, versions)
    ) {
      drop.add(t.id);
    }
  }
  return { keep, drop };
}

/** How many rows of a rule are here from after the day it had last run when last agreed. */
function postedSince(current: SyncRecords, ruleId: unknown, before: SyncRow): number {
  return Object.values(current).filter(
    (r) =>
      r.c === 'transactions' &&
      r.data.recurringId === ruleId &&
      dayOf(r.data.date) > dayOf(before.lastRunDate),
  ).length;
}

/** Rows that were posted or settled by hand against a transaction. */
function handLinked(result: Map<string, SyncRecord>): Set<unknown> {
  return new Set(
    [...result.values()].flatMap(({ c, data }) =>
      c === 'debtEntries'
        ? [data.settledTransactionId]
        : c === 'loanPrepayments'
          ? [data.transactionId]
          : [],
    ),
  );
}

/**
 * A device that had not heard of a pause, an end or another device's run still posts. Takes out
 * what it posted and never sent, when the pulled rule rules it out, and winds its rule back.
 */
function dropStalePosts(
  result: Map<string, SyncRecord>,
  current: SyncRecords,
  base: SyncBase,
  nextBase: SyncBase,
  pulledRules: Map<string, SyncRow>,
): Set<string> {
  const removed = new Set<string>();
  const linked = handLinked(result);
  for (const [id, theirs] of pulledRules) {
    const ruleKey = recordKey('recurring', id);
    const record = result.get(ruleKey);
    const before = agreedRow(base[ruleKey]);
    if (!record || !before || canonical(theirs) === canonical(before)) continue;
    const merged = record.data;
    /** A limit the other device set since we last agreed, and that the merge kept. */
    const limit = (name: string) =>
      field(theirs[name]) !== field(before[name]) && field(merged[name]) === field(theirs[name])
        ? theirs[name]
        : undefined;
    const pausedAt = limit('pausedAt');
    const endDate = limit('endDate');
    const max = limit('maxOccurrences');
    const after = (date: unknown, end: unknown) =>
      typeof end === 'string' && Date.parse(String(date)) > Date.parse(end);

    // What this device posted since, oldest first.
    const posts = [...result.entries()]
      .filter(
        ([key, r]) =>
          r.c === 'transactions' &&
          !nextBase[key] &&
          r.data.recurringId === id &&
          isSharedId(r.id) &&
          dayOf(r.data.date) > dayOf(before.lastRunDate),
      )
      .sort(([, a], [, b]) => compareText(String(a.data.date), String(b.data.date)));
    const kept: string[] = [];
    /** When the rows taken out were posted. */
    const postedAt = new Set<unknown>();
    let gone = 0;
    posts.forEach(([key, r], i) => {
      const ruledOut =
        after(r.data.date, pausedAt) ||
        after(r.data.date, endDate) ||
        (typeof max === 'number' && Number(before.occurrenceCount) + i + 1 > max) ||
        // The other device's rule is past this day without the row: it posts, skipped or deleted it.
        dayOf(r.data.date) <= dayOf(theirs.lastRunDate);
      const versions = [current[ruleKey]?.data, before, theirs];
      if (ruledOut && !linked.has(r.id) && asPosted(r.data, versions)) {
        result.delete(key);
        removed.add(r.id);
        postedAt.add(r.data.createdAt);
        gone += 1;
      } else if (dayOf(r.data.date) > dayOf(theirs.lastRunDate)) {
        kept.push(String(r.data.date));
      }
    });
    if (!gone) continue;
    const data: SyncRow = {
      ...merged,
      lastRunDate: kept.length ? kept[kept.length - 1] : theirs.lastRunDate,
      occurrenceCount: Number(theirs.occurrenceCount) + kept.length,
    };
    // A loan that one of those rows had paid off, closed here at that moment, is open again.
    for (const [key, loan] of result) {
      const closedAt = loan.data.closedAt;
      if (loan.c !== 'loans' || loan.data.recurringId !== id || !postedAt.has(closedAt)) continue;
      if (agreedRow(nextBase[key])?.closedAt) continue;
      const open = { ...loan.data };
      delete open.closedAt;
      result.set(key, { ...loan, data: open });
      if (data.pausedAt === closedAt) delete data.pausedAt;
    }
    result.set(ruleKey, { ...record, data });
  }
  return removed;
}

const MONEY = ['type', 'amount', 'accountId', 'toAccountId'];

const maturityIds = (accountId: string) => [
  sharedId(`maturity:${accountId}:interest`),
  sharedId(`maturity:${accountId}:payout`),
];

/** Whether a maturity row is still what the app posted for the deposit as it is here. */
function asMatured(row: SyncRow, account: SyncRow, current: SyncRecords): boolean {
  const deposit = account as unknown as Account;
  const terms = deposit.deposit!;
  const interest = row.id === maturityIds(deposit.id)[0];
  if (row.splits || row.refundOf || row.recurringId || row.merchant) return false;
  if ([row.labels, row.clearedFor].some((v) => (v as unknown[] | undefined)?.length)) return false;
  if (row.type !== (interest ? 'income' : 'transfer') || row.accountId !== deposit.id) return false;
  if (!interest && row.toAccountId !== terms.linkedAccountId) return false;
  if (row.date !== terms.maturedAt) return false;
  const categories = Object.values(current)
    .filter((r) => r.c === 'categories')
    .map((r) => r.data as unknown as Category);
  const filed = interest
    ? [INTEREST_CATEGORY_ID, interestCategoryId(categories)]
    : [TRANSFER_CATEGORY_ID, transferCategoryId(categories)];
  if (!filed.includes(String(row.categoryId))) return false;
  if (row.note !== `${interest ? 'Interest' : 'Maturity'} — ${deposit.name}`) return false;
  if (interest) {
    return row.amount === roundMoney(depositMaturityAmount(deposit) - depositInvested(deposit));
  }
  // The payout is everything the deposit held.
  const others = Object.values(current)
    .filter((r) => r.c === 'transactions' && r.id !== row.id)
    .map((r) => r.data as unknown as Transaction);
  const held = deposit.openingBalance + (sumTransactionDeltas(others).get(deposit.id) ?? 0);
  return row.amount === roundMoney(held);
}

/**
 * A device that had not heard that a deposit was closed by hand, or its money moved, still matures
 * it and would pay it out twice. Takes out an unsent, untouched maturity and reopens the deposit;
 * the next run of due work decides again. Returns the earliest date of a row taken out.
 */
function dropStaleMaturities(
  result: Map<string, SyncRecord>,
  current: SyncRecords,
  base: SyncBase,
  nextBase: SyncBase,
  pulledAccounts: Map<string, SyncRow>,
  moved: Set<unknown>,
): number {
  let since = Infinity;
  for (const [key, { c, id, data }] of Object.entries(current)) {
    const terms = c === 'accounts' ? (data.deposit as SyncRow | undefined) : undefined;
    if (!terms?.maturedAt) continue;
    const before = agreedRow(base[key]);
    // A maturity the server has agreed to is real.
    if ((before?.deposit as SyncRow | undefined)?.maturedAt) continue;
    const theirs = pulledAccounts.get(id);
    const theirMaturedAt = (theirs?.deposit as SyncRow | undefined)?.maturedAt;
    const closedThere =
      !!theirs && !!((theirs.archivedAt && !before?.archivedAt) || theirMaturedAt);
    if (!closedThere && !moved.has(id)) continue;
    const keys = maturityIds(id).map((tx) => recordKey('transactions', tx));
    if (keys.some((k) => nextBase[k])) continue;
    const rows = keys.filter((k) => current[k]);
    if (!rows.length || !rows.every((k) => asMatured(current[k].data, data, current))) continue;

    const postedAt = new Set(rows.map((k) => current[k].data.createdAt));
    for (const k of rows) result.delete(k);
    since = Math.min(since, Date.parse(String(terms.maturedAt)));

    const account = result.get(key);
    if (account) {
      const deposit = { ...(account.data.deposit as SyncRow) };
      if (theirMaturedAt) deposit.maturedAt = theirMaturedAt;
      else delete deposit.maturedAt;
      const next: SyncRow = { ...account.data, deposit };
      if (next.archivedAt === terms.maturedAt) {
        const archivedAt = theirs?.archivedAt ?? before?.archivedAt;
        if (archivedAt) next.archivedAt = archivedAt;
        else delete next.archivedAt;
      }
      result.set(key, { ...account, data: next });
    }
    // The maturity paused the RD's rule at the moment it posted.
    const ruleKey = recordKey('recurring', String(terms.recurringId));
    const rule = result.get(ruleKey);
    if (rule && postedAt.has(rule.data.pausedAt)) {
      const open = { ...rule.data };
      delete open.pausedAt;
      result.set(ruleKey, { ...rule, data: open });
    }
  }
  return since;
}

/**
 * What a generator posted here, never sent, for something another device has since deleted: the
 * interest and payout of a deposit, and the contributions to a goal. Left in, they would bring the
 * parent back (4.4).
 */
function dropPostsOfDeleted(
  result: Map<string, SyncRecord>,
  nextBase: SyncBase,
  deleted: RecordRef[],
) {
  const unsent = [...result.entries()].filter(
    ([key, r]) => !nextBase[key] && isSharedId(String(r.data.id)),
  );
  for (const { c, id } of deleted) {
    if (c === 'accounts') {
      const maturity = maturityIds(id);
      for (const [key, r] of unsent) {
        if (r.c === 'transactions' && maturity.includes(r.id)) result.delete(key);
      }
    } else if (c === 'goals' && !result.has(recordKey(c, id))) {
      const posts = new Set(
        unsent
          .filter(([, r]) => r.c === 'goalContributions' && r.data.goalId === id)
          .map(([k]) => k),
      );
      // A contribution entered by hand brings the goal back, and then these belong to it.
      const usedByHand = [...result.entries()].some(
        ([key, r]) => r.c === 'goalContributions' && r.data.goalId === id && !posts.has(key),
      );
      if (!usedByHand) for (const key of posts) result.delete(key);
    }
  }
}

/**
 * A month captured before this device had the latest rows is wrong, and a captured month is never
 * redone. So unsent captures from the earliest changed day on are dropped, to be taken again.
 */
function dropStaleSnapshots(result: Map<string, SyncRecord>, nextBase: SyncBase, since: number) {
  for (const [key, r] of result) {
    if (r.c !== 'netWorthSnapshots' || nextBase[key] || !isSharedId(String(r.data.id))) continue;
    if (Date.parse(String(r.data.date)) >= since) result.delete(key);
  }
}

/**
 * Applies pulled records to the current ones. Returns what has to change in the ledger and the new
 * base; neither argument is modified.
 */
export function mergeSync(
  current: SyncRecords,
  base: SyncBase,
  pulled: PulledRecord[],
): MergeResult {
  const result = new Map(Object.entries(current));
  const nextBase: SyncBase = { ...base };
  const conflicts: RecordRef[] = [];
  /** Records where a change beat a deletion. */
  const won: string[] = [];
  const pulledKeys = new Set<string>();
  const deletedRules = new Set<string>();
  const deletedParents: RecordRef[] = [];
  const pulledRules = new Map<string, SyncRow>();
  const pulledAccounts = new Map<string, SyncRow>();
  /** Accounts whose money another device has changed. */
  const moved = new Set<unknown>();
  /** The earliest day a pulled transaction changes anything on. */
  let changedSince = Infinity;
  const posts = ownPosts(current, base, latest(pulled));

  for (const t of latest(pulled)) {
    const key = recordKey(t.c, t.id);
    const entry = entryFor(base[key], t);
    nextBase[key] = entry;
    pulledKeys.add(key);
    if (entry.held || !isSyncCollection(t.c)) continue;
    const c = t.c;
    const id = t.id;
    // Settings are never deleted.
    if (c === 'settings' && t.deleted) continue;

    const o = result.get(key)?.data;
    const theirs = t.deleted ? undefined : (validateRecord(c, id, t.data) as SyncRow);
    const oc = o && canonical(o);
    const tc = theirs && canonical(theirs);
    if (c === 'transactions' && oc !== tc) {
      for (const row of [o, theirs]) {
        if (row) changedSince = Math.min(changedSince, Date.parse(String(row.date)));
      }
    }
    if (c === 'recurring' && theirs) pulledRules.set(id, theirs);
    if (c === 'accounts' && theirs) pulledAccounts.set(id, theirs);
    const changedThere = t.deleted ? !!base[key] && !base[key].deleted : tc !== base[key]?.local;
    if (
      c === 'transactions' &&
      changedThere &&
      fields(o ?? {}, MONEY) !== fields(theirs ?? {}, MONEY)
    ) {
      for (const row of [o, theirs]) {
        if (row) moved.add(row.accountId).add(row.toAccountId);
      }
    }
    const take = () => {
      if (theirs) result.set(key, { c, id, data: theirs });
      else {
        result.delete(key);
        if (c === 'recurring' && o) deletedRules.add(id);
        if (o && (c === 'accounts' || c === 'goals')) deletedParents.push({ c, id });
      }
    };
    const b = base[key];

    if (!b || (b.held && !b.local)) {
      // 4.2
      if (!o) {
        // A row posted here and deleted before it was sent stays deleted: the base entry stands
        // without a record, so the deletion is pushed.
        const txKey = recordKey('transactions', String(theirs?.transactionId));
        const unposted =
          (c === 'transactions' && posts.drop.has(id)) ||
          (c === 'goalContributions' &&
            isSharedId(id) &&
            (posts.drop.has(String(theirs?.transactionId)) ||
              (!!base[txKey] && !base[txKey].deleted && !current[txKey])));
        if (!unposted) take();
      } else if (theirs) {
        // Two devices posting one occurrence differ only in when they did it.
        const what = (row: SyncRow) =>
          isSharedId(id) ? canonical({ ...row, createdAt: null }) : canonical(row);
        if (what(o) !== what(theirs)) conflicts.push({ c, id });
        const corrected =
          (c === 'transactions' && posts.keep.has(id)) ||
          (c === 'goalContributions' && isSharedId(id) && posts.keep.has(String(o.transactionId)));
        if (!corrected) take();
      } else if (
        isSharedId(String(o.id)) ||
        (c === 'categories' && /^cat-\d+$/.test(id)) ||
        (c === 'labels' && /^lbl-\d+$/.test(id))
      ) {
        take();
      }
      // A join does not wind a rule back: it takes the further of the two, a tombstone's included.
      if (c === 'recurring') keepPosition(result, key, [t.deleted ? entry.data : o]);
      continue;
    }

    // 4.1
    const oUnchanged = b.deleted ? !o : oc === b.local;
    const tEqualsB = t.deleted ? b.deleted : !b.deleted && tc === b.local;
    if (oUnchanged) take();
    else if (tEqualsB || oc === tc) continue;
    else if (!o || !theirs) {
      const before = b.local ? (JSON.parse(b.local) as SyncRow) : {};
      const changed = withoutGenerated(c, (o ?? theirs)!) !== withoutGenerated(c, before);
      if (changed) {
        won.push(key);
        if (theirs) take();
      } else if (!theirs) take();
    } else {
      const before = b.local ? (JSON.parse(b.local) as SyncRow) : {};
      const { merged, conflict } = mergeFields(c, before, o, theirs);
      const valid = validateRecord(c, id, merged);
      result.set(key, { c, id, data: valid ?? theirs });
      if (conflict || !valid) conflicts.push({ c, id });
    }
    if (c === 'recurring' && (t.deleted || b.deleted || !o)) {
      keepPosition(result, key, [b.data, t.data]);
    }
  }

  // Rows a stale rule posted, and rows a deleted rule posted that no other device has seen.
  const removedPosts = dropStalePosts(result, current, base, nextBase, pulledRules);
  for (const [key, { c, data }] of result) {
    if (c !== 'transactions' || nextBase[key]) continue;
    if (!deletedRules.has(String(data.recurringId)) || !isSharedId(String(data.id))) continue;
    removedPosts.add(String(data.id));
    result.delete(key);
  }
  for (const [key, { c, data }] of result) {
    if (c !== 'goalContributions' || nextBase[key]) continue;
    if (removedPosts.has(String(data.transactionId))) result.delete(key);
  }
  dropPostsOfDeleted(result, nextBase, deletedParents);
  // A maturity posted here paid out whatever was just taken out, too.
  for (const id of removedPosts) {
    const row = current[recordKey('transactions', id)]?.data;
    if (row) moved.add(row.accountId).add(row.toAccountId);
  }
  const unmatured = dropStaleMaturities(result, current, base, nextBase, pulledAccounts, moved);
  changedSince = Math.min(changedSince, unmatured);
  // Without a base this is a join: what was captured here is this device's history, not a stale copy.
  if (Object.keys(base).length) dropStaleSnapshots(result, nextBase, changedSince);

  repair(result, current, nextBase, won, pulledKeys);
  moveRulesOn(result);

  const upserts = [...result.entries()]
    .filter(([key, r]) => !current[key] || canonical(current[key].data) !== canonical(r.data))
    .map(([key, r]) => {
      const pos = positionOf(nextBase[key]?.data);
      return pos === undefined ? r : { ...r, pos };
    })
    .sort(byRecord);
  const removals = Object.entries(current)
    .filter(([key]) => !result.has(key))
    .map(([, { c, id }]) => ({ c, id }))
    .sort(byRecord);
  return { upserts, removals, base: nextBase, conflicts };
}

/** 4.4, on the merged records. */
function repair(
  result: Map<string, SyncRecord>,
  current: SyncRecords,
  base: SyncBase,
  won: string[],
  pulledKeys: Set<string>,
) {
  /** Deleted, here or elsewhere — not merely absent. */
  const isGone = (key: string) => !result.has(key) && !!base[key] && !base[key].held;
  const pendingWith = deletedWith(
    Object.entries(base)
      .filter(([key, e]) => isGone(key) && !e.deleted)
      .map(([, e]) => e),
  );
  const revive = (key: string): boolean => {
    if (!isGone(key)) return false;
    const { c, id, data } = base[key];
    const row = validateRecord(c, id, data);
    if (row) result.set(key, { c: c as SyncCollection, id, data: row });
    return row !== null;
  };
  const entries = Object.entries(base).sort(([a], [b]) => compareText(a, b));

  // 1. Linked pairs: whatever keeps one side keeps the other.
  const deletedNow = (key: string) => isGone(key) && (!base[key].deleted || pulledKeys.has(key));
  for (const key of won) {
    const record = result.get(key);
    if (!record) continue;
    if (record.c === 'transactions') {
      for (const [other, e] of entries) {
        const link = LINKS[e.c];
        if (link && (e.data as SyncRow | null)?.[link] === record.id && deletedNow(other)) {
          revive(other);
        }
      }
    }
    const link = LINKS[record.c];
    const txKey = link && recordKey('transactions', String(record.data[link]));
    if (txKey && deletedNow(txKey)) revive(txKey);
  }

  // 2. Parents a live row still needs, with everything that was deleted along with them.
  const reviveParent = (key: string) => {
    if (!revive(key)) return false;
    const { id } = base[key];
    for (const [other, e] of entries) {
      if ((e.deleted ? e.with : pendingWith.get(other)) !== id) continue;
      if (PARENTS.includes(e.c)) reviveParent(other);
      else revive(other);
    }
    return true;
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const { c, data } of [...result.values()]) {
      for (const ref of parentRefs(c, data)) {
        if (reviveParent(recordKey(ref.c, ref.id))) changed = true;
      }
    }
  }

  // A debt entry or prepayment can only be deleted alone while its transaction is gone. When the
  // transaction comes (back) into the ledger, or is kept against a deletion, so does that row.
  for (const [other, e] of entries) {
    if ((e.c !== 'debtEntries' && e.c !== 'loanPrepayments') || !isGone(other)) continue;
    const txKey = recordKey('transactions', String((e.data as SyncRow | null)?.[LINKS[e.c]!]));
    if (!result.has(txKey) || (current[txKey] && !base[txKey]?.deleted)) continue;
    // Not one that went with a person or loan that is still gone.
    if (parentRefs(e.c, e.data).every((r) => result.has(recordKey(r.c, r.id)))) revive(other);
  }

  // 3. Deleted categories.
  const goneCategories = entries
    .filter(([key, e]) => e.c === 'categories' && isGone(key))
    .map(([, e]) => e.id);
  if (!goneCategories.length) return;
  for (const [key, record] of result) {
    const expense =
      (record.c === 'transactions' || record.c === 'templates') && record.data.type === 'expense';
    // A loan's category is what its EMI rule and prepayments are filed under.
    if (!expense && record.c !== 'recurring' && record.c !== 'loans') continue;
    let row = record.data as unknown as Pick<Transaction, 'categoryId' | 'splits'>;
    // Only rows that name it: reassigning also tidies splits, which would count as a change.
    for (const id of goneCategories) {
      if (row.categoryId !== id && !row.splits?.some((x) => x.categoryId === id)) continue;
      row = reassignTransactionCategory(row, id, MISC_CATEGORY_ID);
    }
    const data = JSON.parse(JSON.stringify(row)) as SyncRow;
    result.set(key, { ...record, data });
  }
}

/**
 * A rule moved on to the latest of these postings of it. Only a row still under the id of its own
 * date counts: one whose date was edited says nothing about how far the rule got.
 */
function movedOn(data: unknown, rows: SyncRow[]): unknown {
  if (!data) return data;
  const rule = data as SyncRow;
  const after = dayOf(rule.lastRunDate);
  const later = new Map<unknown, string>();
  for (const row of rows) {
    const day = dayOf(row.date);
    if (row.recurringId !== rule.id || day <= after) continue;
    if (row.id === sharedId(`rule:${row.recurringId}:${day}`)) later.set(row.id, String(row.date));
  }
  if (!later.size) return data;
  return {
    ...rule,
    occurrenceCount: Number(rule.occurrenceCount ?? 0) + later.size,
    lastRunDate: [...later.values()].reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a)),
  };
}

/**
 * 4.4: a live rule is not left behind a posting of it that is in the ledger, or it would post that
 * again once the user deleted it. A rule can fall behind: brought back after a deletion, or rows
 * arriving from the device that had deleted it.
 */
function moveRulesOn(result: Map<string, SyncRecord>) {
  const rows = [...result.values()].flatMap((r) => (r.c === 'transactions' ? [r.data] : []));
  for (const [key, record] of result) {
    if (record.c !== 'recurring') continue;
    const data = movedOn(record.data, rows) as SyncRow;
    if (data !== record.data) result.set(key, { ...record, data });
  }
}

/** The ledger compared with the base, in the order it is pushed. */
export function pendingChanges(current: SyncRecords, base: SyncBase): PendingChange[] {
  const upserts: PendingChange[] = [];
  /** The next free place in each collection. */
  const next = new Map<string, number>();
  for (const e of Object.values(base)) {
    const pos = positionOf(e.data);
    if (pos !== undefined && pos >= (next.get(e.c) ?? 0)) next.set(e.c, pos + 1);
  }
  // `current` is in ledger order.
  for (const [key, { c, id, data }] of Object.entries(current)) {
    const b = base[key];
    const local = canonical(data);
    // `seq` 0 on a live entry: the server copy does not have the row (kept through another key).
    if (b?.held || (b && !b.deleted && b.seq > 0 && b.local === local)) continue;
    // A row gets its place when it is first sent, and keeps it: order alone never pushes a row.
    const place: { pos?: number } = {};
    if (!b && POSITIONED.includes(c)) {
      place.pos = next.get(c) ?? 0;
      next.set(c, place.pos + 1);
    }
    upserts.push({
      c,
      id,
      deleted: false,
      data: { ...extraKeys(c, b?.data), ...place, ...data },
      local,
      baseSeq: b?.seq ?? 0,
    });
  }
  const gone = Object.entries(base)
    .filter(([key, e]) => !e.deleted && !e.held && !current[key] && isSyncCollection(e.c))
    .map(([, e]) => e);
  const withs = deletedWith(gone);
  const transactions = [...Object.values(current), ...Object.values(base)].flatMap((r) =>
    r.c === 'transactions' && r.data ? [r.data as SyncRow] : [],
  );
  const deletions = gone.map((e): PendingChange => {
    const parent = withs.get(recordKey(e.c, e.id));
    return {
      c: e.c as SyncCollection,
      id: e.id,
      deleted: true,
      data:
        // The rule's last postings may have gone out after it last did.
        e.c === 'recurring'
          ? movedOn(e.data, transactions)
          : parent || PARENTS.includes(e.c)
            ? e.data
            : null,
      local: e.local,
      ...(parent ? { with: parent } : {}),
      baseSeq: e.seq,
    };
  });
  deletions.sort(
    (a, b) => DELETION_ORDER.indexOf(a.c) - DELETION_ORDER.indexOf(b.c) || compareText(a.id, b.id),
  );
  return [...upserts.sort(byRecord), ...deletions];
}

/** The collections a push would gut; anything here needs the user's word first. */
export function deletionGuard(changes: PendingChange[], base: SyncBase): SyncCollection[] {
  return SYNC_COLLECTIONS.filter((c) => {
    const deletions = changes.filter((x) => x.c === c && x.deleted).length;
    if (deletions <= 20) return false;
    const live = Object.values(base).filter((e) => e.c === c && !e.deleted && !e.held).length;
    return deletions * 4 > live;
  });
}

/** After a complete pull that must be authoritative: what it did not return was deleted. */
export function missingAsTombstones(base: SyncBase, pulled: PulledRecord[]): PulledRecord[] {
  const returned = new Set(pulled.map((t) => recordKey(t.c, t.id)));
  return Object.entries(base)
    .filter(([key, e]) => !e.deleted && !e.held && e.seq > 0 && !returned.has(key))
    .map(([, e]) => ({
      s: SYNC_SCHEMA,
      c: e.c,
      id: e.id,
      seq: e.seq,
      deleted: true,
      data: null,
    }));
}

/** The link guard: whether a stored base still describes this ledger. */
export function isBaseTrusted(
  base: { userId: unknown; linkId: string; gen: number },
  userId: unknown,
  link: { linkId: string; gen: number } | null,
): boolean {
  return base.userId === userId && !!link && link.linkId === base.linkId && link.gen >= base.gen;
}

/** Newest first, one per record, at most 50. */
export function addConflicts(existing: Conflict[], found: RecordRef[], at: string): Conflict[] {
  const keys = new Set(found.map((r) => recordKey(r.c, r.id)));
  return [
    ...found.map(({ c, id }) => ({ c, id, at })),
    ...existing.filter((e) => !keys.has(recordKey(e.c, e.id))),
  ].slice(0, 50);
}

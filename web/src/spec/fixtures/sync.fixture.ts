import {
  acceptedEntry,
  addConflicts,
  deletionGuard,
  foldOutbox,
  foldPulled,
  isBaseTrusted,
  mergeSync,
  missingAsTombstones,
  pendingChanges,
  type BaseEntry,
  type Outbox,
  type PulledRecord,
  type SyncBase,
} from '@/sync/merge';
import {
  applyToLedger,
  arrangeByPosition,
  canonical,
  extraKeys,
  ledgerToRecords,
  recordIdentity,
  recordKey,
  validateRecord,
  type LedgerData,
  type SyncCollection,
  type SyncRecords,
  type SyncRow,
} from '@/sync/records';
import { defaultSettings } from '@/data/defaultData';
import { joinPreview } from '@/sync/engine';
import { depositMaturityAmount } from '@/utils/deposit';
import { indiaDate, isSharedId, sharedId } from '@/utils/sharedId';
import { gc, type GoldenCase } from '../golden';

/** Golden cases for sync: shared ids, records, and every rule and repair of the merge. */

const DAY = '2026-10-01T00:00:00.000Z';
type Row = SyncRow & { id: string };

const account = (id: string, extra: SyncRow = {}): Row => ({
  id,
  name: id,
  type: 'savings',
  color: '#146b54',
  icon: 'landmark',
  openingBalance: 1000,
  createdAt: DAY,
  ...extra,
});
const txn = (id: string, extra: SyncRow = {}): Row => ({
  id,
  type: 'expense',
  amount: 100,
  accountId: 'a1',
  categoryId: 'cat-1',
  date: DAY,
  note: '',
  labels: [],
  createdAt: DAY,
  ...extra,
});
const rule = (id: string, extra: SyncRow = {}): Row => ({
  id,
  type: 'expense',
  amount: 100,
  accountId: 'a1',
  categoryId: 'cat-1',
  note: '',
  labels: [],
  frequency: 'monthly',
  startDate: DAY,
  occurrenceCount: 1,
  lastRunDate: DAY,
  createdAt: DAY,
  ...extra,
});
const person: Row = { id: 'p1', name: 'Ravi', icon: 'user', color: '#146b54', createdAt: DAY };
const goal: Row = {
  id: 'g1',
  name: 'Trip',
  icon: 'target',
  color: '#146b54',
  targetAmount: 5000,
  createdAt: DAY,
};
const loan: Row = {
  id: 'l1',
  name: 'Car',
  principal: 100000,
  interestRate: 9,
  tenureMonths: 24,
  startDate: DAY,
  accountId: 'a1',
  categoryId: 'cat-27',
  recurringId: 'r1',
  createdAt: DAY,
};
const debt = (id: string, extra: SyncRow = {}): Row => ({
  id,
  personId: 'p1',
  amount: -100,
  date: DAY,
  note: '',
  createdAt: DAY,
  ...extra,
});
const contribution = (id: string, extra: SyncRow = {}): Row => ({
  id,
  goalId: 'g1',
  amount: 100,
  date: DAY,
  note: '',
  createdAt: DAY,
  ...extra,
});
const prepayment: Row = {
  id: 'lp1',
  loanId: 'l1',
  amount: 500,
  date: DAY,
  note: '',
  createdAt: DAY,
};
const category = (id: string): Row => ({
  id,
  name: id,
  icon: 'circle',
  color: '#94a3b8',
  type: 'expense',
});

type Item = [SyncCollection, Row];

const identity = (c: SyncCollection, row: Row) => recordIdentity(c, row);

function current(...items: Item[]): SyncRecords {
  return Object.fromEntries(
    items.map(([c, data]) => {
      const id = identity(c, data);
      return [recordKey(c, id), { c, id, data }];
    }),
  );
}

/** Base entry of a record both sides agreed on. */
function agreed([c, row]: Item, seq = 1): BaseEntry {
  const id = identity(c, row);
  const local = canonical(validateRecord(c, id, row));
  return { c, id, seq, deleted: false, data: row, local };
}

const tombstoned = (item: Item, seq = 1, parent?: string): BaseEntry => ({
  ...agreed(item, seq),
  deleted: true,
  ...(parent ? { with: parent } : {}),
});

function baseOf(...entries: BaseEntry[]): SyncBase {
  return Object.fromEntries(entries.map((e) => [recordKey(e.c, e.id), e]));
}

const put = ([c, row]: Item, seq: number): PulledRecord => ({
  s: 1,
  c,
  id: identity(c, row),
  seq,
  deleted: false,
  data: row,
});

const del = ([c, row]: Item, seq: number, data?: Row, parent?: string): PulledRecord => ({
  s: 1,
  c,
  id: identity(c, row),
  seq,
  deleted: true,
  data: data ?? null,
  ...(parent ? { with: parent } : {}),
});

export interface Scenario {
  current: SyncRecords;
  base: SyncBase;
  pulled: PulledRecord[];
}

const scenario = (c: SyncRecords, base: SyncBase, pulled: PulledRecord[]): Scenario => ({
  current: c,
  base,
  pulled,
});

const a1: Item = ['accounts', account('a1')];
const t = (extra: SyncRow = {}, id = 't1'): Item => ['transactions', txn(id, extra)];
const r = (extra: SyncRow = {}): Item => ['recurring', rule('r1', extra)];

const SHARED = sharedId('rule:r1:2026-11-01');
const SHARED_CONTRIBUTION = sharedId('rule-contribution:r1:2026-11-01');

/** What `r1` posts on the first of a month, under the id every device gives it. */
const post = (month: string, extra: SyncRow = {}): Item =>
  t(
    { recurringId: 'r1', date: `${month}-01T00:00:00.000Z`, ...extra },
    sharedId(`rule:r1:${month}-01`),
  );
const funding = (month: string, extra: SyncRow = {}): Item => [
  'goalContributions',
  contribution(sharedId(`rule-contribution:r1:${month}-01`), {
    transactionId: sharedId(`rule:r1:${month}-01`),
    ...extra,
  }),
];
const ranTo = (month: string, occurrenceCount: number, extra: SyncRow = {}): Item =>
  r({ occurrenceCount, lastRunDate: `${month}-01T00:00:00.000Z`, ...extra });

/** `r1` last agreed after October; this device has since posted November and December. */
const stale = (theirs: SyncRow, ...more: Item[]) =>
  scenario(
    current(ranTo('2026-12', 3), post('2026-11'), post('2026-12'), funding('2026-12'), ...more),
    baseOf(agreed(r())),
    [put(r(theirs), 2)],
  );

const fd = (extra: SyncRow = {}, deposit: SyncRow = {}): Item => [
  'accounts',
  account('f1', {
    type: 'fd',
    deposit: {
      amount: 1,
      interestRate: 1,
      startDate: DAY,
      maturityDate: DAY,
      compounding: 'quarterly',
      linkedAccountId: 'a1',
      ...deposit,
    },
    ...extra,
  }),
];
const maturity = (kind: 'interest' | 'payout'): Item => [
  'transactions',
  txn(sharedId(`maturity:f1:${kind}`), {
    type: kind === 'interest' ? 'income' : 'transfer',
    accountId: 'f1',
    ...(kind === 'payout' ? { toAccountId: 'a1' } : {}),
  }),
];
const snapshotOf = (periodKey: string, date: string): Item => [
  'netWorthSnapshots',
  {
    id: sharedId(`snapshot:${periodKey}`),
    periodKey,
    date,
    assets: 1,
    liabilities: 0,
    createdAt: DAY,
  },
];

// A deposit this device matured without having heard what another did to it.
const OPEN_TERMS = {
  amount: 500,
  interestRate: 7,
  startDate: '2026-01-01T00:00:00.000Z',
  maturityDate: '2026-02-01T00:00:00.000Z',
  linkedAccountId: 'a1',
};
const MATURED_AT = OPEN_TERMS.maturityDate;
const EARNED =
  Math.round((depositMaturityAmount({ type: 'fd', deposit: OPEN_TERMS }) - 500) * 100) / 100;
const openFd = (extra: SyncRow = {}, type = 'fd', terms: SyncRow = {}): Item => [
  'accounts',
  account('f1', { type, openingBalance: 500, deposit: { ...OPEN_TERMS, ...terms }, ...extra }),
];
const ripeFd = openFd({ archivedAt: MATURED_AT }, 'fd', { maturedAt: MATURED_AT });
const interestRow = (extra: SyncRow = {}): Item => [
  'transactions',
  txn(sharedId('maturity:f1:interest'), {
    type: 'income',
    amount: EARNED,
    accountId: 'f1',
    categoryId: 'cat-23',
    date: MATURED_AT,
    note: 'Interest — f1',
    ...extra,
  }),
];
const payoutRow = (amount = 500 + EARNED): Item => [
  'transactions',
  txn(sharedId('maturity:f1:payout'), {
    type: 'transfer',
    amount: Math.round(amount * 100) / 100,
    accountId: 'f1',
    toAccountId: 'a1',
    categoryId: 'cat-22',
    date: MATURED_AT,
    note: 'Maturity — f1',
  }),
];
const emptied = t(
  { type: 'transfer', amount: 500, accountId: 'f1', toAccountId: 'a1', note: 'Closed' },
  'closed',
);
const closedByHand = openFd({ archivedAt: DAY });
// A two-month RD: this device posted February's installment and matured, the other had paused the rule.
const RD_TERMS = { ...OPEN_TERMS, tenureMonths: 2, maturityDate: undefined, recurringId: 'r1' };
const RD_MATURED_AT = '2026-03-01T00:00:00.000Z';
const RD_EARNED =
  Math.round((depositMaturityAmount({ type: 'rd', deposit: RD_TERMS }) - 1000) * 100) / 100;
const installments = (extra: SyncRow): Item =>
  r({
    type: 'transfer',
    amount: 500,
    toAccountId: 'f1',
    startDate: '2026-01-01T00:00:00.000Z',
    occurrenceCount: 1,
    lastRunDate: '2026-01-01T00:00:00.000Z',
    ...extra,
  });
const openRd = openFd({}, 'rd', { ...RD_TERMS });
const staleInstallmentMaturity = scenario(
  current(
    a1,
    openFd({ archivedAt: RD_MATURED_AT }, 'rd', { ...RD_TERMS, maturedAt: RD_MATURED_AT }),
    installments({
      occurrenceCount: 2,
      lastRunDate: '2026-02-01T00:00:00.000Z',
      pausedAt: DAY,
    }),
    post('2026-02', { type: 'transfer', amount: 500, toAccountId: 'f1' }),
    interestRow({ amount: RD_EARNED, date: RD_MATURED_AT }),
    [
      'transactions',
      {
        ...payoutRow(1000 + RD_EARNED)[1],
        date: RD_MATURED_AT,
      },
    ],
  ),
  baseOf(agreed(a1), agreed(openRd), agreed(installments({}))),
  [put(installments({ pausedAt: '2026-01-15T00:00:00.000Z' }), 2)],
);

const ripe = (...theirs: PulledRecord[]) =>
  scenario(
    current(a1, ripeFd, interestRow(), payoutRow()),
    baseOf(agreed(a1), agreed(openFd())),
    theirs,
  );

export const mergeScenarios: Record<string, Scenario> = {
  staleMaturityOfADepositClosedByHand: ripe(put(closedByHand, 2), put(emptied, 3)),
  staleMaturityOfADepositOnlyArchived: ripe(put(closedByHand, 2)),
  staleMaturityOfADepositOnlyEmptied: ripe(put(emptied, 2)),
  maturityOnBothDevicesStays: ripe(put(ripeFd, 2), put(interestRow(), 3), put(payoutRow(), 4)),
  maturityAlreadyAgreedStays: scenario(
    current(a1, ripeFd, interestRow(), payoutRow()),
    baseOf(agreed(a1), agreed(ripeFd), agreed(interestRow()), agreed(payoutRow())),
    [put(emptied, 2)],
  ),
  correctedMaturityStays: scenario(
    current(a1, ripeFd, interestRow({ amount: 2 }), payoutRow(502)),
    baseOf(agreed(a1), agreed(openFd())),
    [put(closedByHand, 2), put(emptied, 3)],
  ),
  staleMaturityAfterAStaleInstallment: staleInstallmentMaturity,
  refiledMaturityStays: scenario(
    current(a1, ripeFd, interestRow({ categoryId: 'cat-1' }), payoutRow()),
    baseOf(agreed(a1), agreed(openFd())),
    [put(closedByHand, 2), put(emptied, 3)],
  ),
  staleMaturityOfAnRdClosedByHand: scenario(
    current(
      a1,
      openFd({ archivedAt: MATURED_AT }, 'rd', {
        amount: 500,
        tenureMonths: 1,
        recurringId: 'r1',
        maturedAt: MATURED_AT,
      }),
      r({ type: 'transfer', toAccountId: 'f1', pausedAt: DAY }),
      interestRow({
        amount:
          Math.round(
            (depositMaturityAmount({
              type: 'rd',
              deposit: { ...OPEN_TERMS, tenureMonths: 1 },
            }) -
              500) *
              100,
          ) / 100,
      }),
      payoutRow(depositMaturityAmount({ type: 'rd', deposit: { ...OPEN_TERMS, tenureMonths: 1 } })),
    ),
    baseOf(
      agreed(a1),
      agreed(openFd({}, 'rd', { tenureMonths: 1, recurringId: 'r1' })),
      agreed(r({ type: 'transfer', toAccountId: 'f1' })),
    ),
    [put(openFd({ archivedAt: DAY }, 'rd', { tenureMonths: 1, recurringId: 'r1' }), 2)],
  ),

  // 4.1
  unchangedTakesPulled: scenario(current(t()), baseOf(agreed(t())), [put(t({ note: 'n' }), 2)]),
  unchangedTakesTombstone: scenario(current(t()), baseOf(agreed(t())), [del(t(), 2)]),
  pulledEqualsBaseKeepsLocal: scenario(current(t({ note: 'mine' })), baseOf(agreed(t())), [
    put(t(), 2),
  ]),
  sameOnBothSides: scenario(current(t({ note: 'n' })), baseOf(agreed(t())), [
    put(t({ note: 'n' }), 2),
  ]),
  deletedOnBothSides: scenario(current(), baseOf(agreed(t())), [del(t(), 2)]),
  localChangeBeatsDeletion: scenario(current(t({ note: 'mine' })), baseOf(agreed(t())), [
    del(t(), 2),
  ]),
  pulledChangeBeatsDeletion: scenario(current(), baseOf(agreed(t())), [
    put(t({ note: 'theirs' }), 2),
  ]),
  generatedFieldsLoseToDeletion: scenario(
    current(r({ occurrenceCount: 2, lastRunDate: '2026-11-01T00:00:00.000Z' })),
    baseOf(agreed(r())),
    [del(r(), 2)],
  ),
  localDeletionBeatsGeneratedFields: scenario(current(), baseOf(agreed(r())), [
    put(r({ occurrenceCount: 2 }), 2),
  ]),
  ruleDeletionRemovesUnsyncedPosts: scenario(
    current(
      r(),
      t({ recurringId: 'r1' }, SHARED),
      t({ recurringId: 'r1' }, 'by-hand'),
      ['goalContributions', contribution(SHARED_CONTRIBUTION, { transactionId: SHARED })],
      ['goals', goal],
    ),
    baseOf(agreed(r())),
    [del(r(), 2)],
  ),
  archivedByGeneratorLosesToDeletion: scenario(
    current(['accounts', account('a1', { archivedAt: DAY })]),
    baseOf(agreed(a1)),
    [del(a1, 2)],
  ),
  // 4.2
  newRecordAdded: scenario(current(), {}, [put(t(), 1)]),
  newTombstoneRecorded: scenario(current(), {}, [del(t(), 1)]),
  noBaseBothLivePulledWins: scenario(current(t({ note: 'mine' })), {}, [
    put(t({ note: 'theirs' }), 1),
  ]),
  noBaseSharedIdTombstoneWins: scenario(current(t({}, SHARED)), {}, [del(t({}, SHARED), 1)]),
  noBaseBuiltInTombstoneWins: scenario(current(['categories', category('cat-5')]), {}, [
    del(['categories', category('cat-5')], 1),
  ]),
  noBaseHandMadeIsKept: scenario(current(t()), {}, [del(t(), 1)]),
  settingsJoin: scenario(
    current([
      'settings',
      { id: 'shared', monthStartDay: 1, weekStartsOn: 1, trackingMode: 'full' },
    ]),
    {},
    [
      {
        s: 1,
        c: 'settings',
        id: 'shared',
        seq: 1,
        deleted: false,
        data: { monthStartDay: 25, weekStartsOn: 0, trackingMode: 'full' },
      },
    ],
  ),
  pulledTwiceHighestSeqCounts: scenario(current(), {}, [
    put(t({ note: 'new' }), 5),
    put(t({ note: 'old' }), 2),
  ]),
  // 4.2, rows the generators post
  samePostingAtAnotherTimeIsNoConflict: scenario(current(post('2026-11')), {}, [
    put(post('2026-11', { createdAt: '2026-11-02T00:00:00.000Z' }), 1),
  ]),
  correctedPostBeatsUntouched: scenario(
    current(r(), post('2026-11', { amount: 123 }), funding('2026-11', { amount: 123 }), [
      'goals',
      goal,
    ]),
    baseOf(agreed(r()), agreed(['goals', goal])),
    [put(post('2026-11'), 2), put(funding('2026-11'), 3)],
  ),
  untouchedPostTakesCorrected: scenario(current(r(), post('2026-11')), baseOf(agreed(r())), [
    put(post('2026-11', { amount: 123 }), 2),
  ]),
  postDeletedBeforeItWasSent: scenario(
    current(ranTo('2026-11', 2), ['goals', goal]),
    baseOf(agreed(r()), agreed(['goals', goal])),
    [put(post('2026-11'), 2), put(funding('2026-11'), 3)],
  ),
  postSkippedHereIsStillTaken: scenario(current(ranTo('2026-11', 1)), baseOf(agreed(r())), [
    put(post('2026-11'), 2),
  ]),
  // A loan reopened here counts its EMIs as paid without rows, so the other device's row is taken.
  loanPostCountedWithoutARowIsStillTaken: scenario(
    current(ranTo('2026-11', 2), ['loans', loan]),
    baseOf(agreed(r()), agreed(['loans', loan])),
    [put(post('2026-11'), 2)],
  ),
  // Skipped, then posted again: nothing is missing here, so the other device's row is taken.
  postSkippedBeforeALaterOneIsStillTaken: scenario(
    current(ranTo('2026-12', 2), post('2026-12')),
    baseOf(agreed(r())),
    [put(post('2026-11'), 2)],
  ),
  // A rule a stale edit brings back after its deletion is not wound back, on either side of it.
  staleRuleEditKeepsThePositionOfTheDeletion: scenario(
    current(ranTo('2026-09', 1, { note: 'edited' })),
    baseOf(agreed(ranTo('2026-09', 1))),
    [del(ranTo('2026-11', 3), 2, ranTo('2026-11', 3)[1])],
  ),
  revivedRuleKeepsThePositionItWasDeletedAt: scenario(
    current(),
    baseOf(tombstoned(ranTo('2026-11', 3), 2)),
    [put(ranTo('2026-09', 1, { note: 'edited' }), 3)],
  ),
  // 4.2: an older copy joining keeps its rule, moved on to where the deleted one was.
  joinedOlderCopyKeepsThePositionOfTheDeletion: scenario(
    current(ranTo('2026-09', 1, { note: 'older' })),
    {},
    [del(ranTo('2026-11', 3), 2, ranTo('2026-11', 3)[1])],
  ),
  joinDoesNotWindARuleBack: scenario(current(ranTo('2026-11', 3)), {}, [
    put(ranTo('2026-09', 1), 2),
  ]),
  // 4.4: postings that arrive after the rule was brought back move it on.
  ruleBehindItsPostingsCatchesUp: scenario(
    current(ranTo('2026-09', 1)),
    baseOf(agreed(ranTo('2026-09', 1))),
    [put(post('2026-11'), 2)],
  ),
  joinedOlderCopyIsLeftAloneByATombstoneWithoutData: scenario(current(ranTo('2026-09', 1)), {}, [
    del(ranTo('2026-11', 3), 2),
  ]),
  // 4.1, a device that had not heard
  loanClosedByARemovedPostingReopens: scenario(
    current(ranTo('2026-11', 2, { pausedAt: DAY }), post('2026-11'), [
      'loans',
      { ...loan, closedAt: DAY },
    ]),
    baseOf(agreed(r()), agreed(['loans', loan])),
    [put(r({ pausedAt: '2026-10-15T00:00:00.000Z' }), 2)],
  ),
  stalePostsAfterAPause: stale({ pausedAt: '2026-11-15T00:00:00.000Z' }),
  stalePostsAfterTheEnd: stale({ endDate: '2026-11-15T00:00:00.000Z' }),
  stalePostsPastTheCount: stale({ maxOccurrences: 2 }),
  stalePostsTheOtherDeviceAccountedFor: stale({
    occurrenceCount: 2,
    lastRunDate: '2026-11-01T00:00:00.000Z',
  }),
  staleCorrectedPostIsKept: scenario(
    current(ranTo('2026-11', 2), post('2026-11', { amount: 123 })),
    baseOf(agreed(r())),
    [put(r({ pausedAt: '2026-10-15T00:00:00.000Z' }), 2)],
  ),
  unsentMaturityOfADeletedDeposit: scenario(
    current(
      a1,
      fd({ archivedAt: DAY }, { maturedAt: DAY }),
      maturity('interest'),
      maturity('payout'),
    ),
    baseOf(agreed(a1), agreed(fd())),
    [del(fd(), 2)],
  ),
  unsentFundingOfADeletedGoal: scenario(
    current(post('2026-11'), funding('2026-11'), ['goals', goal]),
    baseOf(agreed(['goals', goal])),
    [del(['goals', goal], 2)],
  ),
  deletedGoalUsedByHandKeepsItsFunding: scenario(
    current(
      post('2026-11'),
      funding('2026-11'),
      ['goalContributions', contribution('by-hand')],
      ['goals', goal],
    ),
    baseOf(agreed(['goals', goal])),
    [del(['goals', goal], 2)],
  ),
  unsentSnapshotsSinceAPulledRow: scenario(
    current(
      a1,
      snapshotOf('2026-08', '2026-08-31T00:00:00.000Z'),
      snapshotOf('2026-10', '2026-10-31T00:00:00.000Z'),
    ),
    baseOf(agreed(a1)),
    [put(t(), 2)],
  ),
  snapshotsOfAJoiningDeviceAreKept: scenario(
    current(snapshotOf('2026-10', '2026-10-31T00:00:00.000Z')),
    {},
    [put(t(), 2)],
  ),
  // Places
  pulledPlacesGoWithTheRows: scenario(current(), {}, [
    put(['categories', { ...category('b'), pos: 0 }], 1),
    put(['categories', { ...category('a'), pos: 1 }], 2),
  ]),
  // 4.3
  differentFieldsBothKept: scenario(current(t({ note: 'mine' })), baseOf(agreed(t())), [
    put(t({ merchant: 'Shop' }), 2),
  ]),
  sameFieldPulledWins: scenario(current(t({ note: 'mine' })), baseOf(agreed(t())), [
    put(t({ note: 'theirs' }), 2),
  ]),
  moneyGroupMovesTogether: scenario(current(t({ amount: 250 })), baseOf(agreed(t())), [
    put(t({ categoryId: 'cat-2' }), 2),
  ]),
  ruleProgressTakesTheFurther: scenario(
    current(r({ occurrenceCount: 3, lastRunDate: '2026-12-01T00:00:00.000Z' })),
    baseOf(agreed(r())),
    [put(r({ occurrenceCount: 2, lastRunDate: '2026-11-01T00:00:00.000Z' }), 2)],
  ),
  // A date without a time is midnight UTC, as `Date.parse` reads it, whatever the device's zone.
  ruleProgressComparesInstants: scenario(
    current(r({ occurrenceCount: 2, lastRunDate: '2026-11-01' })),
    baseOf(agreed(r())),
    [put(r({ occurrenceCount: 2, lastRunDate: '2026-10-31T20:00:00.000Z' }), 2)],
  ),
  loanTermsMoveTogether: scenario(
    current(['loans', { ...loan, principal: 90000 }], a1),
    baseOf(agreed(['loans', loan]), agreed(a1)),
    [put(['loans', { ...loan, interestRate: 10, name: 'Bike' }], 2)],
  ),
  labelAndTickSets: scenario(
    current(t({ labels: ['lbl-1', 'lbl-3'], clearedFor: ['a1'] })),
    baseOf(agreed(t({ labels: ['lbl-1', 'lbl-2'] }))),
    [put(t({ labels: ['lbl-1', 'lbl-2', 'lbl-4'] }), 2)],
  ),
  staleTickDropped: scenario(current(t({ clearedFor: ['a1'] })), baseOf(agreed(t())), [
    put(t({ amount: 300 }), 2),
  ]),
  valuationsByDate: scenario(
    current([
      'accounts',
      account('i1', {
        type: 'investment',
        investment: {
          kind: 'gold',
          valuations: [
            { date: '2026-01-01T00:00:00.000Z', value: 11 },
            { date: '2026-03-01T00:00:00.000Z', value: 30 },
          ],
        },
      }),
    ]),
    baseOf(
      agreed([
        'accounts',
        account('i1', {
          type: 'investment',
          investment: {
            kind: 'other',
            valuations: [
              { date: '2026-01-01T00:00:00.000Z', value: 10 },
              { date: '2026-02-01T00:00:00.000Z', value: 20 },
            ],
          },
        }),
      ]),
    ),
    [
      put(
        [
          'accounts',
          account('i1', {
            type: 'investment',
            investment: {
              kind: 'other',
              valuations: [
                { date: '2026-01-01T00:00:00.000Z', value: 12 },
                { date: '2026-02-01T00:00:00.000Z', value: 20 },
                { date: '2026-04-01T00:00:00.000Z', value: 40 },
              ],
            },
          }),
        ],
        2,
      ),
    ],
  ),
  // 4.4
  linkedPairKeptFromPulledEdit: scenario(
    current(['people', person]),
    baseOf(
      agreed(a1),
      agreed(t()),
      agreed(['people', person]),
      agreed(['debtEntries', debt('d1', { settledTransactionId: 't1' })]),
    ),
    [put(t({ note: 'edited' }), 2)],
  ),
  // The entry was deleted here while its transaction was gone; the transaction is back.
  linkedEntryReturnsWithItsMoney: scenario(
    current(a1, ['people', person]),
    baseOf(
      agreed(a1),
      tombstoned(t(), 2),
      agreed(['people', person]),
      agreed(['debtEntries', debt('d1', { settledTransactionId: 't1' })], 3),
    ),
    [put(t(), 4)],
  ),
  linkedPairKeptFromLocalEdit: scenario(
    current(
      t({ note: 'edited' }),
      ['people', person],
      ['debtEntries', debt('d1', { settledTransactionId: 't1' })],
    ),
    baseOf(
      agreed(t()),
      agreed(['people', person]),
      agreed(['debtEntries', debt('d1', { settledTransactionId: 't1' })]),
    ),
    [del(t(), 2), del(['debtEntries', debt('d1')], 3)],
  ),
  accountRevivedWithItsRows: scenario(
    current(),
    baseOf(
      tombstoned(a1, 2),
      tombstoned(t(), 3, 'a1'),
      tombstoned(r(), 4, 'a1'),
      tombstoned(['loans', loan], 5, 'a1'),
      tombstoned(['loanPrepayments', prepayment], 6, 'l1'),
    ),
    [put(t({}, 't2'), 7)],
  ),
  pendingAccountDeletionRevived: scenario(current(), baseOf(agreed(a1), agreed(t()), agreed(r())), [
    put(t({}, 't2'), 7),
  ]),
  absentParentIsNotRevived: scenario(current(), {}, [put(t(), 1)]),
  maturedDepositDoesNotRevive: scenario(
    current([
      'accounts',
      account('f1', {
        type: 'fd',
        archivedAt: DAY,
        deposit: {
          amount: 1,
          interestRate: 1,
          startDate: DAY,
          maturityDate: DAY,
          linkedAccountId: 'a1',
          maturedAt: DAY,
        },
      }),
    ]),
    baseOf(tombstoned(a1, 2)),
    [],
  ),
  personAndGoalRevived: scenario(
    current(),
    baseOf(tombstoned(['people', person]), tombstoned(['goals', goal])),
    [put(['debtEntries', debt('d2')], 3), put(['goalContributions', contribution('gc2')], 4)],
  ),
  deletedCategoryLeavesOtherSplitsAlone: scenario(
    current(
      t({
        categoryId: '',
        splits: [
          { categoryId: 'cat-1', amount: 40 },
          { categoryId: 'cat-1', amount: 60 },
        ],
      }),
      ['categories', category('mine')],
    ),
    baseOf(agreed(['categories', category('mine')])),
    [del(['categories', category('mine')], 2)],
  ),
  deletedCategoryMovesToMisc: scenario(
    current(
      t({ categoryId: 'mine' }),
      t(
        {
          categoryId: '',
          splits: [
            { categoryId: 'mine', amount: 40 },
            { categoryId: 'cat-24', amount: 60 },
          ],
        },
        't2',
      ),
      r({ categoryId: 'mine' }),
      ['loans', { ...loan, categoryId: 'mine' }],
      ['templates', { ...txn('tp1', { categoryId: 'mine' }), name: 'Usual' }],
      a1,
    ),
    baseOf(agreed(['categories', category('mine')])),
    [del(['categories', category('mine')], 2)],
  ),
  // Held
  newerSchemaHeld: scenario(current(t()), baseOf(agreed(t())), [{ ...put(t(), 2), s: 2 }]),
  invalidRowHeld: scenario(current(), {}, [put(t({ date: 'never' }), 1)]),
  unknownCollectionHeld: scenario(current(), {}, [
    { s: 1, c: 'receipts', id: 'x', seq: 1, deleted: false, data: { id: 'x' } },
  ]),
  heldAppliedAfterUpgrade: scenario(current(t()), baseOf({ ...agreed(t()), seq: 2, held: true }), [
    put(t({ note: 'new' }), 2),
  ]),
};

export default function cases(): GoldenCase[] {
  const out: GoldenCase[] = [];

  for (const name of [
    '',
    'rule:r1:2026-10-01',
    'rule-contribution:r1:2026-10-01',
    'maturity:a1:interest',
    'maturity:a1:payout',
    'snapshot:2026-09',
    'ünïcode 🎉 and a name long enough to need a second SHA-1 block: 0123456789012345678901234567',
  ]) {
    out.push(gc('sharedId', [name], sharedId(name)));
  }
  for (const id of [SHARED, 'f5000000-0000-4000-8000-000000000001', 'cat-1', '']) {
    out.push(gc('isSharedId', [id], isSharedId(id)));
  }
  for (const iso of [
    '2026-10-01T18:29:59.999Z',
    '2026-10-01T18:30:00.000Z',
    '2026-12-31T20:00:00.000Z',
  ]) {
    out.push(gc('indiaDate', [iso], indiaDate(new Date(iso))));
  }

  for (const value of [
    { b: 1, a: [], c: null, d: { z: [null], y: {} }, e: '', f: false, g: 0 },
    { '10': 1, '9': 2, a: 1.5, A: -0, big: 1e21, small: 1.5e-7 },
    ['x', { b: 'quote " \\ \n', a: 'ñ' }],
    null,
  ]) {
    out.push(gc('canonical', [value], canonical(value)));
  }

  const identities: [SyncCollection, SyncRow][] = [
    ['transactions', txn('t1')],
    ['budgets', { id: 'b1', categoryId: 'cat-1' }],
    ['budgets', { id: 'b2', categoryId: '', labelId: 'lbl-1' }],
    ['netWorthSnapshots', { id: 'n1', periodKey: '2026-09' }],
    ['settings', {}],
  ];
  for (const [c, row] of identities) {
    out.push(gc('recordIdentity', [c, row], recordIdentity(c, row)));
  }

  const ledger = {
    accounts: [{ ...account('a1'), balance: 900, currency: 'INR' }],
    transactions: [txn('t1', { note: 'first' }), txn('t1', { note: 'last wins' })],
    categories: [category('cat-1')],
    labels: [],
    budgets: [],
    recurring: [rule('r1')],
    templates: [],
    goals: [],
    goalContributions: [],
    people: [],
    debtEntries: [],
    netWorthSnapshots: [],
    loans: [],
    loanPrepayments: [],
    settings: defaultSettings,
  } as unknown as LedgerData;
  out.push(gc('ledgerToRecords', [ledger], ledgerToRecords(ledger)));

  const upserts = [
    { c: 'accounts' as const, id: 'a1', data: account('a1', { name: 'Renamed' }) },
    { c: 'accounts' as const, id: 'a2', data: account('a2') },
    { c: 'transactions' as const, id: 't2', data: txn('t2') },
    {
      c: 'settings' as const,
      id: 'shared',
      data: { monthStartDay: 25, weekStartsOn: 0, trackingMode: 'full' },
    },
  ];
  const removals = [{ c: 'recurring' as const, id: 'r1' }];
  out.push(
    gc('applyToLedger', [ledger, upserts, removals], applyToLedger(ledger, upserts, removals)),
  );

  // New rows go in by `createdAt`, then by the place they were pushed with.
  const added = [
    { c: 'accounts' as const, id: 'a2', data: account('a2'), pos: 2 },
    { c: 'accounts' as const, id: 'a3', data: account('a3'), pos: 1 },
    { c: 'accounts' as const, id: 'a4', data: account('a4', { createdAt: '2026-01-01' }) },
    { c: 'categories' as const, id: 'a', data: category('a') },
    { c: 'categories' as const, id: 'b', data: category('b'), pos: 3 },
    { c: 'transactions' as const, id: 't2', data: txn('t2') },
    {
      c: 'transactions' as const,
      id: 't3',
      data: txn('t3', { createdAt: '2026-11-01T00:00:00.000Z' }),
    },
  ];
  out.push(
    gc('applyToLedger', [ledger, added, []], applyToLedger(ledger, added, []), 'ordersNewRows'),
  );
  const rows = [{ id: 'own' }, { id: 'z' }, { id: 'y' }];
  const places = { 'categories:y': 0, 'categories:z': 1 } as Record<string, number>;
  out.push(
    gc(
      'arrangeByPosition',
      ['categories', rows, places],
      arrangeByPosition('categories', rows, (key) => places[key]),
    ),
  );

  for (const [c, id, data] of [
    ['accounts', 'a1', account('a1', { future: 1 })],
    ['accounts', 'a1', { ...account('a1'), openingBalance: undefined }],
    ['transactions', 'other', txn('t1')],
    ['transactions', 't1', txn('t1', { merchant: '  Shop  ', clearedFor: ['zz'] })],
    ['settings', 'shared', { monthStartDay: 99 }],
    ['receipts', 'x', { id: 'x' }],
    // JS `trim` takes a byte order mark and leaves a file separator.
    ['transactions', 't1', txn('t1', { merchant: '\uFEFFShop\u001C' })],
    // `Date.parse` takes a day the month does not have.
    [
      'loans',
      'l1',
      {
        ...loan,
        rateChanges: [
          { date: '2026-04-01T00:00:00.000Z', interestRate: 11 },
          { date: '2026-02-30T00:00:00.000Z', interestRate: 10 },
        ],
      },
    ],
  ] as [string, string, unknown][]) {
    out.push(gc('validateRecord', [c, id, data], validateRecord(c, id, data)));
  }
  out.push(
    gc('extraKeys', ['accounts', account('a1', { future: 1 })], extraKeys('accounts', { x: 1 })),
  );

  for (const [name, s] of Object.entries(mergeScenarios)) {
    const merged = mergeSync(s.current, s.base, s.pulled);
    out.push(gc('mergeSync', [s.current, s.base, s.pulled], merged, name));
    // What this device would push afterwards.
    const after: SyncRecords = { ...s.current };
    for (const { c, id } of merged.removals) delete after[recordKey(c, id)];
    for (const u of merged.upserts) after[recordKey(u.c, u.id)] = u;
    out.push(gc('pendingChanges', [after, merged.base], pendingChanges(after, merged.base), name));
  }

  // A settlement deleted together with its account: the entry goes `with` the account too.
  const pair = baseOf(
    agreed(a1),
    agreed(t()),
    agreed(['debtEntries', debt('d1', { settledTransactionId: 't1' })]),
  );
  out.push(
    gc(
      'pendingChanges',
      [current(['people', person]), pair],
      pendingChanges(current(['people', person]), pair),
      'linkedPairWithItsAccount',
    ),
  );

  // Push order, deletion data and `with`, extras, revival.
  const everything: Item[] = [
    a1,
    t(),
    r(),
    ['loans', loan],
    ['loanPrepayments', prepayment],
    ['categories', category('mine')],
    ['labels', { id: 'own', name: 'Own', color: '#000' }],
    ['people', person],
    ['debtEntries', debt('d1')],
  ];
  const all = baseOf(...everything.map((item) => agreed(item)));
  out.push(gc('pendingChanges', [{}, all], pendingChanges({}, all), 'deleteEverything'));
  out.push(
    gc(
      'pendingChanges',
      [current(...everything), {}],
      pendingChanges(current(...everything), {}),
      'pushEverything',
    ),
  );
  const withExtras = baseOf(
    { ...agreed(t()), data: { ...txn('t1'), future: 'kept', note: 'old' } },
    tombstoned(a1, 3),
  );
  const edited = current(t({ note: 'mine' }), a1);
  out.push(
    gc(
      'pendingChanges',
      [edited, withExtras],
      pendingChanges(edited, withExtras),
      'extraAndRevived',
    ),
  );

  // A deleted rule's tombstone is moved on to its latest posting on record, in the ledger or the
  // base. A row whose date was edited, and another rule's, do not count.
  const postedSince = baseOf(agreed(ranTo('2026-09', 1)), {
    ...agreed(post('2026-10'), 2),
    deleted: true,
  });
  const stillHere = current(
    post('2026-11'),
    t({ recurringId: 'r1', date: '2027-03-01T00:00:00.000Z' }, sharedId('rule:r1:2026-12-01')),
    t({ recurringId: 'r2', date: '2027-01-01T00:00:00.000Z' }, sharedId('rule:r2:2027-01-01')),
  );
  out.push(
    gc(
      'pendingChanges',
      [stillHere, postedSince],
      pendingChanges(stillHere, postedSince),
      'deletedRuleCarriesItsLatestPosting',
    ),
  );

  // A live entry at `seq` 0 is not on the server, so its row is pushed although it has not changed.
  const unsent = baseOf(agreed(t(), 0));
  out.push(
    gc(
      'pendingChanges',
      [current(t()), unsent],
      pendingChanges(current(t()), unsent),
      'liveAtSeqZero',
    ),
  );

  for (const [total, deleted] of [
    [100, 26],
    [100, 25],
    [30, 20],
    [30, 21],
    [200, 21],
  ]) {
    const items = Array.from({ length: total }, (_, i) => t({}, `t${String(i).padStart(3, '0')}`));
    const base = baseOf(...items.map((item) => agreed(item)));
    const changes = pendingChanges(current(...items.slice(deleted)), base);
    out.push(
      gc('deletionGuard', [changes, base], deletionGuard(changes, base), `${deleted}of${total}`),
    );
  }

  const base = baseOf(agreed(t()), agreed(a1, 0), tombstoned(r(), 4));
  const outbox: Outbox = {
    'transactions:t1': { deleted: false, data: txn('t1', { note: 'sent' }), local: 'L' },
    'recurring:r1': { deleted: false, data: rule('r1'), local: 'R' },
  };
  const echo = [put(t({ note: 'sent' }), 8), put(r({ note: 'other' }), 9)];
  out.push(gc('foldOutbox', [base, outbox, echo], foldOutbox(base, outbox, echo)));
  // A tombstone for a row we sent as new: the reply was lost and someone who got it deleted it.
  // Not for a shared id, and not for a budget's scope, which others can have made themselves.
  const lost: Outbox = {
    'transactions:t9': { deleted: false, data: txn('t9'), local: 'L' },
    'budgets:cat-1': { deleted: false, data: { id: 'b1' }, local: 'B' },
    'recurring:r1': { deleted: false, data: rule('r1'), local: 'R' },
  };
  const since = [
    { s: 1, c: 'transactions', id: 't9', seq: 10, deleted: true, data: null },
    { s: 1, c: 'budgets', id: 'cat-1', seq: 11, deleted: true, data: null },
    { s: 1, c: 'recurring', id: 'r1', seq: 12, deleted: true, data: null },
  ];
  out.push(
    gc('foldOutbox', [base, lost, since], foldOutbox(base, lost, since), 'deletedAfterALostReply'),
  );
  out.push(gc('foldPulled', [base, echo], foldPulled(base, echo)));
  out.push(gc('missingAsTombstones', [base, []], missingAsTombstones(base, [])));
  const change = { c: 'transactions', id: 't1', deleted: true, data: null, local: 'L', with: 'a1' };
  out.push(
    gc(
      'acceptedEntry',
      [base['transactions:t1'], change, 12],
      acceptedEntry(base['transactions:t1'], change, 12),
    ),
  );

  const stored = { userId: 7, linkId: 'L', gen: 3 };
  for (const [user, link] of [
    [7, { linkId: 'L', gen: 3 }],
    [7, { linkId: 'L', gen: 4 }],
    [7, { linkId: 'L', gen: 2 }],
    [7, { linkId: 'M', gen: 3 }],
    [8, { linkId: 'L', gen: 3 }],
    [7, null],
  ] as const) {
    out.push(gc('isBaseTrusted', [stored, user, link], isBaseTrusted(stored, user, link)));
  }

  // The same purchase entered on two devices: accounts match by name, a day is the day in India.
  const mine = current(
    ['accounts', account('mine', { name: ' Bank ' })],
    t({ accountId: 'mine', date: '2026-10-01' }, 'm1'),
    t({ accountId: 'mine', date: '2026-02-30T00:00:00.000Z' }, 'm2'),
  );
  const theirs = [
    put(['accounts', account('theirs', { name: 'bank' })], 1),
    put(t({ accountId: 'theirs', date: '2026-09-30T19:00:00.000Z' }, 's1'), 2),
    put(t({ accountId: 'theirs', date: '2026-02-30T00:00:00.000Z' }, 's2'), 3),
  ];
  out.push(gc('joinPreview', [mine, theirs], joinPreview(mine, theirs)));

  const seen = Array.from({ length: 50 }, (_, i) => ({
    c: 'transactions' as const,
    id: `t${i}`,
    at: DAY,
  }));
  const found = [
    { c: 'transactions' as const, id: 't3' },
    { c: 'accounts' as const, id: 'a1' },
  ];
  out.push(gc('addConflicts', [seen, found, 'now'], addConflicts(seen, found, 'now')));
  return out;
}

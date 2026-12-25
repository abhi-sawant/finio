/**
 * Three devices, random work on the real store, random trouble, many seeds. After everyone has
 * synced until quiet the devices must agree and no money may be lost, doubled or half there.
 * `SYNC_SEEDS=2000 SYNC_FIRST_SEED=1 npx vitest run src/sync/engine.property` runs more.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { useFinanceStore } from '@/store/useFinanceStore';
import { recomputeAccountBalances } from '@/store/balance';
import { FakeServer } from './fakeServer';
import { Crash, Device, Offline, fingerprint } from './testDevices';
import { canonical, type SyncRecords } from './records';
import { parentRefs } from './merge';
import { indiaDate, sharedId } from '@/utils/sharedId';
import type { SyncResult } from './engine';
import { TRANSFER_CATEGORY_ID } from '@/utils/calculations';

const SEEDS = Number(process.env.SYNC_SEEDS ?? 60);
const FIRST_SEED = Number(process.env.SYNC_FIRST_SEED ?? 1);
const STEPS = Number(process.env.SYNC_STEPS ?? 90);
const DAY = 86_400_000;
const START = Date.parse('2026-03-01T06:00:00.000Z');

const store = () => useFinanceStore.getState();

let random: () => number;
function seeded(seed: number) {
  let a = seed * 0x9e3779b1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const int = (n: number) => Math.floor(random() * n);
const chance = (p: number) => random() < p;
const pick = <T>(list: T[]): T | undefined => list[int(list.length)];
const money = () => (int(50_000) + 1) / 100;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

/** One random thing a user might do on the device whose ledger is in the store. */
const operations: [number, () => void][] = [
  [
    6,
    () =>
      store().addAccount({
        name: `acc${int(999)}`,
        type: chance(0.8) ? 'savings' : 'cash',
        color: '#000',
        icon: 'landmark',
        balance: money(),
      }),
  ],
  [30, () => addTransaction()],
  [
    12,
    () => {
      const tx = pick(store().transactions);
      if (!tx) return;
      const account = pick(store().accounts);
      const edits = [
        () => ({ note: `note ${int(99)}` }),
        () => (tx.splits ? { note: 'split' } : { amount: money() }),
        () => ({ date: daysAgo(int(40)) }),
        () =>
          account && tx.type !== 'transfer' && !tx.splits
            ? { accountId: account.id }
            : { note: '' },
        () => {
          // Too small to split in two: left alone.
          const parts = tx.type === 'expense' ? splits(tx.amount) : undefined;
          return parts ? { splits: parts, categoryId: '' } : {};
        },
        () => ({
          labels: [...tx.labels.filter(isMark), pick(store().labels)?.id].filter(
            Boolean,
          ) as string[],
        }),
      ];
      store().updateTransaction(tx.id, pick(edits)!());
    },
  ],
  [
    6,
    () => {
      // A label nothing else ever removes: it must outlive every merge.
      const tx = pick(store().transactions);
      if (tx) store().bulkAddLabel([tx.id], `mark-${int(1e9)}`);
    },
  ],
  [8, () => void store().deleteTransaction(pick(store().transactions)?.id ?? '')],
  [2, () => void store().bulkDeleteTransactions(some(store().transactions))],
  [1, () => void store().bulkDeleteTransactions(store().transactions.map((t) => t.id))],
  [2, () => Array.from({ length: 25 }, () => addTransaction())],
  [2, () => void store().bulkRecategorize(some(store().transactions), pickCategory())],
  [2, () => store().bulkAddLabel(some(store().transactions), pick(store().labels)?.id ?? 'x')],
  [
    2,
    () => {
      const tx = pick(store().transactions);
      if (tx) store().setCleared([tx.id], tx.accountId, chance(0.7));
    },
  ],
  [
    3,
    () => store().addCategory({ name: `c${int(99)}`, icon: 'x', color: '#000', type: 'expense' }),
  ],
  [2, () => store().updateCategory(pickCategory(), { name: `c${int(99)}` })],
  [3, () => store().deleteCategory(pickCategory())],
  [2, () => store().addLabel({ name: `l${int(99)}`, color: '#000' })],
  [1, () => store().deleteLabel(pick(store().labels)?.id ?? '')],
  [
    3,
    () =>
      store().addBudget({
        categoryId: chance(0.3) ? '' : pickCategory(),
        amount: money(),
        period: 'monthly',
        rollover: false,
      }),
  ],
  [1, () => store().deleteBudget(pick(store().budgets)?.id ?? '')],
  [
    2,
    () => {
      const account = pick(store().accounts);
      if (!account) return;
      store().addTemplate({
        name: `t${int(99)}`,
        type: 'expense',
        amount: money(),
        accountId: account.id,
        categoryId: pickCategory(),
        note: '',
        labels: [],
      });
    },
  ],
  [1, () => store().deleteTemplate(pick(store().templates)?.id ?? '')],
  [
    4,
    () => {
      const account = pick(store().accounts);
      const to = pick(store().accounts);
      if (!account) return;
      const transfer = to && to.id !== account.id && chance(0.3);
      store().addRecurring({
        type: transfer ? 'transfer' : 'expense',
        amount: money(),
        accountId: account.id,
        ...(transfer ? { toAccountId: to.id } : {}),
        categoryId: transfer ? TRANSFER_CATEGORY_ID : pickCategory(),
        note: `rule ${int(99)}`,
        labels: [],
        frequency: chance(0.5) ? 'weekly' : 'daily',
        interval: 3,
        startDate: daysAgo(int(12)),
        ...(!transfer && chance(0.4) ? { goalId: pick(store().goals)?.id } : {}),
      });
    },
  ],
  [2, () => store().updateRecurring(pick(store().recurring)?.id ?? '', { note: `n${int(99)}` })],
  [2, () => store().setRecurringPaused(pick(store().recurring)?.id ?? '', chance(0.6))],
  [2, () => store().deleteRecurring(pick(store().recurring)?.id ?? '')],
  [10, () => void store().processRecurring()],
  [
    2,
    () => {
      const linked = pick(store().accounts.filter((a) => a.type === 'savings'));
      if (!linked) return;
      const fd = chance(0.5);
      store().addDeposit({
        type: fd ? 'fd' : 'rd',
        name: `dep${int(99)}`,
        color: '#000',
        deductPast: chance(0.5),
        terms: {
          amount: money(),
          interestRate: 7,
          startDate: daysAgo(40 + int(40)),
          linkedAccountId: linked.id,
          ...(fd ? { maturityDate: daysAgo(int(30) - 15) } : { tenureMonths: 1 + int(3) }),
        },
      });
    },
  ],
  [4, () => void store().processMaturities()],
  [3, () => void store().captureNetWorthSnapshots()],
  [3, () => void store().addGoal({ name: 'g', icon: 'x', color: '#000', targetAmount: 10 })],
  [
    4,
    () => {
      const goal = pick(store().goals);
      if (goal) {
        store().addContribution({ goalId: goal.id, amount: money(), date: daysAgo(1), note: '' });
      }
    },
  ],
  [2, () => store().deleteGoal(pick(store().goals)?.id ?? '')],
  [3, () => void store().addPerson({ name: 'p', icon: 'x', color: '#000' })],
  [
    4,
    () => {
      const person = pick(store().people);
      if (person) {
        store().addDebtEntry({ personId: person.id, amount: money(), date: daysAgo(1), note: '' });
      }
    },
  ],
  [
    3,
    () => {
      // "Settle up": a real transaction and the entry that balances it.
      const person = pick(store().people);
      const account = pick(store().accounts);
      if (!person || !account) return;
      const amount = money();
      const transactionId = store().addTransaction({
        type: 'income',
        amount,
        accountId: account.id,
        categoryId: 'cat-36',
        date: daysAgo(1),
        note: '',
        labels: [],
      });
      store().addDebtEntry({
        personId: person.id,
        amount: -amount,
        date: daysAgo(1),
        note: '',
        settledTransactionId: transactionId,
      });
    },
  ],
  [2, () => void store().deleteDebtEntry(pick(store().debtEntries)?.id ?? '')],
  [
    4,
    () => {
      const tx = pick(store().debtEntries.filter((e) => e.settledTransactionId));
      if (tx) store().updateTransaction(tx.settledTransactionId!, { note: `s${int(99)}` });
    },
  ],
  [1, () => store().deletePerson(pick(store().people)?.id ?? '')],
  [
    2,
    () => {
      const account = pick(store().accounts);
      if (!account) return;
      store().addLoan({
        name: 'loan',
        principal: 1000 + int(9000),
        interestRate: 10,
        tenureMonths: 2 + int(8),
        startDate: daysAgo(int(70)),
        accountId: account.id,
        categoryId: pickCategory(),
      });
    },
  ],
  [
    3,
    () => {
      const loan = pick(store().loans);
      if (loan) {
        store().addLoanPrepayment({
          loanId: loan.id,
          amount: 100 + int(500),
          date: daysAgo(1),
          note: '',
        });
      }
    },
  ],
  [1, () => void store().deleteLoanPrepayment(pick(store().loanPrepayments)?.id ?? '')],
  [1, () => store().setLoanClosed(pick(store().loans)?.id ?? '', chance(0.6))],
  [1, () => store().updateLoan(pick(store().loans)?.id ?? '', { name: `loan ${int(99)}` })],
  [1, () => store().deleteLoan(pick(store().loans)?.id ?? '')],
  [3, () => void store().deleteAccount(pick(store().accounts)?.id ?? '')],
  [2, () => store().updateAccount(pick(store().accounts)?.id ?? '', { name: `a${int(99)}` })],
  [1, () => store().updateAccount(pick(store().accounts)?.id ?? '', { balance: money() })],
  [1, () => store().setAccountArchived(pick(store().accounts)?.id ?? '', chance(0.6))],
  [1, () => store().updateSettings({ monthStartDay: 1 + int(28) })],
];
const TOTAL_WEIGHT = operations.reduce((n, [w]) => n + w, 0);

const isMark = (label: string) => label.startsWith('mark-');
const some = <T extends { id: string }>(rows: T[]) =>
  rows.filter(() => chance(0.2)).map((r) => r.id);
const pickCategory = () => pick(store().categories.filter((c) => c.type !== 'both'))!.id;

function splits(total: number) {
  const paise = Math.round(total * 100);
  if (paise < 2) return undefined;
  const first = 1 + int(paise - 1);
  return [
    { categoryId: pickCategory(), amount: first / 100 },
    { categoryId: pickCategory(), amount: (paise - first) / 100 },
  ];
}

function addTransaction() {
  const account = pick(store().accounts);
  if (!account) return;
  const to = pick(store().accounts.filter((a) => a.id !== account.id));
  const type = to && chance(0.25) ? 'transfer' : chance(0.3) ? 'income' : 'expense';
  const amount = money();
  const split = type === 'expense' && chance(0.2) ? splits(amount) : undefined;
  store().addTransaction({
    type,
    amount,
    accountId: account.id,
    ...(type === 'transfer' ? { toAccountId: to!.id } : {}),
    categoryId: split ? '' : type === 'transfer' ? TRANSFER_CATEGORY_ID : pickCategory(),
    ...(split ? { splits: split } : {}),
    date: daysAgo(int(30)),
    note: '',
    labels: [],
  });
}

/** What happened, for judging the end state. */
interface History {
  /** Every transaction any device ever held. */
  seen: Map<string, { recurringId?: string }>;
  /** Record key to the devices whose user removed it. */
  deleted: Map<string, Set<number>>;
  /** Record key to the devices whose user created or changed it. */
  touched: Map<string, Set<number>>;
  /** Record key to the parents deleted in the same action as it. */
  wentWith: Map<string, string[]>;
  /** Parent key to the devices whose user wrote a row that refers to it. */
  referencedBy: Map<string, Set<number>>;
  /** Deletions a "Reset sync" may have forgotten. */
  forgiven: Set<string>;
  /** Transaction ids some device has agreed with the server on. */
  sent: Set<string>;
  /** Rules some device paused (closing a loan pauses its rule). */
  stopped: Set<string>;
  /** Accounts a user added, changed or removed a transaction on. */
  changedByHand: Set<string>;
  /** `transaction id|mark` for every mark a user added. */
  marks: Set<string>;
  /** Rule occurrence to the one id it may be posted under. */
  posts: Map<string, string>;
  /** Settlement transaction to its debt entry. */
  settled: Map<string, string>;
  /** Transactions deleted on a device that had not had them accepted by the server. */
  deletedUnsent: Set<string>;
  /** Transactions a rolled-back ledger may take with it. */
  rolledBack: Set<string>;
  /** Records some device listed under "Changed on both devices". */
  conflicted: Set<string>;
  /** What happened how often, to see that the run really exercised it. */
  stats: Record<string, number>;
}

const note = (map: Map<string, Set<number>>, key: string, device: number) =>
  (map.get(key) ?? map.set(key, new Set()).get(key)!).add(device);

const count = (history: History, what: string) =>
  (history.stats[what] = (history.stats[what] ?? 0) + 1);

function operate(devices: Device[], index: number, history: History) {
  const device = devices[index];
  const before = device.records();
  let roll = int(TOTAL_WEIGHT);
  operations.find(([w]) => (roll -= w) < 0)![1]();
  const after = device.records();
  for (const [key, r] of Object.entries(after)) {
    if (r.c === 'debtEntries' && r.data.settledTransactionId) {
      history.settled.set(r.data.settledTransactionId as string, r.id);
    }
    if (r.c !== 'transactions') continue;
    for (const label of (r.data.labels ?? []) as string[]) {
      if (isMark(label)) history.marks.add(`${r.id}|${label}`);
    }
    if (!before[key] && r.data.recurringId) {
      const when = `${r.data.recurringId}|${indiaDate(new Date(String(r.data.date)))}`;
      // Only a fresh posting has these; an Undo or a restore would bring the same id anyway.
      expect(history.posts.get(when) ?? r.id, `two ids for ${when}`).toBe(r.id);
      history.posts.set(when, r.id);
    }
  }
  const gone = Object.keys(before).filter((key) => !after[key]);
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const rows = [before[key], after[key]].filter((r) => r?.c === 'transactions');
    if (!rows.length || canonical(before[key]?.data) === canonical(after[key]?.data)) continue;
    for (const { id, data } of rows) {
      const on = [data.accountId, data.toAccountId].filter(Boolean) as string[];
      const own = on.some((a) =>
        [sharedId(`maturity:${a}:interest`), sharedId(`maturity:${a}:payout`)].includes(id),
      );
      if (!own) on.forEach((a) => history.changedByHand.add(a));
    }
  }
  const parentsGone = gone.filter((key) => /^(accounts|people|goals|loans):/.test(key));
  for (const key of gone) {
    if (key.startsWith('transactions:') && !device.file?.base[key]) history.deletedUnsent.add(key);
    note(history.deleted, key, index);
    for (const parent of parentsGone) {
      if (parent !== key) history.wentWith.set(key, [...(history.wentWith.get(key) ?? []), parent]);
    }
  }
  for (const r of Object.values(after)) {
    if (r.c === 'recurring' && r.data.pausedAt) history.stopped.add(r.id);
  }
  for (const [key, record] of Object.entries(after)) {
    if (!before[key] || canonical(before[key].data) !== canonical(record.data)) {
      note(history.touched, key, index);
      for (const p of parentRefs(record.c, record.data)) {
        note(history.referencedBy, `${p.c}:${p.id}`, index);
      }
    }
  }
  remember(after, history);
}

function remember(records: SyncRecords, history: History) {
  for (const r of Object.values(records)) {
    if (r.c === 'transactions') {
      history.seen.set(r.id, { recurringId: r.data.recurringId as string | undefined });
    }
  }
}

/** One sync the way the app would run it, answering whatever it asks. */
async function sync(device: Device, passphrase: string, history: History): Promise<SyncResult> {
  let result = await device.engine.sync();
  if (result.status === 'keyChanged' || result.status === 'locked') {
    count(history, 'unlock');
    result = await device.engine.unlock(passphrase);
  }
  if (result.status === 'off') result = await device.engine.unlock(passphrase);
  if (result.status === 'join') {
    count(history, 'join');
    const mode = chance(0.5) ? 'use' : 'combine';
    const before = device.records();
    device.kept = {};
    try {
      result = await device.engine.join(mode);
    } finally {
      if (mode === 'use') {
        // What only this device had is given up, by choice (also if it died right after). What
        // it had by then is in the safety copy.
        const after = device.records();
        for (const key of Object.keys({ ...before, ...device.kept })) {
          if (!after[key]) note(history.deleted, key, -1);
        }
      }
    }
  }
  if (result.status === 'confirmDeletions') {
    count(history, 'guard');
    result = await device.engine.confirmDeletions('delete', result.keys);
  }
  count(history, `sync:${result.status}`);
  noteSent(device, history);
  for (const x of device.file?.conflicts ?? []) history.conflicted.add(`${x.c}:${x.id}`);
  return result;
}

function noteSent(device: Device, history: History) {
  for (const e of Object.values(device.file?.base ?? {})) {
    if (e.c === 'transactions' && !e.deleted) history.sent.add(e.id);
  }
}

/** The app dies, or the network does: both are part of the test. Anything else is a failure. */
async function troubled(device: Device, history: History, work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    if (error instanceof Crash) count(history, 'crash');
    else if (error instanceof Offline) count(history, error.message);
    else if (!device.crashed) throw error;
  }
  if (device.crashed) device.restart();
}

function checkDevice(device: Device) {
  device.use();
  const { accounts, transactions } = store();
  const ids = new Set(accounts.map((a) => a.id));
  expect(recomputeAccountBalances(accounts, transactions)).toEqual(accounts);
  expect(new Set(transactions.map((t) => t.id)).size).toBe(transactions.length);
  for (const t of transactions) {
    expect(ids.has(t.accountId), `account of ${t.id}`).toBe(true);
    if (t.type === 'transfer') {
      expect(ids.has(t.toAccountId!), `other half of ${t.id}`).toBe(true);
    }
    if (t.splits) {
      const sum = t.splits.reduce((n, s) => n + Math.round(s.amount * 100), 0);
      expect(sum, `splits of ${t.id}`).toBe(Math.round(t.amount * 100));
    }
  }
}

function checkHistory(end: SyncRecords, history: History) {
  const onlyBy = (key: string) => {
    const deleters = history.deleted.get(key);
    // With two deleters, one may have changed it again in between: too unclear to judge.
    if (deleters?.size !== 1) return false;
    return [...(history.touched.get(key) ?? [])].every((d) => deleters.has(d));
  };
  const rows = Object.values(end);
  const referenced = new Set(
    rows.flatMap((r) => parentRefs(r.c, r.data).map((p) => `${p.c}:${p.id}`)),
  );
  const parents = ['accounts', 'people', 'goals', 'loans'];
  /** Records a live parent brought back with it, or a linked partner kept. */
  const broughtBack = (key: string) => {
    const { c, id, data } = end[key];
    // Repair 4.4.3 moved it off a deleted category, and that change beats the deletion (4.1).
    const splits = (data.splits ?? []) as { categoryId: string }[];
    const moved = [data, ...splits].some((row) => row.categoryId === 'cat-24');
    if (moved && ['transactions', 'recurring', 'templates', 'loans'].includes(c)) return true;
    if (parentRefs(c, data).some((p) => history.deleted.has(`${p.c}:${p.id}`))) return true;
    if (c === 'recurring') {
      const loan = rows.find((r) => r.c === 'loans' && r.data.recurringId === id);
      if (loan && history.deleted.has(`loans:${loan.id}`)) return true;
    }
    const link = (data.settledTransactionId ?? data.transactionId) as string | undefined;
    if (link && !onlyBy(`transactions:${link}`)) return true;
    // The other half of a pair whose transaction came back with its account.
    const money = link ? end[`transactions:${link}`] : undefined;
    if (
      money &&
      parentRefs(money.c, money.data).some((p) => history.deleted.has(`${p.c}:${p.id}`))
    ) {
      return true;
    }
    return rows.some(
      (r) =>
        c === 'transactions' &&
        (r.data.settledTransactionId ?? r.data.transactionId) === id &&
        !onlyBy(`${r.c}:${r.id}`),
    );
  };

  // A parent somebody else used comes back with everything that was deleted along with it.
  const revivable = (parent: string) => {
    const others = [...(history.referencedBy.get(parent) ?? [])];
    return (
      !!end[parent] || !onlyBy(parent) || others.some((d) => !history.deleted.get(parent)!.has(d))
    );
  };

  const returned = Object.keys(end).filter((key) => {
    const { c } = end[key];
    if (!onlyBy(key) || history.forgiven.has(key)) return false;
    // Budgets and snapshots are named by what they are about, so they are made again.
    if (c === 'budgets' || c === 'netWorthSnapshots') return false;
    // Revived by a row that still refers to it, or once did before that row was deleted too.
    const others = [...(history.referencedBy.get(key) ?? [])];
    const usedByOther = others.some((d) => !history.deleted.get(key)!.has(d));
    if (parents.includes(c) && (referenced.has(key) || usedByOther)) return false;
    if (history.wentWith.get(key)?.some(revivable)) return false;
    // A rule deleted here and changed elsewhere comes back as the server last had it, and posts
    // again. Nobody else can know that this device had posted and deleted the row (spec section 9).
    const rule = `recurring:${end[key].data.recurringId}`;
    if (history.deletedUnsent.has(key) && history.deleted.has(rule) && end[rule]) return false;
    return !broughtBack(key);
  });
  expect(returned, 'deleted by one, untouched by others, yet back').toEqual([]);

  // What a generator posted for something another device had since stopped or deleted, and that
  // was never sent.
  const maturity = new Set(
    [...history.deleted.keys()]
      .filter((key) => key.startsWith('accounts:'))
      .flatMap((key) => {
        const id = key.slice('accounts:'.length);
        return [sharedId(`maturity:${id}:interest`), sharedId(`maturity:${id}:payout`)];
      }),
  );
  // So does one a user took money from or added it to: a device that had not heard takes its maturity
  // back, and what is decided again may pay nothing out.
  for (const id of history.changedByHand) {
    maturity.add(sharedId(`maturity:${id}:interest`)).add(sharedId(`maturity:${id}:payout`));
  }
  const stale = (id: string, rule?: string) =>
    !history.sent.has(id) && (maturity.has(id) || (!!rule && history.stopped.has(rule)));
  const lost = [...history.seen].filter(
    ([id, row]) =>
      !end[`transactions:${id}`] &&
      !stale(id, row.recurringId) &&
      !history.deleted.has(`transactions:${id}`) &&
      // A deleted rule takes what it had posted and nobody else had seen.
      !(row.recurringId && history.deleted.has(`recurring:${row.recurringId}`)),
  );
  expect(
    lost.filter(([id]) => !history.rolledBack.has(id)),
    'money rows nobody deleted are gone',
  ).toEqual([]);

  const unmarked = [...history.marks].filter((entry) => {
    const [id, mark] = entry.split('|');
    const row = end[`transactions:${id}`];
    if (!row || history.forgiven.has(`transactions:${id}`) || history.rolledBack.has(id)) {
      return false;
    }
    // Two devices posting one occurrence, or one brought back: the synced row wins whole (4.2).
    if (row.data.recurringId || history.deleted.has(`transactions:${id}`)) return false;
    // The user is told: e.g. a new row edited again after a lost reply, and elsewhere too (4.2).
    if (history.conflicted.has(`transactions:${id}`)) return false;
    return !((row.data.labels ?? []) as string[]).includes(mark);
  });
  expect(unmarked, 'an edit nobody undid is gone').toEqual([]);

  // Both halves of a settlement, unless the money went with its account or the person was deleted.
  const halved = [...history.settled].filter(([txId, entryId]) => {
    const tx = end[`transactions:${txId}`];
    if (!tx || end[`debtEntries:${entryId}`] || history.rolledBack.has(txId)) return false;
    return ![...history.deleted.keys()].some((key) => key.startsWith('people:'));
  });
  expect(halved, 'a settlement without its entry').toEqual([]);

  const categories = new Set(rows.filter((r) => r.c === 'categories').map((r) => r.id));
  const uncategorised = rows.filter((r) => {
    const filed = r.c === 'recurring' || r.c === 'loans';
    const expense = (r.c === 'transactions' || r.c === 'templates') && r.data.type === 'expense';
    if (!filed && !expense) return false;
    const splits = (r.data.splits ?? []) as { categoryId: string }[];
    const used = splits.length ? splits.map((x) => x.categoryId) : [r.data.categoryId as string];
    return used.some((id) => !categories.has(id));
  });
  expect(uncategorised, 'something filed under a deleted category').toEqual([]);
}

async function scenario(seed: number, stats: Record<string, number>) {
  random = seeded(seed);
  let uuid = 0;
  const hex = (n: number) => n.toString(16).padStart(12, '0');
  vi.spyOn(crypto, 'randomUUID').mockImplementation(
    () => `${hex(seed).slice(4)}-0000-4000-8000-${hex((uuid += 1))}`,
  );
  let clock = START;
  vi.setSystemTime(clock);
  const server = new FakeServer(() => clock, 3 + int(40));
  const { push, pull } = server.transport;
  server.transport.push = async (body) => {
    const purged = server.copy?.state.purgedSeq ?? 0;
    const answer = await push(body);
    // A device still on an older key cannot tell "purged" from "never uploaded to this copy", and
    // keeps what it has: nothing is lost, but such a deletion can be undone.
    if (server.copy!.state.purgedSeq > purged && devices.some(behind)) {
      history.deleted.forEach((_, key) => history.forgiven.add(key));
    }
    if (answer.conflicts.length) stats.conflicts = (stats.conflicts ?? 0) + 1;
    return answer;
  };
  server.transport.pull = (since, from, limit) =>
    pull(since, from, limit).catch((error) => {
      if (error.status === 410) stats.gone = (stats.gone ?? 0) + 1;
      throw error;
    });
  const history: History = {
    seen: new Map(),
    deleted: new Map(),
    touched: new Map(),
    forgiven: new Set(),
    referencedBy: new Map(),
    wentWith: new Map(),
    stats,
    conflicted: new Set(),
    sent: new Set(),
    stopped: new Set(),
    marks: new Set(),
    changedByHand: new Set(),
    posts: new Map(),
    settled: new Map(),
    deletedUnsent: new Set(),
    rolledBack: new Set(),
  };
  /** A ledger as it was some time ago, to bring back later. */
  const old = new Map<Device, ReturnType<Device['copyLedger']>>();
  let passphrase = 'first';
  const devices = [new Device(server), new Device(server), new Device(server)];
  const behind = (d: Device) =>
    !!d.file && (d.file.keyId !== server.copy?.state.keyId || !!d.file.rekeyed);
  for (let i = 0; i < 8; i += 1) operate(devices, 0, history);
  await devices[0].engine.setUp(passphrase);
  for (const d of devices.slice(1)) await d.engine.unlock(passphrase);

  for (let step = 0; step < STEPS; step += 1) {
    // Mostly hours; sometimes long enough for tombstones to be purged and a device to get a 410.
    clock += chance(0.01) ? 200 * DAY : int(DAY / 2);
    vi.setSystemTime(clock);
    const index = int(devices.length);
    const device = devices[index];
    const what = random();
    if (what < 0.55) operate(devices, index, history);
    else if (what < 0.6) {
      device.online = device.online ? chance(0.4) : true;
    } else if (what < 0.62) {
      // Reset sync, after which the deletions some device has not seen may be undone.
      const records = devices.map((d) => d.records());
      const forgotten = [...history.deleted.keys()].filter((key) => records.some((r) => r[key]));
      const next = `pass ${step}`;
      await troubled(device, history, async () => {
        if (!device.keys || !device.file) return;
        const result = await device.engine.resetSync(next);
        count(history, `reset:${result.status}`);
      });
      if (server.copy === null || server.copy.state.seq === 0) {
        // Died half-way: finish, as the user would.
        device.online = true;
        await device.engine.turnOff();
        server.copy = null;
        await device.engine.setUp(next);
      }
      // A reset that never got as far as deleting leaves the old passphrase.
      if (await unlocks(devices[index], next)) passphrase = next;
      forgotten.forEach((key) => history.forgiven.add(key));
    } else if (what < 0.63) {
      await troubled(device, history, async () => {
        if (!device.keys || !device.file) return;
        const next = `pass ${step}`;
        await device.engine.changePassphrase(passphrase, next);
        count(history, 'passphrase');
      });
      if (await unlocks(device, `pass ${step}`)) passphrase = `pass ${step}`;
    } else if (what < 0.645) {
      const saved = old.get(device);
      if (!saved) old.set(device, device.copyLedger());
      else if (device.file && device.file.gen > ((saved.syncLink as { gen: number })?.gen ?? 0)) {
        // An older copy of the ledger comes back: what it lacks is still on the server or gone,
        // and what was deleted since may return.
        const now = device.records();
        device.restoreLedger(saved);
        const then = device.records();
        for (const key of Object.keys(then)) history.forgiven.add(key);
        // Deletions it had not sent are forgotten with its base.
        history.deleted.forEach((by, key) => by.has(index) && history.forgiven.add(key));
        for (const [key, r] of Object.entries(now)) {
          if (r.c === 'transactions') history.rolledBack.add(r.id);
          if (!then[key]) history.forgiven.add(key);
        }
        old.delete(device);
        count(history, 'rollback');
      }
    } else {
      if (chance(0.12)) device.loseReply = true;
      if (chance(0.15)) device.crashIn = 1 + int(20);
      if (chance(0.25)) {
        // The user goes on working while requests are in the air.
        device.duringRequest = () => {
          if (chance(0.3)) operate(devices, index, history);
        };
      }
      const inner = server.transport.push;
      if (chance(0.3)) {
        const other = devices[(index + 1 + int(2)) % 3];
        server.transport.push = async (body) => {
          server.transport.push = inner;
          await troubled(other, history, () => sync(other, passphrase, history));
          device.use();
          return inner(body);
        };
      }
      await troubled(device, history, () => sync(device, passphrase, history));
      server.transport.push = inner;
      device.duringRequest = null;
      device.loseReply = false;
      device.crashIn = Infinity;
    }
  }

  for (const device of devices) {
    device.online = true;
    device.restart();
  }
  let quiet = false;
  for (let round = 0; round < 12 && !quiet; round += 1) {
    quiet = true;
    for (const device of devices) {
      const pushes = server.pushes.length;
      const before = fingerprint(device);
      const result = await sync(device, passphrase, history);
      expect(result.status).toBe('ok');
      if (server.pushes.length !== pushes || fingerprint(device) !== before) quiet = false;
      remember(device.records(), history);
    }
  }
  expect(quiet, 'still changing after 12 rounds').toBe(true);

  const [first, ...rest] = devices.map(fingerprint);
  for (const other of rest) expect(other).toBe(first);
  devices.forEach(checkDevice);
  checkHistory(devices[0].records(), history);
  history.stats.rows = (history.stats.rows ?? 0) + Object.keys(devices[0].records()).length;
}

/** Whether the server copy opens with this passphrase. */
async function unlocks(device: Device, passphrase: string) {
  try {
    await device.engine.changePassphrase(passphrase, passphrase);
    return true;
  } catch {
    return false;
  }
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it(`agrees and loses nothing over ${SEEDS} random histories`, { timeout: 1_800_000 }, async () => {
  const stats: Record<string, number> = {};
  for (let seed = FIRST_SEED; seed < FIRST_SEED + SEEDS; seed += 1) {
    try {
      await scenario(seed, stats);
    } catch (error) {
      throw new Error(`seed ${seed}: ${(error as Error).stack ?? error}`, { cause: error });
    }
  }
  if (process.env.SYNC_SEEDS) process.stdout.write(`${JSON.stringify(stats)}\n`);
});

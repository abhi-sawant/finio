import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useStorageStatus } from '@/store/financeStorage';
import type { Account } from '@/types';
import { retryDelay, WrongPassphraseError, type SyncResult } from './engine';
import { sealRow } from './crypto';
import { sharedId } from '@/utils/sharedId';
import { FakeServer } from './fakeServer';
import { Crash, Device, fingerprint } from './testDevices';

const PASS = 'correct horse';
const DAY = 86_400_000;
/** For the tests that loop: a busy machine takes them past the 5 s default. */
const SLOW = 60_000;
const store = () => useFinanceStore.getState();

let server: FakeServer;
let clock: number;
beforeEach(() => {
  clock = Date.now();
  server = new FakeServer(() => clock);
});

function addAccount(device: Device, name = 'Bank') {
  device.use();
  return store().addAccount({
    name,
    type: 'savings',
    color: '#000',
    icon: 'landmark',
    balance: 1000,
  });
}

function spend(device: Device, accountId: string, amount = 100, note = '') {
  device.use();
  return store().addTransaction({
    type: 'expense',
    amount,
    accountId,
    categoryId: 'cat-1',
    date: '2026-06-01T06:00:00.000Z',
    note,
    labels: [],
  });
}

const keysOf = (r: SyncResult) => (r.status === 'confirmDeletions' ? r.keys : []);

const records = (device: Device, c: 'accounts') => (device.use(), store()[c].map((row) => row.id));
/** The one row a rule has posted. */
const posted = (device: Device) => (
  device.use(),
  store().transactions.find((t) => t.recurringId)!.id
);

const ids = (device: Device) => (
  device.use(),
  store()
    .transactions.map((t) => t.id)
    .sort()
);

/** A device that set sync up with one account and one expense, and a second that joined it. */
async function pair() {
  const a = new Device(server);
  const accountId = addAccount(a);
  const txId = spend(a, accountId);
  expect((await a.engine.setUp(PASS)).status).toBe('ok');
  const b = new Device(server);
  expect((await b.engine.unlock(PASS)).status).toBe('ok');
  return { a, b, accountId, txId };
}

describe('set up and join', () => {
  it('uploads from one device and downloads on an empty one', async () => {
    const { a, b } = await pair();
    expect(fingerprint(b)).toBe(fingerprint(a));
    expect(store().accounts[0].balance).toBe(900);
    expect(b.file!.conflicts).toEqual([]);
    expect((await a.engine.setUp(PASS)).status).toBe('exists');
    expect((await b.engine.status()).pending).toBe(0);
  });

  it('does not bring back a built-in category deleted before sync was set up', async () => {
    const a = new Device(server);
    spend(a, addAccount(a));
    a.use();
    store().deleteCategory('cat-5');
    await a.engine.setUp(PASS);
    const b = new Device(server);
    await b.engine.unlock(PASS);
    await a.engine.sync();
    expect(fingerprint(b)).toBe(fingerprint(a));
    expect(store().categories.some((c) => c.id === 'cat-5')).toBe(false);
  });

  it('refuses a wrong passphrase and keeps nothing', async () => {
    await pair();
    const c = new Device(server);
    await expect(c.engine.unlock('nope')).rejects.toBeInstanceOf(WrongPassphraseError);
    expect(c.keys).toBeNull();
    expect((await c.engine.sync()).status).toBe('off');
  });

  it('asks a device with its own data, with counts and likely duplicates', async () => {
    const { a } = await pair();
    const c = new Device(server);
    const own = addAccount(c, ' bank ');
    spend(c, own, 100);
    spend(c, own, 55);
    const asked = await c.engine.unlock(PASS);
    expect(asked).toMatchObject({
      status: 'join',
      preview: { local: { transactions: 2 }, synced: { transactions: 1 }, duplicates: 1 },
    });
    // "Not now" changes nothing on either side.
    expect(c.file).toBeNull();
    expect((await c.engine.sync()).status).toBe('join');
    expect(ids(a)).toHaveLength(1);

    expect((await c.engine.join('combine')).status).toBe('ok');
    expect(ids(c)).toHaveLength(3);
    await a.engine.sync();
    expect(fingerprint(a)).toBe(fingerprint(c));
    expect(c.copies).toBe(0);
  });

  it('replaces the device with the synced data, keeping a copy', async () => {
    const { a } = await pair();
    const c = new Device(server);
    spend(c, addAccount(c, 'Mine'), 55);
    await c.engine.unlock(PASS);
    expect((await c.engine.join('use')).status).toBe('ok');
    expect(c.copies).toBe(1);
    expect(fingerprint(c)).toBe(fingerprint(a));
    expect(c.file!.conflicts).toEqual([]);
  });

  it(
    'joins again, never just combines, when it died before the synced data landed',
    async () => {
      for (let step = 1; step < 40; step += 1) {
        server = new FakeServer(() => clock);
        const { a } = await pair();
        const c = new Device(server);
        spend(c, addAccount(c, 'Mine'), 55);
        await c.engine.unlock(PASS);
        c.crashIn = step;
        const done = await c.engine.join('use').then(
          () => true,
          (error) => {
            if (!(error instanceof Crash) && !c.crashed) throw error;
            return false;
          },
        );
        c.restart();
        if ((await c.engine.sync()).status === 'join') await c.engine.join('use');
        await c.engine.sync();
        await a.engine.sync();
        expect(ids(a), `crash at step ${step}`).toHaveLength(1);
        expect(fingerprint(c), `crash at step ${step}`).toBe(fingerprint(a));
        if (done) break;
      }
    },
    SLOW,
  );

  it('keeps the old ledger on disk when the synced data cannot be saved over it', async () => {
    await pair();
    const c = new Device(server);
    spend(c, addAccount(c, 'Mine'), 55);
    await c.engine.unlock(PASS);
    const writes: string[] = [];
    const write = localStorage.setItem;
    // From the replacing on, the disk is full.
    c.duringCopy = () => {
      localStorage.setItem = (_, value) => {
        writes.push(JSON.stringify(JSON.parse(value).state.accounts.map((x: Account) => x.name)));
        throw new Error('quota');
      };
    };
    try {
      expect((await c.engine.join('use')).status).toBe('storage');
    } finally {
      localStorage.setItem = write;
      useStorageStatus.setState({ unsaved: false });
    }
    // One write replaced the ledger: there was never an emptied one to save.
    expect(writes).toEqual(['["Bank"]']);
    expect((await c.engine.status()).joining).toBe(true);
  });

  it('has a row added while joining in the safety copy', async () => {
    await pair();
    const c = new Device(server);
    const own = addAccount(c, 'Mine');
    await c.engine.unlock(PASS);
    let late = '';
    // Typed in while the copy is being written.
    c.duringCopy = () => (late ||= spend(c, own, 7));
    await c.engine.join('use');
    expect(Object.keys(c.kept)).toContain(`transactions:${late}`);
  });

  it('forgets everything when turned off or signed in as someone else', async () => {
    const { a, b } = await pair();
    await a.engine.turnOff();
    a.use();
    expect([a.file, a.keys, store().syncLink]).toEqual([null, null, null]);
    b.userId = 2;
    expect((await b.engine.sync()).status).toBe('off');
    expect(b.keys).toBeNull();
    b.userId = null;
    expect((await b.engine.sync()).status).toBe('signedOut');
  });

  it('stops a running sync when turned off', async () => {
    const { a, accountId } = await pair();
    spend(a, accountId);
    let off: Promise<void> | undefined;
    a.duringRequest = () => (off ??= a.engine.turnOff());
    expect((await a.engine.sync()).status).toBe('aborted');
    await off;
    expect(a.file).toBeNull();
    expect(server.pushes).toHaveLength(1);
  });
});

describe('one sync', () => {
  it(
    'pages the pull and batches the push, parents first and deletions last',
    async () => {
      server.pageRows = 40;
      const a = new Device(server);
      const accountId = addAccount(a);
      a.use();
      store().bulkAddTransactions(
        Array.from({ length: 1200 }, (_, i) => ({
          type: 'expense' as const,
          amount: 1,
          accountId,
          categoryId: 'cat-1',
          date: '2026-06-01T06:00:00.000Z',
          note: `n${i}`,
          labels: [],
        })),
      );
      await a.engine.setUp(PASS);
      expect(server.pushes.length).toBeGreaterThan(2);
      expect(server.pushes.every((p) => p.rows.length <= 500)).toBe(true);
      const b = new Device(server);
      await b.engine.unlock(PASS);
      expect(fingerprint(b)).toBe(fingerprint(a));
    },
    SLOW,
  );

  it('keeps what a lost reply had sent, without doubling it', async () => {
    const { a, b, accountId } = await pair();
    spend(a, accountId, 7);
    a.loseReply = true;
    await expect(a.engine.sync()).rejects.toThrow('reply lost');
    expect(Object.keys(a.file!.outbox)).toHaveLength(1);
    await a.engine.sync();
    await b.engine.sync();
    expect(a.file!.outbox).toEqual({});
    expect(a.file!.conflicts).toEqual([]);
    expect(ids(b)).toHaveLength(2);
  });

  it('does not bring back a row deleted elsewhere after a lost reply', async () => {
    const { a, b, accountId } = await pair();
    const id = spend(a, accountId, 7);
    a.loseReply = true;
    await expect(a.engine.sync()).rejects.toThrow('reply lost');
    await b.engine.sync();
    b.use();
    store().deleteTransaction(id);
    await b.engine.sync();
    await a.engine.sync();
    await b.engine.sync();
    expect(ids(a)).not.toContain(id);
    expect(ids(b)).not.toContain(id);
  });

  it('merges a conflict and pushes again', async () => {
    const { a, b, txId } = await pair();
    a.use();
    store().updateTransaction(txId, { note: 'from a' });
    b.use();
    store().updateTransaction(txId, { amount: 250 });
    // b pushes between a's pull and a's push.
    let armed = false;
    a.duringRequest = null;
    const push = server.transport.push;
    server.transport.push = async (body) => {
      if (!armed) {
        armed = true;
        await b.engine.sync();
        a.use();
      }
      return push(body);
    };
    expect((await a.engine.sync()).status).toBe('ok');
    await b.engine.sync();
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(store().transactions[0]).toMatchObject({ note: 'from a', amount: 250 });
  });

  it('keeps both halves of a settlement deleted elsewhere while a change was being pushed', async () => {
    const { a, b, accountId } = await pair();
    a.use();
    const personId = store().addPerson({ name: 'p', icon: 'x', color: '#000' });
    const tx = spend(a, accountId, 40);
    const entry = store().addDebtEntry({
      personId,
      amount: 40,
      date: '2026-06-01T06:00:00.000Z',
      note: '',
      settledTransactionId: tx,
    });
    await a.engine.sync();
    await b.engine.sync();
    b.use();
    store().updateTransaction(tx, { note: 'from b' });
    a.use();
    store().deleteDebtEntry(entry);
    const push = server.transport.push;
    server.transport.push = async (body) => {
      server.transport.push = push;
      await a.engine.sync();
      b.use();
      return push(body);
    };
    await b.engine.sync();
    await a.engine.sync();
    for (const device of [a, b]) {
      expect(ids(device)).toContain(tx);
      expect(store().debtEntries.map((e) => e.id)).toContain(entry);
    }
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it(
    'keeps a row deleted after it was applied and the app died, wherever it died',
    async () => {
      for (let step = 1; step < 20; step += 1) {
        server = new FakeServer(() => clock);
        const { a, b, accountId } = await pair();
        const id = spend(a, accountId, 7);
        await a.engine.sync();
        b.crashIn = step;
        const done = await b.engine.sync().then(
          () => true,
          (error) => {
            if (!(error instanceof Crash) && !b.crashed) throw error;
            return false;
          },
        );
        b.restart();
        // Only a row that reached the ledger can be deleted there.
        if (ids(b).includes(id)) {
          store().deleteTransaction(id);
          await b.engine.sync();
          await a.engine.sync();
          expect(ids(a), `crash at step ${step}`).not.toContain(id);
          expect(ids(b), `crash at step ${step}`).not.toContain(id);
        }
        if (done) break;
      }
    },
    SLOW,
  );

  it('does not read a short page as the whole copy', async () => {
    const { a, txId } = await pair();
    const pull = server.transport.pull;
    server.transport.pull = async (since, from, limit) => ({
      ...(await pull(since, from, limit)),
      rows: [],
      hasMore: true,
    });
    a.appVersion = '2';
    a.restart();
    expect((await a.engine.sync()).status).toBe('retry');
    expect(ids(a)).toContain(txId);
  });

  it('starts over after a 410, taking what is missing as deleted', async () => {
    const { a, b, accountId, txId } = await pair();
    b.use();
    store().deleteTransaction(txId);
    await b.engine.sync();
    clock += 200 * DAY;
    spend(b, accountId, 3);
    await b.engine.sync();
    expect(server.copy!.state.purgedSeq).toBeGreaterThan(a.file!.lastSeq);
    expect((await a.engine.sync()).status).toBe('ok');
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(ids(a)).not.toContain(txId);
  });

  it('combines again when the server went back in time, deleting nothing', async () => {
    const { a, b, accountId } = await pair();
    const dump = structuredClone(server.copy);
    const id = spend(a, accountId, 7);
    await a.engine.sync();
    await a.engine.sync();
    server.copy = dump;
    expect((await a.engine.sync()).status).toBe('ok');
    await b.engine.sync();
    expect(ids(b)).toContain(id);
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it('joins again when an older copy of the ledger came back', async () => {
    const { a, b, accountId } = await pair();
    a.use();
    const old = structuredClone(store().syncLink)!;
    const before = store().transactions;
    spend(b, accountId, 9);
    await b.engine.sync();
    await a.engine.sync();
    a.use();
    useFinanceStore.setState({ syncLink: old, transactions: before });
    expect((await a.engine.sync()).status).toBe('join');
    expect((await a.engine.join('combine')).status).toBe('ok');
    expect(ids(a)).toHaveLength(2);
  });

  it('asks before a push that would delete much, and obeys either answer', async () => {
    for (const answer of ['delete', 'restore'] as const) {
      server = new FakeServer(() => clock);
      const { a, b, accountId } = await pair();
      const many = Array.from({ length: 30 }, (_, i) => spend(a, accountId, i + 1));
      await a.engine.sync();
      a.use();
      store().bulkDeleteTransactions(many);
      const asked = await a.engine.sync();
      expect(asked).toMatchObject({
        status: 'confirmDeletions',
        collections: ['transactions'],
        count: 30,
      });
      await b.engine.sync();
      expect(ids(b)).toHaveLength(31);
      expect((await a.engine.confirmDeletions(answer, keysOf(asked))).status).toBe('ok');
      await b.engine.sync();
      expect(ids(a)).toHaveLength(answer === 'delete' ? 1 : 31);
      expect(fingerprint(a)).toBe(fingerprint(b));
    }
  });

  it('approves only the deletions it asked about', async () => {
    const { a, b, accountId } = await pair();
    const many = Array.from({ length: 100 }, (_, i) => spend(a, accountId, i + 1));
    await a.engine.sync();
    a.use();
    store().bulkDeleteTransactions(many.slice(0, 30));
    const asked = await a.engine.sync();
    a.use();
    store().bulkDeleteTransactions(many.slice(30, 90));
    await a.engine.sync();
    expect(await a.engine.confirmDeletions('delete', keysOf(asked))).toMatchObject({
      status: 'confirmDeletions',
      count: 60,
    });
    await b.engine.sync();
    expect(ids(b)).toHaveLength(101);
  });

  it('holds a record it cannot apply and reads it again after an update', async () => {
    const { a } = await pair();
    const row = await sealRow(
      a.keys!,
      1,
      { s: 2, c: 'transactions', id: 'new-kind', d: { id: 'new-kind' } },
      false,
    );
    await server.transport.push({
      keyId: a.keys!.keyId,
      schema: 1,
      rows: [{ ...row, baseSeq: 0 }],
    });
    expect((await a.engine.sync()).status).toBe('ok');
    expect(a.file!.base['transactions:new-kind'].held).toBe(true);
    const pushes = server.pushes.length;
    await a.engine.sync();
    expect(server.pushes).toHaveLength(pushes);

    a.appVersion = '1.1.0';
    a.restart();
    const seen: number[] = [];
    const pull = server.transport.pull;
    server.transport.pull = (since, from, limit) => (seen.push(since), pull(since, from, limit));
    await a.engine.sync();
    expect(seen[0]).toBe(0);
  });

  it('stops without touching anything for 426, a full disk or a removed copy', async () => {
    const { a, accountId } = await pair();
    spend(a, accountId);
    const before = fingerprint(a);
    server.copy!.state.minSchema = 2;
    expect((await a.engine.sync()).status).toBe('update');
    server.copy!.state.minSchema = 1;
    useStorageStatus.setState({ unsaved: true });
    expect((await a.engine.sync()).status).toBe('storage');
    useStorageStatus.setState({ unsaved: false });
    server.copy = null;
    expect((await a.engine.sync()).status).toBe('removed');
    expect(server.copy).toBeNull();
    expect(fingerprint(a)).toBe(before);
  });
});

describe('a settlement whose money comes back', () => {
  it('keeps the entry of a pair deleted after a lost reply, when the transaction was edited', async () => {
    const { a, b, accountId } = await pair();
    a.use();
    const personId = store().addPerson({ name: 'p', icon: 'x', color: '#000' });
    const tx = spend(a, accountId, 40);
    const entry = store().addDebtEntry({
      personId,
      amount: 40,
      date: '2026-06-01T06:00:00.000Z',
      note: '',
      settledTransactionId: tx,
    });
    a.loseReply = true;
    await expect(a.engine.sync()).rejects.toThrow();
    await b.engine.sync();
    b.use();
    store().updateTransaction(tx, { note: 'from b' });
    await b.engine.sync();
    a.use();
    store().deleteTransaction(tx);
    for (const device of [a, b]) await device.engine.sync();
    for (const device of [a, b]) {
      expect(ids(device)).toContain(tx);
      expect(store().debtEntries.map((e) => e.id)).toContain(entry);
    }
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it.each(['unsent', 'sent', 'sent blind'] as const)(
    'brings back the entry deleted while its transaction was gone (%s)',
    async (when) => {
      const { a, b, accountId } = await pair();
      a.use();
      const personId = store().addPerson({ name: 'p', icon: 'x', color: '#000' });
      const tx = spend(a, accountId, 40);
      const entry = store().addDebtEntry({
        personId,
        amount: 40,
        date: '2026-06-01T06:00:00.000Z',
        note: '',
        settledTransactionId: tx,
      });
      await a.engine.sync();
      await b.engine.sync();
      // B deletes the account, and later the entry left without its money.
      b.use();
      store().deleteAccount(accountId);
      await b.engine.sync();
      b.use();
      store().deleteDebtEntry(entry);
      if (when === 'sent') await b.engine.sync();
      // A, which has not heard, uses the account, so it comes back with its transactions.
      spend(a, accountId, 5);
      if (when === 'sent blind') {
        const push = server.transport.push;
        server.transport.push = async (body) => {
          server.transport.push = push;
          await a.engine.sync();
          b.use();
          return push(body);
        };
        await b.engine.sync();
      } else await a.engine.sync();
      for (const device of [b, a, b]) await device.engine.sync();
      for (const device of [a, b]) {
        expect(ids(device)).toContain(tx);
        expect(store().debtEntries.map((e) => e.id)).toContain(entry);
      }
      expect(fingerprint(a)).toBe(fingerprint(b));
    },
  );
});

describe('keys', () => {
  it('changes the passphrase without changing the key', async () => {
    const { a, b } = await pair();
    const keyId = a.keys!.keyId;
    await expect(a.engine.changePassphrase('nope', 'x')).rejects.toBeInstanceOf(
      WrongPassphraseError,
    );
    await a.engine.changePassphrase(PASS, 'new pass');
    expect(a.file!.keyVersion).toBe(2);
    expect((await b.engine.sync()).status).toBe('ok');
    expect(b.passphraseChanges).toBe(1);
    expect((await b.engine.unlock('new pass')).status).toBe('ok');
    expect(b.keys!.keyId).toBe(keyId);
  });

  it('resets sync; another device unlocks and loses nothing it had not sent', async () => {
    const { a, b, accountId } = await pair();
    // b sends a row that a never sees before it resets, and keeps another to itself.
    const sent = spend(b, accountId, 11);
    await b.engine.sync();
    const unsent = spend(b, accountId, 12);
    a.use();
    const pull = server.transport.pull;
    server.transport.pull = () => Promise.reject(new Error('no network'));
    const del = server.transport.deleteState;
    server.transport.deleteState = () => ((server.transport.pull = pull), del());
    expect((await a.engine.resetSync('second')).status).toBe('ok');

    expect((await b.engine.sync()).status).toBe('keyChanged');
    expect((await b.engine.unlock('second')).status).toBe('ok');
    await a.engine.sync();
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)).toEqual(expect.arrayContaining([sent, unsent]));
  });
});

describe('after another device reset sync', () => {
  it('deletes nothing when the new copy is still empty, however far it gets later', async () => {
    const { a, b, accountId } = await pair();
    const sent = spend(b, accountId, 11);
    await b.engine.sync();
    // a never sees that row, resets, and its upload does not get through.
    const { pull, push, deleteState } = server.transport;
    server.transport.pull = () => Promise.reject(new Error('no network'));
    server.transport.deleteState = () => ((server.transport.pull = pull), deleteState());
    server.transport.push = () => Promise.reject(new Error('no network'));
    await expect(a.engine.resetSync('second')).rejects.toThrow('no network');
    server.transport.push = push;
    await b.engine.unlock('second');
    // The new copy's numbers pass those of the old one before b looks again.
    for (let i = 0; i < 100; i += 1) spend(a, accountId, i + 1);
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    expect(ids(a)).toContain(sent);
    expect(ids(b)).toContain(sent);
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  it('does not delete a copy this app is too old to read', async () => {
    const { a } = await pair();
    server.copy!.state.minSchema = 2;
    expect((await a.engine.resetSync('second')).status).toBe('update');
    expect(server.copy!.state.minSchema).toBe(2);
  });

  it('keeps a deletion made here before unlocking, and will not reset the new copy', async () => {
    const { a, b, txId } = await pair();
    await a.engine.resetSync('second');
    const copy = server.copy!.state.keyId;
    expect((await b.engine.resetSync('third')).status).toBe('keyChanged');
    expect(server.copy!.state.keyId).toBe(copy);
    b.use();
    store().deleteTransaction(txId);
    await b.engine.unlock('second');
    await a.engine.sync();
    expect(ids(a)).toEqual([]);
    expect(ids(b)).toEqual([]);
  });

  it('still knows a row it had sent without an answer', async () => {
    const { a, b, accountId } = await pair();
    const id = spend(a, accountId, 7);
    a.loseReply = true;
    await expect(a.engine.sync()).rejects.toThrow('reply lost');
    await b.engine.sync();
    await b.engine.resetSync('second');
    a.use();
    store().deleteTransaction(id);
    await a.engine.unlock('second');
    await b.engine.sync();
    expect(ids(a)).not.toContain(id);
    expect(ids(b)).not.toContain(id);
  });
});

it('waits longer after each failure, and at least a minute after 429', () => {
  expect([1, 2, 3, 20].map((n) => retryDelay(n))).toEqual([5000, 10000, 20000, 300000]);
  expect(retryDelay(1, 429)).toBe(60000);
});

describe('a device that had not heard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T06:00:00.000Z'));
    clock = Date.now();
  });
  afterEach(() => vi.useRealTimers());

  const at = (iso: string) => vi.setSystemTime(new Date(iso));
  const balanceOf = (device: Device, id: string) => (
    device.use(),
    store().accounts.find((a) => a.id === id)!.balance
  );
  const dueWork = (device: Device) => {
    device.use();
    store().processRecurring();
    store().processMaturities();
    store().captureNetWorthSnapshots();
  };

  async function funded(build: (a: Device, bank: string) => void) {
    const a = new Device(server);
    const bank = addAccount(a);
    spend(a, bank, 0.5);
    a.use();
    build(a, bank);
    await a.engine.setUp(PASS);
    const b = new Device(server);
    await b.engine.unlock(PASS);
    return { a, b, bank };
  }

  const rent = (a: Device, bank: string, goalId?: string) => {
    a.use();
    return store().addRecurring({
      type: 'expense',
      amount: 100,
      accountId: bank,
      categoryId: 'cat-1',
      note: 'Rent',
      labels: [],
      frequency: 'monthly',
      startDate: '2026-02-01T06:00:00.000Z',
      ...(goalId ? { goalId } : {}),
    });
  };

  const settle = async (a: Device, b: Device) => {
    for (const device of [b, a, b, a]) expect((await device.engine.sync()).status).toBe('ok');
    expect(fingerprint(b)).toBe(fingerprint(a));
  };

  it('does not bring a deleted deposit back by maturing it', async () => {
    let fd = '';
    const { a, b, bank } = await funded((device, linkedAccountId) => {
      device.use();
      fd = store().addDeposit({
        type: 'fd',
        name: 'FD',
        color: '#000',
        deductPast: true,
        terms: {
          amount: 500,
          interestRate: 7,
          startDate: '2026-01-01T06:00:00.000Z',
          maturityDate: '2026-02-01T06:00:00.000Z',
          linkedAccountId,
        },
      });
    });
    a.use();
    expect(store().deleteAccount(fd)).toBe(true);
    await a.engine.sync();
    at('2026-03-05T06:00:00.000Z');
    dueWork(b);
    await settle(a, b);
    expect(records(a, 'accounts')).toEqual([bank]);
    expect(balanceOf(a, bank)).toBe(999.5);
  });

  /** A deposit on both devices that falls due on 1 February; `a` closes it in January. */
  async function closedByHand(type: 'fd' | 'rd', archive: boolean) {
    let id = '';
    const made = await funded((device, linkedAccountId) => {
      device.use();
      const terms = { interestRate: 7, startDate: '2026-01-01T06:00:00.000Z', linkedAccountId };
      id = store().addDeposit({
        type,
        name: 'Deposit',
        color: '#000',
        deductPast: true,
        terms:
          type === 'fd'
            ? { ...terms, amount: 500, maturityDate: '2026-02-01T06:00:00.000Z' }
            : { ...terms, amount: 500, tenureMonths: 1 },
      });
      if (type === 'rd') store().processRecurring();
    });
    const { a, b, bank } = made;
    at('2026-01-15T06:00:00.000Z');
    a.use();
    store().addTransaction({
      type: 'transfer',
      amount: 500,
      accountId: id,
      toAccountId: bank,
      categoryId: 'cat-22',
      date: '2026-01-15T06:00:00.000Z',
      note: 'Closed',
      labels: [],
    });
    if (archive) store().setAccountArchived(id, true);
    await a.engine.sync();
    at('2026-03-05T06:00:00.000Z');
    return { a, b, bank, id };
  }

  it.each(['fd', 'rd'] as const)('does not pay out a %s closed by hand again', async (type) => {
    const { a, b, bank, id } = await closedByHand(type, true);
    dueWork(b); // has not heard: matures it
    expect(balanceOf(b, bank)).toBeGreaterThan(1000);
    expect((await b.engine.sync()).status).toBe('ok');
    dueWork(b); // what a sync that brought something in runs
    await settle(a, b);
    dueWork(a);
    await settle(a, b);
    expect(balanceOf(a, bank)).toBe(999.5);
    expect(balanceOf(a, id)).toBe(0);
    expect(ids(a)).not.toContain(sharedId(`maturity:${id}:payout`));
    expect(ids(a)).not.toContain(sharedId(`maturity:${id}:interest`));
  });

  it('pays an RD once when a stale installment is taken back after the maturity', async () => {
    let id = '';
    let ruleId = '';
    const { a, b, bank } = await funded((device, linkedAccountId) => {
      device.use();
      id = store().addDeposit({
        type: 'rd',
        name: 'RD',
        color: '#000',
        deductPast: true,
        terms: {
          amount: 500,
          interestRate: 7,
          startDate: '2026-01-01T06:00:00.000Z',
          tenureMonths: 3,
          linkedAccountId,
        },
      });
      store().processRecurring();
      ruleId = store().recurring[0].id;
    });
    at('2026-01-15T06:00:00.000Z');
    a.use();
    store().setRecurringPaused(ruleId, true);
    await a.engine.sync();
    at('2026-05-15T06:00:00.000Z');
    dueWork(b); // has not heard of the pause: posts two installments and pays all three out
    expect((await b.engine.sync()).status).toBe('ok');
    dueWork(b);
    await settle(a, b);
    dueWork(a);
    await settle(a, b);
    b.use();
    const interest = store().transactions.find((t) => t.type === 'income')!.amount;
    for (const device of [a, b]) {
      expect(balanceOf(device, id)).toBe(0);
      expect(balanceOf(device, bank)).toBeCloseTo(999.5 + interest, 2);
    }
  });

  it('matures once when both devices get there on their own', async () => {
    let id = '';
    const { a, b, bank } = await funded((device, linkedAccountId) => {
      device.use();
      id = store().addDeposit({
        type: 'fd',
        name: 'FD',
        color: '#000',
        deductPast: true,
        terms: {
          amount: 500,
          interestRate: 7,
          startDate: '2026-01-01T06:00:00.000Z',
          maturityDate: '2026-02-01T06:00:00.000Z',
          linkedAccountId,
        },
      });
    });
    at('2026-03-05T06:00:00.000Z');
    dueWork(a);
    dueWork(b);
    await settle(a, b);
    expect(ids(a)).toContain(sharedId(`maturity:${id}:interest`));
    expect(ids(a)).toContain(sharedId(`maturity:${id}:payout`));
    expect(balanceOf(a, id)).toBe(0);
    expect(balanceOf(a, bank)).toBeGreaterThan(1000);
  });

  it('posts nothing for a rule that was paused', async () => {
    let id = '';
    const { a, b, bank } = await funded((device, account) => {
      id = rent(device, account);
    });
    at('2026-01-15T06:00:00.000Z');
    a.use();
    store().setRecurringPaused(id, true);
    await a.engine.sync();
    at('2026-05-15T06:00:00.000Z');
    dueWork(b);
    await settle(a, b);
    expect(balanceOf(b, bank)).toBe(999.5);
    b.use();
    expect(store().recurring[0]).toMatchObject({ occurrenceCount: 0, lastRunDate: null });
  });

  it('keeps what was due before the pause and drops the rest', async () => {
    let id = '';
    const { a, b, bank } = await funded((device, account) => {
      id = rent(device, account);
    });
    at('2026-03-15T06:00:00.000Z');
    a.use();
    store().setRecurringPaused(id, true);
    await a.engine.sync();
    at('2026-05-15T06:00:00.000Z');
    dueWork(b);
    await settle(a, b);
    // February and March were due while it ran; nobody posted them but B.
    expect(balanceOf(a, bank)).toBe(799.5);
    a.use();
    expect(store().recurring[0].occurrenceCount).toBe(2);
  });

  it('does not bring a deleted goal back with an auto-funding contribution', async () => {
    let goalId = '';
    const { a, b } = await funded((device, bank) => {
      device.use();
      goalId = store().addGoal({ name: 'Trip', icon: 'x', color: '#000', targetAmount: 900 });
      rent(device, bank, goalId);
    });
    a.use();
    store().deleteGoal(goalId);
    await a.engine.sync();
    at('2026-02-05T06:00:00.000Z');
    dueWork(b);
    await settle(a, b);
    a.use();
    expect(store().goals).toEqual([]);
    expect(store().goalContributions).toEqual([]);
    expect(store().transactions).toHaveLength(2);
  });

  it('keeps a correction to a posted row over an untouched posting', async () => {
    let goalId = '';
    const { a, b, bank } = await funded((device, account) => {
      device.use();
      goalId = store().addGoal({ name: 'Trip', icon: 'x', color: '#000', targetAmount: 900 });
      rent(device, account, goalId);
    });
    at('2026-02-05T06:00:00.000Z');
    dueWork(a);
    a.use();
    store().updateTransaction(posted(a), { amount: 123 });
    dueWork(b);
    await settle(a, b);
    expect(balanceOf(b, bank)).toBe(876.5);
    b.use();
    expect(store().goalContributions.map((c) => c.amount)).toEqual([123]);
  });

  it('keeps a posted row deleted when it was deleted before it was sent', async () => {
    let goalId = '';
    const { a, b, bank } = await funded((device, account) => {
      device.use();
      goalId = store().addGoal({ name: 'Trip', icon: 'x', color: '#000', targetAmount: 900 });
      rent(device, account, goalId);
    });
    at('2026-02-05T06:00:00.000Z');
    dueWork(a);
    a.use();
    store().deleteTransaction(posted(a));
    dueWork(b);
    await settle(a, b);
    expect(balanceOf(b, bank)).toBe(999.5);
    b.use();
    expect(store().goalContributions).toEqual([]);
  });

  it('takes a closed month again once it has the rows it missed', async () => {
    const spendNow = (accountId: string, amount: number) =>
      store().addTransaction({
        type: 'expense',
        amount,
        accountId,
        categoryId: 'cat-1',
        date: new Date().toISOString(),
        note: '',
        labels: [],
      });
    // January needs a row both know, or B would have nothing to capture.
    const { a, b, bank } = await funded((_, account) => void spendNow(account, 1));
    at('2026-01-20T06:00:00.000Z');
    a.use();
    spendNow(bank, 70);
    await a.engine.sync();
    at('2026-02-01T06:00:00.000Z');
    dueWork(b);
    await settle(a, b);
    dueWork(a);
    dueWork(b);
    await settle(a, b);
    a.use();
    const january = store().netWorthSnapshots.find((s) => s.periodKey === '2026-01')!;
    // The first expense of all is dated in June. Without B's capture being redone this is 999.
    expect(january.assets).toBe(929);
  });

  it('keeps a sent posting of an occurrence this device skipped and never posted', async () => {
    let id = '';
    const { a, b, bank } = await funded((device, account) => {
      id = rent(device, account);
    });
    at('2026-02-05T06:00:00.000Z');
    dueWork(a);
    await a.engine.sync();
    // B, unsynced, pauses, resumes without the missed ones, and runs on.
    at('2026-03-15T06:00:00.000Z');
    b.use();
    store().setRecurringPaused(id, true);
    store().setRecurringPaused(id, false, { skipMissed: true });
    at('2026-04-05T06:00:00.000Z');
    dueWork(b);
    await settle(a, b);
    // February, posted by A, and April, posted by B.
    expect(balanceOf(a, bank)).toBe(799.5);
  });

  it('leaves a loan open when the installment that had closed it is taken out', async () => {
    let loanId = '';
    const { a, b, bank } = await funded((device, accountId) => {
      device.use();
      loanId = store().addLoan({
        name: 'Loan',
        principal: 200,
        interestRate: 0,
        tenureMonths: 2,
        startDate: '2026-02-01T06:00:00.000Z',
        accountId,
        categoryId: 'cat-1',
      });
    });
    at('2026-02-15T06:00:00.000Z');
    a.use();
    store().setRecurringPaused(store().loans.find((l) => l.id === loanId)!.recurringId!, true);
    await a.engine.sync();
    at('2026-05-15T06:00:00.000Z');
    dueWork(b);
    b.use();
    expect(store().loans[0].closedAt).toBeTruthy();
    await settle(a, b);
    expect(balanceOf(a, bank)).toBe(899.5);
    a.use();
    expect(store().loans[0].closedAt).toBeFalsy();
  });

  it('keeps a loan installment posted elsewhere when the loan was closed and reopened here', async () => {
    const { a, b, bank } = await funded((device, accountId) => {
      device.use();
      store().addLoan({
        name: 'Loan',
        principal: 600,
        interestRate: 0,
        tenureMonths: 6,
        startDate: '2026-02-01T06:00:00.000Z',
        accountId,
        categoryId: 'cat-1',
      });
    });
    at('2026-02-15T06:00:00.000Z');
    dueWork(a);
    const emi = posted(a);
    await a.engine.sync();
    // Reopening counts the installment as paid outside Finio, without a row for it.
    b.use();
    const loanId = store().loans[0].id;
    store().setLoanClosed(loanId, true);
    store().setLoanClosed(loanId, false);
    await settle(a, b);
    expect(ids(a)).toContain(emi);
    expect(balanceOf(a, bank)).toBe(899.5);
  });

  it('keeps the months a joining device captured long ago', async () => {
    const add = (accountId: string, date: string) =>
      store().addTransaction({
        type: 'expense',
        amount: 1,
        accountId,
        categoryId: 'cat-1',
        date,
        note: '',
        labels: [],
      });
    at('2024-02-10T06:00:00.000Z');
    const b = new Device(server);
    const own = addAccount(b, 'Old');
    add(own, '2024-01-05T06:00:00.000Z');
    dueWork(b);
    at('2026-02-10T06:00:00.000Z');
    const a = new Device(server);
    const bank = addAccount(a);
    a.use();
    add(bank, '2023-12-01T06:00:00.000Z');
    await a.engine.setUp(PASS);
    await b.engine.unlock(PASS);
    expect((await b.engine.join('combine')).status).toBe('ok');
    b.use();
    // Too old to be captured again, so dropping it would lose it for good.
    expect(store().netWorthSnapshots.map((s) => s.periodKey)).toContain('2024-01');
  });

  it('does not call two postings of one occurrence a change on both devices', async () => {
    const { a, b } = await funded((device, account) => void rent(device, account));
    at('2026-02-05T06:00:00.000Z');
    dueWork(a);
    at('2026-02-05T07:00:00.000Z');
    dueWork(b);
    await settle(a, b);
    expect([...a.file!.conflicts, ...b.file!.conflicts]).toEqual([]);
  });
});

describe('a rule deleted on its own, and a device with an older copy of it', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T06:00:00.000Z'));
    clock = Date.now();
  });
  afterEach(() => vi.useRealTimers());

  const at = (iso: string) => {
    vi.setSystemTime(new Date(iso));
    clock = Date.now();
  };
  const dueWork = (device: Device) => (device.use(), store().processRecurring());
  const postings = (device: Device) => (
    device.use(),
    store()
      .transactions.filter((t) => t.recurringId)
      .map((t) => t.date.slice(0, 7))
      .sort()
  );
  const sync = async (device: Device) => expect((await device.engine.sync()).status).toBe('ok');

  /** A and B share a monthly rule; nothing is posted yet. */
  async function shared() {
    const a = new Device(server);
    const bank = addAccount(a);
    a.use();
    const ruleId = store().addRecurring({
      type: 'expense',
      amount: 100,
      accountId: bank,
      categoryId: 'cat-1',
      note: 'Rent',
      labels: [],
      frequency: 'monthly',
      startDate: '2026-02-01T06:00:00.000Z',
    });
    await a.engine.setUp(PASS);
    const b = new Device(server);
    await b.engine.unlock(PASS);
    return { a, b, ruleId };
  }

  /** A posts what is due and syncs it, then deletes those entries and the rule. */
  async function postAndDelete(a: Device, ruleId: string, pushes: 1 | 2) {
    dueWork(a);
    await sync(a);
    a.use();
    store().bulkDeleteTransactions(store().transactions.map((t) => t.id));
    if (pushes === 2) await sync(a);
    a.use();
    store().deleteRecurring(ruleId);
    await sync(a);
  }

  /** After everyone has synced and done its due work, the deleted rows are still deleted. */
  async function staysDeleted(a: Device, other: Device) {
    for (const device of [other, a, other, a]) {
      await sync(device);
      dueWork(device);
    }
    await sync(a);
    await sync(other);
    expect(postings(a)).toEqual([]);
    expect(postings(other)).toEqual([]);
    expect(fingerprint(other)).toBe(fingerprint(a));
  }

  it('stays deleted when the rule was deleted before its latest posting was sent', async () => {
    const { a, b, ruleId } = await shared();
    at('2026-02-05T06:00:00.000Z');
    // Posted and the rule deleted between two syncs: the entry goes up with the tombstone.
    dueWork(a);
    a.use();
    store().deleteRecurring(ruleId);
    await sync(a);
    a.use();
    store().bulkDeleteTransactions(store().transactions.map((t) => t.id));
    await sync(a);
    b.use();
    store().updateRecurring(ruleId, { note: 'Flat' });
    await staysDeleted(a, b);
  });

  describe.each([1, 2] as const)('with the deletions in %i push(es)', (pushes) => {
    it.each(['posts before it pulls', 'pulls before it posts'])(
      'stays deleted when the other device %s',
      async (order) => {
        const { a, b, ruleId } = await shared();
        at('2026-02-05T06:00:00.000Z');
        await postAndDelete(a, ruleId, pushes);
        at('2026-02-20T06:00:00.000Z');
        if (order === 'posts before it pulls') dueWork(b);
        await staysDeleted(a, b);
        b.use();
        expect(store().recurring).toEqual([]);
      },
    );

    it('stays deleted when the rule comes back through an edit, pulled before it is due', async () => {
      const { a, b, ruleId } = await shared();
      at('2026-02-05T06:00:00.000Z');
      await postAndDelete(a, ruleId, pushes);
      b.use();
      store().updateRecurring(ruleId, { note: 'Flat' });
      await staysDeleted(a, b);
      b.use();
      expect(store().recurring).toMatchObject([{ note: 'Flat', occurrenceCount: 1 }]);
    });

    it('stays deleted when the edited rule had not got as far', async () => {
      const { a, b, ruleId } = await shared();
      at('2026-02-05T06:00:00.000Z');
      dueWork(b);
      b.use();
      store().updateRecurring(ruleId, { note: 'Flat' });
      // A runs a month further on before deleting.
      at('2026-03-05T06:00:00.000Z');
      await postAndDelete(a, ruleId, pushes);
      await staysDeleted(a, b);
    });

    it('stays deleted when an older copy of the ledger joins later', async () => {
      const { a, b, ruleId } = await shared();
      const older = b.copyLedger();
      at('2026-02-05T06:00:00.000Z');
      await postAndDelete(a, ruleId, pushes);
      // As restored from a backup file: the rows and the rule, no link.
      const c = new Device(server);
      c.restoreLedger({ ...older, syncLink: null });
      expect((await c.engine.unlock(PASS)).status).toBe('join');
      expect((await c.engine.join('combine')).status).toBe('ok');
      dueWork(c);
      await staysDeleted(a, c);
    });
  });

  it('is not wound back by joining again with a copy that ran further', async () => {
    const { a, b } = await shared();
    at('2026-02-05T06:00:00.000Z');
    // Posted, and the entry deleted, before this device ever sent either.
    dueWork(b);
    b.use();
    store().bulkDeleteTransactions(store().transactions.map((t) => t.id));
    const copy = b.copyLedger();
    await b.engine.turnOff();
    b.restoreLedger({ ...copy, syncLink: null });
    expect((await b.engine.unlock(PASS)).status).toBe('join');
    expect((await b.engine.join('combine')).status).toBe('ok');
    dueWork(b);
    await staysDeleted(a, b);
  });

  it('moves a revived rule over postings that arrived after its tombstone', async () => {
    const { a, b, ruleId } = await shared();
    const c = new Device(server);
    await c.engine.unlock(PASS);
    at('2026-02-05T06:00:00.000Z');
    // B posts; A deletes the rule without having heard, and B deletes it before sending.
    dueWork(b);
    a.use();
    store().deleteRecurring(ruleId);
    await sync(a);
    b.use();
    store().deleteRecurring(ruleId);
    await sync(b);
    // C's edit brings the rule back, from before anything was posted.
    c.use();
    store().updateRecurring(ruleId, { note: 'Flat' });
    await sync(c);
    await sync(a);
    a.use();
    store().bulkDeleteTransactions(store().transactions.map((t) => t.id));
    await staysDeleted(a, c);
    await staysDeleted(a, b);
  });
});

describe('the order of a joined device', () => {
  it('is the order of the device it came from', async () => {
    const a = new Device(server);
    a.use();
    const names = (list: { name: string }[]) => list.map((row) => row.name);
    // Made in one go, so `createdAt` can be the same.
    for (let i = 0; i < 6; i += 1) addAccount(a, `acc ${i}`);
    for (let i = 0; i < 6; i += 1) {
      a.use();
      store().addCategory({ name: `cat ${i}`, icon: 'x', color: '#000', type: 'expense' });
      store().addLabel({ name: `lbl ${i}`, color: '#000' });
    }
    a.use();
    // A ledger whose built-ins are not in the order a fresh install has them.
    const [first, ...others] = store().categories;
    useFinanceStore.setState({ categories: [...others, first] });
    await a.engine.setUp(PASS);
    // A later edit must not move a row for whoever joins next.
    a.use();
    store().updateCategory(store().categories.at(-3)!.id, { name: 'renamed' });
    await a.engine.sync();
    const pushed = server.pushes.length;

    const b = new Device(server);
    await b.engine.unlock(PASS);
    b.use();
    const joined = store();
    a.use();
    const source = store();
    expect(names(joined.accounts)).toEqual(names(source.accounts));
    expect(names(joined.categories)).toEqual(names(source.categories));
    expect(names(joined.labels)).toEqual(names(source.labels));
    // And nothing is sent just to say so.
    await a.engine.sync();
    await b.engine.sync();
    expect(server.pushes.length).toBe(pushed);
  });
});

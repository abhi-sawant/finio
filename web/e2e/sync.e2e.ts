/**
 * The real engine and the real HTTP transport of several simulated devices against the local
 * backend (backend/local/setup.ps1; Apache and MySQL running):
 *
 *   npm run test:sync-e2e
 *
 * It registers a throwaway account, reads its code from the local mail log and deletes it after.
 * It refuses any server that is not this machine. FINIO_API_URL and FINIO_XAMPP override the
 * defaults. Ledgers and sync files are in memory (`testDevices`), so IndexedDB, the Web Lock and
 * the screens are not covered. The steps build on each other: run the file as a whole.
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSyncTransport } from '@/services/syncTransport';
import { NoAnswerError } from '@/sync/controller';
import { WrongPassphraseError } from '@/sync/engine';
import type { FakeServer } from '@/sync/fakeServer';
import { Device, fingerprint } from '@/sync/testDevices';
import { useFinanceStore } from '@/store/useFinanceStore';

const BASE = (process.env.FINIO_API_URL ?? 'http://localhost/finio-api').replace(/\/$/, '');
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(BASE).hostname)) {
  throw new Error(`Refusing to run against ${BASE}: this test only ever talks to this machine.`);
}
const XAMPP = process.env.FINIO_XAMPP ?? 'C:/xampp';
const DATA = join(XAMPP, 'finio-local');

const store = () => useFinanceStore.getState();
const user = { id: 0, token: '', password: randomBytes(12).toString('hex') };
let offline = false;
const rejected: string[] = [];

/** As the server names them (RateLimiter.php). A test makes more requests than a person. */
function clearLimits(buckets: string[], client: string) {
  const hash = createHash('sha256').update(client).digest('hex');
  for (const bucket of buckets) {
    rmSync(join(DATA, 'ratelimit', `${bucket}_${hash}.json`), { force: true });
  }
}
const clearUserLimits = () =>
  clearLimits(
    ['sync_get', 'sync_put', 'sync_delete', 'sync_pull', 'sync_push', 'user_update', 'user_delete'],
    `user:${user.id}`,
  );
const clearIpLimits = () => {
  for (const ip of ['ip:127.0.0.1', 'ip:::1']) {
    clearLimits(['auth_register', 'auth_verify_otp', 'sync_capabilities'], ip);
  }
};

const requests: { method: string; path: string; bytes: number }[] = [];
const transport = createSyncTransport({
  baseUrl: BASE,
  token: () => user.token,
  unauthorized: (token) => rejected.push(token),
  fetch: (url, init) => {
    if (offline) return Promise.reject(new TypeError('offline'));
    clearUserLimits();
    requests.push({
      method: init?.method ?? 'GET',
      path: String(url).slice(BASE.length),
      bytes: typeof init?.body === 'string' ? Buffer.byteLength(init.body) : 0,
    });
    return fetch(url, init);
  },
});
const server = { transport } as unknown as FakeServer;

async function api(method: string, path: string, body?: object) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(user.token ? { Authorization: `Bearer ${user.token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, json: await response.json() };
}

const sql = (query: string) =>
  execFileSync(join(XAMPP, 'mysql/bin/mysql.exe'), ['-uroot', '-N', '-B', 'finio_local'], {
    input: query,
  })
    .toString()
    .trim();

beforeAll(async () => {
  clearIpLimits();
  const email = `sync-e2e-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`;
  const registered = await api('POST', '/auth/register', {
    name: 'Sync e2e',
    email,
    password: user.password,
  });
  expect(registered.status).toBe(201);
  const entry = readFileSync(join(DATA, 'mail.log'), 'utf8').split(`<${email}>`).pop()!;
  const otp = entry.match(/^\s*(\d{6})\s*$/m)?.[1];
  const verified = await api('POST', '/auth/verify-otp', { email, otp, password: user.password });
  expect(verified.status).toBe(200);
  user.id = verified.json.user.id;
  user.token = verified.json.token;
});

afterAll(async () => {
  if (!user.token) return;
  clearUserLimits();
  const deleted = await api('DELETE', '/user/me', { password: user.password });
  expect(deleted.status).toBe(200);
});

// ─── Helpers over one device's ledger ────────────────────────────────────────

function newDevice() {
  const device = new Device(server);
  device.userId = user.id;
  return device;
}

function addAccount(device: Device, name: string) {
  device.use();
  return store().addAccount({
    name,
    type: 'savings',
    color: '#000000',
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

const txn = (device: Device, id: string) => (
  device.use(),
  store().transactions.find((t) => t.id === id)
);
const balance = (device: Device, id: string) => (
  device.use(),
  store().accounts.find((a) => a.id === id)?.balance
);
const count = (device: Device) => (device.use(), store().transactions.length);

/** Syncs each device in turn until all of them have everything. */
async function settle(...devices: Device[]) {
  for (const device of [...devices, ...devices]) {
    expect((await device.engine.sync()).status).toBe('ok');
  }
  for (const device of devices) {
    expect((await device.engine.status()).pending).toBe(0);
    expect(fingerprint(device)).toBe(fingerprint(devices[0]));
  }
}

// ─── The scenario ────────────────────────────────────────────────────────────

const PASS = 'first passphrase';
const CHANGED = 'second passphrase';
const RESET = 'third passphrase';

describe('sync against the local backend', () => {
  let a: Device;
  let b: Device;
  let c: Device;
  let bank: string;
  let first: string;

  it('has sync', async () => {
    clearIpLimits();
    expect(await transport.capabilities()).toBe('yes');
  });

  it('sets up from one device, and only with a new server copy', async () => {
    a = newDevice();
    bank = addAccount(a, 'Bank');
    first = spend(a, bank, 100, 'first');
    expect((await a.engine.setUp(PASS)).status).toBe('ok');
    expect((await a.engine.setUp(PASS)).status).toBe('exists');
  });

  it('joins an empty device, after refusing a wrong passphrase', async () => {
    b = newDevice();
    await expect(b.engine.unlock('not it at all')).rejects.toBeInstanceOf(WrongPassphraseError);
    expect(b.keys).toBeNull();
    expect((await b.engine.unlock(PASS)).status).toBe('ok');
    expect(fingerprint(b)).toBe(fingerprint(a));
    expect(balance(b, bank)).toBe(900);
  });

  it('joins a device with its own data by replacing it, keeping a copy', async () => {
    const d = newDevice();
    spend(d, addAccount(d, 'Old phone'), 5);
    const asked = await d.engine.unlock(PASS);
    expect(asked).toMatchObject({
      status: 'join',
      preview: { local: { transactions: 1 }, synced: { transactions: 1 }, duplicates: 0 },
    });
    expect((await d.engine.join('use')).status).toBe('ok');
    expect(d.copies).toBe(1);
    expect(fingerprint(d)).toBe(fingerprint(a));
  });

  it('joins a device with its own data by combining', async () => {
    c = newDevice();
    const own = addAccount(c, 'Bank');
    spend(c, own, 100, 'typed twice');
    const mine = spend(c, own, 55, 'only here');
    expect(await c.engine.unlock(PASS)).toMatchObject({
      status: 'join',
      preview: { duplicates: 1 },
    });
    expect((await c.engine.join('combine')).status).toBe('ok');
    await settle(a, b, c);
    expect(count(a)).toBe(3);
    expect(txn(a, mine)?.amount).toBe(55);
    expect(balance(a, bank)).toBe(900);
    expect(balance(a, own)).toBe(845);
  });

  it('carries edits both ways and merges different fields of one row', async () => {
    const fromB = spend(b, bank, 20, 'from b');
    a.use();
    store().updateTransaction(first, { note: 'renamed on a' });
    b.use();
    store().updateTransaction(first, { amount: 150 });
    store().updateSettings({ monthStartDay: 25 });
    await settle(a, b, c);
    expect(txn(c, first)).toMatchObject({ note: 'renamed on a', amount: 150 });
    expect(txn(a, fromB)?.note).toBe('from b');
    c.use();
    expect(store().settings.monthStartDay).toBe(25);
    expect(balance(a, bank)).toBe(830);
  });

  it('notes a field changed on both, keeping what synced first', async () => {
    a.use();
    store().updateTransaction(first, { note: 'a says' });
    b.use();
    store().updateTransaction(first, { note: 'b says' });
    expect((await a.engine.sync()).status).toBe('ok');
    expect((await b.engine.sync()).status).toBe('ok');
    expect(txn(b, first)?.note).toBe('a says');
    expect((await b.engine.status()).conflicts).toMatchObject([{ c: 'transactions', id: first }]);
    await settle(a, b, c);
  });

  it('deletes everywhere, and lets an edit beat a deletion', async () => {
    const gone = spend(a, bank, 11, 'to delete');
    const kept = spend(a, bank, 12, 'to keep');
    await settle(a, b, c);
    a.use();
    store().deleteTransaction(gone);
    store().deleteTransaction(kept);
    b.use();
    store().updateTransaction(kept, { note: 'edited meanwhile' });
    await settle(a, b, c);
    expect(txn(c, gone)).toBeUndefined();
    expect(txn(a, kept)?.note).toBe('edited meanwhile');
  });

  it('keeps changes made offline and sends them later', async () => {
    offline = true;
    const late = spend(b, bank, 9, 'offline');
    await expect(b.engine.sync()).rejects.toBeInstanceOf(NoAnswerError);
    expect((await b.engine.status()).pending).toBe(1);
    offline = false;
    await settle(a, b, c);
    expect(txn(a, late)?.amount).toBe(9);
  });

  it('moves a few hundred rows in batches', async () => {
    const before = count(a);
    a.use();
    store().bulkAddTransactions(
      Array.from({ length: 1300 }, (_, i) => ({
        type: 'expense' as const,
        amount: 1,
        accountId: bank,
        categoryId: 'cat-1',
        date: '2026-05-01T06:00:00.000Z',
        note: `row ${i} ${'x'.repeat(150)}`,
        labels: [],
      })),
    );
    requests.length = 0;
    await settle(a, b, c);
    const pushes = requests.filter((r) => r.method === 'POST');
    expect(pushes.length).toBeGreaterThan(2);
    expect(Math.max(...pushes.map((r) => r.bytes))).toBeLessThanOrEqual(1024 * 1024);
    expect(requests.filter((r) => r.path.startsWith('/sync/rows?')).length).toBeGreaterThan(3);
    expect(count(c)).toBe(before + 1300);
  });

  it('asks before many deletions, and can bring them back or send them', async () => {
    const rows = () => (
      a.use(),
      store()
        .transactions.filter((t) => t.note.startsWith('row '))
        .map((t) => t.id)
    );
    const total = count(a);
    a.use();
    store().bulkDeleteTransactions(rows().slice(0, 600));
    expect(await a.engine.sync()).toMatchObject({ status: 'confirmDeletions', count: 600 });
    await b.engine.sync();
    expect(count(b)).toBe(total);
    expect((await a.engine.confirmDeletions('restore')).status).toBe('ok');
    expect(count(a)).toBe(total);

    a.use();
    store().bulkDeleteTransactions(rows().slice(0, 600));
    const asked = await a.engine.sync();
    expect(asked.status).toBe('confirmDeletions');
    const keys = asked.status === 'confirmDeletions' ? asked.keys : [];
    expect((await a.engine.confirmDeletions('delete', keys)).status).toBe('ok');
    await settle(a, b, c);
    expect(count(c)).toBe(total - 600);
  });

  it('reads everything again after old tombstones were purged', async () => {
    const doomed = spend(a, bank, 3, 'purged');
    await settle(a, b, c);
    a.use();
    store().deleteTransaction(doomed);
    expect((await a.engine.sync()).status).toBe('ok');
    sql(
      `UPDATE sync_rows SET updated_at = NOW() - INTERVAL 200 DAY WHERE user_id = ${user.id} AND deleted = 1`,
    );
    spend(a, bank, 4, 'purges');
    expect((await a.engine.sync()).status).toBe('ok');
    expect((await transport.getState())!.purgedSeq).toBeGreaterThan(0);
    requests.length = 0;
    await settle(a, b, c);
    expect(txn(b, doomed)).toBeUndefined();
  });

  it('changes the passphrase: linked devices carry on and are told', async () => {
    await expect(a.engine.changePassphrase('not it at all', CHANGED)).rejects.toBeInstanceOf(
      WrongPassphraseError,
    );
    await a.engine.changePassphrase(PASS, CHANGED);
    spend(b, bank, 6, 'after the change');
    await settle(a, b, c);
    expect(a.passphraseChanges).toBe(0);
    expect(b.passphraseChanges).toBe(1);
    const e = newDevice();
    await expect(e.engine.unlock(PASS)).rejects.toBeInstanceOf(WrongPassphraseError);
    expect((await e.engine.unlock(CHANGED)).status).toBe('ok');
    expect(fingerprint(e)).toBe(fingerprint(a));
  });

  it('resets sync: the others stop until the new passphrase, and lose nothing', async () => {
    const unsent = spend(b, bank, 8, 'not sent yet');
    expect((await a.engine.resetSync(RESET)).status).toBe('ok');
    expect((await b.engine.sync()).status).toBe('keyChanged');
    expect(txn(b, unsent)?.amount).toBe(8);
    expect((await b.engine.unlock(RESET)).status).toBe('ok');
    expect((await c.engine.unlock(RESET)).status).toBe('ok');
    await settle(a, b, c);
    expect(txn(a, unsent)?.amount).toBe(8);
  });

  it('turns off on one device and combines again without doubling', async () => {
    const total = count(a);
    await c.engine.turnOff();
    expect(c.file).toBeNull();
    expect((await c.engine.sync()).status).toBe('off');
    c.use();
    expect(store().syncLink).toBeNull();
    const meanwhile = spend(c, bank, 2, 'while off');
    expect(await c.engine.unlock(RESET)).toMatchObject({ status: 'join' });
    expect((await c.engine.join('combine')).status).toBe('ok');
    await settle(a, b, c);
    expect(count(a)).toBe(total + 1);
    expect(txn(b, meanwhile)?.amount).toBe(2);
  });

  it('stops with the old session after a password change, and carries on with the new', async () => {
    const old = user.token;
    const password = randomBytes(12).toString('hex');
    clearUserLimits();
    const changed = await api('PUT', '/user/me', {
      current_password: user.password,
      new_password: password,
    });
    expect(changed.status).toBe(200);
    user.password = password;
    await expect(a.engine.sync()).rejects.toMatchObject({ status: 401 });
    expect(rejected).toContain(old);
    user.token = changed.json.token;
    expect((await a.engine.sync()).status).toBe('ok');
  });

  it('stops everywhere when the server copy is gone, keeping the data', async () => {
    const before = fingerprint(b);
    await transport.deleteState();
    for (const device of [a, b, c]) expect((await device.engine.sync()).status).toBe('removed');
    expect(fingerprint(b)).toBe(before);
    expect((await a.engine.setUp(RESET)).status).toBe('ok');
    expect((await b.engine.sync()).status).toBe('keyChanged');
  });
});

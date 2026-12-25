/**
 * The sync engine (spec/sync.md sections 3, 5, 6 and 8). Everything it touches comes in as a port,
 * so it runs in node: the server, the sync file, the ledger, the signed-in account and the clock.
 */
import { defaultCategories, defaultLabels } from '@/data/defaultData';
import { generateBackupSalt, BACKUP_KEY_ITERATIONS } from '@/utils/backupCrypto';
import { indiaDate } from '@/utils/sharedId';
import {
  deriveSyncKeys,
  deriveUserKey,
  generateSyncKey,
  openRow,
  sealRow,
  unwrapSyncKey,
  wrapSyncKey,
  type SealedRow,
  type SyncKeys,
} from './crypto';
import {
  acceptedEntry,
  addConflicts,
  deletionGuard,
  foldOutbox,
  foldPulled,
  isBaseTrusted,
  missingAsTombstones,
  pendingChanges,
  type Conflict,
  type Outbox,
  type PendingChange,
  type PulledRecord,
  type RecordRef,
  type SyncBase,
} from './merge';
import {
  SYNC_SCHEMA,
  canonical,
  recordKey,
  validateRecord,
  type SyncCollection,
  type SyncRecords,
  type SyncRow,
} from './records';

const PAGE_ROWS = 500;
const PUSH_ROWS = 500;
const PUSH_BYTES = 900 * 1024;
const MAX_CIPHERTEXT = 700_000;
const MAX_CONFLICT_ROUNDS = 5;

// ─── Ports ───────────────────────────────────────────────────────────────────

/** `GET /sync` */
export interface ServerState {
  seq: number;
  purgedSeq: number;
  minSchema: number;
  bytesUsed: number;
  keyId: string;
  wrappedKey: string;
  salt: string;
  iterations: number;
  version: number;
}

export type ServerRow = SealedRow & { seq: number };

export interface PullPage {
  rows: ServerRow[];
  head: number;
  hasMore: boolean;
  keyId: string;
}

export interface PushBody {
  keyId: string;
  schema: number;
  minSchema?: number;
  rows: (SealedRow & { baseSeq: number })[];
}

export interface PushAnswer {
  accepted: { rowKey: string; seq: number }[];
  conflicts: ServerRow[];
  head: number;
}

export interface KeyUpload {
  keyId: string;
  wrappedKey: string;
  salt: string;
  iterations: number;
  expectedVersion: number;
}

/**
 * The routes of spec section 7. A refused request throws an error with the HTTP `status`; a request
 * that got no answer throws anything else. Requests time out after 30 s.
 */
export interface SyncTransport {
  /** Null when sync is not set up (404). */
  getState(): Promise<ServerState | null>;
  putState(body: KeyUpload): Promise<ServerState>;
  deleteState(): Promise<void>;
  pull(since: number, from: number, limit: number): Promise<PullPage>;
  push(body: PushBody): Promise<PushAnswer>;
}

/** What a device keeps apart from the ledger (spec section 3). */
export interface SyncFile {
  userId: string | number;
  keyId: string;
  keyVersion: number;
  linkId: string;
  gen: number;
  lastSeq: number;
  schema: number;
  /** The app version that last synced: a new one reads held records again. */
  app: string;
  base: SyncBase;
  outbox: Outbox;
  incoming: { gen: number; rows: PulledRecord[]; head: number } | null;
  conflicts: Conflict[];
  /** The server copy was replaced under another key and has not been pulled yet. */
  rekeyed?: boolean;
  /** Joining, and the first pull has not reached the ledger yet: a crash here means join again. */
  joining?: boolean;
  syncedAt?: string;
}

export interface StoredKeys extends SyncKeys {
  userId: string | number;
  keyId: string;
}

export interface SyncStorage {
  load(): Promise<SyncFile | null>;
  save(file: SyncFile): Promise<void>;
  loadKeys(): Promise<StoredKeys | null>;
  saveKeys(keys: StoredKeys): Promise<void>;
  /** Removes the file and the keys. */
  remove(): Promise<void>;
}

type Applied = { base: SyncBase; conflicts: RecordRef[]; changed: boolean };

export interface SyncLedger {
  records(): SyncRecords;
  link(): { linkId: string; gen: number } | null;
  setLink(link: { linkId: string; gen: number } | null): void;
  bumpGen(): void;
  /** `mergeSync` against the ledger as it is now, in one store action. */
  apply(pulled: PulledRecord[], base: SyncBase, joining?: boolean): Applied;
  /** "Use the synced data": empties the ledger and applies what was pulled. */
  replace(pulled: PulledRecord[]): Applied;
  /** Keeps the copy that undoes `replace`. */
  keepCopy(): Promise<void>;
  /** False when the latest ledger is not on disk. */
  save(): boolean;
  /** Reads what other windows saved. */
  refresh(): void;
}

export interface SyncPorts {
  transport: SyncTransport;
  storage: SyncStorage;
  ledger: SyncLedger;
  /** The signed-in account, or null. An expired session still has one. */
  userId(): string | number | null;
  now(): Date;
  appVersion: string;
  /** Web: `navigator.locks` under `finio-sync`. Without it, one at a time within this engine. */
  lock?<T>(run: () => Promise<T>): Promise<T>;
  /** The passphrase was changed on another device, so this one's backup passphrase is out of date. */
  passphraseChanged?(): void;
  /** PBKDF2 rounds for a new passphrase; only tests lower it. */
  iterations?: number;
}

// ─── Results ─────────────────────────────────────────────────────────────────

export type RecordCounts = Partial<Record<SyncCollection, number>>;

export interface JoinPreview {
  local: RecordCounts;
  synced: RecordCounts;
  /** Transactions of this device that look like one of the synced ones under another id. */
  duplicates: number;
}

export type SyncResult =
  /** `tooLarge`: records too big for the server, left pending. */
  | { status: 'ok'; changed: boolean; tooLarge: RecordRef[] }
  /** This device has data of its own: ask, then `join()`, or `turnOff()` for "Not now". */
  | { status: 'join'; preview: JoinPreview }
  /** `keys`: every deletion waiting at that moment, to be handed back with "delete". */
  | {
      status: 'confirmDeletions';
      collections: SyncCollection[];
      count: number;
      keys: string[];
    }
  | {
      status:
        | 'off'
        | 'signedOut'
        /** The passphrase is needed: `unlock()`. */
        | 'locked'
        /** The server copy is gone. */
        | 'removed'
        /** The server copy was set up again elsewhere: `unlock()`. */
        | 'keyChanged'
        /** This app is too old for the server copy. */
        | 'update'
        /** The ledger could not be saved. */
        | 'storage'
        /** Other devices kept changing things; try again. */
        | 'retry'
        /** `setUp()` found a server copy: `unlock()` instead. */
        | 'exists'
        | 'aborted';
    };

export class WrongPassphraseError extends Error {
  constructor() {
    super('Wrong passphrase.');
    this.name = 'WrongPassphraseError';
  }
}

/** Ends a run early with an answer. */
class Stop extends Error {
  result: SyncResult;
  constructor(result: SyncResult) {
    super(result.status);
    this.result = result;
  }
}

/** How long to wait after the `failures`th failure in a row (spec section 5). */
export function retryDelay(failures: number, status?: number): number {
  const delay = Math.min(5000 * 2 ** (Math.max(1, failures) - 1), 300_000);
  return status === 429 ? Math.max(delay, 60_000) : delay;
}

const statusOf = (error: unknown) => (error as { status?: number } | null)?.status;

/** Turns a refusal that ends the run into its answer. */
function refused(error: unknown): unknown {
  const status = statusOf(error);
  if (status === 404) return new Stop({ status: 'removed' });
  if (status === 409) return new Stop({ status: 'keyChanged' });
  if (status === 426) return new Stop({ status: 'update' });
  return error;
}

// ─── Joining (section 8) ─────────────────────────────────────────────────────

const builtIn = new Map<string, string>([
  ...defaultCategories.map((c) => [recordKey('categories', c.id), canonical(c)] as const),
  ...defaultLabels.map((l) => [recordKey('labels', l.id), canonical(l)] as const),
]);

/** Anything the user made: a row beyond the settings and the built-in categories and labels. */
export function hasOwnData(records: SyncRecords): boolean {
  return Object.entries(records).some(
    ([key, r]) => r.c !== 'settings' && builtIn.get(key) !== canonical(r.data),
  );
}

function countRecords(records: { c: string }[]): RecordCounts {
  const counts: RecordCounts = {};
  for (const { c } of records) {
    if (c === 'settings') continue;
    counts[c as SyncCollection] = (counts[c as SyncCollection] ?? 0) + 1;
  }
  return counts;
}

/**
 * Two devices give the same bank account different ids, so accounts are matched by name. Each synced
 * transaction explains at most one of this device's.
 */
export function joinPreview(local: SyncRecords, pulled: PulledRecord[]): JoinPreview {
  const synced: SyncRecords = {};
  for (const t of [...pulled].sort((a, b) => a.seq - b.seq)) {
    const key = recordKey(t.c, t.id);
    delete synced[key];
    const data = t.deleted || t.s !== SYNC_SCHEMA ? null : validateRecord(t.c, t.id, t.data);
    if (data) synced[key] = { c: t.c as SyncCollection, id: t.id, data };
  }

  const signature = (records: SyncRecords, data: SyncRow) => {
    const name = (id: unknown) => {
      if (typeof id !== 'string') return '';
      const account = records[recordKey('accounts', id)]?.data;
      return String(account?.name ?? id)
        .trim()
        .toLowerCase();
    };
    return JSON.stringify([
      indiaDate(new Date(String(data.date))),
      data.amount,
      data.type,
      name(data.accountId),
      name(data.toAccountId),
    ]);
  };
  const unmatched = new Map<string, number>();
  for (const [key, r] of Object.entries(synced)) {
    if (r.c !== 'transactions' || local[key]) continue;
    const s = signature(synced, r.data);
    unmatched.set(s, (unmatched.get(s) ?? 0) + 1);
  }
  let duplicates = 0;
  for (const [key, r] of Object.entries(local)) {
    if (r.c !== 'transactions' || synced[key]) continue;
    const s = signature(local, r.data);
    const left = unmatched.get(s) ?? 0;
    if (!left) continue;
    unmatched.set(s, left - 1);
    duplicates += 1;
  }

  return {
    local: countRecords(Object.values(local)),
    synced: countRecords(Object.values(synced)),
    duplicates,
  };
}

/**
 * Built-in categories and labels the server copy does not have: they were deleted before it was set
 * up, so no tombstone says so, and joining would bring them back. As tombstones, rule 4.2 removes
 * them. `keep` is what stays on this device; a built-in it uses is left alone.
 */
function absentBuiltIns(pulled: PulledRecord[], keep: SyncRecords): PulledRecord[] {
  // A copy without categories was never filled, and says nothing.
  if (!pulled.some((t) => t.c === 'categories' && !t.deleted)) return [];
  const there = new Set(pulled.map((t) => recordKey(t.c, t.id)));
  const used = new Set<unknown>();
  for (const { c, data } of Object.values(keep)) {
    if (c === 'categories' || c === 'labels') continue;
    used.add(data.categoryId).add(data.labelId);
    for (const split of (data.splits ?? []) as SyncRow[]) used.add(split.categoryId);
    for (const label of (data.labels ?? []) as string[]) used.add(label);
  }
  return [...builtIn.keys()]
    .filter((key) => !there.has(key))
    .map((key) => {
      const [c, id] = key.split(':');
      return { s: SYNC_SCHEMA, c, id, seq: 0, deleted: true, data: null };
    })
    .filter((t) => !used.has(t.id) && /^(cat|lbl)-\d+$/.test(t.id));
}

// ─── The engine ──────────────────────────────────────────────────────────────

function newFile(
  userId: string | number,
  keyId: string,
  keyVersion: number,
  linkId: string,
  app: string,
): SyncFile {
  return {
    userId,
    keyId,
    keyVersion,
    linkId,
    gen: 0,
    lastSeq: 0,
    schema: SYNC_SCHEMA,
    app,
    base: {},
    outbox: {},
    incoming: null,
    conflicts: [],
  };
}

function inTurn() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(run: () => Promise<T>): Promise<T> => {
    const next = last.then(run, run);
    last = next.catch(() => {});
    return next;
  };
}

/** What one run holds on to. */
interface Run {
  userId: string | number;
  /** Throws once the run has been aborted: signed out, turned off, another account. */
  check(): void;
}

export function createSyncEngine(ports: SyncPorts) {
  const { transport, storage, ledger, appVersion } = ports;
  const lock = ports.lock?.bind(ports) ?? inTurn();
  const iterations = ports.iterations ?? BACKUP_KEY_ITERATIONS;
  /** Goes up when sync is turned off, which ends whatever is running. */
  let epoch = 0;

  function locked(body: (run: Run) => Promise<SyncResult>): Promise<SyncResult> {
    const started = epoch;
    return lock(async () => {
      const userId = ports.userId();
      if (userId === null) return { status: 'signedOut' };
      const run: Run = {
        userId,
        check() {
          if (epoch !== started || ports.userId() !== userId) throw new Stop({ status: 'aborted' });
        },
      };
      try {
        run.check();
        ledger.refresh();
        return await body(run);
      } catch (error) {
        if (error instanceof Stop) return error.result;
        throw error;
      }
    });
  }

  async function unlink() {
    await storage.remove();
    ledger.setLink(null);
  }

  function saveLedger() {
    if (!ledger.save()) throw new Stop({ status: 'storage' });
  }

  async function openRows(run: Run, keys: SyncKeys, rows: ServerRow[]): Promise<PulledRecord[]> {
    const opened: PulledRecord[] = [];
    for (const row of rows) {
      const plain = await openRow(keys, run.userId, row);
      opened.push({
        s: plain.s,
        c: plain.c,
        id: plain.id,
        seq: row.seq,
        deleted: row.deleted,
        data: plain.d,
        ...(plain.with ? { with: plain.with } : {}),
      });
    }
    run.check();
    return opened;
  }

  /** Every page after `since`, decrypted. Null when the server says to start over (410). */
  async function pull(run: Run, keys: StoredKeys, from: number) {
    const rows: ServerRow[] = [];
    let since = from;
    for (;;) {
      let page: PullPage;
      try {
        page = await transport.pull(since, from, PAGE_ROWS);
      } catch (error) {
        if (statusOf(error) === 410) return null;
        throw refused(error);
      }
      run.check();
      if (page.keyId !== keys.keyId) throw new Stop({ status: 'keyChanged' });
      rows.push(...page.rows);
      // A short answer must not pass for the whole copy: what it lacks would count as deleted.
      if (page.hasMore && !page.rows.length) throw new Stop({ status: 'retry' });
      if (!page.hasMore) {
        return { rows: await openRows(run, keys, rows), head: page.head };
      }
      since = page.rows[page.rows.length - 1].seq;
    }
  }

  /** A pull that was applied but not recorded before a crash, or one that never reached the ledger. */
  function foldIncoming(file: SyncFile) {
    const incoming = file.incoming;
    file.incoming = null;
    const link = ledger.link();
    if (!incoming || link?.linkId !== file.linkId || link.gen < incoming.gen) return;
    if (file.rekeyed) keepOnly(file, incoming.rows);
    file.rekeyed = false;
    delete file.joining;
    file.base = foldPulled(foldOutbox(file.base, file.outbox, incoming.rows), incoming.rows);
    for (const t of incoming.rows) delete file.outbox[recordKey(t.c, t.id)];
    file.lastSeq = incoming.head;
    file.gen = incoming.gen;
  }

  /**
   * After another key: what the new copy does not hold may simply never have reached the device that
   * set it up, so nothing counts as deleted. A row this device still has is forgotten here and pushed
   * again. One it has deleted stays in the base, so the deletion still stands; at `seq` 0, because the
   * old copy's numbers mean nothing now.
   */
  function keepOnly(file: SyncFile, rows: PulledRecord[]) {
    const there = new Set(rows.map((t) => recordKey(t.c, t.id)));
    const current = ledger.records();
    file.base = Object.fromEntries(
      Object.entries(file.base).flatMap(([key, entry]) => {
        if (there.has(key)) return [[key, entry]];
        return current[key] ? [] : [[key, { ...entry, seq: 0 }]];
      }),
    );
  }

  /** The safety copy, taken again if something was recorded while it was being written. */
  async function copyLedger(run: Run) {
    let copied: string;
    do {
      ledger.refresh();
      copied = canonical(ledger.records());
      await ledger.keepCopy();
      run.check();
      ledger.refresh();
    } while (canonical(ledger.records()) !== copied);
  }

  /** Step 4: journal, merge into the ledger in one action, save the ledger, then the sync file. */
  async function applyPulled(
    run: Run,
    file: SyncFile,
    rows: PulledRecord[],
    head: number,
    replace = false,
    joining = false,
  ): Promise<boolean> {
    let changed = false;
    // Also when nothing came: a new copy that is still empty says nothing about what was deleted.
    const forget = () => file.rekeyed && keepOnly(file, rows);
    if (!rows.length) forget();
    else {
      const link = ledger.link();
      if (!link) throw new Stop({ status: 'aborted' });
      file.incoming = { gen: link.gen + 1, rows, head };
      await storage.save(file);
      run.check();
      if (replace) await copyLedger(run);
      // Another window may have saved while we were waiting.
      ledger.refresh();
      forget();
      const base = foldOutbox(file.base, file.outbox, rows);
      const merged = replace ? ledger.replace(rows) : ledger.apply(rows, base, joining);
      saveLedger();
      changed = merged.changed;
      file.base = merged.base;
      file.conflicts = addConflicts(file.conflicts, merged.conflicts, ports.now().toISOString());
      for (const t of rows) delete file.outbox[recordKey(t.c, t.id)];
    }
    file.lastSeq = head;
    file.gen = ledger.link()?.gen ?? file.gen;
    file.incoming = null;
    file.rekeyed = false;
    delete file.joining;
    await storage.save(file);
    run.check();
    return changed;
  }

  /** Step 3 and 4. `conflicts` are the rows a push was refused for, merged along with the pull. */
  async function pullAndApply(
    run: Run,
    file: SyncFile,
    keys: StoredKeys,
    conflicts: PulledRecord[] = [],
  ) {
    let pulled = await pull(run, keys, file.lastSeq);
    if (!pulled) {
      file.lastSeq = 0;
      await storage.save(file);
      pulled = await pull(run, keys, 0);
      // The server only refuses a pull that started part-way.
      if (!pulled) throw new Stop({ status: 'retry' });
    }
    // A pull from the start returns every row there is, so what is missing was deleted long ago.
    const found = [...conflicts, ...pulled.rows];
    const rows =
      file.lastSeq === 0 && !file.rekeyed
        ? [...found, ...missingAsTombstones(file.base, found)]
        : found;
    return applyPulled(run, file, rows, pulled.head);
  }

  /** Step 5 for one batch: journal, send, record the answers. Returns the rows that conflicted. */
  async function send(
    run: Run,
    file: SyncFile,
    batch: { change: PendingChange; row: PushBody['rows'][number] }[],
    keys: StoredKeys,
  ): Promise<PulledRecord[]> {
    for (const { change } of batch) {
      const { c, id, deleted, data, local } = change;
      file.outbox[recordKey(c, id)] = {
        deleted,
        data,
        local,
        ...(change.with ? { with: change.with } : {}),
      };
    }
    await storage.save(file);
    run.check();

    let answer: PushAnswer;
    try {
      const body = { keyId: file.keyId, schema: SYNC_SCHEMA, rows: batch.map((b) => b.row) };
      answer = await transport.push(body);
    } catch (error) {
      throw refused(error);
    }
    run.check();

    const sent = new Map(batch.map((b) => [b.row.rowKey, b.change]));
    for (const { rowKey, seq } of answer.accepted) {
      const change = sent.get(rowKey);
      if (!change) continue;
      const key = recordKey(change.c, change.id);
      file.base[key] = acceptedEntry(file.base[key], change, seq);
      delete file.outbox[key];
    }
    const conflicts = await openRows(run, keys, answer.conflicts);
    for (const t of conflicts) delete file.outbox[recordKey(t.c, t.id)];
    if (answer.accepted.length) {
      ledger.bumpGen();
      saveLedger();
      file.gen = ledger.link()?.gen ?? file.gen;
    }
    await storage.save(file);
    run.check();
    return conflicts;
  }

  async function seal(run: Run, keys: StoredKeys, changes: PendingChange[]) {
    const sealed: { change: PendingChange; row: PushBody['rows'][number] }[] = [];
    const tooLarge: RecordRef[] = [];
    for (const change of changes) {
      const { c, id, data, deleted, baseSeq } = change;
      const plain = { s: SYNC_SCHEMA, c, id, d: data, with: change.with };
      const row = await sealRow(keys, run.userId, plain, deleted);
      // The server would refuse the whole push for one such row.
      if (row.ciphertext.length > MAX_CIPHERTEXT) tooLarge.push({ c, id });
      else sealed.push({ change, row: { ...row, baseSeq } });
    }
    run.check();
    return { sealed, tooLarge };
  }

  /** Step 5: push what is pending, merging conflicts and trying again. */
  async function pushAll(
    run: Run,
    file: SyncFile,
    keys: StoredKeys,
    approved: Set<string>,
    changed: boolean,
  ): Promise<SyncResult> {
    for (let round = 0; round <= MAX_CONFLICT_ROUNDS; round += 1) {
      const changes = pendingChanges(ledger.records(), file.base);
      const unasked = changes.filter((x) => !(x.deleted && approved.has(recordKey(x.c, x.id))));
      const collections = deletionGuard(unasked, file.base);
      if (collections.length) {
        const keys = changes.filter((x) => x.deleted).map((x) => recordKey(x.c, x.id));
        const count = unasked.filter((x) => x.deleted && collections.includes(x.c)).length;
        return { status: 'confirmDeletions', collections, count, keys };
      }

      const { sealed, tooLarge } = await seal(run, keys, changes);
      let conflicts: PulledRecord[] = [];
      for (let start = 0; start < sealed.length && !conflicts.length; ) {
        let end = start;
        // 200 bytes: the rest of the body around the rows.
        let bytes = 200;
        while (end < sealed.length && end - start < PUSH_ROWS) {
          bytes += JSON.stringify(sealed[end].row).length + 1;
          if (bytes > PUSH_BYTES && end > start) break;
          end += 1;
        }
        conflicts = await send(run, file, sealed.slice(start, end), keys);
        start = end;
      }
      if (!conflicts.length) {
        file.syncedAt = ports.now().toISOString();
        await storage.save(file);
        return { status: 'ok', changed, tooLarge };
      }
      // Whoever got in the way may have changed more than these rows (the other half of a linked
      // pair), so pull again too. A push itself never moves `lastSeq`.
      changed = (await pullAndApply(run, file, keys, conflicts)) || changed;
    }
    return { status: 'retry' };
  }

  async function serverState(run: Run) {
    const state = await transport.getState();
    run.check();
    return state;
  }

  /** Links this ledger to the server copy and starts from an empty base. */
  async function link(
    run: Run,
    state: ServerState,
    keys: StoredKeys,
    mode: 'use' | 'combine',
    quiet: boolean,
  ): Promise<SyncResult> {
    const pulled = await pull(run, keys, 0);
    if (!pulled) throw new Stop({ status: 'retry' });
    const replace = mode === 'use' && pulled.rows.some((t) => !t.deleted);
    run.check();
    const linkId = crypto.randomUUID();
    const file = newFile(run.userId, keys.keyId, state.version, linkId, appVersion);
    file.joining = true;
    ledger.setLink({ linkId, gen: 0 });
    saveLedger();
    await storage.save(file);
    run.check();
    const absent = absentBuiltIns(pulled.rows, replace ? {} : ledger.records());
    const rows = [...pulled.rows, ...absent];
    const changed = await applyPulled(run, file, rows, pulled.head, replace, true);
    // Differences from a device that had nothing of its own are not changes anyone made.
    if (quiet || replace) {
      file.conflicts = [];
      await storage.save(file);
    }
    return pushAll(run, file, keys, new Set(), changed);
  }

  /** A device without a base: download, or ask what to do with its own data. */
  async function join(run: Run, state: ServerState, keys: StoredKeys): Promise<SyncResult> {
    const records = ledger.records();
    if (!hasOwnData(records)) return link(run, state, keys, 'combine', true);
    const pulled = await pull(run, keys, 0);
    if (!pulled) throw new Stop({ status: 'retry' });
    // Nothing on the other side, so there is nothing to choose.
    if (!pulled.rows.some((t) => !t.deleted)) return link(run, state, keys, 'combine', true);
    return { status: 'join', preview: joinPreview(records, pulled.rows) };
  }

  /** Steps 1 and 2: what both a sync and a "Join" need before they can start. */
  async function open(run: Run) {
    const file = await storage.load();
    const keys = await storage.loadKeys();
    run.check();
    if ((file && file.userId !== run.userId) || (keys && keys.userId !== run.userId)) {
      await unlink();
      throw new Stop({ status: 'off' });
    }
    if (!file && !keys) throw new Stop({ status: 'off' });
    saveLedger();
    const state = await serverState(run);
    if (!state) throw new Stop({ status: 'removed' });
    if (state.keyId !== (file ?? keys!).keyId) throw new Stop({ status: 'keyChanged' });
    if (!keys || keys.keyId !== state.keyId) throw new Stop({ status: 'locked' });
    if (state.minSchema > SYNC_SCHEMA) throw new Stop({ status: 'update' });
    return { file, keys, state };
  }

  async function syncRun(run: Run, approved = new Set<string>()): Promise<SyncResult> {
    const { file, keys, state } = await open(run);
    if (!file) return join(run, state, keys);

    foldIncoming(file);
    if (file.joining || !isBaseTrusted(file, run.userId, ledger.link())) {
      // Keys stay: the device joins again.
      await storage.remove();
      await storage.saveKeys(keys);
      ledger.setLink(null);
      return join(run, state, keys);
    }
    if (state.version !== file.keyVersion) {
      ports.passphraseChanged?.();
      file.keyVersion = state.version;
    }
    // The server's database went back in time: combining deletes nothing.
    const newest = Object.values(file.base).reduce((n, e) => Math.max(n, e.seq), file.lastSeq);
    if (!file.rekeyed && state.seq < newest) {
      file.base = {};
      file.outbox = {};
      file.lastSeq = 0;
    }
    if (file.schema !== SYNC_SCHEMA || file.app !== appVersion) {
      file.schema = SYNC_SCHEMA;
      file.app = appVersion;
      file.lastSeq = 0;
    }
    await storage.save(file);
    run.check();

    const changed = await pullAndApply(run, file, keys);
    return pushAll(run, file, keys, approved, changed);
  }

  async function setUpRun(run: Run, passphrase: string): Promise<SyncResult> {
    if (await serverState(run)) return { status: 'exists' };
    saveLedger();
    const { syncKey, keyId } = generateSyncKey();
    const salt = generateBackupSalt();
    const userKey = await deriveUserKey(passphrase, salt, iterations);
    const wrappedKey = await wrapSyncKey(userKey, syncKey, run.userId, keyId);
    const keys = { userId: run.userId, keyId, ...(await deriveSyncKeys(syncKey)) };
    run.check();
    let state: ServerState;
    try {
      state = await transport.putState({
        keyId,
        wrappedKey,
        salt,
        iterations,
        expectedVersion: 0,
      });
    } catch (error) {
      if (statusOf(error) === 409) return { status: 'exists' };
      throw error;
    }
    run.check();
    await storage.remove();
    await storage.saveKeys(keys);
    const linkId = crypto.randomUUID();
    ledger.setLink({ linkId, gen: 0 });
    saveLedger();
    await storage.save(newFile(run.userId, keyId, state.version, linkId, appVersion));
    return syncRun(run);
  }

  async function unwrap(userId: string | number, state: ServerState, passphrase: string) {
    const userKey = await deriveUserKey(passphrase, state.salt, state.iterations);
    try {
      return await unwrapSyncKey(userKey, state.wrappedKey, userId, state.keyId);
    } catch {
      throw new WrongPassphraseError();
    }
  }

  return {
    /** One sync. Network failures and 429 throw: wait `retryDelay` and call again. */
    sync: () => locked((run) => syncRun(run)),

    /** Creates the server copy from this device. */
    setUp: (passphrase: string) => locked((run) => setUpRun(run, passphrase)),

    /** Takes the passphrase: to join, after another key, or after a passphrase change. */
    unlock: (passphrase: string) =>
      locked(async (run) => {
        const state = await serverState(run);
        if (!state) return { status: 'removed' };
        const syncKey = await unwrap(run.userId, state, passphrase);
        const keys = { userId: run.userId, keyId: state.keyId, ...(await deriveSyncKeys(syncKey)) };
        const file = await storage.load();
        run.check();
        if (file && file.userId !== run.userId) await unlink();
        else if (file) {
          if (file.keyId !== state.keyId) {
            foldIncoming(file);
            // The outbox stays: a row sent without an answer may be in the new copy, and
            // forgetting that would undo a deletion made here since.
            Object.assign(file, { keyId: state.keyId, lastSeq: 0, rekeyed: true });
          }
          file.keyVersion = state.version;
          await storage.save(file);
        }
        await storage.saveKeys(keys);
        return syncRun(run);
      }),

    /** The answer to `{ status: 'join' }`. */
    join: (mode: 'use' | 'combine') =>
      locked(async (run) => {
        const { file, keys, state } = await open(run);
        return file ? syncRun(run) : link(run, state, keys, mode, false);
      }),

    /**
     * The answer to `{ status: 'confirmDeletions' }`: delete everywhere, or bring them back. Only
     * the `keys` that were asked about are approved; later deletions are guarded again.
     */
    confirmDeletions: (answer: 'delete' | 'restore', keys: string[] = []) =>
      locked(async (run) => {
        if (answer === 'delete') return syncRun(run, new Set(keys));
        const file = await storage.load();
        run.check();
        if (file) {
          for (const change of pendingChanges(ledger.records(), file.base)) {
            if (change.deleted) delete file.base[recordKey(change.c, change.id)];
          }
          file.lastSeq = 0;
          await storage.save(file);
        }
        return syncRun(run);
      }),

    /** Rewraps the same sync key. Throws `WrongPassphraseError`, or an error with status 409. */
    async changePassphrase(current: string, next: string): Promise<void> {
      await lock(async () => {
        const userId = ports.userId();
        const state = userId === null ? null : await transport.getState();
        if (userId === null || !state) throw new Error('Sync is not set up.');
        const syncKey = await unwrap(userId, state, current);
        const salt = generateBackupSalt();
        const userKey = await deriveUserKey(next, salt, iterations);
        const saved = await transport.putState({
          keyId: state.keyId,
          wrappedKey: await wrapSyncKey(userKey, syncKey, userId, state.keyId),
          salt,
          iterations,
          expectedVersion: state.version,
        });
        const file = await storage.load();
        if (file) await storage.save({ ...file, keyVersion: saved.version });
      });
    },

    /** Forgotten passphrase: deletes the server copy and sets it up again from this device. */
    resetSync: (passphrase: string) =>
      locked(async (run) => {
        // Only from a device that still syncs with this copy: never one somebody else set up since.
        const file = await storage.load();
        if (!file) return { status: 'off' };
        const state = await serverState(run);
        if (state && state.keyId !== file.keyId) return { status: 'keyChanged' };
        // Best effort: take in what the other devices sent before it goes. Not when this device
        // cannot read or keep it, or has to be asked about joining first.
        const taken = await syncRun(run).catch((error) => {
          const status = error instanceof Stop ? error.result.status : null;
          if (['update', 'storage', 'keyChanged', 'locked'].includes(status ?? '')) throw error;
          return null;
        });
        if (taken?.status === 'join') return taken;
        run.check();
        await transport.deleteState();
        run.check();
        await unlink();
        return setUpRun(run, passphrase);
      }),

    /** Turn off on this device, "Not now", sign-out and account deletion. Stops a running sync. */
    async turnOff(): Promise<void> {
      epoch += 1;
      await lock(unlink);
    },

    /** For the status line. */
    async status() {
      const file = await storage.load();
      return {
        on: !!file,
        /** A join whose first pull has not reached the ledger yet. */
        joining: !!file?.joining,
        pending: file ? pendingChanges(ledger.records(), file.base).length : 0,
        conflicts: file?.conflicts ?? [],
        syncedAt: file?.syncedAt,
      };
    },
  };
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;

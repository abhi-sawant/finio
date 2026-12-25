/**
 * Several devices for the engine tests, on the real finance store. There is one store, so each
 * device's ledger is swapped in before it does anything. A device can be offline, lose a reply, or
 * crash at any step: what it had saved stays, everything else is gone.
 */
import { useFinanceStore } from '@/store/useFinanceStore';
import { defaultSettings } from '@/data/defaultData';
import {
  createSyncEngine,
  type StoredKeys,
  type SyncEngine,
  type SyncFile,
  type SyncLedger,
  type SyncPorts,
  type SyncTransport,
} from './engine';
import type { FakeServer } from './fakeServer';
import { storeLedger } from './storeLedger';
import { ledgerToRecords, canonical, type SyncRecords } from './records';

const LEDGER_KEYS = [
  'accounts',
  'transactions',
  'categories',
  'labels',
  'budgets',
  'recurring',
  'templates',
  'goals',
  'goalContributions',
  'people',
  'debtEntries',
  'netWorthSnapshots',
  'loans',
  'loanPrepayments',
  'settings',
  'syncLink',
] as const;

type Snapshot = Record<string, unknown>;

// The store persists on every change; in node there is nowhere to, and nothing here needs it.
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
});

const snapshot = (): Snapshot => {
  const state = useFinanceStore.getState() as unknown as Snapshot;
  return Object.fromEntries(LEDGER_KEYS.map((k) => [k, state[k]]));
};

function emptyLedger(): Snapshot {
  useFinanceStore.getState().resetToDefaults();
  useFinanceStore.setState({ settings: defaultSettings, syncLink: null });
  return snapshot();
}

export class Crash extends Error {}
export class Offline extends Error {}

const active: { device: Device | null } = { device: null };

export class Device {
  online = true;
  userId: number | null = 1;
  appVersion = '1.0.0';
  file: SyncFile | null = null;
  keys: StoredKeys | null = null;
  ledger: Snapshot;
  copies = 0;
  /** The last safety copy. */
  kept: SyncRecords = {};
  passphraseChanges = 0;
  /** The next push is stored by the server but its answer never arrives. */
  loseReply = false;
  /** Crash when this many more port steps have happened. */
  crashIn = Infinity;
  crashed = false;
  /** Called while a request is in the air, as if the user went on editing. */
  duringRequest: (() => void) | null = null;
  /** Called while the safety copy is being written. */
  duringCopy: (() => void) | null = null;
  engine!: SyncEngine;
  private server: FakeServer;

  constructor(server: FakeServer) {
    this.server = server;
    this.stash();
    this.ledger = emptyLedger();
    active.device = null;
    this.restart();
  }

  private stash() {
    if (active.device && active.device !== this) active.device.ledger = snapshot();
  }

  /** Makes this device's ledger the one in the store. */
  use() {
    if (active.device === this) return;
    this.stash();
    useFinanceStore.setState(this.ledger);
    active.device = this;
  }

  /** The ledger as it is, to bring back later with `restoreLedger`. */
  copyLedger(): Snapshot {
    this.use();
    return snapshot();
  }

  restoreLedger(copy: Snapshot) {
    this.use();
    useFinanceStore.setState(copy);
  }

  records(): SyncRecords {
    this.use();
    return ledgerToRecords(useFinanceStore.getState());
  }

  private step(undo?: () => void) {
    this.crashIn -= 1;
    if (this.crashIn > 0 && !this.crashed) return;
    this.crashed = true;
    undo?.();
    throw new Crash('crashed');
  }

  /** As after the app is opened again. */
  restart() {
    this.crashed = false;
    this.crashIn = Infinity;
    this.engine = createSyncEngine(this.ports());
  }

  private ports(): SyncPorts {
    const real = storeLedger(async () => {
      this.copies += 1;
      this.kept = this.records();
      this.duringCopy?.();
    });
    // A ledger change that the app dies during is not on disk.
    const write = <T>(change: () => T): T => {
      this.use();
      const before = snapshot();
      const result = change();
      this.step(() => useFinanceStore.setState(before));
      return result;
    };
    const ledger: SyncLedger = {
      ...real,
      records: () => this.records(),
      link: () => (this.use(), real.link()),
      setLink: (link) => write(() => real.setLink(link)),
      bumpGen: () => write(() => real.bumpGen()),
      apply: (pulled, base, joining) => write(() => real.apply(pulled, base, joining)),
      replace: (pulled) => write(() => real.replace(pulled)),
    };

    const request = async <T>(send: () => Promise<T>, loseReply = false): Promise<T> => {
      this.step();
      if (!this.online) throw new Offline('offline');
      this.duringRequest?.();
      const answer = await send();
      this.use();
      if (loseReply) throw new Offline('reply lost');
      this.step();
      return answer;
    };
    const server = this.server.transport;
    const transport: SyncTransport = {
      getState: () => request(() => server.getState()),
      putState: (body) => request(() => server.putState(body)),
      deleteState: () => request(() => server.deleteState()),
      pull: (since, from, limit) => request(() => server.pull(since, from, limit)),
      push: (body) => {
        const lose = this.loseReply;
        this.loseReply = false;
        return request(() => server.push(body), lose);
      },
    };

    return {
      transport,
      ledger,
      storage: {
        load: async () => (this.step(), structuredClone(this.file)),
        save: async (file) => {
          this.step();
          this.file = structuredClone(file);
        },
        loadKeys: async () => (this.step(), this.keys),
        saveKeys: async (keys) => {
          this.step();
          this.keys = keys;
        },
        remove: async () => {
          this.step();
          this.file = null;
          this.keys = null;
        },
      },
      userId: () => this.userId,
      now: () => new Date(),
      appVersion: this.appVersion,
      passphraseChanged: () => (this.passphraseChanges += 1),
      iterations: 1000,
    };
  }
}

/** A device's records in one comparable string. */
export function fingerprint(device: Device): string {
  return canonical(
    Object.fromEntries(Object.entries(device.records()).map(([key, r]) => [key, r.data])),
  );
}

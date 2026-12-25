/**
 * When a sync runs, how long to wait after a failure and what came of the last run
 * (spec/sync-ui.md section 4). No DOM and no storage: everything comes in as a port, so it runs in
 * node with fake timers.
 */
import {
  retryDelay,
  WrongPassphraseError,
  type SyncResult,
  type SyncEngine,
  type RecordCounts,
} from './engine';
import type { Conflict, RecordRef } from './merge';

export const CHANGE_DELAY = 2000;
export const TIMER_DELAY = 45_000;

/** A request the server never answered, or one whose answer was not Finio's. */
export class NoAnswerError extends Error {
  constructor(message = 'No answer from the server.') {
    super(message);
    this.name = 'NoAnswerError';
  }
}

/** A run's answer, or what it threw. */
export type Outcome =
  | SyncResult
  | { status: 'expired' | 'offline' | 'busy' | 'full' | 'failed' | 'unsupported' };

export type OutcomeStatus = Outcome['status'];

export type Trigger = 'start' | 'change' | 'timer' | 'return' | 'online' | 'retry' | 'now';

export function classify(error: unknown): Outcome {
  const { status, name } = (error ?? {}) as { status?: unknown; name?: string };
  if (status === 401) return { status: 'expired' };
  if (status === 429) return { status: 'busy' };
  if (status === 413) return { status: 'full' };
  if (typeof status === 'number') return { status: 'failed' };
  if (name === 'NoAnswerError') return { status: 'offline' };
  if (name === 'QuotaExceededError') return { status: 'storage' };
  return { status: 'failed' };
}

/** These count towards the backoff. */
const FAILED = new Set<OutcomeStatus>(['offline', 'busy', 'full', 'failed', 'retry', 'storage']);
/** No change or timer runs: nothing changes until the user or the server does something. */
const PAUSED = new Set<OutcomeStatus>([
  'join',
  'locked',
  'keyChanged',
  'removed',
  'update',
  'unsupported',
]);
/** The user has to do something about these. */
export const ATTENTION = new Set<OutcomeStatus>([
  'expired',
  'join',
  'confirmDeletions',
  'locked',
  'keyChanged',
  'removed',
  'update',
  'storage',
  'full',
]);

export interface SyncState {
  running: boolean;
  /** This device syncs, or is waiting for the user before it can. */
  linked: boolean;
  last: Outcome | null;
  pending: number;
  conflicts: Conflict[];
  syncedAt?: string;
  tooLarge: RecordRef[];
}

export const initialSyncState: SyncState = {
  running: false,
  linked: false,
  last: null,
  pending: 0,
  conflicts: [],
  tooLarge: [],
};

export type JoinCounts = RecordCounts;

export interface ControllerPorts {
  sync: SyncEngine['sync'];
  turnOff: SyncEngine['turnOff'];
  status(): Promise<Omit<Awaited<ReturnType<SyncEngine['status']>>, 'joining'>>;
  /** A sync file or keys are stored. Must not touch storage when signed out. */
  linked(): Promise<boolean>;
  /** Loaded, set up, signed in and the session still good. */
  ready(): boolean;
  visible(): boolean;
  /** Cancels requests in the air. */
  abort(): void;
  publish(state: SyncState): void;
  /** A second look at an answer before it is shown (a 404 may mean an older server). */
  review?(outcome: Outcome): Promise<Outcome>;
  /** An automatic run entered a state that needs the user; once per state per app start. */
  attention?(status: OutcomeStatus): void;
  /** The ledger changed while a run was going, so something may be due. */
  afterChange?(): void;
}

export function createSyncController(ports: ControllerPorts) {
  let state: SyncState = initialSyncState;
  /** Goes up when what is running no longer matters: turned off, another account. */
  let generation = 0;
  let active = 0;
  let queued: Trigger | null = null;
  let dirty = false;
  let started = false;
  let stopped = false;
  let failures = 0;
  let waitUntil = 0;
  let throttled = false;
  const told = new Set<OutcomeStatus>();
  let changeTimer: ReturnType<typeof setTimeout> | undefined;
  let nextTimer: ReturnType<typeof setTimeout> | undefined;

  const publish = (patch: Partial<SyncState> = {}) => {
    state = { ...state, ...patch, running: active > 0 };
    ports.publish(state);
  };

  const clearTimers = () => {
    clearTimeout(changeTimer);
    clearTimeout(nextTimer);
  };

  const forget = () => {
    failures = 0;
    waitUntil = 0;
    throttled = false;
    dirty = false;
  };

  /** What is stored, or null when it cannot be read. */
  async function read() {
    try {
      const linked = await ports.linked();
      if (!linked) return { linked, pending: 0, conflicts: [], syncedAt: undefined };
      const { pending, conflicts, syncedAt } = await ports.status();
      return { linked, pending, conflicts, syncedAt };
    } catch {
      return null;
    }
  }

  async function refresh() {
    const of = generation;
    const stored = await read();
    if (stored && of === generation) publish(stored);
  }

  function schedule() {
    clearTimeout(nextTimer);
    if (stopped || active || !state.linked || !ports.ready()) return;
    if (state.last && (PAUSED.has(state.last.status) || state.last.status === 'expired')) return;
    if (failures) {
      nextTimer = setTimeout(() => void request('retry'), Math.max(0, waitUntil - Date.now()));
    } else if (ports.visible()) {
      nextTimer = setTimeout(() => void request('timer'), TIMER_DELAY);
    }
  }

  /** Records one answer. `outcome` null: only look at what is stored. */
  async function settle(outcome: Outcome | null, of: number, automatic: boolean) {
    const stored = of === generation ? await read() : null;
    active -= 1;
    if (of !== generation) {
      publish();
      drain();
      return;
    }
    const patch: Partial<SyncState> = { ...stored };
    if (outcome && outcome.status !== 'aborted') {
      const { status } = outcome;
      if (status === 'off' || status === 'signedOut') {
        patch.last = null;
        patch.tooLarge = [];
        forget();
      } else {
        patch.last = outcome;
        if (outcome.status === 'ok') patch.tooLarge = outcome.tooLarge;
        if (FAILED.has(status)) {
          failures += 1;
          throttled = status === 'busy';
          waitUntil = Date.now() + retryDelay(failures, throttled ? 429 : undefined);
        } else {
          failures = 0;
          waitUntil = 0;
          throttled = false;
        }
      }
    }
    publish(patch);
    if (automatic && outcome && ATTENTION.has(outcome.status) && !told.has(outcome.status)) {
      told.add(outcome.status);
      ports.attention?.(outcome.status);
    }
    if (dirty && !active) {
      dirty = false;
      if (state.linked) {
        ports.afterChange?.();
        if (state.pending) changed();
      }
    }
    drain();
  }

  function drain() {
    if (active) return;
    const next = queued;
    queued = null;
    if (next) void request(next);
    else schedule();
  }

  async function run() {
    const of = generation;
    active += 1;
    clearTimeout(nextTimer);
    publish();
    let outcome: Outcome;
    try {
      outcome = await ports.sync();
    } catch (error) {
      outcome = classify(error);
    }
    outcome = (await ports.review?.(outcome).catch(() => outcome)) ?? outcome;
    await settle(outcome, of, true);
  }

  async function request(trigger: Trigger): Promise<void> {
    if (stopped || !ports.ready()) return;
    if (active) {
      // One more run is enough, whatever asked; "Sync now" keeps its right to skip the wait.
      if (queued !== 'now' && queued !== 'start') queued = trigger;
      return;
    }
    if (trigger === 'start') started = true;
    else if (trigger !== 'now') {
      if (!state.linked) {
        // Another window may have turned sync on since this one looked.
        if (trigger !== 'return' && trigger !== 'online') return;
        await refresh();
        if (!state.linked || active) return;
      }
      const automatic = trigger === 'change' || trigger === 'timer' || trigger === 'retry';
      if (automatic && state.last && PAUSED.has(state.last.status)) return schedule();
      if (Date.now() < waitUntil) {
        const skips = !throttled && (trigger === 'return' || trigger === 'online');
        if (!skips) return schedule();
      }
      if (trigger === 'timer' && !ports.visible()) return;
    }
    await run();
  }

  /** The ledger changed. */
  function changed() {
    if (active) {
      dirty = true;
      return;
    }
    clearTimeout(changeTimer);
    if (stopped || !state.linked) return;
    changeTimer = setTimeout(() => {
      void refresh().then(() => request('change'));
    }, CHANGE_DELAY);
  }

  /** The app start run, once it can be made. */
  function wake() {
    if (!started) void request('start');
    else schedule();
    // No run while the session is expired, and the screens still have to know sync is on.
    if (!started) void refresh();
  }

  return {
    start() {
      stopped = false;
      wake();
    },

    stop() {
      stopped = true;
      clearTimers();
    },

    wake,
    changed,
    refresh,

    /** The app or tab became visible, or stopped being. */
    visibility() {
      if (ports.visible()) void request('return');
      else clearTimeout(nextTimer);
    },

    online() {
      failures = 0;
      if (!throttled) waitUntil = 0;
      void request('online');
    },

    syncNow: () => request('now'),

    /** Signed in, signed out, or a new token. */
    account() {
      generation += 1;
      clearTimers();
      queued = null;
      started = false;
      forget();
      publish({ ...initialSyncState });
      wake();
    },

    /**
     * An engine call made from a screen. Its answer is recorded like a run's; what it throws is
     * passed on, and also recorded when the device ended up linked.
     */
    async perform<T extends SyncResult | void>(action: () => Promise<T>): Promise<T> {
      const of = generation;
      active += 1;
      clearTimers();
      publish();
      let result: T;
      try {
        result = await action();
      } catch (error) {
        const linked = await ports.linked().catch(() => false);
        // A wrong passphrase, or another device changing it first, says nothing about sync.
        const keep =
          linked &&
          !(error instanceof WrongPassphraseError) &&
          (error as { status?: number } | null)?.status !== 409;
        await settle(keep ? classify(error) : null, of, false);
        throw error;
      }
      let outcome: Outcome | null = result ? (result as SyncResult) : null;
      if (outcome) outcome = (await ports.review?.(outcome).catch(() => outcome)) ?? outcome;
      await settle(outcome, of, false);
      return result;
    },

    async turnOff() {
      generation += 1;
      clearTimers();
      queued = null;
      ports.abort();
      try {
        await ports.turnOff();
      } finally {
        forget();
        publish({ ...initialSyncState });
        await refresh();
        schedule();
      }
    },
  };
}

export type SyncController = ReturnType<typeof createSyncController>;

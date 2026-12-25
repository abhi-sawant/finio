import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHANGE_DELAY,
  classify,
  createSyncController,
  NoAnswerError,
  TIMER_DELAY,
  type ControllerPorts,
  type SyncState,
} from './controller';
import { WrongPassphraseError, type SyncResult } from './engine';

const OK: SyncResult = { status: 'ok', changed: false, tooLarge: [] };

function setup(overrides: Partial<ControllerPorts> = {}) {
  const env = { linked: true, ready: true, visible: true, pending: 0, state: {} as SyncState };
  const sync = vi.fn<() => Promise<SyncResult>>().mockResolvedValue(OK);
  const attention = vi.fn();
  const afterChange = vi.fn();
  const turnOff = vi.fn(async () => {
    env.linked = false;
  });
  const controller = createSyncController({
    sync,
    turnOff,
    status: async () => ({ on: env.linked, pending: env.pending, conflicts: [], syncedAt: 'x' }),
    linked: async () => env.linked,
    ready: () => env.ready,
    visible: () => env.visible,
    abort: vi.fn(),
    publish: (state) => (env.state = state),
    attention,
    afterChange,
    ...overrides,
  });
  return { env, sync, attention, afterChange, turnOff, controller };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const refuse = (status: number) => Object.assign(new Error('no'), { status });

beforeEach(() => vi.useFakeTimers({ now: 0 }));
afterEach(() => vi.useRealTimers());

describe('when a run happens', () => {
  it('runs once at start, then every 45 s while visible', async () => {
    const { sync, controller } = setup();
    controller.start();
    await pass(0);
    expect(sync).toHaveBeenCalledTimes(1);
    await pass(TIMER_DELAY - 1);
    expect(sync).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('starts once however often it is mounted', async () => {
    const { sync, controller } = setup();
    controller.start();
    controller.stop();
    controller.start();
    await pass(0);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('waits until it may, then makes the start run', async () => {
    const { env, sync, controller } = setup();
    env.ready = false;
    controller.start();
    await pass(TIMER_DELAY * 2);
    expect(sync).not.toHaveBeenCalled();
    env.ready = true;
    controller.wake();
    await pass(0);
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('a device that never turned sync on asks once and then stays quiet', async () => {
    const { env, sync, controller, attention } = setup();
    env.linked = false;
    sync.mockResolvedValue({ status: 'off' });
    controller.start();
    await pass(0);
    controller.changed();
    controller.online();
    controller.visibility();
    await pass(TIMER_DELAY * 3);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(attention).not.toHaveBeenCalled();
    expect(env.state.last).toBeNull();
  });

  it('has no timer while hidden, and runs on return', async () => {
    const { env, sync, controller } = setup();
    controller.start();
    await pass(0);
    env.visible = false;
    controller.visibility();
    await pass(TIMER_DELAY * 3);
    expect(sync).toHaveBeenCalledTimes(1);
    env.visible = true;
    controller.visibility();
    await pass(0);
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('debounces changes', async () => {
    const { sync, controller } = setup();
    controller.start();
    await pass(0);
    controller.changed();
    await pass(CHANGE_DELAY - 1);
    controller.changed();
    await pass(CHANGE_DELAY - 1);
    expect(sync).toHaveBeenCalledTimes(1);
    await pass(1);
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('never runs two at once, and queues one more', async () => {
    const { sync, controller } = setup();
    let release!: () => void;
    sync.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve(OK))));
    controller.start();
    await pass(0);
    void controller.syncNow();
    void controller.syncNow();
    expect(sync).toHaveBeenCalledTimes(1);
    release();
    await pass(0);
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('runs again for a change made during a run only when something is waiting', async () => {
    for (const pending of [0, 1]) {
      const { env, sync, controller, afterChange } = setup();
      sync.mockImplementationOnce(async () => {
        controller.changed();
        env.pending = pending;
        return OK;
      });
      controller.start();
      await pass(CHANGE_DELAY);
      expect(afterChange).toHaveBeenCalledTimes(1);
      expect(sync).toHaveBeenCalledTimes(1 + pending);
      controller.stop();
    }
  });
});

describe('failures', () => {
  it('backs off, and changes and timers wait it out', async () => {
    const { sync, controller } = setup();
    sync.mockRejectedValue(new NoAnswerError());
    controller.start();
    await pass(0);
    controller.changed();
    await pass(CHANGE_DELAY);
    expect(sync).toHaveBeenCalledTimes(1);
    await pass(5000 - CHANGE_DELAY);
    expect(sync).toHaveBeenCalledTimes(2);
    await pass(9999);
    expect(sync).toHaveBeenCalledTimes(2);
    await pass(1);
    expect(sync).toHaveBeenCalledTimes(3);
  });

  it('return and reconnect skip the wait, but after 429 only Sync now does', async () => {
    const { env, sync, controller } = setup();
    sync.mockRejectedValueOnce(new NoAnswerError()).mockRejectedValue(refuse(429));
    controller.start();
    await pass(0);
    controller.visibility();
    await pass(0);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(env.state.last?.status).toBe('busy');
    controller.visibility();
    controller.online();
    await pass(59_999);
    expect(sync).toHaveBeenCalledTimes(2);
    await controller.syncNow();
    expect(sync).toHaveBeenCalledTimes(3);
  });

  it.each(['join', 'locked', 'keyChanged', 'removed', 'update'] as const)(
    '%s: no timer or change runs, and says so once',
    async (status) => {
      const { sync, controller, attention } = setup();
      const result =
        status === 'join'
          ? { status, preview: { local: {}, synced: {}, duplicates: 0 } }
          : { status };
      sync.mockResolvedValue(result as SyncResult);
      controller.start();
      await pass(0);
      controller.changed();
      await pass(TIMER_DELAY * 2);
      expect(sync).toHaveBeenCalledTimes(1);
      controller.visibility();
      await pass(0);
      expect(sync).toHaveBeenCalledTimes(2);
      expect(attention).toHaveBeenCalledTimes(1);
    },
  );

  it('after 401 nothing runs until the account changes', async () => {
    const { env, sync, controller } = setup();
    sync.mockImplementationOnce(async () => {
      env.ready = false;
      throw refuse(401);
    });
    controller.start();
    await pass(TIMER_DELAY * 3);
    expect(sync).toHaveBeenCalledTimes(1);
    expect(env.state.last?.status).toBe('expired');
    env.ready = true;
    void controller.syncNow();
    await pass(0);
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('names what went wrong', () => {
    expect(classify(refuse(413)).status).toBe('full');
    expect(classify(refuse(500)).status).toBe('failed');
    expect(classify(new NoAnswerError()).status).toBe('offline');
    expect(classify(Object.assign(new Error(), { name: 'QuotaExceededError' })).status).toBe(
      'storage',
    );
    expect(classify(undefined).status).toBe('failed');
  });
});

describe('second looks', () => {
  it('reviews what a run threw as well as what it answered', async () => {
    const { env, sync, attention, controller } = setup({
      // A 401 for the token from before a password change.
      review: async (outcome) => (outcome.status === 'expired' ? { status: 'aborted' } : outcome),
    });
    sync.mockRejectedValueOnce(refuse(401));
    controller.start();
    await pass(0);
    expect(env.state.last).toBeNull();
    expect(attention).not.toHaveBeenCalled();
    await pass(TIMER_DELAY);
    expect(env.state.last).toEqual(OK);
  });

  it('does not record a passphrase another device changed first as a failure', async () => {
    const { env, controller } = setup();
    controller.start();
    await pass(0);
    await expect(controller.perform(() => Promise.reject(refuse(409)))).rejects.toThrow('no');
    expect(env.state.last).toEqual(OK);
  });

  it('knows sync is on while no run can be made', async () => {
    const { env, sync, controller } = setup();
    env.ready = false;
    controller.start();
    await pass(0);
    expect(sync).not.toHaveBeenCalled();
    expect(env.state.linked).toBe(true);
  });
});

describe('screens', () => {
  it('records what an action answers without a toast', async () => {
    const { env, controller, attention } = setup();
    await controller.perform(async () => ({ status: 'locked' }) as SyncResult);
    expect(env.state.last?.status).toBe('locked');
    expect(env.state.running).toBe(false);
    expect(attention).not.toHaveBeenCalled();
  });

  it('passes on what an action throws; a wrong passphrase is not a sync failure', async () => {
    const { env, controller } = setup();
    await expect(
      controller.perform(async () => {
        throw new WrongPassphraseError();
      }),
    ).rejects.toThrow(WrongPassphraseError);
    expect(env.state.last).toBeNull();
    await expect(
      controller.perform(async () => {
        throw refuse(500);
      }),
    ).rejects.toThrow();
    expect(env.state.last).toEqual({ status: 'failed' });
  });

  it('turning off drops the answer of the run in the air', async () => {
    const { env, sync, controller } = setup();
    let release!: () => void;
    sync.mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve({ status: 'removed' }))),
    );
    controller.start();
    await pass(0);
    await controller.turnOff();
    release();
    await pass(TIMER_DELAY);
    expect(env.state.linked).toBe(false);
    expect(env.state.last).toBeNull();
    expect(env.state.running).toBe(false);
    expect(sync).toHaveBeenCalledTimes(1);
  });
});

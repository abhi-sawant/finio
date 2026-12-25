import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSyncStore, type SyncScope } from '@/store/useSyncStore';
import { withSyncScope } from './syncScope';

const sync = vi.hoisted(() => {
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  } as unknown as Storage;
  return { isSyncOn: vi.fn(), turnOffSync: vi.fn() };
});
vi.mock('./sync', () => sync);

beforeEach(() => {
  vi.clearAllMocks();
  sync.isSyncOn.mockReturnValue(true);
  useSyncStore.setState({ dialog: null });
});

const answer = (scope: SyncScope) => {
  const { dialog } = useSyncStore.getState();
  if (dialog?.kind === 'scope') dialog.resolve(scope);
};

describe('this device or every device', () => {
  it('runs straight away with sync off', async () => {
    sync.isSyncOn.mockReturnValue(false);
    const action = vi.fn();
    expect(await withSyncScope(action)).toBe(true);
    expect(action).toHaveBeenCalled();
    expect(useSyncStore.getState().dialog).toBeNull();
  });

  it.each([
    ['device', 1, 1],
    ['every', 0, 1],
    ['cancel', 0, 0],
  ] as const)('%s', async (scope, turnedOff, ran) => {
    const action = vi.fn();
    const done = withSyncScope(action);
    answer(scope);
    expect(await done).toBe(ran === 1);
    expect(sync.turnOffSync).toHaveBeenCalledTimes(turnedOff);
    expect(action).toHaveBeenCalledTimes(ran);
    expect(useSyncStore.getState().dialog).toBeNull();
  });

  it('leaves the dialog that took the question’s place', async () => {
    const action = vi.fn();
    const done = withSyncScope(action);
    useSyncStore.getState().open({ kind: 'conflicts' });
    expect(await done).toBe(false);
    expect(action).not.toHaveBeenCalled();
    expect(useSyncStore.getState().dialog).toEqual({ kind: 'conflicts' });
  });
});

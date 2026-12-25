import { describe, expect, it, vi } from 'vitest';
import { useSyncStore } from './useSyncStore';

describe('the scope question', () => {
  it('is cancelled when another dialog takes its place or it is closed', () => {
    const first = vi.fn();
    useSyncStore.getState().open({ kind: 'scope', resolve: first });
    useSyncStore.getState().open({ kind: 'passphrase' });
    expect(first).toHaveBeenCalledWith('cancel');

    const second = vi.fn();
    useSyncStore.getState().open({ kind: 'scope', resolve: second });
    useSyncStore.getState().close();
    expect(second).toHaveBeenCalledWith('cancel');
    expect(useSyncStore.getState().dialog).toBeNull();
  });
});

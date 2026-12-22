import { describe, expect, it } from 'vitest';
import { shouldReloadForChunk } from './chunkReload';

describe('shouldReloadForChunk', () => {
  it('reloads once, then gives up until the window has passed', () => {
    expect(shouldReloadForChunk(null, 1_000_000)).toBe(true);
    expect(shouldReloadForChunk('1000000', 1_005_000)).toBe(false);
    expect(shouldReloadForChunk('1000000', 1_031_000)).toBe(true);
    expect(shouldReloadForChunk('junk', 1_000_000)).toBe(true);
  });
});

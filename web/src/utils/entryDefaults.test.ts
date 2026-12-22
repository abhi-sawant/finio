import { describe, expect, it } from 'vitest';
import { shortList } from './entryDefaults';

const rows = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
const ids = (list: { id: string }[]) => list.map((r) => r.id).join('');

describe('shortList', () => {
  it('puts the most used first and fills up in the list order', () => {
    expect(ids(shortList(rows, ['d'], [], 3))).toBe('dab');
  });
  it('always shows what is selected', () => {
    expect(ids(shortList(rows, ['d'], ['e'], 3))).toBe('dae');
    expect(ids(shortList(rows, ['d'], ['e', 'd', 'a', 'b', 'c'], 3))).toBe('dabce');
  });
  it('never hides a single row', () => {
    expect(ids(shortList(rows, ['d'], [], 4))).toBe('abcde');
  });
});

import { describe, expect, it } from 'vitest';
import { ago, statusView, type StatusInput } from './status';
import { ledgerChanged } from './changes';
import { newPassphraseError, syncErrorMessage } from './errors';
import { NoAnswerError } from './controller';
import { WrongPassphraseError } from './engine';
import { describeRecord, recordPath, typeList } from './describe';
import type { LedgerData } from './records';
import { useFinanceStore } from '@/store/useFinanceStore';

const now = new Date('2026-12-24T12:00:00+05:30');
const before = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
const input = (patch: Partial<StatusInput> = {}): StatusInput => ({
  running: false,
  online: true,
  unsupported: false,
  expired: false,
  last: { status: 'ok', changed: false, tooLarge: [] },
  pending: 0,
  syncedAt: before(3),
  now,
  ...patch,
});

describe('statusView', () => {
  it('reads as spec/sync-ui.md section 3', () => {
    expect(statusView(input()).title).toBe('Up to date · 3 min ago');
    expect(statusView(input({ pending: 1 }))).toMatchObject({
      title: '1 change waiting',
      second: 'Last synced 3 min ago',
    });
    expect(statusView(input({ online: false, pending: 2 })).title).toBe(
      'Offline, 2 changes waiting',
    );
    expect(statusView(input({ running: true })).title).toBe('Syncing…');
    expect(statusView(input({ last: { status: 'failed' }, pending: 2 })).second).toBe(
      'Trying again soon. 2 changes waiting.',
    );
    expect(
      statusView(
        input({ last: { status: 'confirmDeletions', collections: [], count: 1, keys: [] } }),
      ).second,
    ).toBe("1 deletion hasn't synced.");
  });

  it('puts an unsupported server and an expired session first', () => {
    const locked = { last: { status: 'locked' as const } };
    expect(statusView(input(locked)).action).toBe('passphrase');
    expect(statusView(input({ ...locked, expired: true })).action).toBe('signIn');
    expect(statusView(input({ ...locked, expired: true, unsupported: true })).title).toBe(
      "This server doesn't support sync.",
    );
  });

  it('says how long ago', () => {
    expect(ago(before(0), now)).toBe('just now');
    expect(ago(before(59), now)).toBe('59 min ago');
    expect(ago(before(125), now)).toBe('2 hr ago');
    expect(ago(before(3 * 24 * 60), now)).toContain('21 Dec 2026');
  });
});

describe('records', () => {
  const state = {
    ...useFinanceStore.getState(),
    categories: [{ id: 'food', name: 'Food' }],
    transactions: [{ id: 't1', note: '', categoryId: 'food', amount: 450.5 }],
  } as unknown as LedgerData;

  it('names a record and says where it is', () => {
    expect(describeRecord(state, { c: 'transactions', id: 't1' }, false)).toBe('Food · ₹450.50');
    expect(describeRecord(state, { c: 'transactions', id: 'gone' }, false)).toBe('Deleted record');
    expect(describeRecord(state, { c: 'settings', id: 'shared' }, false)).toBe('Shared settings');
    expect(recordPath(state, { c: 'transactions', id: 't1' })).toBe('/edit-transaction/t1');
    expect(recordPath(state, { c: 'transactions', id: 'gone' })).toBe('/transactions');
    expect(typeList(['accounts', 'transactions', 'budgets'])).toBe(
      'accounts, transactions and budgets',
    );
  });

  it('notices changes to what sync carries, and nothing else', () => {
    expect(ledgerChanged(state, state)).toBe(false);
    expect(ledgerChanged({ ...state, budgets: [] }, state)).toBe(true);
    const settings = (patch: object) => ({ ...state, settings: { ...state.settings, ...patch } });
    expect(ledgerChanged(settings({ hideAmounts: true }), state)).toBe(false);
    expect(ledgerChanged(settings({ monthStartDay: 25 }), state)).toBe(true);
  });
});

describe('dialog errors', () => {
  it('uses the spec wording', () => {
    expect(syncErrorMessage(new WrongPassphraseError())).toBe('Incorrect passphrase');
    expect(syncErrorMessage(new NoAnswerError())).toMatch(/^Can't reach the Finio server/);
    expect(syncErrorMessage(Object.assign(new Error('x'), { status: 429 }))).toMatch(/^Too many/);
    expect(syncErrorMessage(Object.assign(new Error('Server says'), { status: 500 }))).toBe(
      'Server says',
    );
    expect(syncErrorMessage(new TypeError('boom'))).toBe('Something went wrong. Please try again.');
    expect(newPassphraseError('short', 'short')).toBe('Use at least 8 characters');
    expect(newPassphraseError('long enough', 'different')).toBe("Those didn't match. Try again.");
    expect(newPassphraseError('long enough', 'long enough')).toBeNull();
  });
});

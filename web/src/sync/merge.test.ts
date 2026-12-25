import { describe, expect, it } from 'vitest';
import { mergeScenarios } from '@/spec/fixtures/sync.fixture';
import { MISC_CATEGORY_ID } from '@/data/defaultData';
import { sharedId } from '@/utils/sharedId';
import { mergeSync, pendingChanges } from './merge';
import { recordKey, type SyncRecords } from './records';

/** The ledger's records and the base after a scenario's merge. */
function run(name: string) {
  const s = mergeScenarios[name];
  const merged = mergeSync(s.current, s.base, s.pulled);
  const after: SyncRecords = { ...s.current };
  for (const { c, id } of merged.removals) delete after[recordKey(c, id)];
  for (const u of merged.upserts) after[recordKey(u.c, u.id)] = u;
  const row = (key: string) => after[key]?.data as Record<string, unknown> | undefined;
  const pending = pendingChanges(after, merged.base).map(
    (p) => `${p.deleted ? '-' : '+'}${p.c}:${p.id}`,
  );
  return { ...merged, after, row, pending };
}

describe('sharedId', () => {
  it('is the RFC 4122 UUIDv5 of the name', async () => {
    const { createHash } = await import('node:crypto');
    for (const name of ['', 'snapshot:2026-09', 'x'.repeat(200)]) {
      const namespace = Buffer.from('8f6e2c1a4b7d4e0a9c352d1f6a8b9e47', 'hex');
      const h = createHash('sha1').update(namespace).update(name).digest();
      h[6] = (h[6] & 0x0f) | 0x50;
      h[8] = (h[8] & 0x3f) | 0x80;
      expect(sharedId(name).replaceAll('-', '')).toBe(h.subarray(0, 16).toString('hex'));
    }
  });
});

describe('mergeSync', () => {
  it('takes, keeps or drops by what changed since the base', () => {
    expect(run('unchangedTakesPulled').row('transactions:t1')?.note).toBe('n');
    expect(run('unchangedTakesTombstone').removals).toEqual([{ c: 'transactions', id: 't1' }]);
    expect(run('pulledEqualsBaseKeepsLocal').pending).toEqual(['+transactions:t1']);
    expect(run('sameOnBothSides').pending).toEqual([]);
    expect(run('deletedOnBothSides').pending).toEqual([]);
  });

  it('lets a change beat a deletion, except a generated one', () => {
    expect(run('localChangeBeatsDeletion').pending).toEqual(['+transactions:t1']);
    expect(run('pulledChangeBeatsDeletion').row('transactions:t1')?.note).toBe('theirs');
    expect(run('generatedFieldsLoseToDeletion').after).toEqual({});
    expect(run('localDeletionBeatsGeneratedFields').pending).toEqual(['-recurring:r1']);
    expect(run('archivedByGeneratorLosesToDeletion').after).toEqual({});
    expect(Object.keys(run('ruleDeletionRemovesUnsyncedPosts').after).sort()).toEqual([
      'goals:g1',
      'transactions:by-hand',
    ]);
  });

  it('does not wind back a rule that comes back from a deletion', () => {
    for (const name of [
      'staleRuleEditKeepsThePositionOfTheDeletion',
      'revivedRuleKeepsThePositionItWasDeletedAt',
    ]) {
      const { row, pending } = run(name);
      expect(row('recurring:r1')).toMatchObject({
        note: 'edited',
        occurrenceCount: 3,
        lastRunDate: '2026-11-01T00:00:00.000Z',
      });
      expect(pending).toEqual(['+recurring:r1']);
    }
  });

  it('handles records without a base entry', () => {
    expect(run('newRecordAdded').upserts).toHaveLength(1);
    expect(run('newTombstoneRecorded').base['transactions:t1'].deleted).toBe(true);
    expect(run('noBaseBothLivePulledWins').conflicts).toEqual([{ c: 'transactions', id: 't1' }]);
    expect(run('noBaseSharedIdTombstoneWins').after).toEqual({});
    expect(run('noBaseBuiltInTombstoneWins').after).toEqual({});
    expect(run('noBaseHandMadeIsKept').pending).toEqual(['+transactions:t1']);
    expect(run('pulledTwiceHighestSeqCounts').row('transactions:t1')?.note).toBe('new');
    expect(run('settingsJoin').row('settings:shared')?.monthStartDay).toBe(25);
  });

  it('merges field by field', () => {
    expect(run('differentFieldsBothKept').row('transactions:t1')).toMatchObject({
      note: 'mine',
      merchant: 'Shop',
    });
    expect(run('sameFieldPulledWins').row('transactions:t1')?.note).toBe('theirs');
    expect(run('sameFieldPulledWins').conflicts).toHaveLength(1);
    expect(run('moneyGroupMovesTogether').row('transactions:t1')).toMatchObject({
      amount: 100,
      categoryId: 'cat-2',
    });
    expect(run('ruleProgressTakesTheFurther').row('recurring:r1')?.occurrenceCount).toBe(3);
    expect(run('ruleProgressTakesTheFurther').conflicts).toEqual([]);
    expect(run('loanTermsMoveTogether').row('loans:l1')).toMatchObject({
      name: 'Bike',
      principal: 100000,
      interestRate: 10,
    });
    expect(run('labelAndTickSets').row('transactions:t1')).toMatchObject({
      labels: ['lbl-1', 'lbl-4', 'lbl-3'],
      clearedFor: ['a1'],
    });
    expect(run('staleTickDropped').row('transactions:t1')?.clearedFor).toBeUndefined();
    expect(run('valuationsByDate').row('accounts:i1')?.investment).toEqual({
      kind: 'gold',
      valuations: [
        { date: '2026-01-01T00:00:00.000Z', value: 12 },
        { date: '2026-03-01T00:00:00.000Z', value: 30 },
        { date: '2026-04-01T00:00:00.000Z', value: 40 },
      ],
    });
  });

  it('repairs linked pairs, parents and categories', () => {
    expect(run('linkedPairKeptFromPulledEdit').after['debtEntries:d1']).toBeDefined();
    expect(run('linkedPairKeptFromLocalEdit').pending).toEqual([
      '+transactions:t1',
      '+debtEntries:d1',
    ]);
    expect(Object.keys(run('accountRevivedWithItsRows').after).sort()).toEqual([
      'accounts:a1',
      'loanPrepayments:lp1',
      'loans:l1',
      'recurring:r1',
      'transactions:t1',
      'transactions:t2',
    ]);
    expect(run('pendingAccountDeletionRevived').pending).toEqual([]);
    expect(Object.keys(run('absentParentIsNotRevived').after)).toEqual(['transactions:t1']);
    expect(run('maturedDepositDoesNotRevive').upserts).toEqual([]);
    expect(run('personAndGoalRevived').after['people:p1']).toBeDefined();
    expect(run('personAndGoalRevived').after['goals:g1']).toBeDefined();
    const moved = run('deletedCategoryMovesToMisc');
    expect(moved.row('transactions:t1')?.categoryId).toBe(MISC_CATEGORY_ID);
    expect(moved.row('transactions:t2')?.categoryId).toBe(MISC_CATEGORY_ID);
    expect(moved.row('transactions:t2')?.splits).toBeUndefined();
    expect(moved.row('recurring:r1')?.categoryId).toBe(MISC_CATEGORY_ID);
    expect(moved.row('loans:l1')?.categoryId).toBe(MISC_CATEGORY_ID);
    expect(moved.row('templates:tp1')?.categoryId).toBe(MISC_CATEGORY_ID);
  });

  it('deletes the other half of a linked pair with the same parent as its money', () => {
    const { base } = mergeScenarios.linkedPairKeptFromPulledEdit;
    const person = { 'people:p1': base['people:p1'].data };
    const current = {
      'people:p1': { c: 'people' as const, id: 'p1', data: person['people:p1'] as never },
    };
    const sent = pendingChanges(current, base).map((p) => [p.id, p.with]);
    expect(sent).toEqual([
      ['t1', 'a1'],
      ['d1', 'a1'],
      ['a1', undefined],
    ]);
  });

  it('holds what it cannot apply, and never pushes it', () => {
    for (const name of ['newerSchemaHeld', 'invalidRowHeld', 'unknownCollectionHeld']) {
      expect(run(name).upserts, name).toEqual([]);
      expect(run(name).pending, name).toEqual([]);
    }
    expect(run('heldAppliedAfterUpgrade').row('transactions:t1')?.note).toBe('new');
  });

  it('changes nothing when the same pull is applied twice', () => {
    for (const [name, s] of Object.entries(mergeScenarios)) {
      const first = run(name);
      const again = mergeSync(first.after, first.base, s.pulled);
      expect(again.upserts, name).toEqual([]);
      expect(again.removals, name).toEqual([]);
    }
  });
});

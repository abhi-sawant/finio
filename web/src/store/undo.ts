import { budgetScopeKey } from '@/utils/calculations';
import type { Account, Budget, Transaction } from '@/types';
import { recomputeAccountBalances } from './balance';

/**
 * Undo for actions that touch many rows at once — deleting an account, recategorizing a selection.
 * It remembers the rows the action removed or changed rather than the whole ledger, so undoing it a
 * few seconds later keeps anything recorded in between.
 */

/** Every list a removable row can live in. */
const UNDO_KEYS = [
  'accounts',
  'transactions',
  'budgets',
  'recurring',
  'templates',
  'goals',
  'loans',
  'loanPrepayments',
] as const;

type UndoKey = (typeof UNDO_KEYS)[number];
type Row = { id: string };

/** The slice of the store an undo reads and writes. */
export type UndoState = Record<UndoKey, Row[]>;

interface ListChange {
  before: Row[];
  after: Row[];
  removed: Row[];
  /** Rows still there but different: what they were, and what the action made them. */
  changed: Map<string, { from: Row; to: Row }>;
}

export type UndoPlan = Partial<Record<UndoKey, ListChange>>;

/** What an action did, or `null` when it did nothing. */
export function planUndo(before: UndoState, after: UndoState): UndoPlan | null {
  const plan: UndoPlan = {};
  for (const key of UNDO_KEYS) {
    if (before[key] === after[key]) continue;
    const now = new Map(after[key].map((row) => [row.id, row]));
    const removed: Row[] = [];
    const changed: ListChange['changed'] = new Map();
    for (const row of before[key]) {
      const next = now.get(row.id);
      if (!next) removed.push(row);
      else if (next !== row) changed.set(row.id, { from: row, to: next });
    }
    if (removed.length > 0 || changed.size > 0) {
      plan[key] = { before: before[key], after: after[key], removed, changed };
    }
  }
  return Object.keys(plan).length > 0 ? plan : null;
}

const same = (a: Row, b: Row) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * The lists to put back. A list nobody has touched since returns exactly as it was; otherwise
 * removed rows are added again and changed rows are reverted only if they are still as the action
 * left them. Safe to apply twice.
 */
export function applyUndo(
  state: UndoState,
  plan: UndoPlan,
  options: { keepBalances: boolean },
): Partial<UndoState> {
  const next: Partial<UndoState> = {};
  for (const key of UNDO_KEYS) {
    const change = plan[key];
    if (!change) continue;
    const current = state[key];
    if (current === change.after) {
      next[key] = change.before;
      continue;
    }
    const ids = new Set(current.map((row) => row.id));
    let missing = change.removed.filter((row) => !ids.has(row.id));
    if (key === 'budgets') {
      // One budget per scope: a replacement added since then wins.
      const scopes = new Set((current as Budget[]).map(budgetScopeKey));
      missing = missing.filter((row) => !scopes.has(budgetScopeKey(row as Budget)));
    }
    const reverted = current.map((row) => {
      const edit = change.changed.get(row.id);
      // An account's only change is its balance, which is worked out again below.
      return edit && key !== 'accounts' && same(row, edit.to) ? edit.from : row;
    });
    next[key] = key === 'transactions' ? [...missing, ...reverted] : [...reverted, ...missing];
  }

  // Both lists exactly restored means the old balances are right too; otherwise work them out.
  const exact = (['accounts', 'transactions'] as const).every(
    (key) => !plan[key] || state[key] === plan[key]!.after,
  );
  if (!exact && !options.keepBalances) {
    next.accounts = recomputeAccountBalances(
      (next.accounts ?? state.accounts) as Account[],
      (next.transactions ?? state.transactions) as Transaction[],
    );
  }
  return next;
}

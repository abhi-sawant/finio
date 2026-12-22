import { applyUndo, planUndo, type UndoState } from './undo';
import { useFinanceStore } from './useFinanceStore';

/**
 * Run a store action and get back the function that undoes it, or `null` if it changed nothing.
 *
 * ```ts
 * const undo = withUndo(() => deleteBudget(id));
 * if (undo) toast.success('Budget deleted', { action: { label: 'Undo', onClick: undo } });
 * ```
 */
export function withUndo(action: () => void): (() => void) | null {
  const before = useFinanceStore.getState();
  action();
  const plan = planUndo(before as UndoState, useFinanceStore.getState() as UndoState);
  if (!plan) return null;
  return () =>
    useFinanceStore.setState(
      (state) =>
        applyUndo(state as UndoState, plan, {
          // Balances aren't kept in transactions-only mode.
          keepBalances: state.settings.trackingMode === 'transactions',
        }) as Partial<typeof state>,
    );
}

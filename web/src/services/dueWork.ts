import { toast } from 'sonner';
import { useFinanceStore } from '@/store/useFinanceStore';
import { formatCurrency } from '@/utils/formatters';
import { refreshNotificationSchedule } from './notifications';

/**
 * Everything that falls due with time: recurring charges, then deposit maturities (so an RD's last
 * installment is in before its payout), then the snapshot of any month that has closed, then the
 * reminders (so a bill just posted isn't announced as upcoming). Safe to repeat; it does nothing
 * when nothing is due. `Layout` runs it on open, return and day change; sync after it has brought
 * something in.
 */
export function runDueWork(): void {
  const store = useFinanceStore.getState();
  // Posts silently, so the toast doubles as the "recurring inbox" — a lightweight review step
  // that lets a wrong amount or a stale rule be undone before it's noticed anywhere else.
  const generated = store.processRecurring();
  if (generated.length > 0) {
    const ids = generated.map((t) => t.id);
    toast.success(
      `Added ${generated.length} recurring transaction${generated.length === 1 ? '' : 's'}`,
      {
        action: {
          label: 'Undo',
          onClick: () => useFinanceStore.getState().bulkDeleteTransactions(ids),
        },
      },
    );
  }

  // No Undo: maturity is a fact, not a guess.
  const { accounts, settings } = useFinanceStore.getState();
  for (const tx of useFinanceStore.getState().processMaturities()) {
    if (tx.type !== 'transfer') continue;
    const deposit = accounts.find((a) => a.id === tx.accountId);
    const target = accounts.find((a) => a.id === tx.toAccountId);
    toast.success(
      `${deposit?.type === 'rd' ? 'RD' : 'FD'} "${deposit?.name ?? ''}" matured — ${formatCurrency(tx.amount, false, settings.hideAmounts)} credited to ${target?.name ?? 'its account'}`,
    );
  }

  useFinanceStore.getState().captureNetWorthSnapshots();
  void refreshNotificationSchedule();
}

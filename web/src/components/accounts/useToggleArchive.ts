import { useCallback } from 'react';
import { toast } from 'sonner';
import { useConfirm } from '@/components/ui/use-confirm';
import { useFinanceStore } from '@/store/useFinanceStore';
import type { Account } from '@/types';

/** Archives an open account (asking first, with Undo) or reopens an archived one. */
export function useToggleArchive(): (account: Account) => Promise<void> {
  const confirm = useConfirm();
  const setAccountArchived = useFinanceStore((s) => s.setAccountArchived);

  return useCallback(
    async (account) => {
      if (account.archivedAt) {
        setAccountArchived(account.id, false);
        toast.success(`"${account.name}" reopened`);
        return;
      }

      const confirmed = await confirm({
        title: `Archive "${account.name}"?`,
        description:
          'Its transactions stay in your history, but the account drops out of pickers and running totals. You can reopen it any time.',
        confirmLabel: 'Archive',
        destructive: false,
      });
      if (!confirmed) return;
      setAccountArchived(account.id, true);
      toast.success(`"${account.name}" archived`, {
        action: { label: 'Undo', onClick: () => setAccountArchived(account.id, false) },
      });
    },
    [confirm, setAccountArchived],
  );
}

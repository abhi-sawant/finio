import { useCallback } from 'react';
import { toast } from 'sonner';
import { useConfirm } from '@/components/ui/use-confirm';
import { useFinanceStore } from '@/store/useFinanceStore';
import { withUndo } from '@/store/withUndo';
import { accountDeletionImpact, describeAccountDeletion } from '@/utils/accountDeletion';
import { accountDeleteBlockers, isDepositAccount } from '@/utils/deposit';
import type { Account } from '@/types';

/** Ask, delete, offer Undo. Resolves `true` only if the account was deleted. */
export function useDeleteAccount(): (account: Account) => Promise<boolean> {
  const confirm = useConfirm();

  return useCallback(
    async (account) => {
      const state = useFinanceStore.getState();
      const blockers = accountDeleteBlockers(state.accounts, account.id);
      if (blockers.length > 0) {
        toast.error(`Can't delete "${account.name}"`, {
          description: `${blockers.map((b) => `"${b}"`).join(', ')} pay${blockers.length === 1 ? 's' : ''} out to this account. Delete ${blockers.length === 1 ? 'that deposit' : 'those deposits'} first.`,
        });
        return false;
      }

      const impact = describeAccountDeletion(accountDeletionImpact(account.id, state));
      const advice = isDepositAccount(account)
        ? 'Money moved into it returns to the linked account.'
        : account.archivedAt
          ? ''
          : 'To close the account but keep its history, archive it instead.';
      const confirmed = await confirm({
        title: `Delete "${account.name}"?`,
        description: [impact, advice].filter(Boolean).join(' '),
        confirmLabel: 'Delete account',
      });
      if (!confirmed) return false;

      const undo = withUndo(() => useFinanceStore.getState().deleteAccount(account.id));
      if (!undo) return false;
      toast.success(`"${account.name}" deleted`, {
        duration: 10_000,
        action: { label: 'Undo', onClick: undo },
      });
      return true;
    },
    [confirm],
  );
}

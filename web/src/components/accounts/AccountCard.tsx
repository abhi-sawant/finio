import { memo } from 'react';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useTrackerMode } from '@/hooks/useTrackerMode';
import { formatCurrency } from '@/utils/formatters';
import { getCreditCardDueInfo, getCreditUtilization } from '@/utils/calculations';
import { accountDisplayValue, isDepositAccount } from '@/utils/deposit';
import { isInvestmentAccount } from '@/utils/investment';
import { cn } from '@/lib/utils';
import type { Account, Transaction } from '@/types';
import { accountCaption, noteStyle } from './note';

function dueLabel(daysUntilDue: number): string {
  if (daysUntilDue < 0) {
    return `Overdue by ${Math.abs(daysUntilDue)} day${Math.abs(daysUntilDue) === 1 ? '' : 's'}`;
  }
  if (daysUntilDue === 0) return 'Due today';
  if (daysUntilDue === 1) return 'Due tomorrow';
  return `Due in ${daysUntilDue} days`;
}

interface AccountCardProps {
  account: Account;
  /** Everything `account.balance` counts, for a card's statement due. */
  transactions: Transaction[];
  onClick?: () => void;
  /** Shown in the "Closed · N transactions" caption for an archived account. */
  transactionCount?: number;
  /**
   * Forces the balance to render compact regardless of its own magnitude. Callers rendering a
   * *group* of rows should compute this once for the whole group (see `shouldCompactGroup`) so
   * balances shown together never mix notations — otherwise each balance decides alone.
   */
  forceCompact?: boolean;
}

/** A single hairline row — paired with a sibling row inside a `card-elevated divide-y` list. */
export const AccountCard = memo(function AccountCard({
  account,
  transactions,
  onClick,
  transactionCount = 0,
  forceCompact = false,
}: AccountCardProps) {
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const trackerMode = useTrackerMode();
  const isCredit = account.type === 'credit';
  const isArchived = !!account.archivedAt;
  const utilization = getCreditUtilization(account);
  // Card dues and the amount shown are derived from the balance, which transactions-only mode
  // doesn't keep. A deposit's value comes from its terms and an investment's is entered by hand, so
  // those stay.
  const dueInfo = trackerMode ? null : getCreditCardDueInfo(account, transactions);
  // Shown at what it is worth, not at what was put in.
  const isValued = isDepositAccount(account) || isInvestmentAccount(account);
  const shownBalance = accountDisplayValue(account, transactions);
  const showAmount = !trackerMode || (isValued && !isArchived);

  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 py-3 text-left">
      <span
        className={cn('note-chip', isArchived && 'opacity-50 grayscale')}
        style={noteStyle(account.type)}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{account.name}</p>
        <p className="text-muted-foreground line-clamp-2 text-xs">
          {isArchived
            ? `Closed · ${transactionCount} transaction${transactionCount === 1 ? '' : 's'}`
            : accountCaption(account)}
        </p>
        {dueInfo && (
          <p
            className={cn(
              'mt-0.5 text-xs font-medium',
              dueInfo.isOverdue
                ? 'text-destructive'
                : dueInfo.daysUntilDue <= 7
                  ? 'text-warning'
                  : 'text-muted-foreground',
            )}
          >
            {dueLabel(dueInfo.daysUntilDue)} ·{' '}
            <span className="whitespace-nowrap">
              {dueInfo.minimumDue > 0
                ? `Min ${formatCurrency(dueInfo.minimumDue, true, hideAmounts)}`
                : `${formatCurrency(dueInfo.outstanding, true, hideAmounts)} left`}
            </span>
          </p>
        )}
      </div>
      {showAmount && (
        <div className="shrink-0 text-right">
          <p className={cn('text-sm font-semibold', shownBalance < 0 && 'text-destructive')}>
            {formatCurrency(shownBalance, true, hideAmounts, { forceCompact })}
          </p>
          {isValued && !isArchived && (
            <p className="text-muted-foreground mt-0.5 text-xs">Current value</p>
          )}
          {!trackerMode && isCredit && account.creditLimit && (
            <p className="text-muted-foreground mt-0.5 text-xs">
              {Math.round(utilization * 100)}% used
            </p>
          )}
        </div>
      )}
    </button>
  );
});

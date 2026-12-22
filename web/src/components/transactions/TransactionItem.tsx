import { memo, useRef, useState } from 'react';
import { Repeat, Copy, BookmarkPlus, CheckSquare, MoreVertical, Trash2 } from 'lucide-react';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useLongPress } from '@/hooks/useLongPress';
import { formatCurrency, formatDate, formatShortDate } from '@/utils/formatters';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import type { Transaction, Category, Account, Label } from '@/types';

export type TransactionRowAction = 'select' | 'duplicate' | 'template' | 'delete';

interface TransactionItemProps {
  transaction: Transaction;
  categories: Category[];
  accounts: Account[];
  /** Renders label chips under the row. Omit on dense lists where it's not worth the row height. */
  labels?: Label[];
  /** Shows the transaction's date instead of nothing — for lists with no date-group header. */
  showDate?: boolean;
  /** `relative` ("Today", "Fri, 2 Oct") or the canonical `short` ("2 Oct 2026"). */
  dateStyle?: 'relative' | 'short';
  onClick?: () => void;
  /** Shown from one account's side: signed by what it did to it, with the balance it left. */
  accountView?: { delta: number; balanceAfter: number | null };
  /** Adds the row menu (Select / Duplicate / Save as template / Delete): a button, or a long press. */
  onLongPressAction?: (action: TransactionRowAction, transaction: Transaction) => void;
  /** Bulk-selection mode: shows a checkbox and disables the long-press menu. `onClick` still toggles it. */
  selectionMode?: boolean;
  selected?: boolean;
}

export const TransactionItem = memo(function TransactionItem({
  transaction,
  categories,
  accounts,
  labels,
  showDate = false,
  dateStyle = 'relative',
  onClick,
  accountView,
  onLongPressAction,
  selectionMode = false,
  selected = false,
}: TransactionItemProps) {
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const rowRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const { firedRef, handlers: longPressHandlers } = useLongPress(() => setMenuOpen(true));
  const longPressEnabled = !!onLongPressAction && !selectionMode;

  const handleClick = () => {
    if (longPressEnabled && firedRef.current) {
      // Same press/release that opened the menu would otherwise also fire this click.
      firedRef.current = false;
      return;
    }
    onClick?.();
  };

  const handleMenuAction = (action: TransactionRowAction) => {
    setMenuOpen(false);
    onLongPressAction?.(action, transaction);
  };

  const isSplit = !!transaction.splits && transaction.splits.length > 0;
  const isTransfer = transaction.type === 'transfer';
  const category = categories.find((c) => c.id === transaction.categoryId);
  const account = accounts.find((a) => a.id === transaction.accountId);
  const toAccount = transaction.toAccountId
    ? accounts.find((a) => a.id === transaction.toAccountId)
    : undefined;

  const amountColor = accountView
    ? accountView.delta > 0
      ? 'text-positive'
      : 'text-foreground'
    : transaction.type === 'income'
      ? 'text-positive'
      : transaction.type === 'expense'
        ? 'text-foreground'
        : 'text-muted-foreground';

  const amountPrefix = accountView
    ? accountView.delta > 0
      ? '+'
      : '-'
    : transaction.type === 'income'
      ? '+'
      : transaction.type === 'expense'
        ? '-'
        : '';

  // The sign and the tint are the only visual cue for which way money moved, and a transfer
  // has neither — so name the type for assistive tech.
  const typeLabel =
    transaction.type === 'income'
      ? 'Income'
      : transaction.type === 'expense'
        ? 'Expense'
        : 'Transfer';

  const splitTitle = isSplit
    ? transaction
        .splits!.map((s) => categories.find((c) => c.id === s.categoryId)?.name ?? 'Unknown')
        .join(' + ')
    : undefined;

  const primaryText =
    transaction.note || transaction.merchant || splitTitle || category?.name || 'Transaction';

  const rowLabels = labels
    ? transaction.labels.map((id) => labels.find((l) => l.id === id)).filter((l): l is Label => !!l)
    : [];

  const secondaryLine =
    isTransfer && toAccount
      ? `${account?.name ?? '?'} → ${toAccount.name}`
      : `${transaction.refundOf ? 'Refund' : (splitTitle ?? category?.name ?? 'Uncategorized')} · ${account?.name ?? 'Unknown account'}`;

  return (
    <div ref={rowRef} className="flex items-center">
      <button
        onClick={handleClick}
        aria-pressed={selectionMode ? selected : undefined}
        {...(longPressEnabled ? longPressHandlers : undefined)}
        onContextMenu={
          longPressEnabled
            ? (e) => {
                e.preventDefault();
                setMenuOpen(true);
              }
            : undefined
        }
        onKeyDown={
          longPressEnabled
            ? (e) => {
                if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                  e.preventDefault();
                  setMenuOpen(true);
                }
              }
            : undefined
        }
        className="hover:bg-muted/40 active:bg-muted/60 flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left transition-colors"
      >
        {selectionMode && (
          <Checkbox checked={selected} className="pointer-events-none shrink-0" tabIndex={-1} />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 truncate text-sm font-medium">
            {primaryText}
            {transaction.recurringId && (
              <Repeat size={12} className="text-muted-foreground" aria-label="Recurring" />
            )}
          </p>
          <p className="text-muted-foreground truncate text-xs">
            {secondaryLine}
            {showDate && (
              <span>
                {' '}
                ·{' '}
                {dateStyle === 'short'
                  ? formatShortDate(transaction.date)
                  : formatDate(transaction.date)}
              </span>
            )}
          </p>
          {rowLabels.length > 0 && (
            <ul className="mt-1 flex flex-wrap gap-1" aria-label="Labels">
              {rowLabels.map((l) => (
                <li
                  key={l.id}
                  className="bg-muted text-foreground inline-flex max-w-[10rem] items-center gap-1 rounded-full px-1.5 py-px text-xs"
                >
                  <span
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: l.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate">{l.name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className={`text-sm font-semibold ${amountColor}`}>
          <span className="sr-only">{typeLabel}: </span>
          {amountPrefix}
          {formatCurrency(transaction.amount, false, hideAmounts)}
          {accountView && accountView.balanceAfter !== null && (
            <span className="text-muted-foreground block text-right text-xs font-normal">
              <span className="sr-only">Balance </span>
              {formatCurrency(accountView.balanceAfter, false, hideAmounts)}
            </span>
          )}
        </p>
      </button>

      {longPressEnabled && (
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label={`More actions for ${primaryText}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className="text-muted-foreground hover:text-foreground -ml-2 flex h-11 w-9 shrink-0 items-center justify-center"
        >
          <MoreVertical size={16} aria-hidden />
        </button>
      )}

      {longPressEnabled && (
        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuContent anchor={rowRef} align="end" side="bottom">
            <DropdownMenuItem onClick={() => handleMenuAction('select')}>
              <CheckSquare /> Select
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handleMenuAction('duplicate')}>
              <Copy /> Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handleMenuAction('template')}>
              <BookmarkPlus /> Save as template
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => handleMenuAction('delete')}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
});

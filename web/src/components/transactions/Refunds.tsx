import { useState } from 'react';
import { ChevronRight, Undo2, X } from 'lucide-react';
import { formatCurrency, formatShortDate } from '@/utils/formatters';
import { refundCandidates } from '@/utils/refunds';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { Transaction } from '@/types';

const CANDIDATES = 30;

const nameOf = (t: Transaction) => t.note || t.merchant || 'Expense';

/** On the refund: which expense it gives money back for. */
export function RefundOfCard({
  expense,
  left,
  amount,
  hideAmounts,
  onRemove,
}: {
  expense: Transaction;
  /** What this refund could still give back. */
  left: number;
  amount: number;
  hideAmounts: boolean;
  onRemove: () => void;
}) {
  const money = (value: number) => formatCurrency(value, false, hideAmounts);
  return (
    <section className="card-elevated rounded-md p-3" aria-label="Refund">
      <div className="flex items-center gap-3">
        <Undo2 size={18} className="text-primary shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">Refund of {nameOf(expense)}</p>
          <p className="text-muted-foreground text-xs">
            {money(expense.amount)} on {formatShortDate(expense.date)}
          </p>
        </div>
        <button
          type="button"
          onClick={onRemove}
          aria-label="Not a refund"
          className="text-muted-foreground hover:text-destructive -mr-2 flex size-11 items-center justify-center"
        >
          <X size={16} />
        </button>
      </div>
      <p className="text-muted-foreground mt-2 text-xs">
        {amount > left
          ? `Only ${money(left)} of it is left to refund. The rest counts as income.`
          : 'Comes off that expense and its category instead of counting as income.'}
      </p>
    </section>
  );
}

/** On the expense: the money that came back, and a way to record more. */
export function RefundsCard({
  refunds,
  left,
  hideAmounts,
  disabled,
  onOpen,
  onRecord,
}: {
  refunds: Transaction[];
  left: number;
  hideAmounts: boolean;
  disabled: boolean;
  onOpen: (id: string) => void;
  onRecord: () => void;
}) {
  return (
    <>
      {refunds.length > 0 && (
        <section className="card-elevated divide-border divide-y rounded-md" aria-label="Refunds">
          {refunds.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onOpen(t.id)}
              disabled={disabled}
              className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm"
            >
              <span>Refunded on {formatShortDate(t.date)}</span>
              <span className="text-positive flex items-center gap-1 font-semibold">
                {formatCurrency(t.amount, false, hideAmounts)}
                <ChevronRight size={14} className="text-muted-foreground" aria-hidden />
              </span>
            </button>
          ))}
        </section>
      )}
      {left > 0 && (
        <Button variant="secondary" onClick={onRecord} disabled={disabled} className="w-full">
          <Undo2 /> Record refund
        </Button>
      )}
    </>
  );
}

/** Pick the expense an income gives back. */
export function RefundPicker({
  open,
  onOpenChange,
  transactions,
  refund,
  hideAmounts,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transactions: Transaction[];
  refund: { id?: string; date: string; merchant?: string; note: string };
  hideAmounts: boolean;
  onPick: (expense: Transaction) => void;
}) {
  const [query, setQuery] = useState('');
  const rows = open ? refundCandidates(transactions, refund, query, CANDIDATES) : [];
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery('');
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>What was refunded?</DialogTitle>
        </DialogHeader>
        <Input
          type="search"
          placeholder="Search by merchant, note or amount"
          aria-label="Search expenses"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {rows.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-sm">
            No expense before this date matches.
          </p>
        ) : (
          <ul className="divide-border max-h-[50dvh] divide-y overflow-y-auto">
            {rows.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onPick(t)}
                  className="hover:bg-muted/50 flex min-h-12 w-full items-center justify-between gap-3 px-1 py-2 text-left"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{nameOf(t)}</span>
                    <span className="text-muted-foreground block text-xs">
                      {formatShortDate(t.date)}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold">
                    {formatCurrency(t.amount, false, hideAmounts)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

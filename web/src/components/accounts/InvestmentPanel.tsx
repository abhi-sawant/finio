import { useState } from 'react';
import { TrendingUp, X } from 'lucide-react';
import { toast } from 'sonner';
import { useFinanceStore } from '@/store/useFinanceStore';
import { formatCurrency, formatPercentChange, formatShortDate, todayKey } from '@/utils/formatters';
import { investmentSummary } from '@/utils/investment';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { NumberPad } from '@/components/ui/number-pad';
import type { Account, Transaction } from '@/types';

const SHOWN_VALUES = 5;

/** What went into an investment, what it gained, and the values entered so far. */
export function InvestmentPanel({
  account,
  transactions,
  hideAmounts,
}: {
  account: Account;
  /** The posted ones: what happens tomorrow isn't in today's value. */
  transactions: Transaction[];
  hideAmounts: boolean;
}) {
  const addValuation = useFinanceStore((s) => s.addValuation);
  const deleteValuation = useFinanceStore((s) => s.deleteValuation);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [value, setValue] = useState('0');
  const [day, setDay] = useState(todayKey());

  const money = (amount: number) => formatCurrency(amount, false, hideAmounts);
  const {
    value: worth,
    invested,
    gain,
    gainRatio,
    valuedAt,
  } = investmentSummary(account, transactions, new Date());
  const valuations = [...(account.investment?.valuations ?? [])].reverse();
  const shown = all ? valuations : valuations.slice(0, SHOWN_VALUES);

  const openDialog = () => {
    setValue(hideAmounts ? '0' : worth.toString());
    setDay(todayKey());
    setOpen(true);
  };
  const save = () => {
    const amount = parseFloat(value);
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error('Enter a value');
      return;
    }
    // Today's value is as of now, so money moved later today still counts on top of it. An earlier
    // day's is as of the end of that day.
    const date = day === todayKey() ? new Date() : new Date(`${day}T23:59:59.999`);
    addValuation(account.id, { date: date.toISOString(), value: amount });
    setOpen(false);
    toast.success('Value updated', {
      action: {
        label: 'Undo',
        onClick: () => deleteValuation(account.id, date.toISOString()),
      },
    });
  };

  return (
    <section className="card-elevated space-y-3 rounded-md p-4">
      <dl className="grid grid-cols-2 gap-3">
        <div>
          <dt className="text-muted-foreground text-xs font-medium">
            {invested < 0 ? 'Taken out so far' : 'Money put in'}
          </dt>
          <dd className="text-sm font-semibold">{money(Math.abs(invested))}</dd>
        </div>
        <div className="text-right">
          <dt className="text-muted-foreground text-xs font-medium">
            {gain < 0 ? 'Loss' : 'Gain'}
          </dt>
          <dd
            className={`text-sm font-semibold ${gain > 0 ? 'text-positive' : gain < 0 ? 'text-destructive' : ''}`}
          >
            {money(Math.abs(gain))}
            {gainRatio !== null && gain !== 0 && ` (${formatPercentChange(gainRatio)})`}
          </dd>
        </div>
      </dl>
      <p className="text-muted-foreground text-xs">
        {valuedAt
          ? `Value entered on ${formatShortDate(valuedAt)}. Money moved since then is counted on top.`
          : 'No value entered yet, so this shows the money put in.'}
      </p>
      <Button onClick={openDialog} variant="outline" className="w-full">
        <TrendingUp size={16} /> Update value
      </Button>

      {valuations.length > 0 && (
        <div>
          <h2 className="text-muted-foreground text-xs font-medium">Values entered</h2>
          <ul className="divide-border divide-y">
            {shown.map((v) => (
              <li key={v.date} className="flex items-center justify-between gap-2 text-sm">
                <span>{formatShortDate(v.date)}</span>
                <span className="flex items-center font-medium">
                  {money(v.value)}
                  <button
                    type="button"
                    onClick={() => {
                      deleteValuation(account.id, v.date);
                      toast.success('Value deleted', {
                        action: { label: 'Undo', onClick: () => addValuation(account.id, v) },
                      });
                    }}
                    aria-label={`Delete the value from ${formatShortDate(v.date)}`}
                    className="text-muted-foreground hover:text-destructive -mr-3 flex size-11 items-center justify-center"
                  >
                    <X size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {valuations.length > shown.length && (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="text-primary min-h-11 text-xs font-medium"
            >
              Show all {valuations.length}
            </button>
          )}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update value</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Label className="text-muted-foreground block text-xs font-medium">
              What "{account.name}" is worth
            </Label>
            <NumberPad value={value} onChange={setValue} />
            <div>
              <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">On</Label>
              <DatePicker value={day} onChange={setDay} maxDate={todayKey()} />
            </div>
            <Button onClick={save} size="lg" className="w-full">
              Save value
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { useFinanceStore } from '@/store/useFinanceStore';
import { withUndo } from '@/store/withUndo';
import { reconciliationAdjustment } from '@/store/balance';
import { MISC_CATEGORY_ID } from '@/data/defaultData';
import { matchStatement } from '@/utils/statementMatch';
import { formatCurrency, formatShortDate, todayKey } from '@/utils/formatters';
import { useConfirm } from '@/components/ui/use-confirm';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { HideAmountsToggle } from '@/components/HideAmountsToggle';
import Header from '@/components/ui/header';
import { HeaderIconButton } from '@/components/ui/header-icon-button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Main from '@/components/ui/main';

const PAGE_SIZE = 100;
const fieldLabel = 'text-muted-foreground mb-1.5 block text-xs font-medium';

/** Tick an account's transactions off against the bank's statement until both agree. */
export default function MatchStatement() {
  const navigate = useNavigate();
  const { id } = useParams();
  const confirm = useConfirm();
  const account = useFinanceStore((s) => s.accounts.find((a) => a.id === id));
  const transactions = useFinanceStore((s) => s.transactions);
  const categories = useFinanceStore((s) => s.categories);
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const setCleared = useFinanceStore((s) => s.setCleared);
  const addTransaction = useFinanceStore((s) => s.addTransaction);
  const deleteTransaction = useFinanceStore((s) => s.deleteTransaction);

  const [day, setDay] = useState(todayKey());
  const [typed, setTyped] = useState('');
  const [showTicked, setShowTicked] = useState(false);
  const [shown, setShown] = useState(PAGE_SIZE);

  const isCredit = account?.type === 'credit';
  const entered = parseFloat(typed);
  const hasBalance = Number.isFinite(entered);
  // A card statement prints what is owed; the account holds that as a negative balance.
  const statementBalance = hasBalance ? (isCredit ? -entered : entered) : 0;
  const match = useMemo(
    () =>
      account
        ? matchStatement(account, transactions, new Date(`${day}T23:59:59.999`), statementBalance)
        : null,
    [account, transactions, day, statementBalance],
  );
  if (!account || !match) return null;

  const money = (value: number) => formatCurrency(value, false, hideAmounts);
  const asPrinted = (balance: number) => (isCredit ? -balance || 0 : balance);
  const rows = showTicked ? match.rows : match.rows.filter((r) => !r.cleared);
  const matches = hasBalance && match.difference === 0;

  const tickAll = () => {
    const ids = match.rows.filter((r) => !r.cleared).map((r) => r.transaction.id);
    const undo = withUndo(() => setCleared(ids, account.id, true));
    if (undo) {
      toast.success(`Ticked ${ids.length} transaction${ids.length === 1 ? '' : 's'}`, {
        action: { label: 'Undo', onClick: undo },
      });
    }
  };

  const addAdjustment = async () => {
    const { type, amount } = reconciliationAdjustment(0, match.difference);
    if (!type) return;
    const ok = await confirm({
      title: `Add an adjustment of ${money(amount)}?`,
      description: `It is recorded as ${type === 'income' ? 'income' : 'an expense'} under Miscellaneous on ${formatShortDate(day)}. Look for a missing or mistyped transaction first.`,
      confirmLabel: 'Add adjustment',
      destructive: false,
    });
    if (!ok) return;
    const transactionId = addTransaction({
      type,
      amount,
      accountId: account.id,
      categoryId: MISC_CATEGORY_ID,
      date: (day === todayKey() ? new Date() : new Date(`${day}T12:00`)).toISOString(),
      note: `Balance adjustment for ${account.name}`,
      labels: [],
      clearedFor: [account.id],
    });
    toast.success('Adjustment added', {
      action: { label: 'Undo', onClick: () => deleteTransaction(transactionId) },
    });
  };

  return (
    <>
      <Header innerClassName="rail:max-w-xl">
        <HeaderIconButton onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft />
        </HeaderIconButton>
        <h1 className="text-base font-semibold">Match statement</h1>
        <HideAmountsToggle />
      </Header>

      <Main className="rail:max-w-xl">
        <p className="text-muted-foreground text-sm">
          Tick each transaction you find on the statement for {account.name}. When the two balances
          agree, nothing is missing or mistyped.
        </p>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label className={fieldLabel}>Statement date</Label>
            <DatePicker value={day} onChange={setDay} maxDate={todayKey()} />
          </div>
          <div>
            <Label htmlFor="statementBalance" className={fieldLabel}>
              {isCredit ? 'Total due on it' : 'Closing balance on it'}
            </Label>
            <Input
              id="statementBalance"
              type="number"
              inputMode="decimal"
              step="0.01"
              placeholder="0"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        </div>

        <section className="card-elevated rounded-md p-4" aria-live="polite">
          <dl className="grid grid-cols-2 gap-3">
            <div>
              <dt className="text-muted-foreground text-xs font-medium">Ticked in Finio</dt>
              <dd className="text-sm font-semibold">{money(asPrinted(match.clearedBalance))}</dd>
            </div>
            <div className="text-right">
              <dt className="text-muted-foreground text-xs font-medium">Difference</dt>
              <dd
                className={`text-sm font-semibold ${matches ? 'text-positive' : hasBalance ? 'text-destructive' : ''}`}
              >
                {hasBalance ? money(Math.abs(match.difference)) : '—'}
              </dd>
            </div>
          </dl>
          {matches ? (
            <p className="text-positive mt-3 flex items-center gap-1.5 text-sm font-medium">
              <CheckCircle2 size={16} aria-hidden /> Finio matches your statement
            </p>
          ) : (
            <p className="text-muted-foreground mt-3 text-xs">
              {!hasBalance
                ? 'Enter the balance printed on the statement to see how far apart they are.'
                : match.unclearedCount > 0
                  ? `${match.unclearedCount} not ticked yet.`
                  : 'Everything is ticked, so something is missing, extra or has a wrong amount.'}
            </p>
          )}
          {hasBalance && !matches && match.unclearedCount === 0 && (
            <Button variant="outline" className="mt-3 w-full" onClick={() => void addAdjustment()}>
              Add an adjustment
            </Button>
          )}
        </section>

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowTicked((v) => !v)}
            aria-pressed={showTicked}
            className="text-primary min-h-11 text-xs font-medium"
          >
            {showTicked
              ? 'Hide ticked'
              : `Show ticked (${match.rows.length - match.unclearedCount})`}
          </button>
          {match.unclearedCount > 0 && (
            <button
              type="button"
              onClick={tickAll}
              className="text-primary min-h-11 text-xs font-medium"
            >
              Tick all {match.unclearedCount}
            </button>
          )}
        </div>

        {rows.length === 0 ? (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {match.rows.length === 0
              ? `No transactions up to ${formatShortDate(day)}.`
              : 'Every transaction is ticked.'}
          </p>
        ) : (
          <ul className="card-elevated divide-border divide-y overflow-hidden rounded-md">
            {rows.slice(0, shown).map(({ transaction: t, delta, cleared }) => {
              const category = categories.find((c) => c.id === t.categoryId)?.name;
              const title = t.note || t.merchant || category || 'Transaction';
              return (
                <li key={t.id}>
                  <label className="hover:bg-muted/40 flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2">
                    <Checkbox
                      checked={cleared}
                      onCheckedChange={(checked) => setCleared([t.id], account.id, checked)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{title}</span>
                      <span className="text-muted-foreground block truncate text-xs">
                        {formatShortDate(t.date)}
                        {category && category !== title ? ` · ${category}` : ''}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-sm font-semibold ${delta > 0 ? 'text-positive' : ''}`}
                    >
                      {delta > 0 ? '+' : '-'}
                      {money(Math.abs(delta))}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {rows.length > shown && (
          <Button variant="outline" onClick={() => setShown((n) => n + PAGE_SIZE)}>
            Show older transactions
          </Button>
        )}
      </Main>
    </>
  );
}

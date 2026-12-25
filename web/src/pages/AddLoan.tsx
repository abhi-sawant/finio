import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { MISC_CATEGORY_ID } from '@/data/defaultData';
import { roundMoney } from '@/store/balance';
import { frequentCategoryIds } from '@/utils/entryDefaults';
import {
  buildAmortizationSchedule,
  calculateEmi,
  emiCoversInterest,
  tenureForEmi,
} from '@/utils/loan';
import {
  activeAccounts,
  isPaymentAccount,
  isCategoryValidForType,
  miscLast,
} from '@/utils/calculations';
import {
  DELETED_ELSEWHERE,
  MAX_NAME_LENGTH,
  cleanText,
  isEditOfDeleted,
  stripLeading,
} from '@/utils/validation';
import { formatCurrency, formatShortDate, localDayKey, todayKey } from '@/utils/formatters';
import { CategoryPicker } from '@/components/categories/CategoryPicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberPad } from '@/components/ui/number-pad';
import { DatePicker } from '@/components/ui/date-picker';
import { SwitchField } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useConfirm } from '@/components/ui/use-confirm';
import Header from '@/components/ui/header';
import { HeaderIconButton, HeaderIconSpacer } from '@/components/ui/header-icon-button';
import Main from '@/components/ui/main';
import type { LoanRateChange } from '@/types';

/** Loan/EMI in the default set — the sane default for a new loan's category. */
const DEFAULT_LOAN_CATEGORY_ID = 'cat-27';
const DEFAULT_LOAN_CATEGORY_NAME = 'Loan / EMI';

/** One rate change as typed. */
interface RateRow {
  key: number;
  date: string;
  rate: string;
  emi: string;
}

const isRateRowComplete = (row: RateRow) =>
  row.date !== '' && Number.isFinite(parseFloat(row.rate)) && parseFloat(row.rate) >= 0;

/** The finished rows, oldest first, or undefined when there are none. */
function rateChangesFrom(rows: RateRow[]): LoanRateChange[] | undefined {
  const changes = rows
    .filter(isRateRowComplete)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((row) => {
      const emi = parseFloat(row.emi) || 0;
      return {
        date: new Date(`${row.date}T00:00:00`).toISOString(),
        interestRate: parseFloat(row.rate),
        ...(emi > 0 ? { emi } : {}),
      };
    });
  return changes.length > 0 ? changes : undefined;
}

export default function AddLoan() {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { id } = useParams();
  const accounts = useFinanceStore((s) => s.accounts);
  const categories = useFinanceStore((s) => s.categories);
  const loans = useFinanceStore((s) => s.loans);
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const addLoan = useFinanceStore((s) => s.addLoan);
  const updateLoan = useFinanceStore((s) => s.updateLoan);
  const deleteLoan = useFinanceStore((s) => s.deleteLoan);
  const loanPrepayments = useFinanceStore((s) => s.loanPrepayments);
  const transactions = useFinanceStore((s) => s.transactions);
  const processRecurring = useFinanceStore((s) => s.processRecurring);
  const bulkDeleteTransactions = useFinanceStore((s) => s.bulkDeleteTransactions);

  const existing = id ? loans.find((l) => l.id === id) : null;
  const openAccounts = useMemo(() => activeAccounts(accounts).filter(isPaymentAccount), [accounts]);
  const expenseCategories = useMemo(
    () => miscLast(categories.filter((c) => isCategoryValidForType(c, 'expense'))),
    [categories],
  );

  const [name, setName] = useState(existing?.name ?? '');
  const [principal, setPrincipal] = useState(existing?.principal.toString() ?? '0');
  const [interestRate, setInterestRate] = useState(existing?.interestRate.toString() ?? '');
  const [tenureMonths, setTenureMonths] = useState(existing?.tenureMonths.toString() ?? '');
  const [emi, setEmi] = useState(existing?.emi?.toString() ?? '');
  /** "I already have this loan": entered from today's outstanding instead of from the start. */
  const [running, setRunning] = useState(false);
  const [rateRows, setRateRows] = useState<RateRow[]>(() =>
    (existing?.rateChanges ?? []).map((c, key) => ({
      key,
      date: localDayKey(c.date),
      rate: c.interestRate.toString(),
      emi: c.emi?.toString() ?? '',
    })),
  );
  const updateRateRow = (key: number, updates: Partial<RateRow>) =>
    setRateRows((rows) => rows.map((row) => (row.key === key ? { ...row, ...updates } : row)));
  const frequentCategories = useMemo(
    () => frequentCategoryIds(transactions, 'expense'),
    [transactions],
  );
  const [startDate, setStartDate] = useState(
    existing?.startDate ? localDayKey(existing.startDate) : '',
  );
  const [accountId, setAccountId] = useState(existing?.accountId ?? openAccounts[0]?.id ?? '');
  const [categoryId, setCategoryId] = useState(
    existing?.categoryId ??
      categories.find((c) => c.id === DEFAULT_LOAN_CATEGORY_ID)?.id ??
      categories.find((c) => c.name === DEFAULT_LOAN_CATEGORY_NAME)?.id ??
      MISC_CATEGORY_ID,
  );

  const parsedPrincipal = parseFloat(principal) || 0;
  const parsedRate = parseFloat(interestRate) || 0;
  const parsedTenure = parseInt(tenureMonths, 10) || 0;
  const parsedEmi = parseFloat(emi) || 0;
  // A loan already running is entered as what is left of it: today's outstanding and the bank's EMI
  // say how many months remain.
  const tenure = running
    ? (tenureForEmi(parsedPrincipal, parsedRate, parsedEmi) ?? 0)
    : parsedTenure;
  const formulaEmi = calculateEmi(parsedPrincipal, parsedRate, tenure);
  const terms = useMemo(
    () => ({
      principal: parsedPrincipal,
      interestRate: parsedRate,
      tenureMonths: tenure,
      startDate: startDate ? new Date(`${startDate}T00:00:00`).toISOString() : '',
      // Explicit `undefined`, so clearing either one while editing removes it.
      emi: parsedEmi > 0 && parsedEmi !== formulaEmi ? parsedEmi : undefined,
      rateChanges: rateChangesFrom(rateRows),
    }),
    [parsedPrincipal, parsedRate, tenure, startDate, parsedEmi, formulaEmi, rateRows],
  );
  const schedule = useMemo(
    () =>
      terms.principal > 0 && terms.tenureMonths > 0 && terms.startDate
        ? buildAmortizationSchedule({
            ...terms,
            prepayments: loanPrepayments.filter((p) => p.loanId === id),
          })
        : [],
    [terms, loanPrepayments, id],
  );
  const lastRow = schedule[schedule.length - 1];
  const previewEmi = terms.emi ?? formulaEmi;

  // A new loan whose first EMI date is already behind us: by default those EMIs were paid
  // outside Finio; the switch posts them as real expenses instead (same choice FD/RD offer).
  const [logPastEmis, setLogPastEmis] = useState(false);
  const entered = JSON.stringify([
    [name, principal, interestRate, tenureMonths, emi, startDate, accountId, categoryId],
    rateRows,
  ]);
  const [untouched] = useState(entered);
  const allowLeaving = useUnsavedGuard(entered !== untouched);
  const leave = () => {
    allowLeaving();
    navigate(-1);
  };
  const pastEmis = useMemo(() => {
    if (existing || schedule.length === 0) return null;
    const now = new Date();
    const due = schedule.filter((row) => new Date(row.date) <= now);
    return due.length > 0
      ? { count: due.length, total: roundMoney(due.reduce((sum, row) => sum + row.emi, 0)) }
      : null;
  }, [existing, schedule]);
  const accountName = openAccounts.find((a) => a.id === accountId)?.name ?? 'the account';

  const submitting = useRef(false);

  const handleSubmit = () => {
    if (submitting.current) return;
    if (isEditOfDeleted(id, existing)) {
      toast.error(DELETED_ELSEWHERE);
      leave();
      return;
    }
    if (name.trim() === '') return void toast.error('Enter a loan name');
    if (parsedPrincipal <= 0) {
      return void toast.error(running ? 'Enter what you still owe' : 'Enter the loan amount');
    }
    if (running && parsedEmi <= 0) return void toast.error('Enter the EMI you pay');
    if (running && tenure <= 0) {
      return void toast.error("That EMI doesn't cover the interest. Check the amounts.");
    }
    if (tenure <= 0) return void toast.error('Enter the tenure in months');
    if (startDate === '') {
      return void toast.error(running ? 'Select the next EMI date' : 'Select a start date');
    }
    if (running && startDate < todayKey()) {
      return void toast.error('The next EMI date must be today or later');
    }
    if (!rateRows.every(isRateRowComplete)) {
      return void toast.error('Finish or remove the incomplete rate change');
    }
    if (!emiCoversInterest(terms)) {
      return void toast.error(
        terms.rateChanges
          ? "After a rate change the EMI doesn't cover the interest. Enter the new EMI."
          : "That EMI doesn't cover the interest. Check the amounts.",
      );
    }
    if (accountId === '') return void toast.error('Select an account');
    if (categoryId === '') return void toast.error('Select a category');
    submitting.current = true;

    const data = {
      name: cleanText(name, MAX_NAME_LENGTH),
      ...terms,
      accountId,
      categoryId,
    };

    if (existing) {
      updateLoan(existing.id, data);
      toast.success('Loan updated');
    } else {
      const logPast = !!pastEmis && logPastEmis;
      addLoan(data, { logPastEmis: logPast });
      const posted = logPast ? processRecurring() : [];
      if (posted.length > 0) {
        const ids = posted.map((t) => t.id);
        toast.success(
          `Loan added · posted ${posted.length} past EMI${posted.length === 1 ? '' : 's'}`,
          {
            action: { label: 'Undo', onClick: () => bulkDeleteTransactions(ids) },
          },
        );
      } else {
        toast.success('Loan added');
      }
    }
    leave();
  };

  const handleDelete = async () => {
    if (!existing) return;
    const confirmed = await confirm({
      title: `Delete "${existing.name}"?`,
      description:
        'Every prepayment logged against it and its auto-generated EMI rule will be removed too. EMI transactions already posted stay in your history. This cannot be undone.',
      confirmLabel: 'Delete',
    });
    if (confirmed) {
      deleteLoan(existing.id);
      leave();
    }
  };

  return (
    <>
      <Header innerClassName="rail:max-w-xl">
        <HeaderIconButton onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft />
        </HeaderIconButton>
        <h1 className="text-base font-semibold">{id ? 'Edit loan' : 'Add loan'}</h1>
        {existing ? (
          <HeaderIconButton onClick={handleDelete} aria-label="Delete loan" tone="destructive">
            <Trash2 />
          </HeaderIconButton>
        ) : (
          <HeaderIconSpacer />
        )}
      </Header>

      <Main className="rail:max-w-xl">
        {!existing && (
          <div
            role="radiogroup"
            aria-label="Loan start"
            className="bg-muted grid grid-cols-2 gap-1 rounded-full p-1"
          >
            {[
              { value: false, label: 'New loan' },
              { value: true, label: 'I already have it' },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                role="radio"
                aria-checked={running === option.value}
                onClick={() => setRunning(option.value)}
                className={`rounded-full py-2 text-xs font-medium transition-all ${
                  running === option.value
                    ? 'bg-grad-primary shadow-glow-primary text-white'
                    : 'text-muted-foreground'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}

        <div className="card-elevated space-y-4 rounded-md p-4">
          {running && (
            <p className="text-muted-foreground text-xs">
              Copy these from your latest loan statement. Finio tracks the loan from today, so EMIs
              you already paid aren&rsquo;t added.
            </p>
          )}
          <div>
            <Label
              htmlFor="loanName"
              className="text-muted-foreground mb-1.5 block text-xs font-medium"
            >
              Loan name
            </Label>
            <Input
              id="loanName"
              type="text"
              placeholder="e.g., Home Loan — HDFC"
              value={name}
              maxLength={MAX_NAME_LENGTH}
              onChange={(e) => setName(stripLeading(e.target.value))}
            />
          </div>

          <div>
            <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">
              {running ? 'Outstanding today' : 'Principal'}
            </Label>
            <NumberPad value={principal} onChange={setPrincipal} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label
                htmlFor="interestRate"
                className="text-muted-foreground mb-1.5 block text-xs font-medium"
              >
                Interest rate (% p.a.)
              </Label>
              <Input
                id="interestRate"
                type="number"
                inputMode="decimal"
                min={0}
                step={0.01}
                placeholder="e.g. 8.5"
                value={interestRate}
                onChange={(e) => setInterestRate(e.target.value)}
              />
            </div>
            {running ? (
              <div>
                <Label
                  htmlFor="loanEmi"
                  className="text-muted-foreground mb-1.5 block text-xs font-medium"
                >
                  EMI you pay
                </Label>
                <Input
                  id="loanEmi"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  placeholder="e.g. 8342"
                  value={emi}
                  onChange={(e) => setEmi(e.target.value)}
                />
              </div>
            ) : (
              <div>
                <Label
                  htmlFor="tenureMonths"
                  className="text-muted-foreground mb-1.5 block text-xs font-medium"
                >
                  Tenure (months)
                </Label>
                <Input
                  id="tenureMonths"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  placeholder="e.g. 240"
                  value={tenureMonths}
                  onChange={(e) => setTenureMonths(e.target.value)}
                />
              </div>
            )}
          </div>

          {!running && (
            <div>
              <Label
                htmlFor="loanEmi"
                className="text-muted-foreground mb-1.5 block text-xs font-medium"
              >
                Your bank&rsquo;s EMI (optional)
              </Label>
              <Input
                id="loanEmi"
                type="number"
                inputMode="decimal"
                min={0}
                placeholder={
                  formulaEmi > 0 ? String(formulaEmi) : 'If it differs from the estimate'
                }
                value={emi}
                onChange={(e) => setEmi(e.target.value)}
              />
            </div>
          )}

          {previewEmi > 0 && (
            <div className="border-border flex items-baseline justify-between gap-3 border-t pt-3">
              <div>
                <p className="text-muted-foreground text-xs font-medium">
                  {terms.emi ? 'EMI' : 'Estimated EMI'}
                </p>
                {lastRow && (
                  <p className="text-muted-foreground text-xs">
                    {schedule.length} EMI{schedule.length === 1 ? '' : 's'} · ends{' '}
                    {formatShortDate(lastRow.date)}
                  </p>
                )}
              </div>
              <p className="font-money text-lg">
                {formatCurrency(previewEmi, false, hideAmounts)}
                <span className="text-muted-foreground font-sans text-xs font-medium">/month</span>
              </p>
            </div>
          )}
        </div>

        <div className="card-elevated space-y-4 rounded-md p-4">
          <div>
            <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">
              {running ? 'Next EMI date' : 'First EMI date'}
            </Label>
            <DatePicker
              value={startDate}
              onChange={setStartDate}
              minDate={running ? todayKey() : undefined}
              placeholder="Pick a date"
            />
          </div>

          <div>
            <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">
              Pay EMI from
            </Label>
            {openAccounts.length === 0 ? (
              <p className="text-destructive text-xs">Add an account first.</p>
            ) : (
              <Select value={accountId} onValueChange={(v) => setAccountId(v ?? '')}>
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {openAccounts.find((a) => a.id === accountId)?.name ?? 'Choose account'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {openAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div>
            <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">
              Category
            </Label>
            <CategoryPicker
              categories={expenseCategories}
              selectedId={categoryId}
              onSelect={setCategoryId}
              frequentIds={frequentCategories}
            />
          </div>
        </div>

        <div className="card-elevated space-y-3 rounded-md p-4">
          <div>
            <p className="text-sm font-medium">Interest rate changes</p>
            <p className="text-muted-foreground text-xs">
              For a floating-rate loan. The EMI stays the same and the loan gets longer or shorter,
              unless you enter the new EMI.
            </p>
          </div>
          {rateRows.map((row, i) => (
            <div
              key={row.key}
              role="group"
              aria-label={`Rate change ${i + 1}`}
              className="border-border space-y-2 border-t pt-3"
            >
              <div className="flex gap-2">
                <DatePicker
                  value={row.date}
                  onChange={(date) => updateRateRow(row.key, { date })}
                  placeholder="From date"
                  className="flex-1"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setRateRows((rows) => rows.filter((r) => r.key !== row.key))}
                  aria-label={`Remove rate change ${i + 1}`}
                >
                  <Trash2 className="text-destructive" />
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={0.01}
                  aria-label="New rate (% p.a.)"
                  placeholder="New rate %"
                  value={row.rate}
                  onChange={(e) => updateRateRow(row.key, { rate: e.target.value })}
                />
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  aria-label="New EMI (optional)"
                  placeholder="Same EMI"
                  value={row.emi}
                  onChange={(e) => updateRateRow(row.key, { emi: e.target.value })}
                />
              </div>
            </div>
          ))}
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setRateRows((rows) => [
                ...rows,
                { key: Math.max(-1, ...rows.map((r) => r.key)) + 1, date: '', rate: '', emi: '' },
              ])
            }
          >
            <Plus /> Add a rate change
          </Button>
        </div>

        {pastEmis && (
          <div className="card-elevated rounded-md p-4">
            <SwitchField
              title="Log past EMIs as transactions"
              description={
                logPastEmis
                  ? `${pastEmis.count} EMI${pastEmis.count === 1 ? '' : 's'} (${formatCurrency(pastEmis.total, false, hideAmounts)}) will be posted from ${accountName} and show in its history.`
                  : `${pastEmis.count} EMI${pastEmis.count === 1 ? '' : 's'} (${formatCurrency(pastEmis.total, false, hideAmounts)}) already paid count towards the loan; ${accountName} is left untouched.`
              }
              checked={logPastEmis}
              onCheckedChange={setLogPastEmis}
            />
          </div>
        )}

        <Button onClick={handleSubmit} size="lg" className="w-full">
          {existing ? 'Update loan' : 'Add loan'}
        </Button>
      </Main>
    </>
  );
}

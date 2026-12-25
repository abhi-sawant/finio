import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  ArrowLeft,
  Trash2,
  Landmark,
  PiggyBank,
  Banknote,
  CreditCard,
  TrendingUp,
  Wallet,
  Scale,
  LockKeyhole,
  CalendarClock,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useDeleteAccount } from '@/components/accounts/useDeleteAccount';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useLedger } from '@/hooks/useLedger';
import { roundMoney } from '@/store/balance';
import { useTrackerMode } from '@/hooks/useTrackerMode';
import { formatInputAmount } from '@/utils/formatters';
import { COLOR_PALETTE } from '@/data/colorPalette';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  DELETED_ELSEWHERE,
  MAX_NAME_LENGTH,
  cleanText,
  isEditOfDeleted,
  stripLeading,
} from '@/utils/validation';
import { NumberPad } from '@/components/ui/number-pad';
import { ReconcileAccountDialog } from '@/components/accounts/ReconcileAccountDialog';
import { DepositFields } from '@/components/accounts/DepositFields';
import {
  depositFormFromAccount,
  depositTermsFromForm,
  type DepositFormValues,
} from '@/components/accounts/depositForm';
import { activeAccounts, isLiquidAccount, isPaymentAccount } from '@/utils/calculations';
import { isDepositAccount } from '@/utils/deposit';
import type { AccountType, InvestmentKind } from '@/types';
import { InvestmentFields } from '@/components/accounts/InvestmentFields';
import Header from '@/components/ui/header';
import { HeaderIconButton, HeaderIconSpacer } from '@/components/ui/header-icon-button';
import Main from '@/components/ui/main';

const TYPE_ICONS: Record<string, LucideIcon> = {
  landmark: Landmark,
  'piggy-bank': PiggyBank,
  banknote: Banknote,
  'credit-card': CreditCard,
  'trending-up': TrendingUp,
  wallet: Wallet,
  // FD: money locked in for the term (the key stays 'vault' for stored accounts).
  vault: LockKeyhole,
  'calendar-clock': CalendarClock,
};

const accountTypes: { value: AccountType; label: string; icon: string }[] = [
  { value: 'savings', label: 'Savings', icon: 'piggy-bank' },
  { value: 'cash', label: 'Cash', icon: 'banknote' },
  { value: 'credit', label: 'Credit card', icon: 'credit-card' },
  { value: 'fd', label: 'Fixed deposit', icon: 'vault' },
  { value: 'rd', label: 'Recurring deposit', icon: 'calendar-clock' },
  { value: 'investment', label: 'Investment', icon: 'trending-up' },
];

const accountColors = COLOR_PALETTE;

export default function AddAccount() {
  const navigate = useNavigate();
  const { id } = useParams();
  // Balances here are as of today; the stored ones also include transactions dated ahead.
  const { accounts } = useLedger();
  const addAccount = useFinanceStore((s) => s.addAccount);
  const updateAccount = useFinanceStore((s) => s.updateAccount);
  const deleteAccount = useDeleteAccount();
  const addDeposit = useFinanceStore((s) => s.addDeposit);
  const updateDeposit = useFinanceStore((s) => s.updateDeposit);
  const processRecurring = useFinanceStore((s) => s.processRecurring);
  const bulkDeleteTransactions = useFinanceStore((s) => s.bulkDeleteTransactions);
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const trackerMode = useTrackerMode();

  const existing = id ? accounts.find((a) => a.id === id) : null;

  const [name, setName] = useState(existing?.name ?? '');
  const [type, setType] = useState<AccountType>(existing?.type ?? 'savings');
  const [balance, setBalance] = useState(
    existing?.type === 'credit' ? '0' : (existing?.balance?.toString() ?? '0'),
  );
  // A card's balance is negative while money is owed and positive when it's in credit
  // (overpaid). "Current due" is only the owed part — an in-credit card owes ₹0, never a
  // mirrored positive "due" (saving that would flip the credit into debt).
  const owedOn = (a: { balance: number }) => Math.max(-a.balance, 0).toString();
  const [due, setDue] = useState(existing?.type === 'credit' ? owedOn(existing) : '0');
  /**
   * `balance`/`due` only hold what the user typed. Until they type, the form follows the store,
   * so a reconcile adjustment (or its Undo) posted while this screen is open is reflected —
   * otherwise Update would write the stale mount-time figure back and shift `openingBalance`.
   */
  const [balanceDirty, setBalanceDirty] = useState(false);
  const followStore = !!existing && !balanceDirty && existing.type === type;
  const shownBalance = followStore && type !== 'credit' ? existing.balance.toString() : balance;
  const shownDue = followStore && type === 'credit' ? owedOn(existing) : due;
  // Accounts no longer pick a colour (the tint comes from the type); keep the stored one.
  const color = existing?.color ?? accountColors[0];
  const [creditLimit, setCreditLimit] = useState(existing?.creditLimit?.toString() ?? '0');
  const [statementCloseDay, setStatementCloseDay] = useState(
    existing?.statementCloseDay?.toString() ?? '',
  );
  const [paymentDueDays, setPaymentDueDays] = useState(existing?.paymentDueDays?.toString() ?? '');
  const [minimumDuePercent, setMinimumDuePercent] = useState(
    existing?.minimumDuePercent?.toString() ?? '',
  );
  const [kind, setKind] = useState<InvestmentKind>(existing?.investment?.kind ?? 'mutual-fund');
  const [currentValue, setCurrentValue] = useState('0');
  const [investmentField, setInvestmentField] = useState<'invested' | 'value'>('invested');
  const [showReconcile, setShowReconcile] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  // Name problems are shown on the field itself (and focus moves there), not only in a toast.
  const showNameError = (message: string) => {
    setNameError(message);
    document.getElementById('accountName')?.focus();
  };
  const [creditField, setCreditField] = useState<'due' | 'limit'>('due');

  // Spendable accounts only — a deposit can't fund another, and a card can't be redeemed into.
  // An existing deposit keeps showing its linked account even if that one has since closed.
  const linkableAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => isLiquidAccount(a) && (!a.archivedAt || a.id === existing?.deposit?.linkedAccountId),
      ),
    [accounts, existing],
  );
  const [depositForm, setDepositForm] = useState<DepositFormValues>(() =>
    depositFormFromAccount(existing, activeAccounts(accounts).filter(isLiquidAccount)[0]?.id ?? ''),
  );
  const updateDepositForm = (patch: Partial<DepositFormValues>) =>
    setDepositForm((prev) => ({ ...prev, ...patch }));

  // The type alone is one tap, not something to lose. An untyped balance follows the store.
  const entered = JSON.stringify([
    [name, creditLimit, statementCloseDay, paymentDueDays, minimumDuePercent],
    balanceDirty && [balance, due],
    depositForm,
    currentValue,
    // Only a saved one's: on a new account the kind is as easy to pick again as the type.
    existing ? kind : null,
  ]);
  const [untouched] = useState(entered);
  const allowLeaving = useUnsavedGuard(entered !== untouched);
  const leave = () => {
    allowLeaving();
    navigate(-1);
  };

  const isDepositType = type === 'fd' || type === 'rd';
  const depositTerms = isDepositType
    ? depositTermsFromForm(type as 'fd' | 'rd', depositForm)
    : null;
  const submitting = useRef(false);
  const isDuplicateName = () => {
    const key = name.trim().toLowerCase();
    return accounts.some(
      (a) => a.id !== existing?.id && !a.archivedAt && a.name.trim().toLowerCase() === key,
    );
  };
  // Converting between a deposit and a regular account would orphan its terms or its history.
  const typeOptions = !existing
    ? accountTypes
    : isDepositAccount(existing)
      ? accountTypes.filter((t) => t.value === existing.type)
      : accountTypes.filter((t) => !isDepositAccount({ type: t.value }));

  const submitDeposit = () => {
    if (!depositTerms) return;
    submitting.current = true;
    if (existing) {
      updateDeposit(existing.id, {
        name: cleanText(name, MAX_NAME_LENGTH),
        color,
        interestRate: depositTerms.interestRate,
        compounding: depositTerms.compounding,
        maturityDate: depositTerms.maturityDate,
      });
      toast.success('Account updated');
      leave();
      return;
    }
    addDeposit({
      type: type as 'fd' | 'rd',
      name: cleanText(name, MAX_NAME_LENGTH),
      color,
      terms: depositTerms,
      deductPast: depositForm.deductPast,
    });
    if (type === 'rd' && depositForm.deductPast) {
      const posted = processRecurring();
      if (posted.length > 0) {
        const ids = posted.map((t) => t.id);
        toast.success(`Posted ${posted.length} past installment${posted.length === 1 ? '' : 's'}`, {
          action: { label: 'Undo', onClick: () => bulkDeleteTransactions(ids) },
        });
      }
    }
    toast.success('Account added');
    leave();
  };

  const handleSubmit = () => {
    if (submitting.current) return;
    if (isEditOfDeleted(id, existing)) {
      toast.error(DELETED_ELSEWHERE);
      leave();
      return;
    }
    if (!name.trim()) {
      showNameError('Enter a name');
      return;
    }
    if (isDuplicateName()) {
      showNameError('An account with this name already exists');
      return;
    }
    if (isDepositType) {
      if (!depositTerms) {
        toast.error(
          type === 'fd'
            ? 'Enter the amount, rate, linked account, and a maturity date after the start date'
            : 'Enter the installment, rate, linked account, and tenure in months',
        );
        return;
      }
      submitDeposit();
      return;
    }
    submitting.current = true;

    const isCredit = type === 'credit';
    const isInvestment = type === 'investment';
    const worth = parseFloat(currentValue) || 0;
    const data = {
      name: cleanText(name, MAX_NAME_LENGTH),
      type,
      // Untouched balance on an existing account is written back exactly as stored, so a save
      // that only renames (or edits the limit) can never shift the balance or openingBalance.
      balance:
        followStore && existing
          ? existing.balance
          : isCredit
            ? -(parseFloat(shownDue) || 0)
            : parseFloat(shownBalance) || 0,
      color,
      icon: existing?.icon ?? accountTypes.find((t) => t.value === type)?.icon ?? 'landmark',
      creditLimit: isCredit ? parseFloat(creditLimit) || undefined : undefined,
      statementCloseDay:
        isCredit && statementCloseDay.trim()
          ? Math.min(28, Math.max(1, parseInt(statementCloseDay, 10)))
          : undefined,
      paymentDueDays:
        isCredit && paymentDueDays.trim() ? Math.max(0, parseInt(paymentDueDays, 10)) : undefined,
      minimumDuePercent:
        isCredit && minimumDuePercent.trim()
          ? Math.max(0, parseFloat(minimumDuePercent))
          : undefined,
      investment: isInvestment
        ? {
            kind,
            valuations:
              existing?.investment?.valuations ??
              (worth > 0 ? [{ date: new Date().toISOString(), value: worth }] : []),
          }
        : undefined,
    };

    if (existing) {
      // The store keeps the balance with upcoming transactions in it, so put them back in.
      const stored = useFinanceStore.getState().accounts.find((a) => a.id === existing.id);
      const upcoming = (stored?.balance ?? existing.balance) - existing.balance;
      updateAccount(existing.id, { ...data, balance: roundMoney(data.balance + upcoming) });
      toast.success('Account updated');
    } else {
      addAccount(data);
      toast.success('Account added');
    }
    leave();
  };

  const handleDelete = async () => {
    if (existing && (await deleteAccount(existing))) leave();
  };

  return (
    <>
      {/* Header */}
      <Header innerClassName="rail:max-w-xl">
        <HeaderIconButton onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft />
        </HeaderIconButton>
        <h1 className="text-base font-semibold">{id ? 'Edit account' : 'Add account'}</h1>
        {existing ? (
          <HeaderIconButton onClick={handleDelete} aria-label="Delete" tone="destructive">
            <Trash2 />
          </HeaderIconButton>
        ) : (
          <HeaderIconSpacer />
        )}
      </Header>

      <Main className="rail:max-w-xl">
        {/* Name */}
        <div>
          <Label
            htmlFor="accountName"
            className="text-muted-foreground mb-1.5 block text-xs font-medium"
          >
            Account name
          </Label>
          <Input
            id="accountName"
            type="text"
            placeholder="e.g., HDFC Savings"
            value={name}
            maxLength={MAX_NAME_LENGTH}
            aria-invalid={!!nameError}
            aria-describedby={nameError ? 'accountName-error' : undefined}
            onChange={(e) => {
              setName(stripLeading(e.target.value));
              setNameError(null);
            }}
          />
          {nameError && (
            <p id="accountName-error" className="text-destructive mt-1.5 text-xs font-medium">
              {nameError}
            </p>
          )}
        </div>

        {/* Type */}
        <div>
          <Label
            htmlFor="accountType"
            className="text-muted-foreground mb-1.5 block text-xs font-medium"
          >
            Account type
          </Label>
          <div className="grid grid-cols-3 gap-2">
            {typeOptions.map((t) => (
              <button
                key={t.value}
                onClick={() => setType(t.value)}
                className={`rounded-md border p-3 text-center transition-colors ${
                  type === t.value
                    ? 'bg-grad-primary shadow-glow-primary border-transparent text-white'
                    : 'border-[var(--glass-border)] bg-[var(--glass-strong)]'
                }`}
              >
                {(() => {
                  const Icon = TYPE_ICONS[t.icon];
                  return Icon ? (
                    <Icon size={20} className="mx-auto mb-1" />
                  ) : (
                    <span className="mb-1 block text-lg">{t.icon}</span>
                  );
                })()}
                <span className="text-xs">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Deposit terms replace the balance — the deposit is funded by real transfers */}
        {isDepositType ? (
          <DepositFields
            type={type as 'fd' | 'rd'}
            values={depositForm}
            onChange={updateDepositForm}
            linkableAccounts={linkableAccounts}
            locked={Boolean(existing)}
            hideAmounts={hideAmounts}
          />
        ) : type === 'investment' ? (
          <InvestmentFields
            kind={kind}
            onKindChange={setKind}
            field={investmentField}
            onFieldChange={setInvestmentField}
            invested={shownBalance}
            onInvestedChange={(v) => {
              setBalanceDirty(true);
              setBalance(v);
            }}
            // Once it exists, its value is updated on its own page, with a date.
            value={existing?.type === 'investment' ? null : currentValue}
            onValueChange={setCurrentValue}
          />
        ) : trackerMode ? null : type === 'credit' ? (
          <div className="space-y-2">
            <div className="bg-muted grid grid-cols-2 gap-1 rounded-full p-1">
              {(
                [
                  { key: 'due', label: 'Current due', value: shownDue },
                  { key: 'limit', label: 'Credit limit', value: creditLimit },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setCreditField(f.key)}
                  aria-pressed={creditField === f.key}
                  className={`rounded-full px-2 py-1.5 text-center transition-all ${
                    creditField === f.key
                      ? 'bg-grad-primary shadow-glow-primary text-white'
                      : 'text-muted-foreground'
                  }`}
                >
                  <span className="block text-xs font-medium">{f.label}</span>
                  <span className="block text-sm font-semibold">
                    {formatInputAmount(f.value) || '0'}
                  </span>
                </button>
              ))}
            </div>
            {creditField === 'due' ? (
              <NumberPad
                value={shownDue}
                onChange={(v) => {
                  setBalanceDirty(true);
                  setDue(v);
                }}
              />
            ) : (
              <NumberPad value={creditLimit} onChange={setCreditLimit} />
            )}
          </div>
        ) : (
          <div>
            <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">
              Current balance
            </Label>
            <NumberPad
              value={shownBalance}
              onChange={(v) => {
                setBalanceDirty(true);
                setBalance(v);
              }}
            />
          </div>
        )}

        {/* Statement cycle — optional, unlocks the Dashboard payment-due card */}
        {type === 'credit' && !trackerMode && (
          <div>
            <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">
              Statement cycle (optional)
            </Label>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <Label
                  htmlFor="statementCloseDay"
                  className="text-muted-foreground mb-1 block text-xs"
                >
                  Closes on
                </Label>
                <Input
                  id="statementCloseDay"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={28}
                  placeholder="e.g. 5"
                  value={statementCloseDay}
                  onChange={(e) => setStatementCloseDay(e.target.value)}
                />
              </div>
              <div>
                <Label
                  htmlFor="paymentDueDays"
                  className="text-muted-foreground mb-1 block text-xs"
                >
                  Due after (days)
                </Label>
                <Input
                  id="paymentDueDays"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="e.g. 20"
                  value={paymentDueDays}
                  onChange={(e) => setPaymentDueDays(e.target.value)}
                />
              </div>
              <div>
                <Label
                  htmlFor="minimumDuePercent"
                  className="text-muted-foreground mb-1 block text-xs"
                >
                  Min due %
                </Label>
                <Input
                  id="minimumDuePercent"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  placeholder="5"
                  value={minimumDuePercent}
                  onChange={(e) => setMinimumDuePercent(e.target.value)}
                />
              </div>
            </div>
            <p className="text-muted-foreground mt-1.5 text-xs">
              Set a close day and due offset to see a "payment due" reminder on the Dashboard.
            </p>
          </div>
        )}

        {/* Submit */}
        <Button onClick={handleSubmit} size="lg" className="w-full">
          {existing ? 'Update account' : 'Add account'}
        </Button>

        {existing && isPaymentAccount(existing) && !trackerMode && (
          <Button
            variant="outline"
            size="lg"
            onClick={() => setShowReconcile(true)}
            className="w-full gap-2"
          >
            <Scale size={16} />
            Reconcile balance
          </Button>
        )}
      </Main>

      {existing && (
        <ReconcileAccountDialog
          account={existing}
          open={showReconcile}
          onOpenChange={setShowReconcile}
        />
      )}
    </>
  );
}

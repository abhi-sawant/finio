import { useState, useMemo, useRef, useCallback, useEffect, useId } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import {
  ArrowLeft,
  BookmarkPlus,
  Copy,
  LayoutTemplate,
  Trash2,
  Split,
  Undo2,
  Plus,
  X,
} from 'lucide-react';
import { CategoryPicker } from '@/components/categories/CategoryPicker';
import { LabelPicker } from '@/components/labels/LabelPicker';
import { toast } from 'sonner';
import { useFinanceStore } from '@/store/useFinanceStore';
import { withUndo } from '@/store/withUndo';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { MISC_CATEGORY_ID } from '@/data/defaultData';
import { isInvestmentAccount } from '@/utils/investment';
import { refundableAmount, refundsFor } from '@/utils/refunds';
import { RefundOfCard, RefundPicker, RefundsCard } from '@/components/transactions/Refunds';
import {
  categorySuggester,
  duplicateOf,
  frequentCategoryIds,
  frequentLabelIds,
  lastUsedAccounts,
  templateFieldsOf,
} from '@/utils/entryDefaults';
import { roundMoney } from '@/store/balance';
import {
  activeAccounts,
  isPaymentAccount,
  findTransferCategory,
  isCategoryValidForType,
  miscLast,
} from '@/utils/calculations';
import {
  DELETED_ELSEWHERE,
  MAX_NAME_LENGTH,
  MAX_NOTE_LENGTH,
  cleanText,
  isEditOfDeleted,
  stripLeading,
} from '@/utils/validation';
import { matchAccountEnding, parseSharePayload } from '@/utils/shareTarget';
import { formatCurrency, toLocalDateTimeInputValue, todayKey } from '@/utils/formatters';
import { Button } from '@/components/ui/button';
import { DateTimePicker } from '@/components/ui/date-time-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NumberPad } from '@/components/ui/number-pad';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { TemplateList } from '@/components/transactions/TemplateList';
import type { Account, Transaction, TransactionTemplate, TransactionType } from '@/types';
import { ACCOUNT_TYPE_LABEL } from '@/components/accounts/note';
import Main from '@/components/ui/main';
import Header from '@/components/ui/header';
import { HeaderIconButton, HeaderIconSpacer } from '@/components/ui/header-icon-button';

/** Distinct, trimmed, non-empty values of one transaction field — feeds a field's suggestions. */
function distinctValues(
  transactions: Transaction[],
  pick: (t: Transaction) => string | undefined,
): string[] {
  const seen = new Set<string>();
  return transactions
    .map((t) => pick(t)?.trim())
    .filter((n): n is string => !!n && !seen.has(n) && seen.add(n) !== undefined);
}

const BLANK_SPLITS = [
  { categoryId: '', amount: '' },
  { categoryId: '', amount: '' },
];

const splitRowsOf = (source: Pick<Transaction, 'splits'> | null | undefined) =>
  source?.splits?.length
    ? source.splits.map((s) => ({ categoryId: s.categoryId, amount: s.amount.toString() }))
    : BLANK_SPLITS;

/**
 * Fixed and recurring deposits are funded and paid out by the deposit flow, never by hand. Money
 * goes in and out of an investment by transfer only.
 */
const takesNewMoney = (type: TransactionType) => (a: Account) =>
  !a.archivedAt && (isPaymentAccount(a) || (type === 'transfer' && isInvestmentAccount(a)));

/**
 * The transaction form. With `asTemplate` it edits a saved template instead (`/add-template`,
 * `/edit-template/:id`): the same fields plus a name, and no date.
 */
export default function AddTransaction({ asTemplate = false }: { asTemplate?: boolean }) {
  const navigate = useNavigate();
  // Duplicate and Record refund open this form from this form, which keeps the scroll position.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const transactions = useFinanceStore((s) => s.transactions);
  const accounts = useFinanceStore((s) => s.accounts);
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const categories = useFinanceStore((s) => s.categories);
  const labels = useFinanceStore((s) => s.labels);
  const addTransaction = useFinanceStore((s) => s.addTransaction);
  const updateTransaction = useFinanceStore((s) => s.updateTransaction);
  const deleteTransaction = useFinanceStore((s) => s.deleteTransaction);
  const restoreTransaction = useFinanceStore((s) => s.restoreTransaction);

  const templates = useFinanceStore((s) => s.templates);
  const addTemplate = useFinanceStore((s) => s.addTemplate);
  const updateTemplate = useFinanceStore((s) => s.updateTemplate);
  const deleteTemplate = useFinanceStore((s) => s.deleteTemplate);

  const existing = id && !asTemplate ? transactions.find((t) => t.id === id) : null;
  const editingTemplate = id && asTemplate ? templates.find((t) => t.id === id) : null;
  // `?template=` fills in a new transaction from a template ("Use" on the Templates page).
  const usedTemplateId = id || asTemplate ? null : searchParams.get('template');
  /** A template can outlive the account it was saved on: leave a closed one for the user to pick. */
  const openAccountsOnly = (template: TransactionTemplate) => {
    const open = (accountId: string | undefined) =>
      accounts.some((a) => a.id === accountId && takesNewMoney(template.type)(a))
        ? accountId
        : undefined;
    return {
      ...template,
      accountId: open(template.accountId),
      toAccountId: open(template.toAccountId),
    };
  };
  const usedTemplate = templates.find((t) => t.id === usedTemplateId);
  // `/add-template?from=` starts a template from a transaction ("Save as template" on its screen).
  const templateSource =
    asTemplate && !id ? transactions.find((t) => t.id === searchParams.get('from')) : undefined;
  // `/add-transaction?refundOf=` records money back for an expense ("Record refund" on its screen).
  const refunded =
    id || asTemplate
      ? undefined
      : transactions.find((t) => t.id === searchParams.get('refundOf') && t.type === 'expense');
  const seed =
    existing ??
    editingTemplate ??
    (templateSource ? templateFieldsOf(templateSource) : null) ??
    (usedTemplate ? openAccountsOnly(usedTemplate) : null) ??
    (refunded
      ? {
          type: 'income' as const,
          amount: refundableAmount(transactions, refunded),
          accountId: accounts.some((a) => a.id === refunded.accountId && takesNewMoney('income')(a))
            ? refunded.accountId
            : undefined,
          toAccountId: undefined,
          categoryId: '',
          note: refunded.note,
          merchant: refunded.merchant,
          labels: refunded.labels,
          splits: undefined,
        }
      : null);

  const edited = existing ?? editingTemplate;

  /** The account the last entry of this type used, so nobody has to change it every time. */
  const lastUsed = (forType: TransactionType) =>
    lastUsedAccounts(
      transactions,
      forType,
      new Set(accounts.filter(takesNewMoney(forType)).map((a) => a.id)),
    );

  /**
   * A draft handed to us by the OS: the Web Share Target (`/share-target?title=&text=&url=`) or
   * a manifest shortcut (`/add-transaction?type=expense`). Only ever consumed by the `useState`
   * initializers below, so it seeds a blank form and can never overwrite something typed.
   * `existing` is always null on both of those routes, but the guard makes that explicit.
   */
  const shared = useMemo(
    () =>
      existing
        ? null
        : parseSharePayload({
            title: searchParams.get('title'),
            text: searchParams.get('text'),
            url: searchParams.get('url'),
            type: searchParams.get('type'),
          }),
    [existing, searchParams],
  );

  const [name, setName] = useState(
    editingTemplate?.name ?? templateSource?.merchant ?? templateSource?.note ?? '',
  );
  const [type, setType] = useState<TransactionType>(seed?.type ?? shared?.type ?? 'expense');
  const [amount, setAmount] = useState(seed?.amount?.toString() ?? shared?.amount ?? '');
  const [accountId, setAccountId] = useState(
    seed?.accountId ??
      matchAccountEnding(shared?.accountEnding, activeAccounts(accounts))?.id ??
      lastUsed(shared?.type ?? 'expense')?.accountId ??
      accounts.find(takesNewMoney('expense'))?.id ??
      '',
  );
  // Until the user picks an account, changing the type moves on to that type's last-used one.
  const [accountPicked, setAccountPicked] = useState(!!seed?.accountId || !!shared?.accountEnding);
  const [toAccountId, setToAccountId] = useState(seed?.toAccountId ?? '');
  /** Filed the way the same merchant was last time, until the user picks a category themselves. */
  const suggestFor = useMemo(() => {
    const forType = (t: TransactionType) =>
      categorySuggester(
        transactions,
        t,
        new Set(categories.filter((c) => isCategoryValidForType(c, t)).map((c) => c.id)),
      );
    return { expense: forType('expense'), income: forType('income'), transfer: () => null };
  }, [transactions, categories]);
  const suggestCategory = (forType: TransactionType, forMerchant: string, forNote: string) =>
    suggestFor[forType](forMerchant) ?? suggestFor[forType](forNote) ?? '';
  const [categoryPicked, setCategoryPicked] = useState(!!seed?.categoryId);
  const [categoryId, setCategoryId] = useState(
    seed?.categoryId || (shared && !seed ? suggestCategory(shared.type, '', shared.note) : ''),
  );
  const [refundOf, setRefundOf] = useState(existing?.refundOf ?? refunded?.id ?? '');
  const [refundPickerOpen, setRefundPickerOpen] = useState(false);
  // An expense deleted since then leaves ordinary income behind.
  const refundedExpense =
    type === 'income' && refundOf
      ? transactions.find((t) => t.id === refundOf && t.type === 'expense')
      : undefined;
  const [date, setDate] = useState(
    existing?.date
      ? toLocalDateTimeInputValue(existing.date)
      : shared?.date && shared.date !== todayKey()
        ? `${shared.date}T12:00`
        : toLocalDateTimeInputValue(new Date()),
  );
  const [note, setNote] = useState(seed?.note ?? shared?.note ?? '');
  const [merchant, setMerchant] = useState(seed?.merchant ?? '');
  const [selectedLabels, setSelectedLabels] = useState<string[]>(seed?.labels ?? []);

  const [splitMode, setSplitMode] = useState(!!seed?.splits?.length);
  const [splitRows, setSplitRows] = useState<{ categoryId: string; amount: string }[]>(
    splitRowsOf(seed),
  );
  const [templatesOpen, setTemplatesOpen] = useState(false);

  /** Fill the form in from a template. The date stays as it is. */
  const applyTemplate = (saved: TransactionTemplate) => {
    const template = openAccountsOnly(saved);
    setType(template.type);
    setAmount(template.amount.toString());
    if (template.accountId) {
      setAccountId(template.accountId);
      setAccountPicked(true);
    }
    setToAccountId(template.toAccountId ?? '');
    setCategoryId(template.categoryId);
    setCategoryPicked(true);
    setMerchant(template.merchant ?? '');
    setNote(template.note);
    setSelectedLabels(template.labels);
    setSplitMode(!!template.splits?.length);
    setSplitRows(splitRowsOf(template));
    setTemplatesOpen(false);
  };

  /**
   * A cold start from a manifest shortcut, a share or a notification has nothing behind it in
   * the history stack, and `navigate(-1)` there drops the user straight out of the PWA. React
   * Router stamps `history.state.idx`, and 0 means this is the first entry.
   */
  const goBack = useCallback(() => {
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === 'number' && idx > 0) navigate(-1);
    else navigate('/', { replace: true });
  }, [navigate]);

  const handleTypeChange = (next: TransactionType) => {
    if (next === type) return;
    setType(next);
    if (!accountPicked) {
      const last = lastUsed(next);
      if (last) setAccountId(last.accountId);
      if (next === 'transfer') setToAccountId(last?.toAccountId ?? '');
    }
    // An investment can only be one side of a transfer.
    const usable = takesNewMoney(next);
    if (!accounts.some((a) => a.id === accountId && (usable(a) || a.id === edited?.accountId))) {
      setAccountId(lastUsed(next)?.accountId ?? accounts.find(usable)?.id ?? '');
    }

    // The picker hides categories of the other type, but state would still hold the old id and
    // save it. Clear anything the new type can't take.
    const isValid = (id: string) => {
      const cat = categories.find((c) => c.id === id);
      return !!cat && isCategoryValidForType(cat, next);
    };
    const staleCategory = !!categoryId && !isValid(categoryId);
    if (!categoryPicked) setCategoryId(suggestCategory(next, merchant, note));
    else if (staleCategory) setCategoryId('');
    if (splitRows.some((r) => r.categoryId && !isValid(r.categoryId))) {
      setSplitRows((prev) =>
        prev.map((r) => (r.categoryId && !isValid(r.categoryId) ? { ...r, categoryId: '' } : r)),
      );
    }
  };

  const notesSuggestions = useMemo(
    () => distinctValues(transactions, (t) => t.note),
    [transactions],
  );
  const merchantSuggestions = useMemo(
    () => distinctValues(transactions, (t) => t.merchant),
    [transactions],
  );

  // Archived accounts and FD/RD deposits are hidden from the picker, but an existing transaction may already sit
  // on one — keep that account selectable so editing the row cannot silently reassign it.
  const selectableAccounts = accounts.filter(
    (a) => a.id === edited?.accountId || a.id === edited?.toAccountId || takesNewMoney(type)(a),
  );

  const filteredCategories = useMemo(
    () => miscLast(categories.filter((c) => isCategoryValidForType(c, type))),
    [categories, type],
  );

  const frequentCategories = useMemo(
    () => frequentCategoryIds(transactions, type),
    [transactions, type],
  );
  const frequentLabels = useMemo(() => frequentLabelIds(transactions), [transactions]);

  // Type and account on a new entry are choices the form made itself, so on their own they are not
  // something to lose.
  const entered = JSON.stringify([
    [name, amount, categoryId, date, note, merchant, selectedLabels, splitMode, splitRows],
    refundOf,
    edited ? [type, accountId, toAccountId] : null,
  ]);
  const [untouched, setUntouched] = useState(entered);
  const dirty = entered !== untouched;
  const allowLeaving = useUnsavedGuard(dirty);

  const useSplits = type === 'expense' && splitMode;
  const splitTotal = splitRows.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
  const splitRemaining = roundMoney((parseFloat(amount) || 0) - splitTotal);

  const splitRowIssue = (): string | null => {
    if (splitRows.some((r) => !r.categoryId)) return 'Pick a category for every split row';
    if (splitRows.some((r) => !r.amount.trim() || Number.isNaN(parseFloat(r.amount))))
      return 'Enter an amount for every split row';
    if (splitRows.some((r) => parseFloat(r.amount) <= 0))
      return 'Split amounts must be greater than zero';
    return null;
  };
  const hasNonPositiveSplit = splitRows.some(
    (r) => r.amount.trim() !== '' && parseFloat(r.amount) <= 0,
  );

  const updateSplitRow = (idx: number, patch: Partial<{ categoryId: string; amount: string }>) => {
    setSplitRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleAddSplitRow = () => {
    setSplitRows((prev) => [...prev, { categoryId: '', amount: '' }]);
  };

  const handleRemoveSplitRow = (idx: number) => {
    if (splitRows.length <= 2) {
      // Down to one row is just an unsplit category — fold back to the plain picker.
      const keep = splitRows[idx === 0 ? 1 : 0];
      setCategoryId(keep?.categoryId ?? '');
      setSplitRows(BLANK_SPLITS);
      setSplitMode(false);
      return;
    }
    setSplitRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const toggleSplitMode = () => {
    if (splitMode) {
      const first = splitRows.find((r) => r.categoryId);
      if (first) setCategoryId(first.categoryId);
      setSplitMode(false);
    } else {
      setSplitRows((prev) =>
        prev.some((r) => r.categoryId || r.amount)
          ? prev
          : [
              { categoryId, amount: '' },
              { categoryId: '', amount: '' },
            ],
      );
      setSplitMode(true);
    }
  };

  const submitting = useRef(false);

  /** Clear the form for the next entry. The type, account and date stay as they are. */
  const startNextEntry = () => {
    setAmount('');
    setCategoryId('');
    setCategoryPicked(false);
    setRefundOf('');
    setMerchant('');
    setNote('');
    setSelectedLabels([]);
    setSplitMode(false);
    setSplitRows(BLANK_SPLITS);
    setAccountPicked(true);
    setUntouched(JSON.stringify([['', '', '', date, '', '', [], false, BLANK_SPLITS], '', null]));
    submitting.current = false;
    window.scrollTo({ top: 0 });
  };

  const handleSubmit = (addAnother = false) => {
    if (submitting.current) return;
    if (isEditOfDeleted(id, asTemplate ? editingTemplate : existing)) {
      toast.error(DELETED_ELSEWHERE);
      allowLeaving();
      goBack();
      return;
    }
    const parsedAmount = parseFloat(amount);
    if (!parsedAmount || parsedAmount <= 0) {
      toast.error('Enter an amount');
      return;
    }
    if (!accountId) {
      toast.error('Select an account');
      return;
    }
    if (type === 'transfer') {
      if (!toAccountId) {
        toast.error('Select a destination account');
        return;
      }
      if (toAccountId === accountId) {
        toast.error('Source and destination must differ');
        return;
      }
    } else if (useSplits) {
      const issue = splitRowIssue();
      if (issue) {
        toast.error(issue);
        return;
      }
      if (Math.abs(splitRemaining) > 0.01) {
        toast.error(
          splitRemaining > 0
            ? `${formatCurrency(splitRemaining, false, hideAmounts)} left to allocate`
            : `${formatCurrency(-splitRemaining, false, hideAmounts)} over the total`,
        );
        return;
      }
    } else if (
      !refundedExpense &&
      (!categoryId || !filteredCategories.some((c) => c.id === categoryId))
    ) {
      toast.error('Select a category');
      return;
    }

    const templateName =
      cleanText(name, MAX_NAME_LENGTH) ||
      cleanText(merchant, MAX_NAME_LENGTH) ||
      cleanText(note, MAX_NAME_LENGTH);
    if (asTemplate && !templateName) {
      toast.error('Name the template');
      return;
    }

    submitting.current = true;
    const transferCategory = findTransferCategory(categories);
    const txData = {
      type,
      amount: parsedAmount,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : undefined,
      categoryId:
        type === 'transfer'
          ? (transferCategory?.id ?? categoryId ?? '')
          : useSplits
            ? ''
            : // Its own category only counts if the expense is deleted one day.
              refundedExpense
              ? categoryId || MISC_CATEGORY_ID
              : categoryId,
      note: cleanText(note, MAX_NOTE_LENGTH),
      // `undefined` (not '') when blank, so an edit clears the field and old rows stay unchanged.
      merchant: cleanText(merchant, MAX_NAME_LENGTH) || undefined,
      labels: selectedLabels,
      splits: useSplits
        ? splitRows.map((r) => ({
            categoryId: r.categoryId,
            amount: roundMoney(parseFloat(r.amount)),
          }))
        : undefined,
    };
    const refund = { refundOf: refundedExpense?.id };

    if (asTemplate) {
      if (editingTemplate) updateTemplate(editingTemplate.id, { ...txData, name: templateName });
      else addTemplate({ ...txData, name: templateName });
      toast.success(editingTemplate ? 'Template updated' : 'Template saved');
    } else if (existing) {
      updateTransaction(existing.id, {
        ...txData,
        ...refund,
        date: new Date(date).toISOString(),
      });
      toast.success('Transaction updated');
    } else {
      addTransaction({
        ...txData,
        ...(refundedExpense ? refund : {}),
        date: new Date(date).toISOString(),
      });
      toast.success('Transaction added');
      if (addAnother) {
        startNextEntry();
        return;
      }
    }
    allowLeaving();
    goBack();
  };

  const handleDelete = () => {
    if (editingTemplate) {
      const undo = withUndo(() => deleteTemplate(editingTemplate.id));
      allowLeaving();
      goBack();
      if (undo) toast.success('Template deleted', { action: { label: 'Undo', onClick: undo } });
      return;
    }
    if (!existing) return;
    // Cheap and fully reversible, so undo beats a confirm prompt here.
    const removed = deleteTransaction(existing.id);
    if (!removed) return;
    allowLeaving();
    goBack();
    toast.success('Transaction deleted', {
      action: { label: 'Undo', onClick: () => restoreTransaction(removed) },
    });
  };

  const handleDuplicate = () => {
    if (!existing) return;
    const newId = addTransaction(duplicateOf(existing, new Date()));
    toast.success('Copy added for today', {
      action: { label: 'Undo', onClick: () => deleteTransaction(newId) },
    });
    goBack();
  };

  const toggleLabel = (labelId: string) => {
    setSelectedLabels((prev) =>
      prev.includes(labelId) ? prev.filter((l) => l !== labelId) : [...prev, labelId],
    );
  };

  return (
    <>
      {/* Header */}
      <Header innerClassName="rail:max-w-xl">
        <HeaderIconButton onClick={goBack} aria-label="Back">
          <ArrowLeft />
        </HeaderIconButton>
        <h1 className="text-base font-semibold">
          {asTemplate
            ? id
              ? 'Edit template'
              : 'Add template'
            : id
              ? 'Edit transaction'
              : 'Add transaction'}
        </h1>
        {existing || editingTemplate ? (
          <HeaderIconButton onClick={handleDelete} aria-label="Delete" tone="destructive">
            <Trash2 />
          </HeaderIconButton>
        ) : (
          <HeaderIconSpacer />
        )}
      </Header>

      <Main className="rail:max-w-xl rail:pb-28">
        {asTemplate && (
          <div>
            <Label
              htmlFor="template-name"
              className="text-muted-foreground mb-1.5 block text-xs font-medium"
            >
              Template name
            </Label>
            <Input
              id="template-name"
              type="text"
              placeholder="e.g. Morning coffee"
              value={name}
              maxLength={MAX_NAME_LENGTH}
              onChange={(e) => setName(stripLeading(e.target.value))}
            />
          </div>
        )}

        {/* Type selector — one lavender selected state for every type. */}
        <div
          className="bg-muted grid grid-cols-3 gap-1 rounded-full p-1"
          role="group"
          aria-label="Type"
        >
          {(['expense', 'income', 'transfer'] as const).map((t) => {
            const isActive = type === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => handleTypeChange(t)}
                aria-pressed={isActive}
                className={`rounded-full py-2 text-sm font-medium capitalize transition-all ${
                  isActive
                    ? 'bg-grad-primary shadow-glow-primary text-white'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t}
              </button>
            );
          })}
        </div>

        {/* Amount */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <Label className="text-muted-foreground block text-xs font-medium">Amount</Label>
            {!asTemplate && !existing && templates.length > 0 && (
              <Popover open={templatesOpen} onOpenChange={setTemplatesOpen}>
                <PopoverTrigger className="bg-muted text-muted-foreground flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium">
                  <LayoutTemplate size={12} /> Use template
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64">
                  <TemplateList onPick={applyTemplate} />
                </PopoverContent>
              </Popover>
            )}
          </div>
          <NumberPad value={amount} onChange={setAmount} />
        </div>

        {/* Account */}
        <div>
          <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">
            {type === 'transfer' ? 'From account' : 'Account'}
          </Label>
          <Select
            value={accountId}
            onValueChange={(v) => {
              setAccountId(v ?? '');
              setAccountPicked(true);
            }}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Select account">
                {accountOption(accounts.find((a) => a.id === accountId))}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {selectableAccounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {accountOption(a)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectableAccounts.length === 0 && (
            <p className="bg-warning-band text-warning-band-foreground mt-2 rounded-md p-3 text-xs">
              You need an account before you can record a transaction.{' '}
              <button
                type="button"
                onClick={() => navigate('/add-account')}
                className="font-medium underline"
              >
                Add an account
              </button>
            </p>
          )}
        </div>

        {/* To Account (Transfer) */}
        {type === 'transfer' && (
          <div>
            <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">
              To account
            </Label>
            <Select value={toAccountId} onValueChange={(v) => setToAccountId(v ?? '')}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select account">
                  {accountOption(accounts.find((a) => a.id === toAccountId))}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {selectableAccounts
                  .filter((a) => a.id !== accountId)
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {accountOption(a)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* A refund goes back to the category the money was spent under */}
        {refundedExpense && (
          <RefundOfCard
            expense={refundedExpense}
            left={refundableAmount(transactions, refundedExpense, existing?.id)}
            amount={parseFloat(amount) || 0}
            hideAmounts={hideAmounts}
            onRemove={() => setRefundOf('')}
          />
        )}

        {/* Category */}
        {type !== 'transfer' && !refundedExpense && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <Label className="text-muted-foreground block text-xs font-medium">Category</Label>
              {type === 'expense' && (
                <button
                  type="button"
                  onClick={toggleSplitMode}
                  aria-pressed={splitMode}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-all ${
                    splitMode
                      ? 'bg-grad-primary shadow-glow-primary text-white'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  <Split size={12} /> Split
                </button>
              )}
            </div>

            {splitMode ? (
              <div className="space-y-2">
                {splitRows.map((row, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Select
                      value={row.categoryId}
                      onValueChange={(v) => updateSplitRow(idx, { categoryId: v ?? '' })}
                    >
                      <SelectTrigger className="min-w-0 flex-1">
                        <SelectValue placeholder="Category">
                          {filteredCategories.find((c) => c.id === row.categoryId)?.name}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {filteredCategories.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      type="number"
                      inputMode="decimal"
                      placeholder="Amount"
                      min="0.01"
                      step="0.01"
                      value={row.amount}
                      onChange={(e) => updateSplitRow(idx, { amount: e.target.value })}
                      aria-label={`Split ${idx + 1} amount`}
                      className="w-24 shrink-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveSplitRow(idx)}
                      className="text-muted-foreground hover:text-destructive shrink-0 p-1"
                      aria-label="Remove split"
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={handleAddSplitRow}
                  className="text-primary flex items-center gap-1 text-xs font-medium"
                >
                  <Plus size={14} /> Add split
                </button>
                <p
                  className={`text-xs ${
                    Math.abs(splitRemaining) < 0.01 && !hasNonPositiveSplit
                      ? 'text-muted-foreground'
                      : 'text-destructive'
                  }`}
                >
                  {hasNonPositiveSplit
                    ? 'Split amounts must be greater than zero'
                    : Math.abs(splitRemaining) < 0.01
                      ? 'Fully allocated'
                      : splitRemaining > 0
                        ? `${formatCurrency(splitRemaining, false, hideAmounts)} left to allocate`
                        : `${formatCurrency(-splitRemaining, false, hideAmounts)} over the total`}
                </p>
              </div>
            ) : (
              <CategoryPicker
                key={type}
                categories={filteredCategories}
                selectedId={categoryId}
                onSelect={(id) => {
                  setCategoryId(id);
                  setCategoryPicked(true);
                }}
                frequentIds={frequentCategories}
              />
            )}
            {!splitMode && !categoryPicked && categoryId && (
              <p className="text-muted-foreground mt-1.5 text-xs" aria-live="polite">
                Chosen from last time. Tap another category to change it.
              </p>
            )}
            {type === 'income' && !asTemplate && (
              <button
                type="button"
                onClick={() => setRefundPickerOpen(true)}
                className="text-primary mt-1 flex min-h-11 items-center gap-1.5 text-xs font-medium"
              >
                <Undo2 size={14} /> This is a refund
              </button>
            )}
          </div>
        )}

        {/* Date */}
        {!asTemplate && (
          <div>
            <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">
              Date & time
            </Label>
            <DateTimePicker value={date} onChange={setDate} />
          </div>
        )}

        {/* Merchant */}
        <div>
          <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">Merchant</Label>
          <SuggestingInput
            placeholder="Who was it with..."
            value={merchant}
            maxLength={MAX_NAME_LENGTH}
            onChange={(next) => {
              setMerchant(next);
              if (!categoryPicked) setCategoryId(suggestCategory(type, next, note));
            }}
            suggestions={merchantSuggestions}
          />
        </div>

        {/* Note */}
        <div>
          <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">Note</Label>
          <SuggestingInput
            placeholder="Add a note..."
            value={note}
            maxLength={MAX_NOTE_LENGTH}
            onChange={(next) => {
              setNote(next);
              if (!categoryPicked) setCategoryId(suggestCategory(type, merchant, next));
            }}
            suggestions={notesSuggestions}
          />
        </div>

        {/* Labels */}
        {labels.length > 0 && (
          <div>
            <Label className="text-muted-foreground mb-1.5 block text-xs font-medium">Labels</Label>
            <LabelPicker
              labels={labels}
              selectedIds={selectedLabels}
              onToggle={toggleLabel}
              frequentIds={frequentLabels}
            />
          </div>
        )}

        {existing?.type === 'expense' && (
          <RefundsCard
            refunds={refundsFor(transactions, existing.id)}
            left={refundableAmount(transactions, existing)}
            hideAmounts={hideAmounts}
            disabled={dirty}
            onOpen={(refundId) => navigate(`/edit-transaction/${refundId}`)}
            onRecord={() => navigate(`/add-transaction?refundOf=${existing.id}`)}
          />
        )}

        {existing && (
          <div className="flex gap-2">
            {/* Both work from the saved transaction, so not while there are changes to save. */}
            <Button
              variant="secondary"
              onClick={handleDuplicate}
              disabled={dirty}
              className="flex-1"
            >
              <Copy /> Duplicate
            </Button>
            <Button
              variant="secondary"
              onClick={() => navigate(`/add-template?from=${existing.id}`)}
              disabled={dirty}
              className="flex-1"
            >
              <BookmarkPlus /> Save as template
            </Button>
          </div>
        )}

        {/* Submit */}
        {/* Glass bar spans the content column (after the desktop sidebar); the button keeps
            to the form's own width. */}
        <div className="glass-chrome rail:left-20 fixed right-0 bottom-0 left-0 z-50 border-t border-[var(--glass-border)] px-3 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] lg:left-60">
          <div className="mx-auto flex w-full max-w-lg gap-2">
            {!asTemplate && !existing && (
              <Button
                variant="secondary"
                onClick={() => handleSubmit(true)}
                className="min-w-0 flex-auto px-3 max-[374px]:text-sm"
                size="lg"
              >
                Save and add another
              </Button>
            )}
            <Button
              onClick={() => handleSubmit()}
              className="min-w-0 flex-auto px-3 max-[374px]:text-sm"
              size="lg"
            >
              {asTemplate
                ? editingTemplate
                  ? 'Update template'
                  : 'Save template'
                : existing
                  ? 'Update transaction'
                  : 'Add transaction'}
            </Button>
          </div>
        </div>
      </Main>

      <RefundPicker
        open={refundPickerOpen}
        onOpenChange={setRefundPickerOpen}
        transactions={transactions}
        refund={{ id: existing?.id, date: new Date(date).toISOString(), merchant, note }}
        hideAmounts={hideAmounts}
        onPick={(expense) => {
          setRefundOf(expense.id);
          setRefundPickerOpen(false);
        }}
      />
    </>
  );
}

/** An account in a picker: its name plus its human type name ("Credit card"), muted. */
/**
 * A text field with the `<datalist>` behaviour — up to five earlier entries containing what has
 * been typed — drawn *above* the field. On a phone, focusing a field only scrolls it to just above
 * the keyboard and the Add button, so a native datalist (always below) opened off-screen. The list
 * floats over the fields above and takes no layout space, so nothing moves while the user types.
 * Mirrors Android's `WithSuggestionsAbove`.
 */
function SuggestingInput({
  value,
  onChange,
  suggestions,
  ...props
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
  suggestions: string[];
}) {
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const listId = useId();
  const query = value.trim().toLowerCase();
  const matches =
    focused && !dismissed && query
      ? suggestions.filter((s) => s !== value && s.toLowerCase().includes(query)).slice(0, 5)
      : [];

  return (
    <div className="relative">
      <Input
        type="text"
        {...props}
        value={value}
        onChange={(e) => {
          setDismissed(false);
          onChange(e.target.value);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && matches.length) {
            e.preventDefault();
            setDismissed(true);
          }
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={matches.length > 0}
        aria-controls={listId}
      />
      {matches.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="bg-popover text-popover-foreground absolute right-0 bottom-full left-0 z-10 mb-1 rounded-md border p-1 shadow-md"
        >
          {matches.map((m) => (
            <li
              key={m}
              role="option"
              aria-selected={false}
              // mousedown, not click: keeps focus (and the phone keyboard) on the field.
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(m);
              }}
              className="hover:bg-accent cursor-pointer truncate rounded-sm px-2 py-2 text-sm"
            >
              {m}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function accountOption(account: Account | undefined) {
  if (!account) return null;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="truncate">{account.name}</span>
      <span className="text-muted-foreground shrink-0 text-xs">
        {ACCOUNT_TYPE_LABEL[account.type] ?? account.type}
      </span>
    </span>
  );
}

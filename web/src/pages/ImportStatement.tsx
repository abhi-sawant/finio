import { useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ArrowLeft, FileUp } from 'lucide-react';
import { toast } from 'sonner';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { MISC_CATEGORY_ID } from '@/data/defaultData';
import {
  activeAccounts,
  isCategoryValidForType,
  isPaymentAccount,
  miscLast,
} from '@/utils/calculations';
import { categorySuggester, frequentCategoryIds } from '@/utils/entryDefaults';
import { getErrorMessage } from '@/utils/errors';
import { formatCurrency, formatShortDate } from '@/utils/formatters';
import { readStatementFile } from '@/utils/statementFile';
import {
  areColumnsUsable,
  detectColumns,
  matchExisting,
  parseStatement,
  statementTransaction,
  type StatementColumns,
  type StatementLine,
} from '@/utils/statementImport';
import { isCleared } from '@/utils/statementMatch';
import { CategoryPicker } from '@/components/categories/CategoryPicker';
import { HideAmountsToggle } from '@/components/HideAmountsToggle';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import Header from '@/components/ui/header';
import { HeaderIconButton } from '@/components/ui/header-icon-button';
import { Label } from '@/components/ui/label';
import Main from '@/components/ui/main';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { SwitchField } from '@/components/ui/switch';

const PAGE_SIZE = 100;
const fieldLabel = 'text-muted-foreground mb-1.5 block text-xs font-medium';

const COLUMN_FIELDS: {
  key: Exclude<keyof StatementColumns, 'headerRow' | 'positiveIs'>;
  label: string;
}[] = [
  { key: 'date', label: 'Date' },
  { key: 'description', label: 'Description' },
  { key: 'debit', label: 'Money out' },
  { key: 'credit', label: 'Money in' },
  { key: 'amount', label: 'Amount (one column)' },
  { key: 'direction', label: 'Debit or credit' },
];

interface OpenFile {
  name: string;
  grid: string[][];
}

/** What the user changed about a line; the rest follows from the file and the ledger. */
interface Choice {
  include?: boolean;
  categoryId?: string;
}

/** Bank statement in, transactions out: pick a file, check what was read, import. */
export default function ImportStatement() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const allAccounts = useFinanceStore((s) => s.accounts);
  const transactions = useFinanceStore((s) => s.transactions);
  const categories = useFinanceStore((s) => s.categories);
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const bulkAddTransactions = useFinanceStore((s) => s.bulkAddTransactions);
  const bulkDeleteTransactions = useFinanceStore((s) => s.bulkDeleteTransactions);
  const setCleared = useFinanceStore((s) => s.setCleared);

  const accounts = useMemo(
    () => activeAccounts(allAccounts).filter(isPaymentAccount),
    [allAccounts],
  );
  const [accountId, setAccountId] = useState(() => {
    const wanted = searchParams.get('account');
    if (accounts.some((a) => a.id === wanted)) return wanted!;
    return accounts.length === 1 ? accounts[0].id : '';
  });
  const account = accounts.find((a) => a.id === accountId);

  const [file, setFile] = useState<OpenFile | null>(null);
  const [columns, setColumns] = useState<StatementColumns | null>(null);
  const [showColumns, setShowColumns] = useState(false);
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [keepBankText, setKeepBankText] = useState(false);
  const [categorizing, setCategorizing] = useState<StatementLine | null>(null);
  const [reading, setReading] = useState(false);
  const [shown, setShown] = useState(PAGE_SIZE);
  const fileInput = useRef<HTMLInputElement>(null);
  const allowLeaving = useUnsavedGuard(file !== null);

  const parsed = useMemo(
    () => (file && columns ? parseStatement(file.grid, columns) : { lines: [], unreadable: 0 }),
    [file, columns],
  );
  const { lines } = parsed;
  const existing = useMemo(
    () => (accountId ? matchExisting(lines, accountId, transactions) : lines.map(() => null)),
    [lines, accountId, transactions],
  );
  const suggested = useMemo(() => {
    const forType = (type: 'expense' | 'income') =>
      categorySuggester(
        transactions,
        type,
        new Set(categories.filter((c) => isCategoryValidForType(c, type)).map((c) => c.id)),
      );
    const suggest = { expense: forType('expense'), income: forType('income') };
    return lines.map((l) => suggest[l.type](l.name || l.description) ?? MISC_CATEGORY_ID);
  }, [lines, transactions, categories]);

  const money = (value: number) => formatCurrency(value, false, hideAmounts);
  const included = (i: number) => choices[lines[i].row]?.include ?? existing[i] === null;
  const categoryOf = (i: number) => choices[lines[i].row]?.categoryId ?? suggested[i];
  const selected = lines.map((_, i) => i).filter(included);
  const alreadyThere = existing.filter((id) => id !== null).length;
  const total = (type: StatementLine['type']) =>
    selected.reduce((sum, i) => sum + (lines[i].type === type ? lines[i].amount : 0), 0);

  const openFile = async (picked: File | undefined) => {
    if (!picked) return;
    setReading(true);
    try {
      const grid = await readStatementFile(new Uint8Array(await picked.arrayBuffer()));
      const found = detectColumns(grid, account?.type === 'credit');
      setFile({ name: picked.name, grid });
      setColumns(found);
      setShowColumns(!areColumnsUsable(found) || parseStatement(grid, found).lines.length === 0);
      setChoices({});
      setShown(PAGE_SIZE);
    } catch (error) {
      toast.error(getErrorMessage(error, "Couldn't read that file"));
    } finally {
      setReading(false);
    }
  };

  const changeColumn = (patch: Partial<StatementColumns>) => {
    setColumns((prev) => prev && { ...prev, ...patch });
    setChoices({});
  };

  /** Lines with the same name are nearly always the same thing, so they follow. */
  const chooseCategory = (line: StatementLine, categoryId: string) => {
    const same = lines.filter(
      (l) => l.row === line.row || (line.name && l.name === line.name && l.type === line.type),
    );
    setChoices((prev) => {
      const next = { ...prev };
      for (const l of same) next[l.row] = { ...next[l.row], categoryId };
      return next;
    });
    setCategorizing(null);
    if (same.length > 1) toast.success(`Used for all ${same.length} from ${line.name}`);
  };

  // The bank lists these too, so importing ticks them off for "Match statement".
  const toTick = useMemo(() => {
    const onStatement = new Set(existing);
    return transactions
      .filter((t) => onStatement.has(t.id) && !isCleared(t, accountId))
      .map((t) => t.id);
  }, [existing, transactions, accountId]);

  const handleImport = () => {
    if (!accountId || (selected.length === 0 && toTick.length === 0)) return;
    const ids = bulkAddTransactions(
      selected.map((i) => statementTransaction(lines[i], accountId, categoryOf(i), keepBankText)),
    );
    setCleared(toTick, accountId, true);
    toast.success(
      ids.length > 0
        ? `Imported ${ids.length} transaction${ids.length === 1 ? '' : 's'}`
        : `Ticked ${toTick.length} transaction${toTick.length === 1 ? '' : 's'}`,
      {
        action: {
          label: 'Undo',
          onClick: () => {
            bulkDeleteTransactions(ids);
            setCleared(toTick, accountId, false);
          },
        },
      },
    );
    allowLeaving();
    navigate(`/account/${accountId}`, { replace: true });
  };

  const columnNames = useMemo(() => {
    if (!file || !columns) return [];
    const width = file.grid.reduce((max, row) => Math.max(max, row.length), 0);
    const titles = file.grid[columns.headerRow] ?? [];
    const sample = file.grid[columns.headerRow + 1] ?? [];
    return Array.from({ length: width }, (_, i) => titles[i] || sample[i] || `Column ${i + 1}`);
  }, [file, columns]);

  return (
    <>
      <Header innerClassName="rail:max-w-2xl">
        <HeaderIconButton onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft />
        </HeaderIconButton>
        <h1 className="text-base font-semibold">Import statement</h1>
        <HideAmountsToggle />
      </Header>

      <Main className="rail:max-w-2xl rail:pb-28">
        <div>
          <Label className={fieldLabel}>Account the statement is for</Label>
          <Select
            value={accountId}
            onValueChange={(v) => {
              setAccountId(v ?? '');
              setChoices({});
            }}
          >
            <SelectTrigger className="w-full" aria-label="Account the statement is for">
              <SelectValue placeholder="Select account">{account?.name}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {accounts.length === 0 && (
            <p className="text-muted-foreground mt-2 text-xs">
              Add the account first, then import its statement.
            </p>
          )}
        </div>

        <input
          ref={fileInput}
          type="file"
          accept=".csv,.tsv,.txt,.xls,.xlsx,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            void openFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <Button
          variant={file ? 'outline' : 'default'}
          size="lg"
          className="w-full"
          disabled={!account || reading}
          onClick={() => fileInput.current?.click()}
        >
          <FileUp size={16} />
          <span className="truncate">
            {reading ? 'Reading…' : file ? `${file.name} · change file` : 'Choose file'}
          </span>
        </Button>

        {!file && (
          <p className="text-muted-foreground text-sm">
            Download the statement from your bank as CSV or Excel (.xls or .xlsx). It is read on
            this device and never uploaded. You check every transaction before anything is added.
          </p>
        )}

        {file && columns && (
          <>
            <button
              type="button"
              onClick={() => setShowColumns((v) => !v)}
              aria-expanded={showColumns}
              className="text-primary -my-2 min-h-11 text-xs font-medium"
            >
              {showColumns ? 'Hide columns' : 'Change columns'}
            </button>
            {showColumns && (
              <section className="card-elevated space-y-3 rounded-md p-4" aria-label="Columns">
                {!areColumnsUsable(columns) && (
                  <p className="text-sm">
                    Tell Finio which column is which. It needs the date, the description and an
                    amount.
                  </p>
                )}
                <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                  {COLUMN_FIELDS.map(({ key, label }) => (
                    <div key={key} className="min-w-0">
                      <Label className={fieldLabel}>{label}</Label>
                      <Select
                        value={String(columns[key])}
                        onValueChange={(v) => changeColumn({ [key]: Number(v ?? -1) })}
                      >
                        <SelectTrigger className="w-full" aria-label={label}>
                          <SelectValue>
                            {columns[key] < 0 ? 'Not in the file' : columnNames[columns[key]]}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="-1">Not in the file</SelectItem>
                          {columnNames.map((name, i) => (
                            <SelectItem key={i} value={String(i)}>
                              {name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
                {columns.debit < 0 && columns.credit < 0 && columns.amount >= 0 && (
                  <SwitchField
                    title="A plain amount is money in"
                    description="Turn this on if payments and income came out swapped."
                    checked={columns.positiveIs === 'in'}
                    onCheckedChange={(on) => changeColumn({ positiveIs: on ? 'in' : 'out' })}
                  />
                )}
              </section>
            )}

            {lines.length === 0 ? (
              <p className="text-muted-foreground py-8 text-center text-sm">
                No transactions found with these columns.
              </p>
            ) : (
              <>
                <section className="card-elevated rounded-md p-4">
                  <p className="text-sm font-medium">
                    {selected.length} of {lines.length} to import
                  </p>
                  <p className="text-muted-foreground mt-1 text-xs">
                    {money(total('expense'))} out · {money(total('income'))} in
                  </p>
                  {alreadyThere > 0 && (
                    <p className="text-muted-foreground mt-1 text-xs">
                      {alreadyThere} already in Finio, so{' '}
                      {alreadyThere === 1 ? 'it is' : 'they are'} left out.
                    </p>
                  )}
                  {parsed.unreadable > 0 && (
                    <p className="text-destructive mt-1 text-xs">
                      {parsed.unreadable} row{parsed.unreadable === 1 ? '' : 's'} had an amount that
                      couldn't be read and {parsed.unreadable === 1 ? 'is' : 'are'} not listed.
                    </p>
                  )}
                  <div className="border-border mt-3 border-t pt-3">
                    <SwitchField
                      title="Keep the bank's full text"
                      description="Saved as the note, even when the merchant's name was found in it."
                      checked={keepBankText}
                      onCheckedChange={setKeepBankText}
                    />
                  </div>
                </section>

                <ul className="card-elevated divide-border divide-y overflow-hidden rounded-md">
                  {lines.slice(0, shown).map((line, i) => {
                    const include = included(i);
                    const title = line.name || line.description || 'Transaction';
                    const category = categories.find((c) => c.id === categoryOf(i))?.name;
                    return (
                      <li
                        key={line.row}
                        className={`flex items-center gap-3 px-3 py-2 ${include ? '' : 'opacity-60'}`}
                      >
                        <Checkbox
                          checked={include}
                          aria-label={`Import ${title}`}
                          onCheckedChange={(checked) =>
                            setChoices((prev) => ({
                              ...prev,
                              [line.row]: { ...prev[line.row], include: checked },
                            }))
                          }
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium" title={line.description}>
                            {title}
                          </p>
                          <p className="text-muted-foreground truncate text-xs">
                            {formatShortDate(line.date)}
                            {existing[i] !== null && ' · already in Finio'}
                          </p>
                          {include && (
                            <button
                              type="button"
                              onClick={() => setCategorizing(line)}
                              aria-label={`Category for ${title}: ${category ?? 'none'}`}
                              className="text-primary -mb-1 min-h-9 max-w-full truncate text-xs font-medium"
                            >
                              {category ?? 'Choose a category'}
                            </button>
                          )}
                        </div>
                        <span
                          className={`shrink-0 text-sm font-semibold ${line.type === 'income' ? 'text-positive' : ''}`}
                        >
                          {line.type === 'income' ? '+' : '-'}
                          {money(line.amount)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {lines.length > shown && (
                  <Button variant="outline" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                    Show {Math.min(PAGE_SIZE, lines.length - shown)} more
                  </Button>
                )}

                <div className="glass-chrome rail:left-20 fixed right-0 bottom-0 left-0 z-50 border-t border-[var(--glass-border)] px-3 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] lg:left-60">
                  <div className="mx-auto w-full max-w-lg">
                    <Button
                      size="lg"
                      className="w-full"
                      disabled={selected.length === 0 && toTick.length === 0}
                      onClick={handleImport}
                    >
                      {selected.length > 0
                        ? `Import ${selected.length} transaction${selected.length === 1 ? '' : 's'}`
                        : toTick.length > 0
                          ? `Tick off ${toTick.length} already in Finio`
                          : 'Nothing new to import'}
                    </Button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </Main>

      <Dialog open={categorizing !== null} onOpenChange={(o) => !o && setCategorizing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="truncate pe-8">
              {categorizing?.name || categorizing?.description}
            </DialogTitle>
          </DialogHeader>
          {categorizing && (
            <CategoryPicker
              categories={miscLast(
                categories.filter((c) => isCategoryValidForType(c, categorizing.type)),
              )}
              selectedId={categoryOf(lines.findIndex((l) => l.row === categorizing.row))}
              onSelect={(id) => chooseCategory(categorizing, id)}
              frequentIds={frequentCategoryIds(transactions, categorizing.type)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

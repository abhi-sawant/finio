import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Archive, ArchiveRestore, ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { useFinanceStore } from '@/store/useFinanceStore';
import { useLedger } from '@/hooks/useLedger';
import { useToday } from '@/hooks/useToday';
import { useTrackerMode } from '@/hooks/useTrackerMode';
import { accountHistory, type AccountHistoryRow } from '@/utils/accountHistory';
import { accountDisplayValue, depositCaption, isDepositAccount } from '@/utils/deposit';
import { formatCurrency, formatDate, formatShortDate, localDayKey } from '@/utils/formatters';
import { isUpcoming } from '@/utils/ledger';
import { ACCOUNT_TYPE_LABEL } from '@/components/accounts/note';
import { useDeleteAccount } from '@/components/accounts/useDeleteAccount';
import { useToggleArchive } from '@/components/accounts/useToggleArchive';
import { TransactionItem } from '@/components/transactions/TransactionItem';
import { Button } from '@/components/ui/button';
import { CardMenu } from '@/components/ui/card-menu';
import Header from '@/components/ui/header';
import { HeaderIconButton } from '@/components/ui/header-icon-button';
import Main from '@/components/ui/main';
import { NoteCard } from '@/components/ui/note-card';
import { noteFigureClass } from '@/components/ui/note-figure';

const PAGE_SIZE = 100;

/** One account: what it holds, and everything that moved it with the balance after each. */
export default function AccountDetail() {
  const navigate = useNavigate();
  const { id } = useParams();
  const { accounts } = useLedger();
  const today = useToday();
  const trackerMode = useTrackerMode();
  const transactions = useFinanceStore((s) => s.transactions);
  const categories = useFinanceStore((s) => s.categories);
  const labels = useFinanceStore((s) => s.labels);
  const hideAmounts = useFinanceStore((s) => s.settings.hideAmounts);
  const account = accounts.find((a) => a.id === id);

  const deleteAccount = useDeleteAccount();
  const toggleArchive = useToggleArchive();

  const [shown, setShown] = useState(PAGE_SIZE);
  const history = useMemo(
    () => (account ? accountHistory(account, transactions) : []),
    [account, transactions],
  );
  const days = useMemo(() => {
    const groups: { key: string; rows: AccountHistoryRow[] }[] = [];
    for (const row of history.slice(0, shown)) {
      const key = localDayKey(row.transaction.date);
      const last = groups[groups.length - 1];
      if (last?.key === key) last.rows.push(row);
      else groups.push({ key, rows: [row] });
    }
    return groups;
  }, [history, shown]);

  if (!account) return null;
  const deposit = isDepositAccount(account);
  const value = accountDisplayValue(account);
  const showValue = !trackerMode || (deposit && !account.archivedAt);

  return (
    <>
      <Header innerClassName="rail:max-w-xl">
        <HeaderIconButton onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft />
        </HeaderIconButton>
        <h1 className="min-w-0 truncate px-2 text-base font-semibold">{account.name}</h1>
        <CardMenu
          label={`More actions for ${account.name}`}
          className="border-border bg-card size-10 border"
          items={[
            {
              label: 'Edit account',
              icon: Pencil,
              onSelect: () => navigate(`/edit-account/${account.id}`),
            },
            {
              label: account.archivedAt ? 'Reopen account' : 'Archive account',
              icon: account.archivedAt ? ArchiveRestore : Archive,
              onSelect: () => void toggleArchive(account),
            },
            {
              label: 'Delete account',
              icon: Trash2,
              onSelect: async () => {
                if (await deleteAccount(account)) navigate(-1);
              },
              destructive: true,
            },
          ]}
        />
      </Header>

      <Main className="rail:max-w-xl">
        <NoteCard>
          <p className="text-muted-foreground text-sm font-medium">
            {account.archivedAt
              ? `Closed on ${formatShortDate(account.archivedAt)}`
              : deposit
                ? depositCaption(account)
                : ACCOUNT_TYPE_LABEL[account.type]}
          </p>
          {showValue && (
            <p
              className={`font-money mt-1 leading-[1.05] ${noteFigureClass(formatCurrency(value, false, hideAmounts))} ${value < 0 ? 'text-destructive' : ''}`}
            >
              {formatCurrency(value, false, hideAmounts)}
            </p>
          )}
          <p className="text-muted-foreground mt-1.5 text-xs">
            {history.length} transaction{history.length === 1 ? '' : 's'}
            {!trackerMode && account.openingBalance !== 0 && (
              <> · opened with {formatCurrency(account.openingBalance, false, hideAmounts)}</>
            )}
          </p>
        </NoteCard>

        {history.length === 0 ? (
          <p className="text-muted-foreground py-10 text-center text-sm">
            Nothing recorded on this account yet.
          </p>
        ) : (
          days.map((day) => (
            <section key={day.key} aria-label={formatDate(day.rows[0].transaction.date)}>
              <h2 className="text-muted-foreground ps-2 pb-1.5 text-xs font-medium">
                {isUpcoming(day.rows[0].transaction, new Date(today)) && 'Upcoming · '}
                {formatDate(day.rows[0].transaction.date)}
              </h2>
              <div className="card-elevated divide-border divide-y overflow-hidden rounded-md">
                {day.rows.map(({ transaction, delta, balanceAfter }) => (
                  <TransactionItem
                    key={transaction.id}
                    transaction={transaction}
                    categories={categories}
                    accounts={accounts}
                    labels={labels}
                    accountView={{ delta, balanceAfter: trackerMode ? null : balanceAfter }}
                    onClick={() => navigate(`/edit-transaction/${transaction.id}`)}
                  />
                ))}
              </div>
            </section>
          ))
        )}
        {history.length > shown && (
          <Button variant="outline" onClick={() => setShown((n) => n + PAGE_SIZE)}>
            Show older transactions
          </Button>
        )}
      </Main>
    </>
  );
}

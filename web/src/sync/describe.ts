/** How a record is named in the sync dialogs (spec/sync-ui.md sections 5 and 6). Pure. */
import { format, parse } from 'date-fns';
import { ENTITY_LABELS } from '@/utils/importValidation';
import { formatCurrency } from '@/utils/formatters';
import { recordIdentity, type LedgerData, type SyncCollection } from './records';
import type { RecordRef } from './merge';

export const RECORD_TYPES: Record<SyncCollection, string> = {
  settings: 'Settings',
  accounts: 'Account',
  transactions: 'Transaction',
  categories: 'Category',
  labels: 'Label',
  budgets: 'Budget',
  recurring: 'Recurring rule',
  templates: 'Template',
  goals: 'Savings goal',
  goalContributions: 'Goal contribution',
  people: 'Person',
  debtEntries: 'Debt entry',
  netWorthSnapshots: 'Net worth snapshot',
  loans: 'Loan',
  loanPrepayments: 'Loan prepayment',
};

/** "accounts, transactions and budgets". */
export function typeList(collections: SyncCollection[]): string {
  const names = collections.map((c) =>
    c === 'settings' ? 'settings' : ENTITY_LABELS[c].toLowerCase(),
  );
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

type Row = Record<string, unknown>;

export function describeRecord(
  state: LedgerData,
  { c, id }: RecordRef,
  hideAmounts: boolean,
): string {
  if (c === 'settings') return 'Shared settings';
  const rows = state[c] as unknown as Row[];
  const row = rows.find((r) => recordIdentity(c, r) === id);
  if (!row) return 'Deleted record';

  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const nameIn = (list: { id: string; name: string }[], key: unknown) =>
    list.find((x) => x.id === key)?.name ?? '';
  const category = () => {
    const splits = row.splits as { categoryId: string }[] | undefined;
    return nameIn(state.categories, row.categoryId || splits?.[0]?.categoryId);
  };

  let name: string;
  switch (c) {
    case 'transactions': {
      const what = text(row.note) || text(row.merchant) || category();
      const amount = formatCurrency(Number(row.amount), false, hideAmounts);
      return what ? `${what} · ${amount}` : amount;
    }
    case 'recurring':
      name = text(row.note) || category();
      break;
    case 'budgets':
      name =
        (row.labelId
          ? nameIn(state.labels, row.labelId)
          : nameIn(state.categories, row.categoryId)) || 'Overall';
      break;
    case 'goalContributions':
      name = nameIn(state.goals, row.goalId);
      break;
    case 'debtEntries':
      name = nameIn(state.people, row.personId);
      break;
    case 'loanPrepayments':
      name = nameIn(state.loans, row.loanId);
      break;
    case 'netWorthSnapshots':
      name = format(parse(String(row.periodKey), 'yyyy-MM', new Date()), 'MMMM yyyy');
      break;
    default:
      name = text(row.name);
  }
  return name || RECORD_TYPES[c];
}

const LIST_PAGES: Record<SyncCollection, string> = {
  settings: '/settings/profile',
  accounts: '/accounts',
  transactions: '/transactions',
  categories: '/manage-categories',
  labels: '/manage-labels',
  budgets: '/budgets',
  recurring: '/recurring',
  templates: '/templates',
  goals: '/goals',
  goalContributions: '/goals',
  people: '/debts',
  debtEntries: '/debts',
  netWorthSnapshots: '/analytics',
  loans: '/loans',
  loanPrepayments: '/loans',
};

/** Where a tap on the record goes. */
export function recordPath(state: LedgerData, { c, id }: RecordRef): string {
  if (c === 'transactions' && state.transactions.some((t) => t.id === id)) {
    return `/edit-transaction/${id}`;
  }
  if (c === 'accounts' && state.accounts.some((a) => a.id === id)) return `/account/${id}`;
  return LIST_PAGES[c];
}

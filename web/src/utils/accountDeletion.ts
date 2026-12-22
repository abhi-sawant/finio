import type { Loan, RecurringTransaction, Transaction, TransactionTemplate } from '@/types';

/** Everything `deleteAccount` takes with it, in the order it is listed to the user. */
export interface AccountDeletionImpact {
  transactions: number;
  recurring: number;
  /** Loan names. Their prepayments go with them. */
  loans: string[];
  templates: number;
}

const touches = (accountId: string) => (row: { accountId: string; toAccountId?: string }) =>
  row.accountId === accountId || row.toAccountId === accountId;

export function accountDeletionImpact(
  accountId: string,
  data: {
    transactions: Transaction[];
    recurring: RecurringTransaction[];
    loans: Loan[];
    templates: TransactionTemplate[];
  },
): AccountDeletionImpact {
  return {
    transactions: data.transactions.filter(touches(accountId)).length,
    recurring: data.recurring.filter(touches(accountId)).length,
    loans: data.loans.filter((l) => l.accountId === accountId).map((l) => l.name),
    templates: data.templates.filter(touches(accountId)).length,
  };
}

/** The confirm dialog's text: exactly what goes, or that nothing else does. */
export function describeAccountDeletion(impact: AccountDeletionImpact): string {
  const count = (n: number, noun: string) => (n > 0 ? [`${n} ${noun}${n === 1 ? '' : 's'}`] : []);
  const parts = [
    ...count(impact.transactions, 'transaction'),
    ...count(impact.recurring, 'recurring rule'),
    ...(impact.loans.length > 0
      ? [
          `${impact.loans.length} loan${impact.loans.length === 1 ? '' : 's'} (${impact.loans.join(', ')})`,
        ]
      : []),
    ...count(impact.templates, 'template'),
  ];
  if (parts.length === 0) return 'Nothing else uses this account.';
  const list =
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
  return `This also deletes ${list}.`;
}

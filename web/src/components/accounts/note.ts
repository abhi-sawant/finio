import { depositCaption, isDepositAccount } from '@/utils/deposit';
import { investmentKindLabel, isInvestmentAccount } from '@/utils/investment';
import type { Account, AccountType } from '@/types';

/**
 * Every account is printed like a rupee denomination, and the denomination is decided by the
 * account's *type* — never by its user-chosen colour — so the system stays learnable: a card is
 * always the ₹2000 magenta, a deposit always the ₹200 yellow. Tints live in index.css
 * (`--note-<value>` and `--note-<value>-ink`), each with a hand-tuned dark-mode pair.
 */
export type Denomination = '10' | '20' | '50' | '100' | '200' | '500' | '2000';

export const ACCOUNT_DENOMINATION: Record<AccountType, Denomination> = {
  savings: '500', // stone
  credit: '2000', // magenta
  fd: '200', // yellow
  rd: '200',
  cash: '10', // chocolate
  investment: '50', // blue
};

/** Inline style that paints an element in its account type's note tint. */
export function noteStyle(type: AccountType): React.CSSProperties {
  const d = ACCOUNT_DENOMINATION[type] ?? '100';
  return { backgroundImage: `var(--note-${d})`, color: `var(--note-${d}-ink)` };
}

/** The caption under an account's name. */
export function accountCaption(account: Account): string {
  if (isDepositAccount(account)) return depositCaption(account);
  if (isInvestmentAccount(account)) return investmentKindLabel(account);
  return ACCOUNT_TYPE_LABEL[account.type];
}

/** Human labels for account types — the row captions and note tiles show these, never the raw key. */
export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  savings: 'Savings',
  cash: 'Cash',
  credit: 'Credit card',
  fd: 'Fixed deposit',
  rd: 'Recurring deposit',
  investment: 'Investment',
};

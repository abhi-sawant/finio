import { parseISO } from 'date-fns';
import { roundMoney, sumTransactionDeltas } from '@/store/balance';
import type { Account, InvestmentKind, InvestmentValuation, Transaction } from '@/types';

/**
 * Investments and property: accounts whose worth the user updates by hand.
 *
 * Two figures, never mixed up. The money put in is the ordinary book balance (opening balance plus
 * transfers in, less transfers out). The value is the last valuation plus whatever moved in or out
 * after it, so an SIP posted since the last update already counts. With no valuation yet, the value
 * is the money put in.
 */

export const INVESTMENT_KIND_LABEL: Record<InvestmentKind, string> = {
  'mutual-fund': 'Mutual fund',
  stocks: 'Stocks',
  ppf: 'PPF',
  epf: 'EPF',
  nps: 'NPS',
  gold: 'Gold',
  property: 'Property',
  other: 'Other investment',
};

export const INVESTMENT_KINDS = Object.keys(INVESTMENT_KIND_LABEL) as InvestmentKind[];

type InvestmentAccount = Pick<Account, 'id' | 'type' | 'openingBalance' | 'investment'>;

export function isInvestmentAccount(account: Pick<Account, 'type'>): boolean {
  return account.type === 'investment';
}

export function investmentKindLabel(account: Pick<Account, 'investment'>): string {
  return INVESTMENT_KIND_LABEL[account.investment?.kind ?? 'other'];
}

/** The newest valuation on or before `asOf`, or null. */
export function latestValuation(
  account: Pick<Account, 'investment'>,
  asOf: Date,
): InvestmentValuation | null {
  let latest: InvestmentValuation | null = null;
  let latestTime = -Infinity;
  for (const valuation of account.investment?.valuations ?? []) {
    const time = parseISO(valuation.date).getTime();
    if (time <= asOf.getTime() && time >= latestTime) {
      latest = valuation;
      latestTime = time;
    }
  }
  return latest;
}

/** Net money that moved into the account after `from` (exclusive) up to `to`. */
function movedBetween(
  accountId: string,
  transactions: Transaction[],
  from: number,
  to: number,
): number {
  const moved = transactions.filter((t) => {
    if (t.accountId !== accountId && t.toAccountId !== accountId) return false;
    const time = parseISO(t.date).getTime();
    return time > from && time <= to;
  });
  return sumTransactionDeltas(moved).get(accountId) ?? 0;
}

/** Money put in less money taken out, as of `asOf`. Negative once more came out than went in. */
export function investedAt(
  account: InvestmentAccount,
  transactions: Transaction[],
  asOf: Date,
): number {
  return roundMoney(
    account.openingBalance + movedBetween(account.id, transactions, -Infinity, asOf.getTime()),
  );
}

export function investmentValueAt(
  account: InvestmentAccount,
  transactions: Transaction[],
  asOf: Date,
): number {
  const valuation = latestValuation(account, asOf);
  if (!valuation) return investedAt(account, transactions, asOf);
  const since = parseISO(valuation.date).getTime();
  return roundMoney(
    valuation.value + movedBetween(account.id, transactions, since, asOf.getTime()),
  );
}

export interface InvestmentSummary {
  value: number;
  invested: number;
  gain: number;
  /** Gain as a fraction of what was put in, or null when that is zero or less. */
  gainRatio: number | null;
  /** When the value was last entered, or null when it never was. */
  valuedAt: string | null;
}

export function investmentSummary(
  account: InvestmentAccount,
  transactions: Transaction[],
  now: Date,
): InvestmentSummary {
  const value = investmentValueAt(account, transactions, now);
  const invested = investedAt(account, transactions, now);
  const gain = roundMoney(value - invested);
  return {
    value,
    invested,
    gain,
    gainRatio: invested > 0 ? gain / invested : null,
    valuedAt: latestValuation(account, now)?.date ?? null,
  };
}

/** The list with `valuation` in it, oldest first. One at the same moment is replaced. */
export function withValuation(
  valuations: InvestmentValuation[],
  valuation: InvestmentValuation,
): InvestmentValuation[] {
  return [...valuations.filter((v) => v.date !== valuation.date), valuation].sort(
    (a, b) => parseISO(a.date).getTime() - parseISO(b.date).getTime(),
  );
}

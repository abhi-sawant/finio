import type { Account, InvestmentValuation, Transaction } from '@/types';
import { accountDisplayValue } from '@/utils/deposit';
import { getTotalInvestmentValue } from '@/utils/calculations';
import {
  INVESTMENT_KIND_LABEL,
  investedAt,
  investmentKindLabel,
  investmentSummary,
  investmentValueAt,
  latestValuation,
  withValuation,
} from '@/utils/investment';
import { netWorthAt } from '@/utils/netWorth';
import { at, gc, type GoldenCase } from '../golden';

// Money put in against the value entered by hand, with transfers before and after the valuation.

const iso = (m: number, d: number, h = 12) => at(2026, m, d, h).toISOString();

const fund = (valuations: InvestmentValuation[], extra: Partial<Account> = {}): Account => ({
  id: 'fund',
  name: 'Index fund',
  type: 'investment',
  color: '#000',
  icon: 'trending-up',
  balance: 0,
  openingBalance: 100000,
  createdAt: iso(1, 1),
  investment: { kind: 'mutual-fund', valuations },
  ...extra,
});

let next = 0;
const move = (amount: number, out: boolean, date: string): Transaction => ({
  id: `m${(next += 1)}`,
  type: 'transfer',
  amount,
  accountId: out ? 'fund' : 'bank',
  toAccountId: out ? 'bank' : 'fund',
  categoryId: 'cat-13',
  date,
  note: '',
  labels: [],
  createdAt: date,
});

export default function cases(): GoldenCase[] {
  next = 0;
  const out: GoldenCase[] = [];
  const rows = [
    move(5000, false, iso(2, 5)),
    move(5000.55, false, iso(3, 5)),
    move(2000, true, iso(3, 20)),
    move(5000, false, iso(4, 5)),
    // A dividend paid straight in, and a charge taken from it.
    { ...move(250.25, false, iso(4, 10)), type: 'income' as const, accountId: 'fund' },
    { ...move(99.1, true, iso(4, 11)), type: 'expense' as const },
  ].map((t) => (t.type === 'transfer' ? t : { ...t, toAccountId: undefined }));
  const v = (m: number, d: number, value: number, h = 12) => ({ date: iso(m, d, h), value });
  const accounts: [string, Account][] = [
    ['never valued', fund([])],
    ['valued twice', fund([v(1, 31, 104000), v(3, 10, 121500.75)])],
    ['out of order', fund([v(3, 10, 121500.75), v(1, 31, 104000)])],
    ['worth nothing', fund([v(3, 31, 0)])],
    ['same moment as a transfer', fund([v(3, 5, 110000)])],
    ['more taken out than put in', fund([v(3, 31, 5000)], { openingBalance: -20000 })],
    ['no terms', fund([], { investment: undefined })],
    ['bad date', fund([{ date: 'nope', value: 5 }, v(1, 31, 104000)])],
  ];
  for (const [name, account] of accounts) {
    out.push(gc('investmentKindLabel', [account], investmentKindLabel(account), name));
    for (const now of [at(2026, 1, 15), at(2026, 3, 5, 12), at(2026, 3, 15), at(2026, 6, 1)]) {
      out.push(
        gc('latestValuation', [account, now], latestValuation(account, now), name),
        gc('investedAt', [account, rows, now], investedAt(account, rows, now), name),
        gc('investmentValueAt', [account, rows, now], investmentValueAt(account, rows, now), name),
        gc('investmentSummary', [account, rows, now], investmentSummary(account, rows, now), name),
        gc(
          'accountDisplayValue',
          [account, rows, now],
          accountDisplayValue(account, rows, now),
          name,
        ),
        gc('netWorthAt', [[account], rows, now], netWorthAt([account], rows, now), name),
      );
    }
  }
  const total = [
    accounts[1][1],
    fund([], { id: 'gold' }),
    fund([], { id: 'old', archivedAt: iso(2, 1) }),
  ];
  out.push(
    gc(
      'getTotalInvestmentValue',
      [total, rows, at(2026, 6, 1)],
      getTotalInvestmentValue(total, rows, at(2026, 6, 1)),
    ),
  );
  for (const [list, added] of [
    [[], v(1, 1, 5)],
    [[v(1, 1, 5), v(3, 1, 7)], v(2, 1, 6)],
    [[v(1, 1, 5), v(3, 1, 7)], v(3, 1, 8)],
  ] as [InvestmentValuation[], InvestmentValuation][]) {
    out.push(gc('withValuation', [list, added], withValuation(list, added)));
  }
  out.push(gc('INVESTMENT_KIND_LABEL', [], INVESTMENT_KIND_LABEL));
  return out;
}

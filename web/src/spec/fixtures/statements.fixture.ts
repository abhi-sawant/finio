import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Transaction } from '@/types';
import { decodeText, readCsv, readStatementFile } from '@/utils/statementFile';
import {
  areColumnsUsable,
  detectColumns,
  matchExisting,
  parseAmount,
  parseStatement,
  parseStatementDate,
  statementPartyName,
  statementTransaction,
} from '@/utils/statementImport';
import { matchStatement, withCleared } from '@/utils/statementMatch';
import { at, gc, type GoldenCase } from '../golden';

// Bank statements: reading the file, finding the columns, recognising what is already recorded and
// ticking rows off. The sample files are in spec/fixtures/statements.

const SAMPLES = fileURLToPath(new URL('../../../../spec/fixtures/statements/', import.meta.url));

const CSVS: [string, string][] = [
  [
    'two columns, address above',
    'HDFC BANK LTD,,,\nStatement date,30/06/2026,,\n\nDate,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n01/06/26,"UPI-SWIGGY-SWIGGY@YBL-YESB0YBLUPI-415212345678-PAY",0000,01/06/26,"1,450.50",,98549.50\n02/06/26,NEFT CR-CITI0000001-ACME CORP-SALARY JUN,1,02/06/26,,85000.00,183549.50\n03/06/26,OPENING ENTRY,,03/06/26,0.00,0.00,1\n04/06/26,BROKEN ROW,,04/06/26,12x4,,1\nTotal,,,,1450.50,85000,\n',
  ],
  [
    'one amount with Dr/Cr column',
    'Txn Date;Value Date;Description;Dr/Cr;Amount (INR)\n13-Jun-2026;14-Jun-2026;TO TRANSFER-UPI/DR/415/ZOMATO/YESB/zomato@y/Pay;DR;320.00\n14-Jun-2026;14-Jun-2026;BY TRANSFER-IMPS/P2A/4152/RAHUL/HDFC;CR;1,000.00\n',
  ],
  [
    'one signed amount',
    'Date\tDetails\tAmount\n2026-06-01\tCoffee\t-180\n2026-06-02\tInterest\t42.5\n',
  ],
  [
    'card, credits marked Cr',
    'Date,Transaction Details,Amount (Rs.)\n05/06/2026,AMAZON PAY INDIA,1299.00\n07/06/2026,PAYMENT RECEIVED,5000.00 Cr\n',
  ],
  ['month first', 'Date,Description,Debit,Credit\n06/13/2026,A,10,\n06/02/2026,B,,20\n'],
  ['no titles', '01/06/2026,Rent for June,22000\n02/06/2026,Milk and bread,85\n'],
  ['nothing usable', 'hello,world\nfoo,bar\n'],
  ['debit only', 'Date,Particulars,Spent\n01/06/2026,Tea,20\n'],
];

export default async function cases(): Promise<GoldenCase[]> {
  const out: GoldenCase[] = [];

  for (const file of readdirSync(SAMPLES).sort()) {
    const grid = await readStatementFile(new Uint8Array(readFileSync(SAMPLES + file)));
    // The long texts only prove the reader's joins; they would make up most of this file.
    const short = grid.map((r) =>
      r.map((c) => (c.length > 200 ? `${c.length}:${c.slice(0, 40)}` : c)),
    );
    out.push(gc('readStatementFile', [file], short, file));
    const columns = detectColumns(grid, false);
    out.push(
      gc(
        'sampleStatement',
        [file],
        [
          columns,
          parseStatement(grid, columns).lines.map((l) => [l.date, l.type, l.amount, l.name]),
        ],
        file,
      ),
    );
  }

  for (const [name, text] of CSVS) {
    const grid = readCsv(text);
    out.push(gc('readCsv', [text], grid, name));
    for (const isCard of [false, true]) {
      const columns = detectColumns(grid, isCard);
      out.push(
        gc('detectColumns', [grid, isCard], columns, name),
        gc('areColumnsUsable', [columns], areColumnsUsable(columns), name),
        gc('parseStatement', [grid, columns], parseStatement(grid, columns), name),
      );
    }
  }
  for (const text of [
    '',
    'a',
    '"a ""b"" c",d\r\ne,"f\ng"\n',
    'a|b|c\n1|2|3\n',
    '"unclosed,a\nb',
    ' x , y \n\n , \nz',
    '\uFEFFDate,Amount\n1,2',
  ]) {
    out.push(gc('readCsv', [text], readCsv(text)));
  }
  for (const bytes of [
    [0xef, 0xbb, 0xbf, 0x41],
    [0xff, 0xfe, 0x41, 0, 0xb9, 0x20],
    [0xfe, 0xff, 0, 0x41, 0x20, 0xb9],
    [0x43, 0x61, 0x66, 0xe9],
    [0x43, 0xc3, 0xa9],
  ]) {
    out.push(gc('decodeText', [bytes], decodeText(new Uint8Array(bytes))));
  }

  for (const text of [
    '1,23,456.78',
    '(500.00)',
    '-500',
    '- 500',
    '500-',
    '₹ 500 Cr',
    '500.00DR',
    'Rs. 1,000',
    'INR 20.5',
    '.5',
    '0.00',
    '-0',
    '',
    ' ',
    '12x4',
    '1.2.3',
    '5 D',
    '5 c.',
    'Rs.',
    '+75',
    '1e5',
    '10.005',
    '₹-40',
  ]) {
    out.push(gc('parseAmount', [text], parseAmount(text)));
  }
  for (const text of [
    '01/06/26',
    '1-6-2026',
    '2026-06-01',
    '2026/6/1 10:22',
    '01 Jun 2026',
    '01-JUN-26',
    '1June2026',
    '31/06/2026',
    '29/02/2024',
    '29/02/2025',
    '00/01/2026',
    '13/13/2026',
    '05.06.2026',
    '01/06/2026 09:15:22',
    'Jun 1, 2026',
    '',
    'Total',
    '01/06/1980',
    '1/2/333',
    '01 Foo 2026',
    '2026-06-011',
  ]) {
    for (const monthFirst of [false, true]) {
      out.push(gc('parseStatementDate', [text, monthFirst], parseStatementDate(text, monthFirst)));
    }
  }
  for (const text of [
    'UPI-SWIGGY-SWIGGY@YBL-YESB0YBLUPI-415212345678-PAYMENT',
    'TO TRANSFER-UPI/DR/415212345678/SWIGGY/YESB/swiggy@y/Pay--',
    'UPI/415212345678/Blue Tokai/bluetokai@ok/HDFC BANK',
    'UPI/P2M/415212345678/ZOMATO LTD/Payment/YES BANK',
    'NEFT CR-CITI0000001-ACME CORP-SALARY JUN-CITIN26061234',
    'IMPS-515112345678-RAHUL SHARMA-HDFC-XXXXXXXX1234',
    'POS 416021XXXXXX1234 AMAZON IN',
    'ACH D- HDFC MUTUAL FUND-0001234',
    'upi/ravi.kumar22@okaxis/415212345678',
    'UPI-415212345678',
    'ATM WDL 1234 MUMBAI',
    'Interest credit',
    'Pay to UPISTORE',
    'MMT/IMPS/415212345678/rent/ASHA M/ICIC0000001',
    'ECOM PUR/FLIPKART/BANGALORE',
    '',
  ]) {
    out.push(gc('statementPartyName', [text], statementPartyName(text)));
  }

  const tx = (
    id: string,
    day: number,
    amount: number,
    extra: Partial<Transaction> = {},
  ): Transaction => ({
    id,
    type: 'expense',
    amount,
    accountId: 'bank',
    categoryId: 'food',
    date: at(2026, 6, day, 22).toISOString(),
    note: '',
    labels: [],
    createdAt: at(2026, 6, day, 22).toISOString(),
    ...extra,
  });
  const ledger = [
    tx('near', 3, 100),
    tx('exact', 5, 100),
    tx('income', 5, 100, { type: 'income' }),
    tx('other-account', 5, 70, { accountId: 'cash' }),
    tx('in-transfer', 7, 500, { type: 'transfer', accountId: 'cash', toAccountId: 'bank' }),
    tx('out-transfer', 8, 500, { type: 'transfer', toAccountId: 'cash' }),
    tx('too-far', 20, 33.33),
    tx('paise', 11, 0.3, { clearedFor: ['bank'] }),
  ];
  const line = (day: number, amount: number, type: 'expense' | 'income' = 'expense') => ({
    row: day,
    date: `2026-06-${String(day).padStart(2, '0')}`,
    description: 'UPI-SWIGGY-x',
    name: 'SWIGGY',
    type,
    amount,
  });
  for (const lines of [
    [line(5, 100), line(5, 100), line(5, 100)],
    [line(5, 100, 'income'), line(6, 500, 'income'), line(8, 500), line(5, 70)],
    [line(16, 33.33), line(17, 33.33), line(12, 0.3)],
    // Both fit both; the closer pair wins however the lines are ordered.
    [line(2, 100), line(4, 100)],
    [],
  ]) {
    for (const accountId of ['bank', 'cash']) {
      out.push(
        gc('matchExisting', [lines, accountId, ledger], matchExisting(lines, accountId, ledger)),
      );
    }
  }
  for (const [l, keep] of [
    [line(5, 100), false],
    [line(5, 100), true],
    [{ ...line(5, 12.5, 'income'), name: '', description: '  Interest   credit ' }, false],
    [{ ...line(5, 1), name: '', description: 'x'.repeat(900) }, false],
  ] as [ReturnType<typeof line>, boolean][]) {
    out.push(
      gc(
        'statementTransaction',
        [l, 'bank', 'food', keep],
        statementTransaction(l, 'bank', 'food', keep),
      ),
    );
  }

  const account = { id: 'bank', openingBalance: 1000.1 };
  const ticked = ledger.map((t) => (t.id === 'exact' ? withCleared(t, 'bank', true) : t));
  for (const rows of [ledger, ticked]) {
    for (const until of [at(2026, 6, 5, 23, 59), at(2026, 6, 30, 23, 59)]) {
      for (const balance of [0, 900.1, -50]) {
        const match = matchStatement(account, rows, until, balance);
        out.push(
          gc('matchStatement', [account, rows, until, balance], {
            ...match,
            rows: match.rows.map((r) => [r.transaction.id, r.delta, r.cleared]),
          }),
        );
      }
    }
  }
  const both = tx('b', 1, 5, { type: 'transfer', toAccountId: 'cash', clearedFor: ['bank'] });
  for (const [t, id, on] of [
    [both, 'cash', true],
    [both, 'bank', false],
    [both, 'bank', true],
    [both, 'cash', false],
    [ledger[0], 'bank', true],
  ] as [Transaction, string, boolean][]) {
    out.push(gc('withCleared', [t, id, on], withCleared(t, id, on)));
  }
  return out;
}

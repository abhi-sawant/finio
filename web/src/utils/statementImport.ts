import { differenceInCalendarDays, parseISO } from 'date-fns';
import { roundMoney, sumTransactionDeltas } from '@/store/balance';
import { MAX_NAME_LENGTH, MAX_NOTE_LENGTH, cleanText } from './validation';
import type { Transaction } from '@/types';

/**
 * Turns the rows of a bank statement into transactions to review. Every bank names and orders its
 * columns differently, so the columns are guessed from their titles and the user can correct them.
 */

/** Column positions, or -1 for a column the file doesn't have. */
export interface StatementColumns {
  /** The titles' row; the transactions start after it. -1 when the file has none. */
  headerRow: number;
  date: number;
  description: number;
  /** Separate columns for money out and money in… */
  debit: number;
  credit: number;
  /** …or one amount, with its direction in another column, a sign, or a "Cr" after it. */
  amount: number;
  direction: number;
  /** What an amount with nothing to say its direction means. */
  positiveIs: 'out' | 'in';
}

export interface StatementLine {
  /** Row in the file, counted from 0. */
  row: number;
  /** `yyyy-MM-dd`. */
  date: string;
  /** The bank's own text. */
  description: string;
  /** Who it was with, when the bank's text follows a known pattern; else ''. */
  name: string;
  type: 'expense' | 'income';
  amount: number;
}

export interface ParsedStatement {
  lines: StatementLine[];
  /** Rows with a date whose amount couldn't be read. */
  unreadable: number;
}

/** Titles are looked for this far down: banks print the address and account details first. */
const HEADER_SEARCH_ROWS = 60;

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim();

const DATE_TITLE = /\bdate\b|^dt$|\b(txn|tran|value|post) dt\b/;
const DESCRIPTION_TITLE =
  /\b(narration|description|particulars|details|remarks|transaction info|merchant)\b/;
const DEBIT_TITLE = /\b(withdrawals?|debits?|dr|paid out|money out|spent)\b/;
const CREDIT_TITLE = /\b(deposits?|credits?|cr|paid in|money in|received)\b/;
const AMOUNT_TITLE = /\b(amount|amt|inr|rs)\b/;

function titlesOf(row: string[]): Omit<StatementColumns, 'headerRow' | 'positiveIs'> {
  const columns = { date: -1, description: -1, debit: -1, credit: -1, amount: -1, direction: -1 };
  row.forEach((cell, i) => {
    const title = words(cell);
    if (!title || title.length > 60) return;
    if (/\bbalance\b/.test(title)) return;
    if (DATE_TITLE.test(title)) {
      // "Value date" is when interest starts; the transaction date is the one people remember.
      if (columns.date < 0 || /\bvalue\b/.test(words(row[columns.date]))) columns.date = i;
      return;
    }
    const debit = DEBIT_TITLE.test(title);
    const credit = CREDIT_TITLE.test(title);
    if (debit && credit) {
      if (AMOUNT_TITLE.test(title)) {
        if (columns.amount < 0) columns.amount = i;
      } else if (columns.direction < 0) columns.direction = i;
    } else if (debit) {
      if (columns.debit < 0) columns.debit = i;
    } else if (credit) {
      if (columns.credit < 0) columns.credit = i;
    } else if (DESCRIPTION_TITLE.test(title)) {
      if (columns.description < 0) columns.description = i;
    } else if (AMOUNT_TITLE.test(title)) {
      if (columns.amount < 0) columns.amount = i;
    } else if (columns.direction < 0 && /^(transaction |txn )?type$/.test(title)) {
      columns.direction = i;
    }
  });
  return columns;
}

/** Enough columns to make transactions from. */
export function areColumnsUsable(columns: StatementColumns): boolean {
  return (
    columns.date >= 0 &&
    columns.description >= 0 &&
    (columns.amount >= 0 || columns.debit >= 0 || columns.credit >= 0)
  );
}

export function detectColumns(grid: string[][], isCreditCard: boolean): StatementColumns {
  let best: StatementColumns | null = null;
  let bestScore = 0;
  for (let r = 0; r < Math.min(grid.length, HEADER_SEARCH_ROWS); r += 1) {
    const titles = titlesOf(grid[r]);
    const score =
      (titles.date >= 0 ? 2 : 0) +
      (titles.description >= 0 ? 1 : 0) +
      (titles.debit >= 0 && titles.credit >= 0 ? 2 : titles.amount >= 0 ? 1 : 0);
    // The address block can mention a date too, so a title row needs an amount or a description.
    if (titles.date >= 0 && score >= 3 && score > bestScore) {
      best = { headerRow: r, positiveIs: 'out', ...titles };
      bestScore = score;
    }
  }
  const columns = best ?? guessWithoutTitles(grid);
  // Both of a pair, or neither: an amount column next to them is the fallback.
  if (columns.debit >= 0 && columns.credit >= 0) {
    columns.amount = -1;
    columns.direction = -1;
  }
  columns.positiveIs = positiveMeaning(grid, columns, isCreditCard);
  return columns;
}

/** No titles: the first column of dates, the widest text, and the first column of amounts. */
function guessWithoutTitles(grid: string[][]): StatementColumns {
  const width = Math.max(...grid.map((row) => row.length));
  const share = (column: number, test: (cell: string) => boolean) =>
    grid.filter((row) => test(row[column] ?? '')).length / grid.length;
  const indexes = Array.from({ length: width }, (_, i) => i);
  const date = indexes.find((i) => share(i, (c) => parseStatementDate(c, false) !== null) > 0.5);
  const amount = indexes.find((i) => i !== date && share(i, (c) => parseAmount(c) !== null) > 0.5);
  const length = (column: number) =>
    grid.reduce((sum, row) => sum + (words(row[column] ?? '').length || 0), 0);
  const texts = indexes.filter((i) => i !== date && i !== amount && length(i) > 0);
  const description = texts.reduce((a, b) => (length(b) > length(a) ? b : a), texts[0] ?? -1);
  return {
    headerRow: -1,
    date: date ?? -1,
    description,
    debit: -1,
    credit: -1,
    amount: amount ?? -1,
    direction: -1,
    positiveIs: 'out',
  };
}

/**
 * A card statement lists spending as positive. A bank's signed column marks spending with a minus,
 * so there a plain amount is money in.
 */
function positiveMeaning(
  grid: string[][],
  columns: StatementColumns,
  isCreditCard: boolean,
): 'out' | 'in' {
  if (columns.amount < 0 || isCreditCard) return 'out';
  const signed = grid
    .slice(columns.headerRow + 1)
    .some((row) => (parseAmount(row[columns.amount] ?? '')?.value ?? 0) < 0);
  return signed ? 'in' : 'out';
}

/** "1,23,456.78", "(500.00)", "-500", "₹ 500 Cr", "500.00DR". Null when it isn't an amount. */
export function parseAmount(text: string): { value: number; mark: 'dr' | 'cr' | null } | null {
  const match =
    /^([-+(]?)\s*(?:₹|rs\.?|inr)?\s*([-+]?)\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(\)?)\s*(?:₹|inr)?\s*(-?)\s*(dr|cr|d|c)?\.?$/i.exec(
      text.trim(),
    );
  if (!match) return null;
  const amount = parseFloat(match[3].replace(/,/g, ''));
  if (!Number.isFinite(amount)) return null;
  const negative = match[1] === '-' || match[1] === '(' || match[2] === '-' || match[5] === '-';
  const mark = match[6]?.[0].toLowerCase();
  return {
    value: roundMoney(negative ? -amount : amount) || 0,
    mark: mark === 'd' ? 'dr' : mark === 'c' ? 'cr' : null,
  };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A date at the start of the cell, as `yyyy-MM-dd`. A time after it is ignored. */
export function parseStatementDate(text: string, monthFirst: boolean): string | null {
  const cell = text.trim();
  let year: number;
  let month: number;
  let day: number;
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(cell);
  const named = /^(\d{1,2})[-/. ]*([a-z]{3})[a-z]*[-/., ]*(\d{4}|\d{2})(?!\d)/i.exec(cell);
  const numeric = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/.exec(cell);
  if (iso) {
    [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (named) {
    [day, year] = [Number(named[1]), Number(named[3])];
    month = MONTHS.indexOf(named[2].toLowerCase()) + 1;
  } else if (numeric) {
    const [a, b] = [Number(numeric[1]), Number(numeric[2])];
    [day, month, year] = [monthFirst ? b : a, monthFirst ? a : b, Number(numeric[3])];
  } else {
    return null;
  }
  if (year < 100) year += 2000;
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  if (day > new Date(year, month, 0).getDate()) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Day first, as Indian banks write it, unless the column only makes sense the other way round. */
function isMonthFirst(cells: string[]): boolean {
  let secondIsDay = false;
  for (const cell of cells) {
    const match = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(cell.trim());
    if (!match) continue;
    if (Number(match[1]) > 12) return false;
    if (Number(match[2]) > 12) secondIsDay = true;
  }
  return secondIsDay;
}

export function parseStatement(grid: string[][], columns: StatementColumns): ParsedStatement {
  if (!areColumnsUsable(columns)) return { lines: [], unreadable: 0 };
  const cell = (row: string[], column: number) => (column >= 0 ? (row[column] ?? '') : '');
  const start = columns.headerRow + 1;
  const monthFirst = isMonthFirst(grid.slice(start).map((row) => cell(row, columns.date)));

  const lines: StatementLine[] = [];
  let unreadable = 0;
  for (let r = start; r < grid.length; r += 1) {
    const row = grid[r];
    const date = parseStatementDate(cell(row, columns.date), monthFirst);
    if (!date) continue;
    const signed = signedAmount(row, columns, cell);
    if (signed === null) {
      unreadable += 1;
      continue;
    }
    // Opening balances and notes have a date but move nothing.
    if (signed === 0) continue;
    const description = cell(row, columns.description);
    lines.push({
      row: r,
      date,
      description,
      name: statementPartyName(description),
      type: signed < 0 ? 'expense' : 'income',
      amount: Math.abs(signed),
    });
  }
  return { lines, unreadable };
}

/** Negative for money out, 0 for a row that moves nothing, null when its amount makes no sense. */
function signedAmount(
  row: string[],
  columns: StatementColumns,
  cell: (row: string[], column: number) => string,
): number | null {
  if (columns.debit >= 0 || columns.credit >= 0) {
    const out = cell(row, columns.debit);
    const into = cell(row, columns.credit);
    const debit = parseAmount(out);
    const credit = parseAmount(into);
    if ((debit?.value ?? 0) === 0 && (credit?.value ?? 0) === 0) {
      return (!debit && /\d/.test(out)) || (!credit && /\d/.test(into)) ? null : 0;
    }
    return roundMoney((credit?.value ?? 0) - Math.abs(debit?.value ?? 0));
  }
  const text = cell(row, columns.amount);
  const amount = parseAmount(text);
  if (!amount) return /\d/.test(text) ? null : 0;
  const direction = words(cell(row, columns.direction));
  if (amount.mark === 'dr' || /^(dr|d|debit|withdrawal)\b/.test(direction)) {
    return -Math.abs(amount.value);
  }
  if (amount.mark === 'cr' || /^(cr|c|credit|deposit)\b/.test(direction)) {
    return Math.abs(amount.value);
  }
  return columns.positiveIs === 'in' ? amount.value : -amount.value || 0;
}

/** The channels a bank's text starts with, and other words that are never the other party. */
const CHANNEL = /\b(upi|imps|neft|rtgs|pos|ecom|nach|ach|ecs|vps|mmt)\b/i;
const NOT_A_NAME =
  /^(upi|imps|neft|rtgs|pos|ecom|ecs|e?nach|ach|vps|mmt|mb|ib|inb|inf|bil|p2[amp]|pcd|dr|cr|d|c|by|to|debit|credit|transfer|payment|purchase|pur|autopay|collect|mandate|from|for|ref|no|other|\W)+$/i;

/**
 * Who a bank's text is about: "UPI-SWIGGY-SWIGGY@YBL-YESB0YBLUPI-4123-PAY" and
 * "TO TRANSFER-UPI/DR/4123/SWIGGY/YESB/swiggy@y/Pay" both give "SWIGGY". Text in no known pattern
 * gives ''.
 */
export function statementPartyName(description: string): string {
  if (!CHANNEL.test(description)) return '';
  const parts = description
    .split(/[/\-:*]+/)
    .map((part) =>
      (part.includes('@')
        ? part // an address may have digits of its own
        : part.replace(/\b(?=\w*\d)[a-z0-9]{6,}\b/gi, ' ')
      ) // references, IFSC codes and masked cards
        .replace(/^\s*(?:(?:upi|imps|neft|rtgs|pos|ecom|nach|ach|dr|cr)\b\s*)+/i, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((part) => /[a-z]{2}/i.test(part) && !NOT_A_NAME.test(part));
  const first = parts[0];
  if (!first) return '';
  const address = /^([a-z0-9._]+)@/i.exec(first);
  const name = address ? address[1].replace(/[._\d]+/g, ' ') : first;
  return cleanText(name, MAX_NAME_LENGTH);
}

/** A bank may post an entry a few days after it was made. */
const DUPLICATE_WINDOW_DAYS = 3;

/**
 * For each line, the id of the transaction it is already recorded as, or null: the same account,
 * direction and amount within a few days. Each transaction answers for one line only, so two equal
 * payments on the statement need two in the ledger. A transfer counts for both its accounts.
 */
export function matchExisting(
  lines: StatementLine[],
  accountId: string,
  transactions: Transaction[],
): (string | null)[] {
  const byDelta = new Map<number, { id: string; date: Date }[]>();
  for (const t of transactions) {
    if (t.accountId !== accountId && t.toAccountId !== accountId) continue;
    const delta = roundMoney(sumTransactionDeltas([t]).get(accountId) ?? 0);
    const rows = byDelta.get(delta) ?? [];
    rows.push({ id: t.id, date: parseISO(t.date) });
    byDelta.set(delta, rows);
  }
  const matches: (string | null)[] = lines.map(() => null);
  const used = new Set<string>();
  // The same day first, so a near miss never takes the row an exact match needs.
  for (let distance = 0; distance <= DUPLICATE_WINDOW_DAYS; distance += 1) {
    lines.forEach((line, i) => {
      if (matches[i]) return;
      const delta = line.type === 'expense' ? -line.amount : line.amount;
      const day = parseISO(line.date);
      const found = byDelta
        .get(delta)
        ?.find(
          (row) =>
            !used.has(row.id) && Math.abs(differenceInCalendarDays(row.date, day)) === distance,
        );
      if (!found) return;
      used.add(found.id);
      matches[i] = found.id;
    });
  }
  return matches;
}

/** The transaction a line becomes. It came from the statement, so it is already ticked off. */
export function statementTransaction(
  line: StatementLine,
  accountId: string,
  categoryId: string,
  keepBankText: boolean,
): Omit<Transaction, 'id' | 'createdAt'> {
  return {
    type: line.type,
    amount: line.amount,
    accountId,
    categoryId,
    date: new Date(`${line.date}T12:00`).toISOString(),
    note: line.name && !keepBankText ? '' : cleanText(line.description, MAX_NOTE_LENGTH),
    ...(line.name ? { merchant: line.name } : {}),
    labels: [],
    clearedFor: [accountId],
  };
}

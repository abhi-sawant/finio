import { roundMoney } from '@/store/balance';
import type { TransactionType } from '@/types';

/**
 * Parsing for the Web Share Target and the manifest shortcuts.
 *
 * Both entry points land on `AddTransaction` with query params rather than app state, so
 * everything here is pure string work: given whatever the OS share sheet handed us, produce a
 * draft transaction the form can seed itself from.
 */

/** Notes longer than this are a wall of SMS boilerplate, not a description. */
export const NOTE_MAX_LENGTH = 140;

/** Anything above this is a parse error, not a transaction. */
const MAX_SHARED_AMOUNT = 1e9;

/**
 * A number is only an amount if it is next to a currency marker.
 *
 * This is the whole guard against a payment SMS: "A/c XX1234 debited by Rs 99.00" contains two
 * plausible-looking numbers and only one of them is money. Card masks, reference ids, OTPs and
 * dates all lose to this rule, which is the point.
 */
const CURRENCY_AMOUNT =
  /(?:₹|\bRs\.?|\bINR\b)\s*([\d,]+(?:\.\d{1,2})?)|\b([\d,]+(?:\.\d{1,2})?)\s*(?:₹|\bINR\b)/i;

/** Indian bank SMS say credited/received for inflow and debited/spent/paid for outflow. */
const INCOME_WORDS = /\b(credited|received|deposited|refund(?:ed)?|salary|cashback)\b/i;

/**
 * Checked before the income words: a UPI debit usually ends "…and credited to SWIGGY", which
 * describes the shop's account, not yours. "Paid by" is the one use of "paid" that means inflow.
 */
const EXPENSE_WORDS = /\b(debited|spent|withdrawn|sent|paid(?!\s+by\b))\b/i;

/** Money coming back, unless the message also says it was debited or spent. */
const REFUND_WORDS = /\b(refund(?:ed)?|cashback)\b/i;

/** The masked end of an account or card number: "A/c XX1234", "card ending 1234", "a/c *1234". */
const ACCOUNT_ENDING =
  /\b(?:a\/?c|acct|account|card)\b(?:\s*(?:no\.?|number|ending(?:\s+(?:in|with))?))?[\s.:-]*[x*]*(\d{3,6})\b/i;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NUMERIC_DATE = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/;
const NAMED_DATE =
  /\b(\d{1,2})[-/ ]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-/ ,]*(\d{4}|\d{2})\b/i;
const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})\b/;

/** Something that reads as a shop or person, up to the word or punctuation that ends it. */
const PARTY =
  "(?!(?:your|a\\/?c|acct|account|card|upi|vpa|the|bank|rs|inr)\\b|x+\\d)([a-z](?:[a-z0-9&'*_ -]|\\.(?=[a-z])){1,39}?)(?=\\s+(?:on|via|ref|refno|upi|using|from|avl|avbl|bal|balance|dated|for|with|is|was|has|by|to|and|credited|debited|received|thru|through|info)\\b|\\s*[.,;:()\\/]|\\s+\\d|\\s*$)";
const EXPENSE_PARTIES = [
  new RegExp(`\\bcredited to\\s+${PARTY}`, 'i'),
  /[;,]\s*([a-z][a-z0-9&'*_ -]{1,39}?)\s+credited\b/i,
  /\bvpa\s+([a-z0-9._-]+)@/i,
  new RegExp(`\\b(?:to|at|towards)\\s+${PARTY}`, 'i'),
];
const INCOME_PARTIES = [/\bvpa\s+([a-z0-9._-]+)@/i, new RegExp(`\\b(?:from|by)\\s+${PARTY}`, 'i')];

const LOOKS_LIKE_URL = /^https?:\/\/\S+$/i;

/** A transaction seeded from shared text. `amount` is a string because `NumberPad` is. */
export interface SharedTransactionDraft {
  type: TransactionType;
  amount: string;
  note: string;
  /** `yyyy-MM-dd`, when a bank message says which day it was. */
  date?: string;
  /** The last digits of the account or card a bank message names. */
  accountEnding?: string;
}

/**
 * Pull a money amount out of shared text, or null when there is nothing that is definitely money.
 * Handles Indian digit grouping (`1,23,456.78`) since the group pattern is just `[\d,]+`.
 */
export function extractAmount(text: string): number | null {
  const match = CURRENCY_AMOUNT.exec(text);
  if (!match) return null;

  const raw = match[1] ?? match[2];
  if (!raw) return null;

  const parsed = parseFloat(raw.replace(/,/g, ''));
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > MAX_SHARED_AMOUNT) return null;

  return roundMoney(parsed);
}

/** Expense unless the text clearly describes money arriving — by far the common share. */
export function inferTransactionType(text: string): TransactionType {
  if (REFUND_WORDS.test(text) && !/\b(debited|spent)\b/i.test(text)) return 'income';
  if (EXPENSE_WORDS.test(text)) return 'expense';
  return INCOME_WORDS.test(text) ? 'income' : 'expense';
}

/** The last digits of the account or card a bank message is about, or null. */
export function extractAccountEnding(text: string): string | null {
  return ACCOUNT_ENDING.exec(text)?.[1] ?? null;
}

/**
 * The day a bank message gives, as `yyyy-MM-dd`. Day-first, as Indian banks write it. Anything that
 * isn't a real day in the past year is ignored — better today's date than a wrong one.
 */
export function extractDate(text: string, now = new Date()): string | null {
  let year: number;
  let month: number;
  let day: number;
  const iso = ISO_DATE.exec(text);
  const named = NAMED_DATE.exec(text);
  const numeric = NUMERIC_DATE.exec(text);
  if (iso) {
    [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (named) {
    [day, year] = [Number(named[1]), Number(named[3])];
    month = MONTHS.indexOf(named[2].toLowerCase()) + 1;
  } else if (numeric) {
    [day, month, year] = [Number(numeric[1]), Number(numeric[2]), Number(numeric[3])];
  } else {
    return null;
  }
  if (year < 100) year += 2000;

  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  const oldest = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
  if (date.getTime() > now.getTime() || date.getTime() < oldest.getTime()) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Who a bank message says was paid (or who paid), or null. */
export function extractParty(text: string, type: TransactionType): string | null {
  for (const pattern of type === 'income' ? INCOME_PARTIES : EXPENSE_PARTIES) {
    const party = pattern.exec(text)?.[1]?.trim();
    if (party) return party;
  }
  return null;
}

/**
 * The account a shared message belongs to, when exactly one account's name contains the ending it
 * mentions ("HDFC 1234"). There is no account-number field to match against, so anything less
 * certain is left for the user to pick.
 */
export function matchAccountEnding<T extends { id: string; name: string }>(
  ending: string | undefined,
  accounts: T[],
): T | null {
  if (!ending) return null;
  const matches = accounts.filter((a) => a.name.replace(/\D+/g, ' ').split(' ').includes(ending));
  return matches.length === 1 ? matches[0] : null;
}

function isTransactionType(value: string | null | undefined): value is TransactionType {
  return value === 'expense' || value === 'income' || value === 'transfer';
}

/** `https://swiggy.com/order/123` → `swiggy.com`, so a bare link still reads as something. */
function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Turn the share sheet's `title`/`text`/`url` (and a shortcut's `type`) into a draft.
 *
 * An explicit `type` always beats inference: it comes from a manifest shortcut the user
 * deliberately tapped, whereas inference is a guess about someone else's wording.
 */
export function parseSharePayload(
  params: {
    title?: string | null;
    text?: string | null;
    url?: string | null;
    type?: string | null;
  },
  now = new Date(),
): SharedTransactionDraft {
  const title = params.title?.trim() ?? '';
  const text = params.text?.trim() ?? '';
  const url = params.url?.trim() ?? '';

  const combined = [title, text].filter(Boolean).join(' ').trim();

  // Many share sheets put the link in `text` rather than `url`. A raw URL is a terrible note,
  // so fall back to its hostname either way.
  const note = LOOKS_LIKE_URL.test(combined)
    ? hostnameOf(combined)
    : combined || (url ? hostnameOf(url) : '');

  const searchable = [combined, url].filter(Boolean).join(' ');
  const amount = searchable ? extractAmount(searchable) : null;

  const type = isTransactionType(params.type) ? params.type : inferTransactionType(searchable);
  const draft: SharedTransactionDraft = {
    type,
    amount: amount === null ? '' : amount.toString(),
    note: note.slice(0, NOTE_MAX_LENGTH).trim(),
  };

  // Only a bank message is picked apart. Anything else the user shares stays as they wrote it.
  const ending = extractAccountEnding(searchable);
  const isBankMessage =
    amount !== null &&
    (ending !== null || /\b(debited|credited|spent|withdrawn)\b/i.test(searchable));
  if (!isBankMessage) return draft;
  const date = extractDate(searchable, now);
  return {
    ...draft,
    note: extractParty(searchable, type) ?? draft.note,
    ...(date ? { date } : {}),
    ...(ending ? { accountEnding: ending } : {}),
  };
}

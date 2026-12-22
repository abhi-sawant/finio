package com.slowatcoding.finio.core.share

import com.slowatcoding.finio.core.crypto.jsNumberString
import com.slowatcoding.finio.core.js.dayOfMonth
import com.slowatcoding.finio.core.js.fullYear
import com.slowatcoding.finio.core.js.month0
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.rules.JsRegex
import com.slowatcoding.finio.core.rules.lazyJsRegex
import com.slowatcoding.finio.core.rules.jsTrim
import java.time.Instant
import java.time.LocalDate

// Port of web/src/utils/shareTarget.ts. Parsing for shared text (Android ACTION_SEND / the web
// Share Target) and launcher shortcuts: given whatever the share sheet handed us, produce a draft
// transaction the add form can seed itself from. `parseSharePayload` takes the title/text/url
// strings directly instead of URLSearchParams.

/** Notes longer than this are a wall of SMS boilerplate, not a description. */
const val NOTE_MAX_LENGTH = 140

/** Anything above this is a parse error, not a transaction. */
private const val MAX_SHARED_AMOUNT = 1e9

/** A number is only an amount if it is next to a currency marker (beats card masks, OTPs, dates). */
private val CURRENCY_AMOUNT by lazyJsRegex(
    "(?:₹|\\bRs\\.?|\\bINR\\b)\\s*([\\d,]+(?:\\.\\d{1,2})?)|\\b([\\d,]+(?:\\.\\d{1,2})?)\\s*(?:₹|\\bINR\\b)",
    "i",
)

/** Indian bank SMS say credited/received for inflow and debited/spent/paid for outflow. */
private val INCOME_WORDS by lazyJsRegex("\\b(credited|received|deposited|refund(?:ed)?|salary|cashback)\\b", "i")

/**
 * Checked before the income words: a UPI debit usually ends "…and credited to SWIGGY", which
 * describes the shop's account, not yours. "Paid by" is the one use of "paid" that means inflow.
 */
private val EXPENSE_WORDS by lazyJsRegex("""\b(debited|spent|withdrawn|sent|paid(?!\s+by\b))\b""", "i")

/** Money coming back, unless the message also says it was debited or spent. */
private val REFUND_WORDS by lazyJsRegex("""\b(refund(?:ed)?|cashback)\b""", "i")
private val MONEY_OUT_WORDS by lazyJsRegex("""\b(debited|spent)\b""", "i")
private val BANK_WORDS by lazyJsRegex("""\b(debited|credited|spent|withdrawn)\b""", "i")

/** The masked end of an account or card number: "A/c XX1234", "card ending 1234", "a/c *1234". */
private val ACCOUNT_ENDING by lazyJsRegex("""\b(?:a\/?c|acct|account|card)\b(?:\s*(?:no\.?|number|ending(?:\s+(?:in|with))?))?[\s.:-]*[x*]*(\d{3,6})\b""", "i")

private val MONTHS = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
private val NUMERIC_DATE by lazyJsRegex("""\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b""", "")
private val NAMED_DATE by lazyJsRegex("""\b(\d{1,2})[-/ ]?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-/ ,]*(\d{4}|\d{2})\b""", "i")
private val ISO_DATE by lazyJsRegex("""\b(\d{4})-(\d{2})-(\d{2})\b""", "")

/** Something that reads as a shop or person, up to the word or punctuation that ends it. */
private const val PARTY =
    """(?!(?:your|a\/?c|acct|account|card|upi|vpa|the|bank|rs|inr)\b|x+\d)([a-z](?:[a-z0-9&'*_ -]|\.(?=[a-z])){1,39}?)(?=\s+(?:on|via|ref|refno|upi|using|from|avl|avbl|bal|balance|dated|for|with|is|was|has|by|to|and|credited|debited|received|thru|through|info)\b|\s*[.,;:()\/]|\s+\d|\s*$)"""
private val VPA by lazyJsRegex("""\bvpa\s+([a-z0-9._-]+)@""", "i")
private val EXPENSE_PARTIES by lazy {
    listOf(
        JsRegex.compile("\\bcredited to\\s+$PARTY", "i"),
        JsRegex.compile("""[;,]\s*([a-z][a-z0-9&'*_ -]{1,39}?)\s+credited\b""", "i"),
        VPA,
        JsRegex.compile("\\b(?:to|at|towards)\\s+$PARTY", "i"),
    )
}
private val INCOME_PARTIES by lazy { listOf(VPA, JsRegex.compile("\\b(?:from|by)\\s+$PARTY", "i")) }

private val LOOKS_LIKE_URL by lazyJsRegex("^https?:\\/\\/\\S+$", "i")

/** A transaction seeded from shared text. `amount` is a string because the number pad is. */
data class SharedTransactionDraft(
    val type: TransactionType,
    val amount: String,
    val note: String,
    /** `yyyy-MM-dd`, when a bank message says which day it was. */
    val date: String? = null,
    /** The last digits of the account or card a bank message names. */
    val accountEnding: String? = null,
)

/** A money amount from shared text, or null when nothing is definitely money. */
fun extractAmount(text: String): Double? {
    val match = CURRENCY_AMOUNT.exec(text) ?: return null
    val raw = match[1] ?: match[2]
    if (raw.isNullOrEmpty()) return null
    val parsed = raw.replace(",", "").toDoubleOrNull() ?: return null
    if (!parsed.isFinite() || parsed <= 0 || parsed > MAX_SHARED_AMOUNT) return null
    return roundMoney(parsed)
}

/** Expense unless the text clearly describes money arriving — by far the common share. */
fun inferTransactionType(text: String): TransactionType = when {
    REFUND_WORDS.test(text) && !MONEY_OUT_WORDS.test(text) -> TransactionType.Income
    EXPENSE_WORDS.test(text) -> TransactionType.Expense
    INCOME_WORDS.test(text) -> TransactionType.Income
    else -> TransactionType.Expense
}

/** The last digits of the account or card a bank message is about, or null. */
fun extractAccountEnding(text: String): String? = ACCOUNT_ENDING.exec(text)?.get(1)

/**
 * The day a bank message gives, as `yyyy-MM-dd`. Day-first, as Indian banks write it. Anything that
 * isn't a real day in the past year is ignored — better today's date than a wrong one.
 */
fun extractDate(text: String, now: Instant = nowInstant()): String? {
    val iso = ISO_DATE.exec(text)
    val named = NAMED_DATE.exec(text)
    val numeric = NUMERIC_DATE.exec(text)
    var year: Int
    val month: Int
    val day: Int
    if (iso != null) {
        year = iso[1]!!.toInt(); month = iso[2]!!.toInt(); day = iso[3]!!.toInt()
    } else if (named != null) {
        day = named[1]!!.toInt(); month = MONTHS.indexOf(named[2]!!.lowercase()) + 1; year = named[3]!!.toInt()
    } else if (numeric != null) {
        day = numeric[1]!!.toInt(); month = numeric[2]!!.toInt(); year = numeric[3]!!.toInt()
    } else {
        return null
    }
    if (year < 100) year += 2000

    val date = runCatching { LocalDate.of(year, month, day) }.getOrNull() ?: return null
    val today = LocalDate.of(now.fullYear, now.month0 + 1, now.dayOfMonth)
    if (date.isAfter(today) || date.isBefore(today.minusYears(1))) return null
    return date.toString()
}

/** Who a bank message says was paid (or who paid), or null. */
fun extractParty(text: String, type: TransactionType): String? {
    for (pattern in if (type == TransactionType.Income) INCOME_PARTIES else EXPENSE_PARTIES) {
        val party = pattern.exec(text)?.get(1)?.let(::jsTrim)
        if (!party.isNullOrEmpty()) return party
    }
    return null
}

private val NOT_DIGITS = Regex("[^0-9]+")

/**
 * The account a shared message belongs to, when exactly one account's name contains the ending it
 * mentions ("HDFC 1234"). There is no account-number field to match against, so anything less
 * certain is left for the user to pick.
 */
fun matchAccountEnding(ending: String?, accounts: List<Account>): Account? {
    if (ending.isNullOrEmpty()) return null
    return accounts.filter { ending in it.name.split(NOT_DIGITS) }.singleOrNull()
}

private fun transactionTypeOf(value: String?): TransactionType? =
    TransactionType.entries.firstOrNull { it.wire == value }

/** `https://swiggy.com/order/123` → `swiggy.com`, so a bare link still reads as something. */
private fun hostnameOf(url: String): String {
    val host = whatwgHostname(url) ?: return ""
    return if (host.startsWith("www.")) host.substring(4) else host
}

/**
 * Turn the share sheet's title/text/url (and a shortcut's `type`) into a draft. An explicit
 * [type] always beats inference: it comes from a shortcut the user deliberately tapped.
 */
fun parseSharePayload(
    title: String? = null,
    text: String? = null,
    url: String? = null,
    type: String? = null,
    now: Instant = nowInstant(),
): SharedTransactionDraft {
    val t = title?.let(::jsTrim) ?: ""
    val x = text?.let(::jsTrim) ?: ""
    val u = url?.let(::jsTrim) ?: ""

    val combined = jsTrim(listOf(t, x).filter { it.isNotEmpty() }.joinToString(" "))

    // Many share sheets put the link in `text` rather than `url`; a raw URL is a terrible note.
    val note = if (LOOKS_LIKE_URL.test(combined)) hostnameOf(combined)
    else combined.ifEmpty { if (u.isNotEmpty()) hostnameOf(u) else "" }

    val searchable = listOf(combined, u).filter { it.isNotEmpty() }.joinToString(" ")
    val amount = if (searchable.isNotEmpty()) extractAmount(searchable) else null

    val draftType = transactionTypeOf(type) ?: inferTransactionType(searchable)
    val draft = SharedTransactionDraft(
        type = draftType,
        amount = amount?.let(::jsNumberString) ?: "",
        note = jsTrim(note.substring(0, minOf(note.length, NOTE_MAX_LENGTH))),
    )

    // Only a bank message is picked apart. Anything else the user shares stays as they wrote it.
    val ending = extractAccountEnding(searchable)
    if (amount == null || (ending == null && !BANK_WORDS.test(searchable))) return draft
    return draft.copy(
        note = extractParty(searchable, draftType) ?: draft.note,
        date = extractDate(searchable, now),
        accountEnding = ending,
    )
}

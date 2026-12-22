package com.slowatcoding.finio.core.statement

import com.slowatcoding.finio.core.js.differenceInCalendarDays
import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.rules.lazyJsRegex
import com.slowatcoding.finio.core.store.NewTransaction
import com.slowatcoding.finio.core.store.balanceTx
import com.slowatcoding.finio.core.store.sumTransactionDeltas
import com.slowatcoding.finio.core.util.MAX_NAME_LENGTH
import com.slowatcoding.finio.core.util.MAX_NOTE_LENGTH
import com.slowatcoding.finio.core.util.cleanText
import com.slowatcoding.finio.core.util.jsTrim
import kotlinx.serialization.Serializable
import java.time.Instant
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.min

// Port of web/src/utils/statementImport.ts — turns the rows of a bank statement into transactions to
// review. Every bank names and orders its columns differently, so the columns are guessed from their
// titles and the user can correct them.

/** What an amount with nothing to say its direction means. */
@Serializable
enum class PositiveIs(val wire: String) {
    @kotlinx.serialization.SerialName("out") Out("out"),
    @kotlinx.serialization.SerialName("in") In("in"),
}

/** Column positions, or -1 for a column the file doesn't have. */
@Serializable
data class StatementColumns(
    /** The titles' row; the transactions start after it. -1 when the file has none. */
    val headerRow: Int = -1,
    val date: Int = -1,
    val description: Int = -1,
    /** Separate columns for money out and money in… */
    val debit: Int = -1,
    val credit: Int = -1,
    /** …or one amount, with its direction in another column, a sign, or a "Cr" after it. */
    val amount: Int = -1,
    val direction: Int = -1,
    val positiveIs: PositiveIs = PositiveIs.Out,
)

@Serializable
data class StatementLine(
    /** Row in the file, counted from 0. */
    val row: Int,
    /** `yyyy-MM-dd`. */
    val date: String,
    /** The bank's own text. */
    val description: String,
    /** Who it was with, when the bank's text follows a known pattern; else "". */
    val name: String,
    /** Expense or income. */
    val type: TransactionType,
    val amount: Double,
)

@Serializable
data class ParsedStatement(
    val lines: List<StatementLine>,
    /** Rows with a date whose amount couldn't be read. */
    val unreadable: Int,
)

/** Titles are looked for this far down: banks print the address and account details first. */
private const val HEADER_SEARCH_ROWS = 60

private fun words(text: String): String {
    val out = StringBuilder()
    for (c in text.lowercase()) {
        if (c in 'a'..'z') out.append(c) else if (out.isNotEmpty() && out.last() != ' ') out.append(' ')
    }
    return out.toString().trimEnd(' ')
}

private val DATE_TITLE by lazyJsRegex("""\bdate\b|^dt$|\b(txn|tran|value|post) dt\b""")
private val DESCRIPTION_TITLE by lazyJsRegex("""\b(narration|description|particulars|details|remarks|transaction info|merchant)\b""")
private val DEBIT_TITLE by lazyJsRegex("""\b(withdrawals?|debits?|dr|paid out|money out|spent)\b""")
private val CREDIT_TITLE by lazyJsRegex("""\b(deposits?|credits?|cr|paid in|money in|received)\b""")
private val AMOUNT_TITLE by lazyJsRegex("""\b(amount|amt|inr|rs)\b""")
private val BALANCE_TITLE by lazyJsRegex("""\bbalance\b""")
private val VALUE_TITLE by lazyJsRegex("""\bvalue\b""")
private val TYPE_TITLE by lazyJsRegex("""^(transaction |txn )?type$""")

private fun titlesOf(row: List<String>): StatementColumns {
    var c = StatementColumns()
    row.forEachIndexed { i, cell ->
        val title = words(cell)
        if (title.isEmpty() || title.length > 60 || BALANCE_TITLE.test(title)) return@forEachIndexed
        if (DATE_TITLE.test(title)) {
            // "Value date" is when interest starts; the transaction date is the one people remember.
            if (c.date < 0 || VALUE_TITLE.test(words(row[c.date]))) c = c.copy(date = i)
            return@forEachIndexed
        }
        val debit = DEBIT_TITLE.test(title)
        val credit = CREDIT_TITLE.test(title)
        if (debit && credit) {
            if (AMOUNT_TITLE.test(title)) {
                if (c.amount < 0) c = c.copy(amount = i)
            } else if (c.direction < 0) c = c.copy(direction = i)
        } else if (debit) {
            if (c.debit < 0) c = c.copy(debit = i)
        } else if (credit) {
            if (c.credit < 0) c = c.copy(credit = i)
        } else if (DESCRIPTION_TITLE.test(title)) {
            if (c.description < 0) c = c.copy(description = i)
        } else if (AMOUNT_TITLE.test(title)) {
            if (c.amount < 0) c = c.copy(amount = i)
        } else if (c.direction < 0 && TYPE_TITLE.test(title)) c = c.copy(direction = i)
    }
    return c
}

/** Enough columns to make transactions from. */
fun areColumnsUsable(columns: StatementColumns): Boolean =
    columns.date >= 0 && columns.description >= 0 && (columns.amount >= 0 || columns.debit >= 0 || columns.credit >= 0)

fun detectColumns(grid: Grid, isCreditCard: Boolean): StatementColumns {
    var best: StatementColumns? = null
    var bestScore = 0
    for (r in 0 until min(grid.size, HEADER_SEARCH_ROWS)) {
        val titles = titlesOf(grid[r])
        val score = (if (titles.date >= 0) 2 else 0) + (if (titles.description >= 0) 1 else 0) +
            (if (titles.debit >= 0 && titles.credit >= 0) 2 else if (titles.amount >= 0) 1 else 0)
        // The address block can mention a date too, so a title row needs an amount or a description.
        if (titles.date >= 0 && score >= 3 && score > bestScore) {
            best = titles.copy(headerRow = r)
            bestScore = score
        }
    }
    var columns = best ?: guessWithoutTitles(grid)
    // Both of a pair, or neither: an amount column next to them is the fallback.
    if (columns.debit >= 0 && columns.credit >= 0) columns = columns.copy(amount = -1, direction = -1)
    return columns.copy(positiveIs = positiveMeaning(grid, columns, isCreditCard))
}

/** No titles: the first column of dates, the widest text, and the first column of amounts. */
private fun guessWithoutTitles(grid: Grid): StatementColumns {
    val indexes = 0 until (grid.maxOfOrNull { it.size } ?: 0)
    fun share(column: Int, test: (String) -> Boolean) = grid.count { test(it.getOrElse(column) { "" }) }.toDouble() / grid.size
    val date = indexes.find { i -> share(i) { parseStatementDate(it, false) != null } > 0.5 }
    val amount = indexes.find { i -> i != date && share(i) { parseAmount(it) != null } > 0.5 }
    fun length(column: Int) = grid.sumOf { words(it.getOrElse(column) { "" }).length }
    val texts = indexes.filter { it != date && it != amount && length(it) > 0 }
    return StatementColumns(date = date ?: -1, description = texts.maxByOrNull(::length) ?: -1, amount = amount ?: -1)
}

/**
 * A card statement lists spending as positive. A bank's signed column marks spending with a minus,
 * so there a plain amount is money in.
 */
private fun positiveMeaning(grid: Grid, columns: StatementColumns, isCreditCard: Boolean): PositiveIs {
    if (columns.amount < 0 || isCreditCard) return PositiveIs.Out
    val signed = grid.drop(columns.headerRow + 1).any { (parseAmount(it.getOrElse(columns.amount) { "" })?.value ?: 0.0) < 0 }
    return if (signed) PositiveIs.In else PositiveIs.Out
}

/** [mark] is "dr" or "cr" when the bank printed one after the figure. */
data class StatementAmount(val value: Double, val mark: String?)

private val AMOUNT by lazyJsRegex(
    """^([-+(]?)\s*(?:₹|rs\.?|inr)?\s*([-+]?)\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(\)?)\s*(?:₹|inr)?\s*(-?)\s*(dr|cr|d|c)?\.?$""",
    "i",
)

/** "1,23,456.78", "(500.00)", "-500", "₹ 500 Cr", "500.00DR". Null when it isn't an amount. */
fun parseAmount(text: String): StatementAmount? {
    val match = AMOUNT.exec(jsTrim(text)) ?: return null
    val amount = match[3]!!.replace(",", "").toDoubleOrNull()?.takeIf { it.isFinite() } ?: return null
    val negative = match[1] == "-" || match[1] == "(" || match[2] == "-" || match[5] == "-"
    val value = roundMoney(if (negative) -amount else amount)
    return StatementAmount(
        value = if (value == 0.0) 0.0 else value,
        mark = when (match[6]?.firstOrNull()?.lowercaseChar()) { 'd' -> "dr"; 'c' -> "cr"; else -> null },
    )
}

private val MONTHS = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
private val ISO_DAY by lazyJsRegex("""^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)""")
private val NAMED_DAY by lazyJsRegex("""^(\d{1,2})[-/. ]*([a-z]{3})[a-z]*[-/., ]*(\d{4}|\d{2})(?!\d)""", "i")
private val NUMERIC_DAY by lazyJsRegex("""^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)""")

/** A date at the start of the cell, as `yyyy-MM-dd`. A time after it is ignored. */
fun parseStatementDate(text: String, monthFirst: Boolean): String? {
    val cell = jsTrim(text)
    if (cell.isEmpty() || cell[0] !in '0'..'9') return null
    var year: Int
    val month: Int
    val day: Int
    val iso = ISO_DAY.exec(cell)
    val named = if (iso == null) NAMED_DAY.exec(cell) else null
    val numeric = if (iso == null && named == null) NUMERIC_DAY.exec(cell) else null
    if (iso != null) {
        year = iso[1]!!.toInt(); month = iso[2]!!.toInt(); day = iso[3]!!.toInt()
    } else if (named != null) {
        day = named[1]!!.toInt(); year = named[3]!!.toInt(); month = MONTHS.indexOf(named[2]!!.lowercase()) + 1
    } else if (numeric != null) {
        val a = numeric[1]!!.toInt()
        val b = numeric[2]!!.toInt()
        day = if (monthFirst) b else a; month = if (monthFirst) a else b; year = numeric[3]!!.toInt()
    } else {
        return null
    }
    if (year < 100) year += 2000
    if (year !in 1990..2100) return null
    return runCatching { LocalDate.of(year, month, day) }.getOrNull()?.toString()
}

private val NUMERIC_PAIR by lazyJsRegex("""^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}""")

/** Day first, as Indian banks write it, unless the column only makes sense the other way round. */
private fun isMonthFirst(cells: List<String>): Boolean {
    var secondIsDay = false
    for (cell in cells) {
        val match = NUMERIC_PAIR.exec(jsTrim(cell)) ?: continue
        if (match[1]!!.toInt() > 12) return false
        if (match[2]!!.toInt() > 12) secondIsDay = true
    }
    return secondIsDay
}

private fun cell(row: List<String>, column: Int): String = row.getOrNull(column).orEmpty()
private fun hasDigit(text: String) = text.any { it in '0'..'9' }

fun parseStatement(grid: Grid, columns: StatementColumns): ParsedStatement {
    if (!areColumnsUsable(columns)) return ParsedStatement(emptyList(), 0)
    val start = columns.headerRow + 1
    val monthFirst = isMonthFirst(grid.drop(start).map { cell(it, columns.date) })

    val lines = mutableListOf<StatementLine>()
    var unreadable = 0
    for (r in start until grid.size) {
        val row = grid[r]
        val date = parseStatementDate(cell(row, columns.date), monthFirst) ?: continue
        val signed = signedAmount(row, columns)
        if (signed == null) {
            unreadable++
            continue
        }
        // Opening balances and notes have a date but move nothing.
        if (signed == 0.0) continue
        val description = cell(row, columns.description)
        lines += StatementLine(
            row = r,
            date = date,
            description = description,
            name = statementPartyName(description),
            type = if (signed < 0) TransactionType.Expense else TransactionType.Income,
            amount = abs(signed),
        )
    }
    return ParsedStatement(lines, unreadable)
}

private val DIRECTION_OUT by lazyJsRegex("""^(dr|d|debit|withdrawal)\b""")
private val DIRECTION_IN by lazyJsRegex("""^(cr|c|credit|deposit)\b""")

/** Negative for money out, 0 for a row that moves nothing, null when its amount makes no sense. */
private fun signedAmount(row: List<String>, columns: StatementColumns): Double? {
    if (columns.debit >= 0 || columns.credit >= 0) {
        val out = cell(row, columns.debit)
        val into = cell(row, columns.credit)
        val debit = parseAmount(out)
        val credit = parseAmount(into)
        if ((debit?.value ?: 0.0) == 0.0 && (credit?.value ?: 0.0) == 0.0) {
            return if ((debit == null && hasDigit(out)) || (credit == null && hasDigit(into))) null else 0.0
        }
        return roundMoney((credit?.value ?: 0.0) - abs(debit?.value ?: 0.0))
    }
    val text = cell(row, columns.amount)
    val amount = parseAmount(text) ?: return if (hasDigit(text)) null else 0.0
    val direction = words(cell(row, columns.direction))
    return when {
        amount.mark == "dr" || DIRECTION_OUT.test(direction) -> -abs(amount.value)
        amount.mark == "cr" || DIRECTION_IN.test(direction) -> abs(amount.value)
        columns.positiveIs == PositiveIs.In -> amount.value
        else -> -amount.value
    }
}

/** The channels a bank's text starts with, and other words that are never the other party. */
private val CHANNEL by lazyJsRegex("""\b(upi|imps|neft|rtgs|pos|ecom|nach|ach|ecs|vps|mmt)\b""", "i")
private val NOT_A_NAME by lazyJsRegex(
    """^(upi|imps|neft|rtgs|pos|ecom|ecs|e?nach|ach|vps|mmt|mb|ib|inb|inf|bil|p2[amp]|pcd|dr|cr|d|c|by|to|debit|credit|transfer|payment|purchase|pur|autopay|collect|mandate|from|for|ref|no|other|\W)+$""",
    "i",
)
private val PART_BREAK = Regex("[/\\-:*]+")
private val REFERENCE by lazyJsRegex("""\b(?=\w*\d)[a-z0-9]{6,}\b""", "gi")
private val LEADING_CHANNEL by lazyJsRegex("""^\s*(?:(?:upi|imps|neft|rtgs|pos|ecom|nach|ach|dr|cr)\b\s*)+""", "i")
private val SPACES by lazyJsRegex("""\s+""", "g")
private val TWO_LETTERS by lazyJsRegex("[a-z]{2}", "i")
private val ADDRESS by lazyJsRegex("^([a-z0-9._]+)@", "i")
private val ADDRESS_NOISE = Regex("[._0-9]+")

/**
 * Who a bank's text is about: "UPI-SWIGGY-SWIGGY@YBL-YESB0YBLUPI-4123-PAY" and
 * "TO TRANSFER-UPI/DR/4123/SWIGGY/YESB/swiggy@y/Pay" both give "SWIGGY". Text in no known pattern
 * gives "".
 */
fun statementPartyName(description: String): String {
    if (!CHANNEL.test(description)) return ""
    val first = description.split(PART_BREAK)
        .map { part ->
            // An address may have digits of its own; elsewhere they are references, IFSC codes and masked cards.
            val named = if ('@' in part) part else REFERENCE.replace(part, " ")
            jsTrim(SPACES.replace(LEADING_CHANNEL.replace(named, ""), " "))
        }
        .firstOrNull { TWO_LETTERS.test(it) && !NOT_A_NAME.test(it) } ?: return ""
    val address = ADDRESS.exec(first)
    return cleanText(address?.get(1)?.replace(ADDRESS_NOISE, " ") ?: first, MAX_NAME_LENGTH)
}

/** A bank may post an entry a few days after it was made. */
private const val DUPLICATE_WINDOW_DAYS = 3

/**
 * For each line, the id of the transaction it is already recorded as, or null: the same account,
 * direction and amount within a few days. Each transaction answers for one line only, so two equal
 * payments on the statement need two in the ledger. A transfer counts for both its accounts.
 */
fun matchExisting(lines: List<StatementLine>, accountId: String, transactions: List<Transaction>): List<String?> {
    val byDelta = HashMap<Double, MutableList<Pair<String, Instant>>>()
    for (t in transactions) {
        if (t.accountId != accountId && t.toAccountId != accountId) continue
        val date = parseIso(t.date) ?: continue
        val delta = roundMoney(sumTransactionDeltas(listOf(t.balanceTx()))[accountId] ?: 0.0)
        byDelta.getOrPut(delta) { mutableListOf() } += t.id to date
    }
    val matches = arrayOfNulls<String>(lines.size)
    val used = HashSet<String>()
    val days = lines.map { parseIso(it.date) }
    // The same day first, so a near miss never takes the row an exact match needs.
    for (distance in 0..DUPLICATE_WINDOW_DAYS) {
        lines.forEachIndexed { i, line ->
            val day = days[i]
            if (matches[i] != null || day == null) return@forEachIndexed
            val delta = if (line.type == TransactionType.Expense) -line.amount else line.amount
            val found = byDelta[delta]?.find { (id, date) -> id !in used && abs(differenceInCalendarDays(date, day)) == distance }
                ?: return@forEachIndexed
            used += found.first
            matches[i] = found.first
        }
    }
    return matches.toList()
}

/** The transaction a line becomes. It came from the statement, so it is already ticked off. */
fun statementTransaction(line: StatementLine, accountId: String, categoryId: String, keepBankText: Boolean): NewTransaction =
    NewTransaction(
        type = line.type,
        amount = line.amount,
        accountId = accountId,
        categoryId = categoryId,
        date = parseIso("${line.date}T12:00")!!.toIso(),
        note = if (line.name.isNotEmpty() && !keepBankText) "" else cleanText(line.description, MAX_NOTE_LENGTH),
        merchant = line.name.ifEmpty { null },
        clearedFor = listOf(accountId),
    )

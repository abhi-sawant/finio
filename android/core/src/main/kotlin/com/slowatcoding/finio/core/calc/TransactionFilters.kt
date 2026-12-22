package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.format.localDayKey
import com.slowatcoding.finio.core.js.iso
import com.slowatcoding.finio.core.js.subDays
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.period.PeriodType
import com.slowatcoding.finio.core.period.periodRange
import com.slowatcoding.finio.core.period.shiftPeriod
import kotlinx.serialization.Serializable
import java.time.Instant

// Port of web/src/utils/transactionFilters.ts.

/** [id] is the web's spelling; a plain property, so R8 needs no keep rule for it. */
enum class TransactionSort(val id: String, val label: String) {
    Newest("newest", "Newest first"),
    Oldest("oldest", "Oldest first"),
    Highest("highest", "Highest amount"),
    Lowest("lowest", "Lowest amount"),
}

/** Sorted by amount, days no longer mean anything, so the list isn't grouped by them. */
fun isAmountSort(sort: TransactionSort): Boolean = sort == TransactionSort.Highest || sort == TransactionSort.Lowest

/** A new, sorted list. Rows that tie are newest first. */
fun sortTransactions(transactions: List<Transaction>, sort: TransactionSort): List<Transaction> {
    // Dates are parsed once: a comparator that parses is slow on a long ledger.
    class Row(val t: Transaction, val time: Instant)
    val newest = compareByDescending<Row> { it.time }.thenByDescending { it.t.createdAt }
    val order = when (sort) {
        TransactionSort.Newest -> newest
        TransactionSort.Oldest -> compareBy<Row> { it.time }.thenBy { it.t.createdAt }
        TransactionSort.Highest -> compareByDescending<Row> { it.t.amount }.then(newest)
        TransactionSort.Lowest -> compareBy<Row> { it.t.amount }.then(newest)
    }
    return transactions.map { Row(it, iso(it.date)) }.sortedWith(order).map { it.t }
}

/** Both ends are included; null leaves that end open. */
fun isAmountInRange(amount: Double, min: Double?, max: Double?): Boolean =
    (min == null || amount >= min) && (max == null || amount <= max)

enum class QuickRange(val id: String, val label: String) {
    ThisMonth("this-month", "This month"),
    LastMonth("last-month", "Last month"),
    Last90Days("last-90-days", "Last 90 days"),
    ThisYear("this-year", "This year"),
}

@Serializable
data class DayRange(val from: String, val to: String)

/** The first and last day (`yyyy-MM-dd`) of a quick choice. Months and years are financial ones. */
fun quickRangeDays(range: QuickRange, now: Instant, monthStartDay: Int): DayRange {
    fun days(start: Instant, end: Instant) = DayRange(localDayKey(start.toIso()), localDayKey(end.toIso()))
    val month = periodRange(PeriodType.Monthly, now, monthStartDay)
    return when (range) {
        QuickRange.ThisMonth -> days(month.start, month.end)
        QuickRange.LastMonth -> shiftPeriod(month, -1).let { days(it.start, it.end) }
        QuickRange.Last90Days -> days(subDays(now, 89), now)
        QuickRange.ThisYear -> periodRange(PeriodType.Yearly, now, monthStartDay).let { days(it.start, it.end) }
    }
}

/** What a from/to pair covers: "All time", "Since 1 Dec 2026", "1 Dec 2026 – 31 Dec 2026". */
fun dateRangeLabel(from: String, to: String): String {
    fun day(key: String) = formatShortDate("${key}T00:00:00")
    return when {
        from.isNotEmpty() && to.isNotEmpty() -> if (from == to) day(from) else "${day(from)} – ${day(to)}"
        from.isNotEmpty() -> "Since ${day(from)}"
        to.isNotEmpty() -> "Until ${day(to)}"
        else -> "All time"
    }
}

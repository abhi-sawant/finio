package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.js.jsNumberToString
import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.util.jsTrim
import java.time.Instant
import kotlin.math.max
import kotlin.math.min

// Port of web/src/utils/refunds.ts. An income row with `refundOf` gives back (part of) an earlier
// expense, so it takes that much off the expense and its categories, in the month the money was
// spent, and is not income. Whatever comes back beyond the expense's own amount is ordinary income.
//
// Only what is counted as income and spending changes. Balances use the rows as recorded.

private fun isRefund(t: Transaction) = t.type == TransactionType.Income && !t.refundOf.isNullOrEmpty()

/** Every refund recorded against an expense, oldest first. */
fun refundsFor(transactions: List<Transaction>, expenseId: String): List<Transaction> =
    transactions.filter { it.type == TransactionType.Income && it.refundOf == expenseId }
        .sortedWith(compareBy({ it.date }, { it.createdAt }))

/** How much of an expense has not been refunded yet, leaving out the refund being edited. */
fun refundableAmount(transactions: List<Transaction>, expenseId: String, expenseAmount: Double, exceptId: String? = null): Double {
    val refunded = refundsFor(transactions, expenseId).filter { it.id != exceptId }.fold(0.0) { sum, t -> sum + t.amount }
    return max(0.0, roundMoney(expenseAmount - refunded))
}

/** [amount] shared over the splits in proportion, exact to the paisa (the last one takes the rest). */
private fun scaleSplits(transaction: Transaction, amount: Double): Transaction {
    val all = transaction.splits
    if (all.isNullOrEmpty()) return transaction.copy(amount = amount)
    var left = amount
    val splits = all.mapIndexed { i, split ->
        val share = if (i == all.lastIndex) roundMoney(left)
        else min(left, roundMoney(split.amount * amount / transaction.amount))
        left = roundMoney(left - share)
        split.copy(amount = share)
    }
    return transaction.copy(amount = amount, splits = splits)
}

/**
 * The rows with every refund taken off the expense it belongs to. A fully refunded expense and a
 * used-up refund disappear; a refund whose expense isn't in the list stays as income. Returns
 * [transactions] itself when there is no refund in it.
 */
fun applyRefunds(transactions: List<Transaction>): List<Transaction> {
    val refunds = transactions.filter(::isRefund)
    if (refunds.isEmpty()) return transactions

    val wanted = refunds.mapTo(HashSet()) { it.refundOf }
    val left = LinkedHashMap<String, Double>()
    for (t in transactions) if (t.type == TransactionType.Expense && t.id in wanted) left[t.id] = t.amount
    // What stays income, per refund. Oldest refund first, so the newest one holds any excess.
    val excess = HashMap<String, Double>()
    for (expenseId in left.keys.toList()) {
        for (refund in refundsFor(refunds, expenseId)) {
            val open = left.getValue(expenseId)
            val used = min(open, refund.amount)
            left[expenseId] = roundMoney(open - used)
            excess[refund.id] = roundMoney(refund.amount - used)
        }
    }

    return transactions.mapNotNull { t ->
        val remaining = if (t.type == TransactionType.Expense) left[t.id] else excess[t.id]
        when {
            remaining == null || remaining == t.amount -> t
            remaining > 0 -> scaleSplits(t, remaining)
            else -> null
        }
    }
}

/**
 * Expenses a refund could belong to: not later than the refund and not fully refunded already. The
 * same merchant comes first, then the newest. [query] narrows by merchant, note or amount.
 */
fun refundCandidates(
    transactions: List<Transaction>,
    refundId: String?,
    refundDate: Instant,
    merchant: String?,
    note: String,
    query: String,
    limit: Int,
): List<Transaction> {
    val key = merchantKey(merchant, note)
    val needle = jsTrim(query).lowercase()
    val refunded = HashMap<String, Double>()
    for (t in transactions) {
        if (isRefund(t) && t.id != refundId) refunded[t.refundOf!!] = (refunded[t.refundOf] ?: 0.0) + t.amount
    }
    return transactions
        .filter { t ->
            t.type == TransactionType.Expense &&
                parseIso(t.date)?.isAfter(refundDate) == false &&
                roundMoney(t.amount - (refunded[t.id] ?: 0.0)) > 0 &&
                (
                    needle.isEmpty() || needle in t.note.lowercase() || needle in (t.merchant ?: "").lowercase() ||
                        jsNumberToString(t.amount).startsWith(needle)
                    )
        }
        .map { Triple(it, key.isNotEmpty() && merchantKey(it.merchant, it.note) == key, parseIso(it.date)!!) }
        .sortedWith(compareByDescending<Triple<Transaction, Boolean, Instant>> { it.second }.thenByDescending { it.third }.thenByDescending { it.first.createdAt })
        .take(limit)
        .map { it.first }
}

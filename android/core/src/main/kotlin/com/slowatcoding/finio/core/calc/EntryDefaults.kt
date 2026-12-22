package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionSplit
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.store.NewTransaction
import kotlinx.serialization.Serializable
import java.time.Instant

// Port of web/src/utils/entryDefaults.ts — what a new entry should start with, read from what was
// entered before. Nothing here is stored: the ledger already says which account and categories
// someone uses.

/** How many recent entries decide what counts as "used often". */
private const val RECENT_ENTRIES = 100

/** Entered by hand, newest entry first. What a rule posts says nothing about habits. */
private fun recentEntries(transactions: List<Transaction>, type: TransactionType? = null): List<Transaction> =
    transactions
        .filter { it.recurringId.isNullOrEmpty() && (type == null || it.type == type) }
        .sortedWith(compareByDescending<Transaction> { it.createdAt }.thenByDescending { it.date })

@Serializable
data class LastUsedAccounts(val accountId: String, val toAccountId: String? = null)

/** The accounts of the last entry of this type that can still be used, or null when there is none. */
fun lastUsedAccounts(transactions: List<Transaction>, type: TransactionType, usableAccountIds: Set<String>): LastUsedAccounts? {
    val isTransfer = type == TransactionType.Transfer
    val last = recentEntries(transactions, type).find {
        it.accountId in usableAccountIds && (!isTransfer || it.toAccountId in usableAccountIds)
    } ?: return null
    return LastUsedAccounts(last.accountId, last.toAccountId.takeIf { isTransfer })
}

/** Shorter names than this are too common inside other words to be looked for in a bank's text. */
private const val MIN_CONTAINED_KEY = 4

/**
 * The category last chosen for this merchant (or note), or null. The name counts as the same when
 * it differs only in digits and punctuation; failing that, a merchant known from before that appears
 * as whole words inside the name ("UPI-SWIGGY-PAYMENT") decides, the longest one first.
 *
 * The newest entry wins, so correcting a category once is enough. Split rows and refunds say nothing
 * about a single category and are skipped.
 */
fun categorySuggester(transactions: List<Transaction>, type: TransactionType, usableCategoryIds: Set<String>): (String) -> String? {
    val byKey = LinkedHashMap<String, String>()
    for (t in recentEntries(transactions, type)) {
        if (!t.splits.isNullOrEmpty() || !t.refundOf.isNullOrEmpty() || t.categoryId !in usableCategoryIds) continue
        val key = merchantKey(t.merchant, t.note)
        if (key.isNotEmpty()) byKey.putIfAbsent(key, t.categoryId)
    }
    val contained = byKey.keys.filter { it.length >= MIN_CONTAINED_KEY }.sortedWith(compareByDescending<String> { it.length }.thenBy { it })
    return suggest@{ name ->
        val key = merchantKey(name, "")
        if (key.isEmpty()) return@suggest null
        byKey[key] ?: contained.find { " $it " in " $key " }?.let(byKey::get)
    }
}

/** Ids by how often they appear, the more recently used first on a tie. */
private fun rankByUse(lists: List<List<String>>): List<String> =
    // groupingBy keeps first-seen order, which is newest first, and the sort is stable.
    lists.flatten().groupingBy { it }.eachCountTo(LinkedHashMap()).entries.sortedByDescending { it.value }.map { it.key }

fun frequentCategoryIds(transactions: List<Transaction>, type: TransactionType): List<String> =
    rankByUse(
        recentEntries(transactions, type).take(RECENT_ENTRIES).map { t ->
            t.splits?.takeIf { it.isNotEmpty() }?.map { it.categoryId } ?: listOf(t.categoryId)
        },
    )

fun frequentLabelIds(transactions: List<Transaction>): List<String> =
    rankByUse(recentEntries(transactions).take(RECENT_ENTRIES).map { it.labels })

/**
 * The rows to show before "More": the most used, then the list's own order until [limit] is filled.
 * Whatever is already selected is always there. A list that would hide only one row shows it.
 */
fun <T> shortList(rows: List<T>, frequentIds: List<String>, selectedIds: List<String>, limit: Int, id: (T) -> String): List<T> {
    if (rows.size <= limit + 1) return rows
    val byId = rows.associateBy(id)
    val ranked = frequentIds.mapNotNull { byId[it] }
    val rest = rows.filter { id(it) !in frequentIds }
    val shown = (ranked + rest).take(limit)
    val missing = rows.filter { id(it) in selectedIds && it !in shown }
    // They take the places of the least used ones that aren't selected, so the list stays short.
    val dropped = shown.filter { id(it) !in selectedIds }.takeLast(missing.size)
    return shown.filter { it !in dropped } + missing
}

/**
 * A new entry with everything the original has except its date and its links: to a rule, to the
 * expense it refunded, and to a bank statement.
 */
fun duplicateOf(transaction: Transaction, now: Instant): NewTransaction = with(templateFieldsOf(transaction)) {
    NewTransaction(
        type = type, amount = amount, accountId = accountId, toAccountId = toAccountId, categoryId = categoryId,
        date = now.toIso(), note = note, merchant = merchant, labels = labels, splits = splits,
    )
}

/** The part of a transaction a template keeps. */
@Serializable
data class TemplateFields(
    val type: TransactionType,
    val amount: Double,
    val accountId: String,
    val toAccountId: String? = null,
    val categoryId: String,
    val note: String,
    val merchant: String? = null,
    val labels: List<String>,
    val splits: List<TransactionSplit>? = null,
)

fun templateFieldsOf(transaction: Transaction): TemplateFields = TemplateFields(
    type = transaction.type,
    amount = transaction.amount,
    accountId = transaction.accountId,
    toAccountId = transaction.toAccountId?.ifEmpty { null },
    categoryId = transaction.categoryId,
    note = transaction.note,
    merchant = transaction.merchant?.ifEmpty { null },
    labels = transaction.labels,
    splits = transaction.splits,
)

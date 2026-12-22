package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.store.balanceTx
import com.slowatcoding.finio.core.store.sumTransactionDeltas
import java.time.Instant

// Port of web/src/utils/statementMatch.ts — ticking an account's rows off against the bank's
// statement. The opening balance plus every ticked row should come to the balance the bank prints;
// whatever is left over is a missing, extra or mistyped transaction.

data class StatementRow(
    val transaction: Transaction,
    /** What it did to this account: negative when money left it. */
    val delta: Double,
    val cleared: Boolean,
)

data class StatementMatch(
    /** Every row of the account up to the statement's date, newest first. */
    val rows: List<StatementRow>,
    /** Opening balance plus the ticked rows. */
    val clearedBalance: Double,
    /** Statement balance minus the ticked balance; 0 means everything matches. */
    val difference: Double,
    val unclearedCount: Int,
)

fun isCleared(transaction: Transaction, accountId: String): Boolean = transaction.clearedFor?.contains(accountId) ?: false

/** [until] is the last instant the statement covers. */
fun matchStatement(
    accountId: String,
    openingBalance: Double,
    transactions: List<Transaction>,
    until: Instant,
    statementBalance: Double,
): StatementMatch {
    val rows = transactions
        .filter { it.accountId == accountId || it.toAccountId == accountId }
        .mapNotNull { t -> parseIso(t.date)?.takeIf { !it.isAfter(until) }?.let { t to it } }
        .sortedWith(compareByDescending<Pair<Transaction, Instant>> { it.second }.thenByDescending { it.first.createdAt })
        .map { (t, _) ->
            StatementRow(t, roundMoney(sumTransactionDeltas(listOf(t.balanceTx()))[accountId] ?: 0.0), isCleared(t, accountId))
        }
    val cleared = rows.filter { it.cleared }
    val clearedBalance = roundMoney(openingBalance + cleared.fold(0.0) { sum, r -> sum + r.delta })
    return StatementMatch(rows, clearedBalance, roundMoney(statementBalance - clearedBalance), rows.size - cleared.size)
}

/** The transaction ticked or unticked for one account. The field is dropped when it ends up empty. */
fun withCleared(transaction: Transaction, accountId: String, cleared: Boolean): Transaction {
    if (isCleared(transaction, accountId) == cleared) return transaction
    val others = transaction.clearedFor.orEmpty().filter { it != accountId }
    return transaction.copy(clearedFor = (if (cleared) others + accountId else others).ifEmpty { null })
}

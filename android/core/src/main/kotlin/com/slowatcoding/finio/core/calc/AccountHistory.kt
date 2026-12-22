package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.js.iso
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.store.sumTransactionDeltas
import com.slowatcoding.finio.core.store.balanceTx

// Port of web/src/utils/accountHistory.ts.

data class AccountHistoryRow(
    val transaction: Transaction,
    /** What it did to this account: negative when money left it. */
    val delta: Double,
    /** The account's balance right after it. */
    val balanceAfter: Double,
)

/**
 * Every transaction that touched the account, newest first, with the balance it left behind. The
 * newest row's balance is the account's book balance, upcoming transactions included.
 */
fun accountHistory(accountId: String, openingBalance: Double, transactions: List<Transaction>): List<AccountHistoryRow> {
    var balance = openingBalance
    return transactions
        .filter { it.accountId == accountId || it.toAccountId == accountId }
        .map { it to iso(it.date) }
        .sortedWith(compareBy({ it.second }, { it.first.createdAt }))
        .map { (transaction, _) ->
            val delta = roundMoney(sumTransactionDeltas(listOf(transaction.balanceTx()))[accountId] ?: 0.0)
            balance = roundMoney(balance + delta)
            AccountHistoryRow(transaction, delta, balance)
        }
        .asReversed()
}

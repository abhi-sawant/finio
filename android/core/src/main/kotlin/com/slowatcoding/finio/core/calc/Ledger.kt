package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.js.endOfDay
import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.DebtEntry
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.store.balanceTx
import com.slowatcoding.finio.core.store.sumTransactionDeltas
import java.time.Instant

// Port of web/src/utils/ledger.ts — what counts today.
//
// `Account.balance` is the book balance: opening balance plus every recorded transaction, whatever
// its date. Screens show something narrower. A transaction dated after today hasn't happened yet,
// and settling a personal debt moves money without earning or spending any. Both rules live here,
// and every screen goes through `Derived`, so no two screens can disagree about them.

/** Dated after today — recorded, but not counted until its day comes. */
fun isUpcoming(transaction: Transaction, now: Instant): Boolean = upcomingTest(now)(transaction)

/**
 * [isUpcoming] for a whole list. Finio writes every date as `yyyy-MM-ddTHH:mm:ss.SSSZ`, and strings
 * of that shape sort by time, so thousands of rows are checked without parsing any of them.
 */
private fun upcomingTest(now: Instant): (Transaction) -> Boolean {
    val end = endOfDay(now)
    val endIso = end.toIso()
    return { t ->
        val date = t.date
        if (date.length == 24 && endIso.length == 24 && date[10] == 'T' && date[23] == 'Z' && date[0].isDigit()) date > endIso
        else parseIso(date)?.isAfter(end) ?: false
    }
}

/** Accounts with their balance as of the end of today: upcoming transactions taken back off. */
fun currentAccounts(accounts: List<Account>, transactions: List<Transaction>, now: Instant): List<Account> {
    val deltas = sumTransactionDeltas(transactions.filter(upcomingTest(now)).map { it.balanceTx() })
    if (deltas.isEmpty()) return accounts
    return accounts.map { account ->
        val delta = deltas[account.id] ?: 0.0
        if (delta != 0.0) account.copy(balance = roundMoney(account.balance - delta)) else account
    }
}

/**
 * The transactions that count as income or spending: dated today or earlier, and not the money side
 * of a settled personal debt. A refund comes off the expense it belongs to (see Refunds.kt), so a
 * row here can carry a smaller amount than the recorded one. Balances must still be worked out from
 * the full list.
 */
fun reportableTransactions(transactions: List<Transaction>, debtEntries: List<DebtEntry>, now: Instant): List<Transaction> {
    val settlements = settledTransactionIds(debtEntries)
    val upcoming = upcomingTest(now)
    return applyRefunds(transactions.filter { it.id !in settlements && !upcoming(it) })
}

/**
 * Spending already entered for a later day, up to [until]. It isn't counted yet, but the money is
 * spoken for, so "safe to spend" holds it back alongside the bills recurring rules will post.
 */
fun upcomingExpenseTotal(transactions: List<Transaction>, debtEntries: List<DebtEntry>, now: Instant, until: Instant): Double {
    val settlements = settledTransactionIds(debtEntries)
    val upcoming = upcomingTest(now)
    val total = transactions
        .filter { t ->
            t.type == TransactionType.Expense && t.id !in settlements && upcoming(t) &&
                parseIso(t.date)?.isAfter(until) == false
        }
        .fold(0.0) { sum, t -> sum + t.amount }
    return roundMoney(total)
}

private fun settledTransactionIds(debtEntries: List<DebtEntry>): Set<String> =
    debtEntries.mapNotNullTo(HashSet()) { e -> e.settledTransactionId?.takeIf { it.isNotEmpty() } }

/** The three views of the transactions every screen works from (web `useLedger`). */
data class LedgerView(
    /** Balances as of today: upcoming transactions are not in them yet. */
    val accounts: List<Account>,
    /** Everything dated today or earlier — what the balances are made of. */
    val posted: List<Transaction>,
    /** [posted] without the money side of settled debts, refunds taken off their expense — what counts as income and spending. */
    val reportable: List<Transaction>,
    /** Dated after today. */
    val upcoming: List<Transaction>,
)

fun ledgerView(accounts: List<Account>, transactions: List<Transaction>, debtEntries: List<DebtEntry>, now: Instant): LedgerView {
    val (upcoming, posted) = transactions.partition(upcomingTest(now))
    val settlements = settledTransactionIds(debtEntries)
    // Keep the original list when nothing is taken out: screens key their work on its identity.
    val postedRows = if (upcoming.isEmpty()) transactions else posted
    return LedgerView(
        accounts = currentAccounts(accounts, upcoming, now),
        posted = postedRows,
        reportable = applyRefunds(if (settlements.isEmpty()) postedRows else postedRows.filter { it.id !in settlements }),
        upcoming = upcoming,
    )
}

package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.model.Loan
import com.slowatcoding.finio.core.model.RecurringTransaction
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionTemplate
import kotlinx.serialization.Serializable

// Port of web/src/utils/accountDeletion.ts.

/** Everything `deleteAccount` takes with it, in the order it is listed to the user. */
@Serializable
data class AccountDeletionImpact(
    val transactions: Int,
    val recurring: Int,
    /** Loan names. Their prepayments go with them. */
    val loans: List<String>,
    val templates: Int,
)

fun accountDeletionImpact(
    accountId: String,
    transactions: List<Transaction>,
    recurring: List<RecurringTransaction>,
    loans: List<Loan>,
    templates: List<TransactionTemplate>,
) = AccountDeletionImpact(
    transactions = transactions.count { it.accountId == accountId || it.toAccountId == accountId },
    recurring = recurring.count { it.accountId == accountId || it.toAccountId == accountId },
    loans = loans.filter { it.accountId == accountId }.map { it.name },
    templates = templates.count { it.accountId == accountId || it.toAccountId == accountId },
)

/** The confirm dialog's text: exactly what goes, or that nothing else does. */
fun describeAccountDeletion(impact: AccountDeletionImpact): String {
    fun count(n: Int, noun: String) = if (n > 0) "$n $noun${if (n == 1) "" else "s"}" else null
    val parts = listOfNotNull(
        count(impact.transactions, "transaction"),
        count(impact.recurring, "recurring rule"),
        count(impact.loans.size, "loan")?.let { "$it (${impact.loans.joinToString(", ")})" },
        count(impact.templates, "template"),
    )
    if (parts.isEmpty()) return "Nothing else uses this account."
    val list = if (parts.size == 1) parts[0] else "${parts.dropLast(1).joinToString(", ")} and ${parts.last()}"
    return "This also deletes $list."
}

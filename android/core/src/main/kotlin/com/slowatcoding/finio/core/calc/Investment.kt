package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.InvestmentKind
import com.slowatcoding.finio.core.model.InvestmentValuation
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.store.balanceTx
import com.slowatcoding.finio.core.store.sumTransactionDeltas
import java.time.Instant

// Port of web/src/utils/investment.ts — accounts whose worth the user updates by hand.
//
// Two figures, never mixed up. The money put in is the ordinary book balance (opening balance plus
// transfers in, less transfers out). The value is the last valuation plus whatever moved in or out
// after it, so an SIP posted since the last update already counts. With no valuation yet, the value
// is the money put in.

val INVESTMENT_KIND_LABEL: Map<InvestmentKind, String> = linkedMapOf(
    InvestmentKind.MutualFund to "Mutual fund",
    InvestmentKind.Stocks to "Stocks",
    InvestmentKind.Ppf to "PPF",
    InvestmentKind.Epf to "EPF",
    InvestmentKind.Nps to "NPS",
    InvestmentKind.Gold to "Gold",
    InvestmentKind.Property to "Property",
    InvestmentKind.Other to "Other investment",
)

val INVESTMENT_KINDS: List<InvestmentKind> = INVESTMENT_KIND_LABEL.keys.toList()

fun isInvestmentAccount(type: AccountType): Boolean = type == AccountType.Investment
fun isInvestmentAccount(account: Account): Boolean = isInvestmentAccount(account.type)

fun investmentKindLabel(account: Account): String =
    INVESTMENT_KIND_LABEL.getValue(account.investment?.kind ?: InvestmentKind.Other)

/** The newest valuation on or before [asOf], or null. */
fun latestValuation(account: Account, asOf: Instant): InvestmentValuation? {
    var latest: InvestmentValuation? = null
    var latestTime: Instant? = null
    for (valuation in account.investment?.valuations.orEmpty()) {
        val time = parseIso(valuation.date) ?: continue
        if (time.isAfter(asOf) || latestTime?.isAfter(time) == true) continue
        latest = valuation
        latestTime = time
    }
    return latest
}

/** Net money that moved into the account after [from] (exclusive; null = ever) up to [to]. */
private fun movedBetween(accountId: String, transactions: List<Transaction>, from: Instant?, to: Instant): Double {
    val moved = transactions.filter { t ->
        if (t.accountId != accountId && t.toAccountId != accountId) return@filter false
        val time = parseIso(t.date) ?: return@filter false
        (from == null || time.isAfter(from)) && !time.isAfter(to)
    }
    return sumTransactionDeltas(moved.map { it.balanceTx() })[accountId] ?: 0.0
}

/** Money put in less money taken out, as of [asOf]. Negative once more came out than went in. */
fun investedAt(account: Account, transactions: List<Transaction>, asOf: Instant): Double =
    roundMoney(account.openingBalance + movedBetween(account.id, transactions, null, asOf))

fun investmentValueAt(account: Account, transactions: List<Transaction>, asOf: Instant): Double {
    val valuation = latestValuation(account, asOf) ?: return investedAt(account, transactions, asOf)
    return roundMoney(valuation.value + movedBetween(account.id, transactions, parseIso(valuation.date), asOf))
}

data class InvestmentSummary(
    val value: Double,
    val invested: Double,
    val gain: Double,
    /** Gain as a fraction of what was put in, or null when that is zero or less. */
    val gainRatio: Double?,
    /** When the value was last entered, or null when it never was. */
    val valuedAt: String?,
)

fun investmentSummary(account: Account, transactions: List<Transaction>, now: Instant): InvestmentSummary {
    val value = investmentValueAt(account, transactions, now)
    val invested = investedAt(account, transactions, now)
    val gain = roundMoney(value - invested)
    return InvestmentSummary(value, invested, gain, if (invested > 0) gain / invested else null, latestValuation(account, now)?.date)
}

/** The list with [valuation] in it, oldest first. One at the same moment is replaced. */
fun withValuation(valuations: List<InvestmentValuation>, valuation: InvestmentValuation): List<InvestmentValuation> =
    (valuations.filter { it.date != valuation.date } + valuation).sortedBy { parseIso(it.date) ?: Instant.EPOCH }

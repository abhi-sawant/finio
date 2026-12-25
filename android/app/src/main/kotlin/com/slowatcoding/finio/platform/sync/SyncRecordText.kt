package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.calc.budgetScopeKey
import com.slowatcoding.finio.core.format.formatCurrency
import com.slowatcoding.finio.core.importing.ENTITY_LABELS
import com.slowatcoding.finio.core.importing.ImportEntity
import com.slowatcoding.finio.core.model.FinanceState
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

private val MONTH_AND_YEAR = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH)

// The words for records (spec/sync-ui.md sections 5 and 6).

/** A collection's import preview name. */
fun collectionLabel(collection: String): String =
    ImportEntity.entries.find { it.key == collection }?.let { ENTITY_LABELS.getValue(it) }
        ?: if (collection == "settings") "Settings" else collection

/** "transactions", "transactions and accounts", "transactions, budgets and accounts". */
fun collectionList(collections: List<String>): String {
    val names = collections.map { collectionLabel(it).lowercase() }
    return if (names.size < 2) names.joinToString() else "${names.dropLast(1).joinToString(", ")} and ${names.last()}"
}

/** The singular, for a row of the record lists. */
fun recordType(collection: String): String = when (collection) {
    "accounts" -> "Account"
    "transactions" -> "Transaction"
    "categories" -> "Category"
    "labels" -> "Label"
    "budgets" -> "Budget"
    "recurring" -> "Recurring rule"
    "templates" -> "Template"
    "goals" -> "Savings goal"
    "goalContributions" -> "Goal contribution"
    "people" -> "Person"
    "debtEntries" -> "Debt entry"
    "netWorthSnapshots" -> "Net worth snapshot"
    "loans" -> "Loan"
    "loanPrepayments" -> "Loan prepayment"
    else -> "Settings"
}

/** As the web's `describeRecord`: "Deleted record" only when the row is gone. */
fun recordName(state: FinanceState, collection: String, id: String): String {
    val exists = when (collection) {
        "transactions" -> state.transactions.any { it.id == id }
        "accounts" -> state.accounts.any { it.id == id }
        "categories" -> state.categories.any { it.id == id }
        "labels" -> state.labels.any { it.id == id }
        "budgets" -> state.budgets.any { budgetScopeKey(it) == id }
        "recurring" -> state.recurring.any { it.id == id }
        "templates" -> state.templates.any { it.id == id }
        "goals" -> state.goals.any { it.id == id }
        "goalContributions" -> state.goalContributions.any { it.id == id }
        "people" -> state.people.any { it.id == id }
        "debtEntries" -> state.debtEntries.any { it.id == id }
        "loans" -> state.loans.any { it.id == id }
        "loanPrepayments" -> state.loanPrepayments.any { it.id == id }
        "netWorthSnapshots" -> state.netWorthSnapshots.any { it.periodKey == id }
        else -> collection == "settings"
    }
    if (!exists) return "Deleted record"
    val hidden = state.settings.hideAmounts
    fun category(categoryId: String?) = state.categories.find { it.id == categoryId }?.name
    fun money(amount: Double) = formatCurrency(amount, compact = false, hidden = hidden)

    val name: String? = when (collection) {
        "transactions" -> state.transactions.find { it.id == id }?.let { t ->
            val what = t.note.ifBlank { t.merchant.orEmpty() }
                .ifBlank { category(t.categoryId.ifEmpty { t.splits?.firstOrNull()?.categoryId }).orEmpty() }
            if (what.isBlank()) money(t.amount) else "$what · ${money(t.amount)}"
        }
        "accounts" -> state.accounts.find { it.id == id }?.name
        "categories" -> category(id)
        "labels" -> state.labels.find { it.id == id }?.name
        "goals" -> state.goals.find { it.id == id }?.name
        "people" -> state.people.find { it.id == id }?.name
        "loans" -> state.loans.find { it.id == id }?.name
        "templates" -> state.templates.find { it.id == id }?.name
        "recurring" -> state.recurring.find { it.id == id }?.let { it.note.ifBlank { category(it.categoryId).orEmpty() } }
        "budgets" -> state.budgets.find { budgetScopeKey(it) == id }?.let { b ->
            val label = b.labelId?.takeIf { it.isNotEmpty() }?.let { l -> state.labels.find { it.id == l }?.name }
            label ?: category(b.categoryId) ?: "Overall"
        }
        "goalContributions" -> state.goalContributions.find { it.id == id }?.let { c -> state.goals.find { it.id == c.goalId }?.name }
        "debtEntries" -> state.debtEntries.find { it.id == id }?.let { e -> state.people.find { it.id == e.personId }?.name }
        "loanPrepayments" -> state.loanPrepayments.find { it.id == id }?.let { p -> state.loans.find { it.id == p.loanId }?.name }
        // A snapshot's identity is its month.
        "netWorthSnapshots" -> runCatching { YearMonth.parse(id).format(MONTH_AND_YEAR) }.getOrNull()
        "settings" -> "Shared settings"
        else -> null
    }
    return name?.takeIf { it.isNotBlank() } ?: recordType(collection)
}

package com.slowatcoding.finio.core.store

import com.slowatcoding.finio.core.calc.budgetScopeKey
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.FinanceState
import com.slowatcoding.finio.core.model.TrackingMode

/*
 * Port of web/src/store/undo.ts and withUndo.ts — undo for actions that touch many rows at once
 * (deleting an account, recategorizing a selection). It remembers the rows the action removed or
 * changed rather than the whole ledger, so undoing it a few seconds later keeps anything recorded
 * in between.
 */

/** What an action did to one list. */
private class ListChange<T>(
    val before: List<T>,
    val after: List<T>,
    val removed: List<T>,
    /** Rows still there but different: what they were, and what the action made them. */
    val changed: Map<String, Pair<T, T>>,
    private val id: (T) -> String,
) {
    fun apply(current: List<T>, restorable: (T) -> Boolean = { true }, revert: Boolean = true, removedFirst: Boolean = false): List<T> {
        // A list nobody has touched since returns exactly as it was.
        if (current === after) return before
        val ids = current.mapTo(HashSet(), id)
        val missing = removed.filter { id(it) !in ids && restorable(it) }
        val reverted = current.map { row ->
            val edit = changed[id(row)]
            // Changed rows are reverted only if they are still as the action left them.
            if (revert && edit != null && row == edit.second) edit.first else row
        }
        return if (removedFirst) missing + reverted else reverted + missing
    }
}

private fun <T> change(before: List<T>, after: List<T>, id: (T) -> String): ListChange<T>? {
    if (before === after) return null
    val now = after.associateBy(id)
    val removed = before.filter { id(it) !in now }
    val changed = before.mapNotNull { row ->
        val next = now[id(row)]
        if (next != null && next != row) id(row) to (row to next) else null
    }.toMap()
    if (removed.isEmpty() && changed.isEmpty()) return null
    return ListChange(before, after, removed, changed, id)
}

class UndoPlan private constructor(before: FinanceState, after: FinanceState) {
    private val accounts = change(before.accounts, after.accounts) { it.id }
    private val transactions = change(before.transactions, after.transactions) { it.id }
    private val budgets = change(before.budgets, after.budgets) { it.id }
    private val recurring = change(before.recurring, after.recurring) { it.id }
    private val templates = change(before.templates, after.templates) { it.id }
    private val goals = change(before.goals, after.goals) { it.id }
    private val loans = change(before.loans, after.loans) { it.id }
    private val loanPrepayments = change(before.loanPrepayments, after.loanPrepayments) { it.id }

    private val isEmpty = listOf(accounts, transactions, budgets, recurring, templates, goals, loans, loanPrepayments).all { it == null }

    /** Puts the rows back. Safe to apply twice. */
    fun applyUndo(state: FinanceState): FinanceState {
        // One budget per scope: a replacement added since then wins.
        val scopes = state.budgets.mapTo(HashSet()) { budgetScopeKey(it) }
        // An account's only change is its balance, which is worked out again below.
        var nextAccounts: List<Account> = accounts?.apply(state.accounts, revert = false) ?: state.accounts
        val nextTransactions = transactions?.apply(state.transactions, removedFirst = true) ?: state.transactions

        // Both lists exactly restored means the old balances are right too; otherwise work them out.
        val exact = (accounts == null || state.accounts === accounts.after) &&
            (transactions == null || state.transactions === transactions.after)
        // Balances aren't kept in transactions-only mode.
        if (!exact && state.settings.trackingMode != TrackingMode.Transactions) {
            nextAccounts = recomputeAccountBalances(nextAccounts, nextTransactions.map { it.balanceTx() })
        }
        return state.copy(
            accounts = nextAccounts,
            transactions = nextTransactions,
            budgets = budgets?.apply(state.budgets, restorable = { budgetScopeKey(it) !in scopes }) ?: state.budgets,
            recurring = recurring?.apply(state.recurring) ?: state.recurring,
            templates = templates?.apply(state.templates) ?: state.templates,
            goals = goals?.apply(state.goals) ?: state.goals,
            loans = loans?.apply(state.loans) ?: state.loans,
            loanPrepayments = loanPrepayments?.apply(state.loanPrepayments) ?: state.loanPrepayments,
        )
    }

    companion object {
        /** What an action did, or null when it did nothing. */
        fun planUndo(before: FinanceState, after: FinanceState): UndoPlan? = UndoPlan(before, after).takeUnless { it.isEmpty }
    }
}

/**
 * Run a store action and get back the function that undoes it, or null if it changed nothing.
 *
 *   store.withUndo { deleteBudget(id) }?.let { undo -> undoToast("Budget deleted", onUndo = undo) }
 */
fun FinanceStore.withUndo(action: FinanceStore.() -> Unit): (() -> Unit)? {
    val before = current
    action()
    val plan = UndoPlan.planUndo(before, current) ?: return null
    return { setState(plan::applyUndo) }
}

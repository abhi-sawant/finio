package com.slowatcoding.finio.platform.widget

import com.slowatcoding.finio.core.calc.ledgerView
import com.slowatcoding.finio.core.format.formatCurrency
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.model.FinanceState
import com.slowatcoding.finio.ui.screens.dashboard.computeDashboardData
import kotlin.math.abs

/** The widget's three lines. [figure] is empty before Finio has been set up. */
data class WidgetContent(val label: String, val figure: String, val caption: String)

/** The same figures as the card at the top of Home, worked out by the same code. */
fun widgetContent(state: FinanceState, hidden: Boolean): WidgetContent {
    if (state.settings.onboardedAt == null) return WidgetContent("Finio", "", "Open Finio to get started")
    val data = computeDashboardData(state, ledgerView(state.accounts, state.transactions, state.debtEntries, nowInstant()))
    fun money(amount: Double) = formatCurrency(amount, compact = false, hidden = hidden)

    val budget = data.overallBudget ?: return WidgetContent("Spent this month", money(data.monthExpenses), "Set a budget to see what is safe to spend")
    val days = data.daysLeftInPeriod
    val left = "$days day${if (days == 1) "" else "s"} to go"
    // Being over budget is itself a figure's worth of information, so it is hidden with the amounts.
    val caption = when {
        hidden -> left
        budget.isOver -> "Over budget by ${money(abs(budget.remaining))} · $left"
        else -> "${money(budget.remaining)} left · $left"
    }
    return WidgetContent("Safe to spend today", money(data.safePerDay), caption)
}

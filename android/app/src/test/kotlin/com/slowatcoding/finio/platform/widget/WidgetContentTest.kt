package com.slowatcoding.finio.platform.widget

import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.BudgetPeriod
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.store.FinanceStore
import com.slowatcoding.finio.core.store.NewAccount
import com.slowatcoding.finio.core.store.NewBudget
import com.slowatcoding.finio.core.store.NewTransaction
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetContentTest {
    private fun store() = FinanceStore().apply {
        updateSettings { it.copy(onboardedAt = nowInstant().toIso()) }
        addAccount(NewAccount(name = "Bank", type = AccountType.Savings, balance = 50_000.0, color = "#000000", icon = "landmark"))
        val category = current.categories.first { it.type == com.slowatcoding.finio.core.model.CategoryType.Expense }.id
        addTransaction(NewTransaction(TransactionType.Expense, 1234.0, current.accounts.first().id, categoryId = category, date = nowInstant().toIso(), note = "", labels = emptyList()))
    }

    @Test
    fun showsNothingAboutMoneyBeforeSetup() {
        assertEquals("", widgetContent(FinanceStore().current, hidden = false).figure)
    }

    @Test
    fun withoutABudgetItShowsWhatWasSpent() {
        val content = widgetContent(store().current, hidden = false)
        assertEquals("Spent this month", content.label)
        assertEquals("₹1,234", content.figure)
    }

    @Test
    fun hiddenAmountsLeaveNoDigitsBesideTheDays() {
        val store = store()
        store.addBudget(NewBudget(categoryId = "", amount = 1000.0, period = BudgetPeriod.Monthly, rollover = false))
        val shown = widgetContent(store.current, hidden = false)
        assertEquals("Safe to spend today", shown.label)
        assertTrue(shown.caption.startsWith("Over budget by ₹234"))
        val hidden = widgetContent(store.current, hidden = true)
        assertFalse(hidden.figure.any { it.isDigit() })
        assertFalse(hidden.caption.contains("₹") || hidden.caption.contains("budget"))
    }
}

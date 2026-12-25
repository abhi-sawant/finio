package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.BudgetPeriod
import com.slowatcoding.finio.core.store.FinanceStore
import com.slowatcoding.finio.core.store.NewAccount
import com.slowatcoding.finio.core.store.NewBudget
import org.junit.Assert.assertEquals
import org.junit.Test

class SyncRecordTextTest {
    private val store = FinanceStore()

    @Test
    fun aBudgetIsFoundByItsScope() {
        store.addBudget(NewBudget(categoryId = "", amount = 100.0, period = BudgetPeriod.Monthly, rollover = false))
        assertEquals("Overall", recordName(store.current, "budgets", "category:"))
    }

    @Test
    fun saysDeletedOnlyWhenTheRowIsGone() {
        val id = store.addAccount(NewAccount("", AccountType.Savings, "#000", "landmark", 0.0))
        assertEquals("Account", recordName(store.current, "accounts", id))
        assertEquals("Deleted record", recordName(store.current, "accounts", "nope"))
        assertEquals("Shared settings", recordName(store.current, "settings", "settings"))
    }
}

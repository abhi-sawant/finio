package com.slowatcoding.finio.core.store

import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.BudgetPeriod
import com.slowatcoding.finio.core.model.CategoryType
import com.slowatcoding.finio.core.model.RecurrenceFrequency
import com.slowatcoding.finio.core.model.TransactionType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** Port of web/src/store/undo.test.ts, one JUnit test per vitest `it`. */
class UndoTest {
    private val now = Instant.parse("2026-06-15T12:00:00.000Z")
    private var counter = 0
    private val store = FinanceStore(clock = { now }, idGen = { "id-${++counter}" })
    private val a = account("A", 1000.0)
    private val b = account("B", 500.0)

    private fun account(name: String, balance: Double) =
        store.addAccount(NewAccount(name, AccountType.Savings, "#000000", "landmark", balance))

    private fun balance(name: String) = store.current.accounts.find { it.name == name }?.balance

    private fun spend(accountId: String, amount: Double) =
        store.addTransaction(NewTransaction(TransactionType.Expense, amount, accountId, categoryId = "cat-1", date = now.toIso()))

    private fun transfer() =
        store.addTransaction(NewTransaction(TransactionType.Transfer, 200.0, a, b, "cat-13", now.toIso()))

    @Test
    fun `brings back everything an account took with it`() {
        spend(a, 100.0)
        transfer()
        store.addTemplate(NewTemplate("Tea", TransactionType.Expense, 10.0, a, categoryId = "cat-1", note = ""))
        store.addRecurring(
            NewRecurring(
                type = TransactionType.Expense, amount = 99.0, accountId = a, categoryId = "cat-1", note = "Rent",
                frequency = RecurrenceFrequency.Monthly, startDate = "2030-01-01T00:00:00.000Z",
            ),
        )
        val before = store.current

        val undo = store.withUndo { deleteAccount(a) }!!
        assertTrue(store.current.templates.isEmpty())
        assertTrue(store.current.recurring.isEmpty())
        assertEquals(500.0, balance("B"))

        undo()
        assertEquals(before, store.current)
    }

    @Test
    fun `keeps what was recorded since, with balances that add up`() {
        transfer()
        val undo = store.withUndo { deleteAccount(a) }!!
        spend(b, 50.0)
        repeat(2) { // Tapping Undo twice changes nothing more.
            undo()
            assertEquals(2, store.current.transactions.size)
            assertEquals(800.0, balance("A"))
            assertEquals(650.0, balance("B"))
        }
    }

    @Test
    fun `reverts a bulk change, but not a row edited since`() {
        val one = spend(a, 10.0)
        val two = spend(a, 20.0)
        val other = store.current.categories.first { it.type == CategoryType.Expense && it.id != "cat-1" }.id
        val undo = store.withUndo { bulkRecategorize(listOf(one, two), other) }!!
        store.updateTransaction(two) { it.copy(note = "edited") }
        undo()
        fun category(id: String) = store.current.transactions.find { it.id == id }?.categoryId
        assertEquals("cat-1", category(one))
        assertEquals(other, category(two))
    }

    @Test
    fun `does not restore a budget over its replacement`() {
        fun budget(amount: Double) = store.addBudget(NewBudget("", null, amount, BudgetPeriod.Monthly, false))
        budget(100.0)
        val undo = store.withUndo { deleteBudget(current.budgets[0].id) }!!
        budget(200.0)
        undo()
        assertEquals(listOf(200.0), store.current.budgets.map { it.amount })
    }

    @Test
    fun `is null when nothing changed`() {
        assertNull(store.withUndo { deleteBudget("nope") })
    }
}

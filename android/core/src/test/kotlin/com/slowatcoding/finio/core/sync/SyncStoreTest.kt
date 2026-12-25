package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.id.indiaDate
import com.slowatcoding.finio.core.id.sharedId
import com.slowatcoding.finio.core.js.iso
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.FinioJson
import com.slowatcoding.finio.core.model.ImportMode
import com.slowatcoding.finio.core.model.ImportPayload
import com.slowatcoding.finio.core.model.RecurrenceFrequency
import com.slowatcoding.finio.core.model.SyncLink
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.store.FinanceStore
import com.slowatcoding.finio.core.store.NewAccount
import com.slowatcoding.finio.core.store.NewGoal
import com.slowatcoding.finio.core.store.NewRecurring
import com.slowatcoding.finio.core.store.decodePersisted
import com.slowatcoding.finio.core.store.encodePersisted
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** The `sync` block of web/src/store/useFinanceStore.test.ts, and what only Kotlin's types can get wrong. */
class SyncStoreTest {
    private val now = Instant.parse("2026-06-15T12:00:00.000Z")
    private var counter = 0
    private val store = FinanceStore(clock = { now }, idGen = { "id-${++counter}" })
    private val state get() = store.current

    private fun addRule(): Pair<String, String> {
        val accountId = store.addAccount(NewAccount("Bank", AccountType.Savings, "#000", "landmark", 1000.0))
        val goalId = store.addGoal(NewGoal("G", "target", "#000", 1.0))
        val ruleId = store.addRecurring(
            NewRecurring(
                type = TransactionType.Expense, amount = 100.0, accountId = accountId, categoryId = "cat-1",
                note = "", frequency = RecurrenceFrequency.Yearly, startDate = now.toIso(), goalId = goalId,
            ),
        )
        return accountId to ruleId
    }

    @Test fun givesRulePostingsASharedIdAndNeverPostsOneTwice() {
        val (_, ruleId) = addRule()
        val posted = store.processRecurring().single()
        val day = indiaDate(iso(posted.date))
        assertEquals(sharedId("rule:$ruleId:$day"), posted.id)
        assertEquals(sharedId("rule-contribution:$ruleId:$day"), state.goalContributions[0].id)

        // As if the row had arrived from another device before this one ran the rule.
        store.setState { s -> s.copy(recurring = s.recurring.map { it.copy(occurrenceCount = 0, lastRunDate = null) }) }
        assertTrue(store.processRecurring().isEmpty())
        assertEquals(1, state.transactions.size)
        assertEquals(1, state.goalContributions.size)
        assertEquals(900.0, state.accounts[0].balance, 0.0)
        assertEquals(1, state.recurring[0].occurrenceCount)
    }

    @Test fun appliesAPullInOneStepKeepsBalancesRightAndBumpsTheLink() {
        val (accountId, _) = addRule()
        store.setSyncLink(SyncLink("L", 1))
        val data = FinioJson.parseToJsonElement(
            """{"id":"remote","type":"expense","amount":40,"accountId":"$accountId","categoryId":"cat-1",
               "date":"${now.toIso()}","note":"","labels":[],"createdAt":"${now.toIso()}"}""",
        )
        val pulled = listOf(PulledRecord(1, "transactions", "remote", 1, false, data))

        val result = store.applySync(pulled, emptyMap())
        assertTrue(result.changed)
        assertEquals(1L, result.base.getValue("transactions:remote").seq)
        assertEquals(960.0, state.accounts[0].balance, 0.0)
        assertEquals(SyncLink("L", 2), state.syncLink)

        assertEquals(false, store.applySync(pulled, result.base).changed)
        assertEquals(2L, state.syncLink!!.gen)

        store.importData(ImportPayload(transactions = emptyList()), ImportMode.Replace)
        store.resetToDefaults()
        assertEquals(SyncLink("L", 2), state.syncLink)
        assertEquals(SyncLink("L", 2), decodePersisted(encodePersisted(state), now).syncLink)
    }

    @Test fun knowsEveryKeyTheModelWrites() {
        // A key missing from KNOWN_KEYS would be carried as `extra` and could not be cleared.
        val types = mapOf(
            "accounts" to "Account", "transactions" to "Transaction", "categories" to "Category", "labels" to "Label",
            "budgets" to "Budget", "recurring" to "RecurringTransaction", "templates" to "TransactionTemplate",
            "goals" to "Goal", "goalContributions" to "GoalContribution", "people" to "Person", "debtEntries" to "DebtEntry",
            "loans" to "Loan", "loanPrepayments" to "LoanPrepayment", "netWorthSnapshots" to "NetWorthSnapshot",
        )
        for ((collection, type) in types) {
            val cls = Class.forName("com.slowatcoding.finio.core.model.$type")
            val names = cls.declaredFields.filter { !java.lang.reflect.Modifier.isStatic(it.modifiers) }.map { it.name }
            assertEquals(collection, KNOWN_KEYS.getValue(collection), names.toSet())
        }
        val settings = ledgerToRecords(state).getValue("settings:shared").data
        assertEquals(KNOWN_KEYS.getValue("settings"), settings.keys)
    }
}

package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.data.MISC_CATEGORY_ID
import com.slowatcoding.finio.core.golden.Golden
import com.slowatcoding.finio.core.model.FinioJson
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Port of web/src/sync/merge.test.ts, on the scenarios recorded in spec/fixtures/sync.json. */
class MergeTest {
    private class Scenario(val current: SyncRecords, val base: SyncBase, val pulled: List<PulledRecord>)

    private val scenarios: Map<String, Scenario> = Golden.cases("sync").filter { it.fn == "mergeSync" }.associate {
        it.name!! to Scenario(
            FinioJson.decodeFromJsonElement(it.args[0]),
            FinioJson.decodeFromJsonElement(it.args[1]),
            FinioJson.decodeFromJsonElement(it.args[2]),
        )
    }

    /** The ledger's records and the base after a scenario's merge. */
    private class Run(val merged: MergeResult, val after: SyncRecords) {
        val upserts get() = merged.upserts
        val removals get() = merged.removals
        val conflicts get() = merged.conflicts
        val base get() = merged.base
        fun row(key: String): JsonObject = after.getValue(key).data
        fun text(key: String, field: String): String? = after.getValue(key).data[field]?.jsonPrimitive?.content
        val pending get() = pendingChanges(after, merged.base).map { "${if (it.deleted) "-" else "+"}${it.c}:${it.id}" }
    }

    private fun after(current: SyncRecords, merged: MergeResult): SyncRecords {
        val after = LinkedHashMap(current)
        for (r in merged.removals) after.remove(recordKey(r.c, r.id))
        for (u in merged.upserts) after[recordKey(u.c, u.id)] = u
        return after
    }

    private fun run(name: String): Run {
        val s = scenarios.getValue(name)
        val merged = mergeSync(s.current, s.base, s.pulled)
        return Run(merged, after(s.current, merged))
    }

    private fun strings(e: JsonElement?) = (e as JsonArray).map { it.jsonPrimitive.content }

    @Test fun takesKeepsOrDropsByWhatChangedSinceTheBase() {
        assertEquals("n", run("unchangedTakesPulled").text("transactions:t1", "note"))
        assertEquals(listOf(RecordRef("transactions", "t1")), run("unchangedTakesTombstone").removals)
        assertEquals(listOf("+transactions:t1"), run("pulledEqualsBaseKeepsLocal").pending)
        assertEquals(emptyList<String>(), run("sameOnBothSides").pending)
        assertEquals(emptyList<String>(), run("deletedOnBothSides").pending)
    }

    @Test fun letsAChangeBeatADeletionExceptAGeneratedOne() {
        assertEquals(listOf("+transactions:t1"), run("localChangeBeatsDeletion").pending)
        assertEquals("theirs", run("pulledChangeBeatsDeletion").text("transactions:t1", "note"))
        assertTrue(run("generatedFieldsLoseToDeletion").after.isEmpty())
        assertEquals(listOf("-recurring:r1"), run("localDeletionBeatsGeneratedFields").pending)
        assertTrue(run("archivedByGeneratorLosesToDeletion").after.isEmpty())
        assertEquals(listOf("goals:g1", "transactions:by-hand"), run("ruleDeletionRemovesUnsyncedPosts").after.keys.sorted())
    }

    @Test fun handlesRecordsWithoutABaseEntry() {
        assertEquals(1, run("newRecordAdded").upserts.size)
        assertEquals(true, run("newTombstoneRecorded").base.getValue("transactions:t1").deleted)
        assertEquals(listOf(RecordRef("transactions", "t1")), run("noBaseBothLivePulledWins").conflicts)
        assertTrue(run("noBaseSharedIdTombstoneWins").after.isEmpty())
        assertTrue(run("noBaseBuiltInTombstoneWins").after.isEmpty())
        assertEquals(listOf("+transactions:t1"), run("noBaseHandMadeIsKept").pending)
        assertEquals("new", run("pulledTwiceHighestSeqCounts").text("transactions:t1", "note"))
        assertEquals("25", run("settingsJoin").text("settings:shared", "monthStartDay"))
    }

    @Test fun mergesFieldByField() {
        val both = run("differentFieldsBothKept")
        assertEquals("mine", both.text("transactions:t1", "note"))
        assertEquals("Shop", both.text("transactions:t1", "merchant"))
        assertEquals("theirs", run("sameFieldPulledWins").text("transactions:t1", "note"))
        assertEquals(1, run("sameFieldPulledWins").conflicts.size)
        val money = run("moneyGroupMovesTogether")
        assertEquals(100.0, money.text("transactions:t1", "amount")!!.toDouble(), 0.0)
        assertEquals("cat-2", money.text("transactions:t1", "categoryId"))
        assertEquals("3", run("ruleProgressTakesTheFurther").text("recurring:r1", "occurrenceCount"))
        assertTrue(run("ruleProgressTakesTheFurther").conflicts.isEmpty())
        val loan = run("loanTermsMoveTogether")
        assertEquals("Bike", loan.text("loans:l1", "name"))
        assertEquals(100000.0, loan.text("loans:l1", "principal")!!.toDouble(), 0.0)
        assertEquals(10.0, loan.text("loans:l1", "interestRate")!!.toDouble(), 0.0)
        val sets = run("labelAndTickSets").row("transactions:t1")
        assertEquals(listOf("lbl-1", "lbl-4", "lbl-3"), strings(sets["labels"]))
        assertEquals(listOf("a1"), strings(sets["clearedFor"]))
        assertNull(run("staleTickDropped").row("transactions:t1")["clearedFor"])
        val investment = run("valuationsByDate").row("accounts:i1").getValue("investment").jsonObject
        assertEquals("gold", investment.getValue("kind").jsonPrimitive.content)
        assertEquals(
            listOf(12.0, 30.0, 40.0),
            investment.getValue("valuations").jsonArray.map { it.jsonObject.getValue("value").jsonPrimitive.content.toDouble() },
        )
    }

    @Test fun repairsLinkedPairsParentsAndCategories() {
        assertNotNull(run("linkedPairKeptFromPulledEdit").after["debtEntries:d1"])
        assertEquals(listOf("+transactions:t1", "+debtEntries:d1"), run("linkedPairKeptFromLocalEdit").pending)
        assertEquals(
            listOf("accounts:a1", "loanPrepayments:lp1", "loans:l1", "recurring:r1", "transactions:t1", "transactions:t2"),
            run("accountRevivedWithItsRows").after.keys.sorted(),
        )
        assertEquals(emptyList<String>(), run("pendingAccountDeletionRevived").pending)
        assertEquals(listOf("transactions:t1"), run("absentParentIsNotRevived").after.keys.toList())
        assertTrue(run("maturedDepositDoesNotRevive").upserts.isEmpty())
        assertNotNull(run("personAndGoalRevived").after["people:p1"])
        assertNotNull(run("personAndGoalRevived").after["goals:g1"])
        val moved = run("deletedCategoryMovesToMisc")
        for (key in listOf("transactions:t1", "transactions:t2", "recurring:r1", "loans:l1", "templates:tp1")) {
            assertEquals(key, MISC_CATEGORY_ID, moved.text(key, "categoryId"))
        }
        assertNull(moved.row("transactions:t2")["splits"])
    }

    @Test fun deletesTheOtherHalfOfALinkedPairWithTheSameParentAsItsMoney() {
        val base = scenarios.getValue("linkedPairKeptFromPulledEdit").base
        val person = base.getValue("people:p1").data as JsonObject
        val sent = pendingChanges(mapOf("people:p1" to SyncRecord("people", "p1", person)), base).map { it.id to it.with }
        assertEquals(listOf("t1" to "a1", "d1" to "a1", "a1" to null), sent)
    }

    @Test fun holdsWhatItCannotApplyAndNeverPushesIt() {
        for (name in listOf("newerSchemaHeld", "invalidRowHeld", "unknownCollectionHeld")) {
            assertTrue(name, run(name).upserts.isEmpty())
            assertEquals(name, emptyList<String>(), run(name).pending)
        }
        assertEquals("new", run("heldAppliedAfterUpgrade").text("transactions:t1", "note"))
    }

    @Test fun changesNothingWhenTheSamePullIsAppliedTwice() {
        for ((name, s) in scenarios) {
            val first = run(name)
            val again = mergeSync(first.after, first.base, s.pulled)
            assertTrue(name, again.upserts.isEmpty())
            assertTrue(name, again.removals.isEmpty())
        }
    }
}

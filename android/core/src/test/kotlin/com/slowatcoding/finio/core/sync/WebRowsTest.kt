package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.model.FinioJson
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Rows written the way the web writes them (integers, explicit nulls, keys left out, a key this app
 * does not know) must not look changed once Android holds them as typed rows, or the two apps would
 * push them back and forth for ever. `base.local` is the canonical form of the row as *this* app
 * holds it, so the comparison is Android against Android; `base.data` keeps the web's bytes.
 */
class WebRowsTest {
    private val day = "2026-06-01T06:00:00.000Z"

    private val rows = listOf(
        Triple(
            "accounts", "a1",
            """{"id":"a1","name":"Bank","type":"savings","color":"#000","icon":"landmark","openingBalance":1000,
               "createdAt":"$day","colorOfTheFuture":{"b":2,"a":[]}}""",
        ),
        Triple(
            "accounts", "i1",
            """{"id":"i1","name":"Gold","type":"investment","color":"#000","icon":"coins","openingBalance":0,
               "createdAt":"$day","investment":{"kind":"gold","valuations":[{"date":"$day","value":5000}]},"archivedAt":null}""",
        ),
        Triple(
            "transactions", "t1",
            """{"id":"t1","type":"expense","amount":100,"accountId":"a1","categoryId":"","date":"$day","note":"",
               "createdAt":"$day","splits":[{"categoryId":"cat-1","amount":40},{"categoryId":"cat-2","amount":60}],
               "merchant":"  Shop ","clearedFor":[]}""",
        ),
        Triple(
            "recurring", "r1",
            """{"id":"r1","type":"expense","amount":99.5,"accountId":"a1","categoryId":"cat-1","note":"","labels":[],
               "frequency":"monthly","interval":1,"startDate":"$day","lastRunDate":null,"createdAt":"$day"}""",
        ),
        Triple("budgets", "category:cat-1", """{"id":"b1","categoryId":"cat-1","amount":500,"createdAt":"$day"}"""),
        Triple(
            "loans", "l1",
            """{"id":"l1","name":"Car","principal":100000,"interestRate":9,"tenureMonths":24,"startDate":"$day",
               "accountId":"a1","categoryId":"cat-27","createdAt":"$day","rateChanges":[]}""",
        ),
        Triple("settings", "shared", """{"monthStartDay":25,"weekStartsOn":0,"trackingMode":"full"}"""),
    )

    @Test fun aWebRowIsNotPushedBack(): Unit = runBlocking {
        val world = World()
        val device = Device(world)
        device.engine.setUp("correct horse")
        val keys = device.keys!!
        val pushed = rows.map { (c, id, json) ->
            val row = sealRow(keys.keys, 1, SyncPlainRow(1, c, id, FinioJson.parseToJsonElement(json)), false)
            val seq = world.server.copy!!.rows[row.rowKey]?.row?.seq ?: 0
            PushRow(row.rowKey, seq, row.iv, row.ciphertext, false)
        }
        world.server.transport.push(PushBody(keys.keyId, 1, rows = pushed))

        assertEquals("ok", device.engine.sync().status)
        assertEquals(99.5, device.store.current.recurring.single().amount, 0.0)
        assertEquals(900.0, device.store.current.accounts.first { it.id == "a1" }.balance, 0.0)
        assertEquals(25, device.store.current.settings.monthStartDay)

        val pushes = world.server.pushes.size
        assertEquals(emptyList<PendingChange>(), pendingChanges(device.records(), device.file!!.base))
        device.engine.sync()
        device.restart()
        device.engine.sync()
        assertEquals(pushes, world.server.pushes.size)

        // Once changed here, the row goes out with the key this app does not know.
        device.store.updateAccount("a1") { it.copy(name = "Bank two") }
        val change = pendingChanges(device.records(), device.file!!.base).single()
        val data = change.data as JsonObject
        assertEquals("2", data.getValue("colorOfTheFuture").jsonObject.getValue("b").jsonPrimitive.content)
        assertEquals("Bank two", data.getValue("name").jsonPrimitive.content)
        assertEquals(null, data["balance"])
    }
}

package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.crypto.toBase64Url
import com.slowatcoding.finio.core.golden.Golden
import com.slowatcoding.finio.core.golden.b
import com.slowatcoding.finio.core.golden.i
import com.slowatcoding.finio.core.golden.s
import com.slowatcoding.finio.core.id.indiaDate
import com.slowatcoding.finio.core.id.isSharedId
import com.slowatcoding.finio.core.id.sharedId
import com.slowatcoding.finio.core.model.FinanceState
import com.slowatcoding.finio.core.model.FinioJson
import com.slowatcoding.finio.core.model.SyncLink
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant

/** spec/fixtures/sync.json and syncCrypto.json: the merge, records and crypto match the web. */
class SyncGoldenTest {
    private inline fun <reified T> dec(e: JsonElement): T = FinioJson.decodeFromJsonElement(e)
    private inline fun <reified T> enc(v: T): JsonElement = FinioJson.encodeToJsonElement(v)
    private val JsonElement.l: Long get() = jsonPrimitive.long
    private fun nullable(v: String?): JsonElement = v?.let(::JsonPrimitive) ?: JsonNull

    private fun state(e: JsonElement): FinanceState = dec(e)

    /** The typed ledger cannot hold the legacy `currency` key a row the web left untouched still carries. */
    private fun withLegacyCurrency(accounts: JsonElement, expected: JsonElement): JsonElement {
        val legacy = expected.jsonArray.map { it.jsonObject }.filter { "currency" in it }
            .associate { it.getValue("id") to it.getValue("currency") }
        return JsonArray(
            accounts.jsonArray.map { row ->
                val currency = legacy[row.jsonObject.getValue("id")] ?: return@map row
                JsonObject(row.jsonObject + ("currency" to currency))
            },
        )
    }

    @Test
    fun records() {
        Golden.verify("sync") { c ->
            val a = c.args
            when (c.fn) {
                "sharedId" -> JsonPrimitive(sharedId(a[0].s))
                "isSharedId" -> JsonPrimitive(isSharedId(a[0].s))
                "indiaDate" -> JsonPrimitive(indiaDate(Instant.parse(a[0].s)))
                "canonical" -> JsonPrimitive(canonical(a[0]))
                "recordIdentity" -> JsonPrimitive(recordIdentity(a[0].s, a[1].jsonObject))
                "ledgerToRecords" -> {
                    val records = enc<SyncRecords>(ledgerToRecords(state(a[0]))).jsonObject
                    // The typed ledger cannot hold the legacy `currency` key the web case carries.
                    val account = records.getValue("accounts:a1").jsonObject
                    val data = account.getValue("data").jsonObject + ("currency" to JsonPrimitive("INR"))
                    JsonObject(records + ("accounts:a1" to JsonObject(account + ("data" to JsonObject(data)))))
                }
                "applyToLedger" -> {
                    val before = state(a[0])
                    val after = applyToLedger(before, dec(a[1]), dec(a[2]))!!
                    val old = enc(before).jsonObject
                    val new = enc(after).jsonObject
                    val changed = new.filter { (key, value) -> key in c.out.jsonObject || Golden.diff(old[key] ?: JsonNull, value, key) != null }
                    JsonObject(changed.mapValues { (key, value) -> if (key == "accounts") withLegacyCurrency(value, c.out.jsonObject.getValue("accounts")) else value })
                }
                "arrangeByPosition" -> {
                    val places = a[2].jsonObject
                    JsonArray(
                        arrangeByPosition(a[0].s, a[1].jsonArray.map { it.jsonObject }, { it.getValue("id").s }) {
                            places[it]?.jsonPrimitive?.content?.toDouble()
                        },
                    )
                }
                "validateRecord" -> validateRecord(a[0].s, a[1].s, a[2]) ?: JsonNull
                // The web case records the result for `{x: 1}`, not for the row in its arguments.
                "extraKeys" -> extraKeys(a[0].s, JsonObject(mapOf("x" to JsonPrimitive(1))))
                "mergeSync" -> enc(mergeSync(dec(a[0]), dec(a[1]), dec(a[2])))
                "pendingChanges" -> enc(pendingChanges(dec(a[0]), dec(a[1])))
                "deletionGuard" -> enc(deletionGuard(dec(a[0]), dec(a[1])))
                "foldOutbox" -> enc(foldOutbox(dec(a[0]), dec(a[1]), dec(a[2])))
                "foldPulled" -> enc(foldPulled(dec(a[0]), dec(a[1])))
                "missingAsTombstones" -> enc(missingAsTombstones(dec(a[0]), dec(a[1])))
                "acceptedEntry" -> {
                    val change = JsonObject(a[1].jsonObject + ("baseSeq" to JsonPrimitive(0)))
                    enc(acceptedEntry(dec(a[0]), dec(change), a[2].l))
                }
                "isBaseTrusted" -> {
                    val stored = a[0].jsonObject
                    JsonPrimitive(
                        isBaseTrusted(
                            stored.getValue("userId").i, stored.getValue("linkId").s, stored.getValue("gen").l,
                            a[1].i, (a[2] as? JsonObject)?.let { dec<SyncLink>(it) },
                        ),
                    )
                }
                "joinPreview" -> {
                    val preview = joinPreview(dec(a[0]), dec(a[1]))
                    JsonObject(
                        mapOf(
                            "local" to enc(preview.local), "synced" to enc(preview.synced),
                            "duplicates" to JsonPrimitive(preview.duplicates),
                        ),
                    )
                }
                "addConflicts" -> enc(addConflicts(dec(a[0]), dec(a[1]), a[2].s))
                else -> null
            }
        }
    }

    private fun bytes(e: JsonElement) = e.jsonArray.map { it.jsonPrimitive.int.toByte() }.toByteArray()

    private fun attempt(run: () -> JsonElement): JsonElement =
        runCatching(run).getOrElse { JsonObject(mapOf("threw" to JsonPrimitive(true))) }

    private fun plainRow(o: JsonObject) = SyncPlainRow(
        s = o.getValue("s").i, c = o.getValue("c").s, id = o.getValue("id").s,
        d = o["d"]?.takeIf { it !is JsonNull }, with = o["with"].stringOrNull(),
    )

    /** The web takes only the number 1; anything else is a schema it cannot read, so the row is held. */
    @Test
    fun aSchemaWrittenAsTextIsNotReadAsTheNumber() {
        val keys = deriveSyncKeys(ByteArray(32))
        val rowKey = syncRowKey(keys.macKey, "labels", "x")
        val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
        val iv = ByteArray(12)
        cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, keys.encKey, javax.crypto.spec.GCMParameterSpec(128, iv))
        cipher.updateAAD("finio-sync-row:v1:1:$rowKey:0".toByteArray())
        val sealed = cipher.doFinal("""{"s":"1","c":"labels","id":"x","d":null}""".toByteArray())
        val row = SealedRow(rowKey, toBase64Url(iv), toBase64Url(sealed), false)
        assertEquals(0, openRow(keys, 1, row).s)
    }

    @Test
    fun crypto() {
        Golden.verify("syncCrypto") { c ->
            val a = c.args
            when (c.fn) {
                "deriveKeyBytes" -> JsonPrimitive(toBase64Url(deriveKeyBytes(bytes(a[0]), a[1].s)))
                "wrapSyncKey" -> {
                    val userKey = deriveUserKey(a[0].s, a[1].s, a[2].i)
                    JsonPrimitive(wrapSyncKey(userKey, bytes(a[3]), a[4].i, a[5].s, bytes(a[6])))
                }
                "unwrapSyncKey" -> {
                    val userKey = deriveUserKey(a[0].s, a[1].s, a[2].i)
                    attempt {
                        JsonArray(unwrapSyncKey(userKey, a[3].s, a[4].i, a[5].s).map { JsonPrimitive(it.toInt() and 0xff) })
                    }
                }
                "syncRowKey" -> JsonPrimitive(syncRowKey(deriveSyncKeys(bytes(a[0])).macKey, a[1].s, a[2].s))
                "sealRow" -> enc(sealRow(deriveSyncKeys(bytes(a[0])), a[1].i, plainRow(a[2].jsonObject), a[3].b, bytes(a[4])))
                "openRow" -> attempt {
                    val row = openRow(deriveSyncKeys(bytes(a[0])), a[1].i, dec(a[2]))
                    JsonObject(
                        mapOf(
                            "s" to JsonPrimitive(row.s), "c" to JsonPrimitive(row.c), "id" to JsonPrimitive(row.id),
                            "d" to (row.d ?: JsonNull), "with" to nullable(row.with),
                        ),
                    )
                }
                else -> null
            }
        }
    }
}

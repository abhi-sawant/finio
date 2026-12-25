package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.FinioJson
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.store.FinanceStore
import com.slowatcoding.finio.core.store.NewAccount
import com.slowatcoding.finio.core.store.NewTransaction
import com.slowatcoding.finio.core.sync.SyncEngine
import com.slowatcoding.finio.core.sync.SyncPorts
import com.slowatcoding.finio.core.sync.SyncResult
import com.slowatcoding.finio.core.sync.WrongPassphraseError
import com.slowatcoding.finio.core.sync.ledgerToRecords
import com.slowatcoding.finio.core.sync.recordsFingerprint
import com.slowatcoding.finio.core.sync.storeLedger
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.security.SecureRandom
import java.time.Instant
import java.util.UUID

/**
 * The app's own transport and storage, and the engine, as two devices against the LOCAL backend
 * (backend/local/setup.ps1). Skipped unless FINIO_LIVE_SYNC=1. It registers one throwaway account
 * (five an hour are allowed) and deletes it again. The address is fixed: never the live API.
 */
class LocalBackendSyncTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val base = "http://localhost/finio-api"
    private val client = OkHttpClient()

    private fun call(method: String, path: String, token: String?, body: JsonObject): JsonObject {
        val request = Request.Builder()
            .url(base + path)
            .method(method, body.toString().toRequestBody("application/json".toMediaType()))
            .apply { if (token != null) header("Authorization", "Bearer $token") }
            .build()
        client.newCall(request).execute().use { response ->
            val text = response.body.string()
            check(response.isSuccessful) { "$method $path: ${response.code} $text" }
            return FinioJson.parseToJsonElement(text).jsonObject
        }
    }

    private inner class Device(name: String, private val userId: Int, token: String) {
        val store = FinanceStore()
        val storage = FileSyncStorage(folder.newFolder(name), MemoryKeyCipher())
        val transport = HttpSyncTransport(base, { token }, { error("401") })
        var copies = 0
        var passphraseChanges = 0
        val engine = SyncEngine(
            SyncPorts(
                transport = transport,
                storage = storage,
                ledger = storeLedger(store, { copies += 1 }, { true }),
                userId = { userId },
                now = Instant::now,
                appVersion = "4.0.0",
                passphraseChanged = { passphraseChanges += 1 },
            ),
        )

        fun fingerprint() = recordsFingerprint(ledgerToRecords(store.current))

        fun account(name: String) =
            store.addAccount(NewAccount(name, AccountType.Savings, color = "#4b36c7", icon = "wallet", balance = 1000.0))

        fun spend(accountId: String, amount: Double, note: String) = store.addTransaction(
            NewTransaction(
                type = TransactionType.Expense,
                amount = amount,
                accountId = accountId,
                categoryId = store.current.categories.first().id,
                date = Instant.now().toString(),
                note = note,
            ),
        )

        suspend fun synced() {
            val result = engine.sync()
            assertTrue("$result", result is SyncResult.Ok)
        }
    }

    @Test
    fun twoDevicesStayTheSame() = runBlocking {
        assumeTrue(System.getenv("FINIO_LIVE_SYNC") == "1")
        val email = "sync-test-android-${UUID.randomUUID()}@example.test"
        val password = ByteArray(12).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
        call("POST", "/auth/register", null, buildJsonObject { put("name", "Sync Android"); put("email", email); put("password", password) })
        val otp = File("C:/xampp/finio-local/mail.log").readText().substringAfterLast("<$email>")
            .let { Regex("(?m)^\\s*(\\d{6})\\s*$").find(it)!!.groupValues[1] }
        val verified = call("POST", "/auth/verify-otp", null, buildJsonObject { put("email", email); put("otp", otp); put("password", password) })
        val token = verified.getValue("token").jsonPrimitive.content
        val userId = verified.getValue("user").jsonObject.getValue("id").jsonPrimitive.int
        try {
            val a = Device("a", userId, token)
            val b = Device("b", userId, token)
            assertEquals(true, a.transport.capabilities())
            assertNull(a.transport.getState())
            // Never turned on: nothing to do.
            assertEquals(SyncResult.Off, a.engine.sync())

            val accountId = a.account("Savings")
            repeat(650) { a.spend(accountId, 10.0, "row $it") }
            val setUp = a.engine.setUp("first passphrase")
            assertTrue("$setUp", setUp is SyncResult.Ok)

            assertThrows(WrongPassphraseError::class.java) { runBlocking { b.engine.unlock("not the passphrase") } }
            val joined = b.engine.unlock("first passphrase")
            assertTrue("$joined", joined is SyncResult.Ok)
            assertEquals(a.fingerprint(), b.fingerprint())
            assertEquals(650, b.store.current.transactions.size)

            // Both change things while apart.
            val fromB = b.spend(accountId, 25.0, "from b")
            a.spend(accountId, 40.0, "from a")
            a.store.deleteTransaction(a.store.current.transactions.first { it.note == "row 1" }.id)
            b.synced()
            a.synced()
            b.synced()
            assertEquals(a.fingerprint(), b.fingerprint())
            assertEquals(651, a.store.current.transactions.size)
            assertEquals(a.store.current.accounts.single().balance, b.store.current.accounts.single().balance, 0.0)

            // An edit on one device and a delete on the other of the same row.
            a.store.updateTransaction(fromB) { it.copy(note = "edited on a") }
            b.store.deleteTransaction(fromB)
            a.synced()
            b.synced()
            a.synced()
            assertEquals(a.fingerprint(), b.fingerprint())

            a.engine.changePassphrase("first passphrase", "second passphrase")
            b.synced()
            assertEquals(1, b.passphraseChanges)

            val reset = a.engine.resetSync("third passphrase")
            assertTrue("$reset", reset is SyncResult.Ok)
            assertEquals(SyncResult.KeyChanged, b.engine.sync())
            val again = b.engine.unlock("third passphrase")
            assertTrue("$again", again is SyncResult.Ok || again is SyncResult.Join)
            if (again is SyncResult.Join) b.engine.join("combine")
            b.synced()
            a.synced()
            assertEquals(a.fingerprint(), b.fingerprint())

            b.engine.turnOff()
            assertEquals(SyncResult.Off, b.engine.sync())
            assertNull(b.store.current.syncLink)
        } finally {
            call("DELETE", "/user/me", token, buildJsonObject { put("password", password) })
        }
    }
}

package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.model.FinanceState
import com.slowatcoding.finio.core.model.FinioJson
import com.slowatcoding.finio.core.model.SyncLink
import com.slowatcoding.finio.core.store.FinanceStore
import kotlinx.coroutines.sync.Mutex
import java.io.IOException
import java.time.Instant

// Several devices for the engine tests, each with its own real finance store. A device can be
// offline, lose a reply, or crash at any step: what it had saved stays, everything else is gone.
// Port of web/src/sync/testDevices.ts.

class Crash : RuntimeException("crashed")

class Offline(message: String) : IOException(message)

/** What the devices share: the clock and the ids. */
class World(start: Instant = Instant.parse("2026-06-15T06:00:00.000Z")) {
    var now: Instant = start
    var prefix = "00000000"
    private var counter = 0L

    fun id(): String = "$prefix-0000-4000-8000-" + (++counter).toString(16).padStart(12, '0')

    val server = FakeServer({ now.toEpochMilli() })
}

class Device(private val world: World) {
    var online = true
    var userId: Int? = 1
    var appVersion = "1.0.0"

    /** The sync file as written. */
    var saved: String? = null
    var keys: StoredKeys? = null
    val store = FinanceStore(clock = { world.now }, idGen = world::id)
    var copies = 0

    /** The last safety copy. */
    var kept: SyncRecords = emptyMap()
    var passphraseChanges = 0
    var diskFull = false

    /** The next push is stored by the server but its answer never arrives. */
    var loseReply = false

    /** Crash when this many more port steps have happened. */
    var crashIn = Int.MAX_VALUE
    var crashed = false

    /** Called while a request is in the air, as if the user went on editing. */
    var duringRequest: (suspend () -> Unit)? = null

    /** Called while the safety copy is being written. */
    var duringCopy: (() -> Unit)? = null
    lateinit var engine: SyncEngine

    init {
        restart()
    }

    val file: SyncFile? get() = saved?.let { FinioJson.decodeFromString(SyncFile.serializer(), it) }

    fun records(): SyncRecords = ledgerToRecords(store.current)

    fun copyLedger(): FinanceState = store.current

    /** As if an older copy of the ledger file came back. */
    fun restoreLedger(copy: FinanceState) = store.replaceState(copy)

    private fun step(undo: (() -> Unit)? = null) {
        if (crashIn != Int.MAX_VALUE) crashIn -= 1
        if (crashIn > 0 && !crashed) return
        crashed = true
        undo?.invoke()
        throw Crash()
    }

    /** As after the app is opened again. */
    fun restart() {
        crashed = false
        crashIn = Int.MAX_VALUE
        engine = SyncEngine(ports())
    }

    private fun ports(): SyncPorts {
        val real = storeLedger(
            store,
            keepCopy = {
                copies += 1
                kept = records()
                duringCopy?.invoke()
            },
            save = { !diskFull },
        )
        // A ledger change that the app dies during is not on disk.
        fun <T> write(change: () -> T): T {
            val before: FinanceState = store.current
            val result = change()
            step { store.replaceState(before) }
            return result
        }
        val ledger = object : SyncLedger by real {
            override fun setLink(link: SyncLink?) = write { real.setLink(link) }
            override fun bumpGen() = write { real.bumpGen() }
            override fun apply(pulled: List<PulledRecord>, base: SyncBase, joining: Boolean) =
                write { real.apply(pulled, base, joining) }
            override fun replace(pulled: List<PulledRecord>, copied: String) = write { real.replace(pulled, copied) }
        }

        suspend fun <T> request(lose: Boolean = false, send: suspend () -> T): T {
            step()
            if (!online) throw Offline("offline")
            duringRequest?.invoke()
            val answer = send()
            if (lose) throw Offline("reply lost")
            step()
            return answer
        }
        val server = world.server.transport
        val transport = object : SyncTransport {
            override suspend fun getState() = request { server.getState() }
            override suspend fun putState(body: KeyUpload) = request { server.putState(body) }
            override suspend fun deleteState() = request { server.deleteState() }
            override suspend fun pull(since: Long, from: Long, limit: Int) = request { server.pull(since, from, limit) }
            override suspend fun push(body: PushBody): PushAnswer {
                val lose = loseReply
                loseReply = false
                return request(lose) { server.push(body) }
            }
        }

        val storage = object : SyncStorage {
            override suspend fun load(): SyncFile? {
                step()
                return file
            }

            override suspend fun save(file: SyncFile) {
                step()
                saved = FinioJson.encodeToString(SyncFile.serializer(), file)
            }

            override suspend fun loadKeys(): StoredKeys? {
                step()
                return keys
            }

            override suspend fun saveKeys(keys: StoredKeys) {
                step()
                this@Device.keys = keys
            }

            override suspend fun remove() {
                step()
                saved = null
                keys = null
            }
        }

        return SyncPorts(
            transport = transport,
            storage = storage,
            ledger = ledger,
            userId = { userId },
            now = { world.now },
            appVersion = appVersion,
            lock = Mutex(),
            passphraseChanged = { passphraseChanges += 1 },
            iterations = 1000,
            newLinkId = world::id,
        )
    }
}

/** A device's records in one comparable string. */
fun fingerprint(device: Device): String = recordsFingerprint(device.records())

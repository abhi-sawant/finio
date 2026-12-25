package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.crypto.BACKUP_KEY_ITERATIONS
import com.slowatcoding.finio.core.crypto.generateBackupSalt
import com.slowatcoding.finio.core.crypto.jsonStringify
import com.slowatcoding.finio.core.data.defaultCategories
import com.slowatcoding.finio.core.data.defaultLabels
import com.slowatcoding.finio.core.id.indiaDate
import com.slowatcoding.finio.core.id.newId
import com.slowatcoding.finio.core.importing.jsString
import com.slowatcoding.finio.core.js.parseJsDate
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.Category
import com.slowatcoding.finio.core.model.FinioJson
import com.slowatcoding.finio.core.model.Label
import com.slowatcoding.finio.core.model.SyncLink
import com.slowatcoding.finio.core.util.jsTrim
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import kotlin.math.max
import kotlin.math.min

// Port of web/src/sync/engine.ts (spec/sync.md sections 3, 5, 6 and 8). Everything it touches comes
// in as a port, so it runs on a plain JVM: the server, the sync file, the ledger, the signed-in
// account and the clock.

private const val PAGE_ROWS = 500
private const val PUSH_ROWS = 500
private const val PUSH_BYTES = 900 * 1024
private const val MAX_CIPHERTEXT = 700_000
private const val MAX_CONFLICT_ROUNDS = 5

// ---- Ports -----------------------------------------------------------------------------------

/** `GET /sync` */
@Serializable
data class ServerState(
    val seq: Long,
    val purgedSeq: Long,
    val minSchema: Int,
    val bytesUsed: Long,
    val keyId: String,
    val wrappedKey: String,
    val salt: String,
    val iterations: Int,
    val version: Int,
)

@Serializable
data class ServerRow(val rowKey: String, val seq: Long, val iv: String, val ciphertext: String, val deleted: Boolean)

@Serializable
data class PullPage(val rows: List<ServerRow>, val head: Long, val hasMore: Boolean, val keyId: String)

@Serializable
data class PushRow(val rowKey: String, val baseSeq: Long, val iv: String, val ciphertext: String, val deleted: Boolean)

@Serializable
data class PushBody(val keyId: String, val schema: Int, val minSchema: Int? = null, val rows: List<PushRow>)

@Serializable
data class AcceptedRow(val rowKey: String, val seq: Long)

@Serializable
data class PushAnswer(val accepted: List<AcceptedRow>, val conflicts: List<ServerRow>, val head: Long)

@Serializable
data class KeyUpload(
    val keyId: String,
    val wrappedKey: String,
    val salt: String,
    val iterations: Int,
    val expectedVersion: Int,
)

/** A request the server refused. [serverMessage] is the body's `error`, for dialogs to show. */
class SyncHttpException(val status: Int, val serverMessage: String? = null) : Exception("HTTP $status")

/**
 * The routes of spec section 7. A refused request throws [SyncHttpException]; a request that got no
 * answer throws anything else. Requests time out after 30 s.
 */
interface SyncTransport {
    /** Null when sync is not set up (404). */
    suspend fun getState(): ServerState?
    suspend fun putState(body: KeyUpload): ServerState
    suspend fun deleteState()
    suspend fun pull(since: Long, from: Long, limit: Int): PullPage
    suspend fun push(body: PushBody): PushAnswer
}

/** A pull that was journalled before it was applied. */
@Serializable
data class Incoming(val gen: Long, val rows: List<PulledRecord>, val head: Long)

/** What a device keeps apart from the ledger (spec section 3); Android: `finio-sync.json`. */
@Serializable
data class SyncFile(
    var userId: Int,
    var keyId: String,
    var keyVersion: Int,
    var linkId: String,
    var gen: Long = 0,
    var lastSeq: Long = 0,
    var schema: Int = SYNC_SCHEMA,
    /** The app version that last synced: a new one reads held records again. */
    var app: String,
    var base: MutableMap<String, BaseEntry> = LinkedHashMap(),
    var outbox: MutableMap<String, OutboxEntry> = LinkedHashMap(),
    var incoming: Incoming? = null,
    var conflicts: List<Conflict> = emptyList(),
    /** The server copy was replaced under another key and has not been pulled yet. */
    var rekeyed: Boolean = false,
    /** Joining, and the first pull has not reached the ledger yet: a crash here means join again. */
    var joining: Boolean = false,
    var syncedAt: String? = null,
)

/**
 * What a device remembers to open rows. Unlike the web's non-extractable keys, this holds the sync
 * key itself: the app stores it encrypted by an Android Keystore key.
 */
class StoredKeys(val userId: Int, val keyId: String, val syncKey: ByteArray) {
    val keys: SyncKeys by lazy { deriveSyncKeys(syncKey) }
}

interface SyncStorage {
    suspend fun load(): SyncFile?
    suspend fun save(file: SyncFile)
    suspend fun loadKeys(): StoredKeys?
    suspend fun saveKeys(keys: StoredKeys)

    /** Removes the file and the keys. */
    suspend fun remove()
}

interface SyncLedger {
    fun records(): SyncRecords
    fun link(): SyncLink?
    fun setLink(link: SyncLink?)
    fun bumpGen()

    /** `mergeSync` against the ledger as it is now, in one store action. [joining]: the first pull of a link. */
    fun apply(pulled: List<PulledRecord>, base: SyncBase, joining: Boolean): SyncApplied

    /**
     * "Use the synced data": empties the ledger and applies what was pulled, in one store action.
     * Null when the ledger no longer matches [copied], the fingerprint the safety copy was taken at.
     */
    fun replace(pulled: List<PulledRecord>, copied: String): SyncApplied?

    /** Keeps the copy that undoes [replace]. */
    suspend fun keepCopy()

    /** Writes the ledger now. False when the latest ledger is not on disk. */
    suspend fun save(): Boolean

    /** Reads what other windows saved (web only). */
    fun refresh()
}

/** Records as one comparable string. */
fun recordsFingerprint(records: SyncRecords): String =
    canonical(JsonObject(records.mapValues { it.value.data }))

class SyncPorts(
    val transport: SyncTransport,
    val storage: SyncStorage,
    val ledger: SyncLedger,
    /** The signed-in account, or null. An expired session still has one. */
    val userId: () -> Int?,
    val now: () -> Instant,
    val appVersion: String,
    /** One sync at a time: hand every engine of this process (app and worker) the same one. */
    val lock: Mutex = Mutex(),
    /** The passphrase was changed on another device, so this one's backup passphrase is out of date. */
    val passphraseChanged: () -> Unit = {},
    /** PBKDF2 rounds for a new passphrase; only tests lower it. */
    val iterations: Int = BACKUP_KEY_ITERATIONS,
    /** Ids for `syncLink`; only tests replace it. */
    val newLinkId: () -> String = ::newId,
)

// ---- Results ---------------------------------------------------------------------------------

/** Rows per collection. */
typealias RecordCounts = Map<String, Int>

data class JoinPreview(
    val local: RecordCounts,
    val synced: RecordCounts,
    /** Transactions of this device that look like one of the synced ones under another id. */
    val duplicates: Int,
)

/** [status] is the web's `SyncResult.status`. */
sealed class SyncResult(val status: String) {
    /** [tooLarge]: records too big for the server, left pending. */
    data class Ok(val changed: Boolean, val tooLarge: List<RecordRef>) : SyncResult("ok")

    /** This device has data of its own: ask, then `join()`, or `turnOff()` for "Not now". */
    data class Join(val preview: JoinPreview) : SyncResult("join")

    /** [keys]: every deletion waiting at that moment, to be handed back with "delete". */
    data class ConfirmDeletions(val collections: List<String>, val count: Int, val keys: List<String> = emptyList()) :
        SyncResult("confirmDeletions")

    data object Off : SyncResult("off")
    data object SignedOut : SyncResult("signedOut")

    /** The passphrase is needed: `unlock()`. */
    data object Locked : SyncResult("locked")

    /** The server copy is gone. */
    data object Removed : SyncResult("removed")

    /** The server copy was set up again elsewhere: `unlock()`. */
    data object KeyChanged : SyncResult("keyChanged")

    /** This app is too old for the server copy. */
    data object Update : SyncResult("update")

    /** The ledger could not be saved. */
    data object Storage : SyncResult("storage")

    /** Other devices kept changing things; try again. */
    data object Retry : SyncResult("retry")

    /** `setUp()` found a server copy: `unlock()` instead. */
    data object Exists : SyncResult("exists")

    data object Aborted : SyncResult("aborted")
}

class WrongPassphraseError : Exception("Wrong passphrase.")

/** Ends a run early with an answer. */
private class Stop(val result: SyncResult) : RuntimeException(result.status)

/** How long to wait, in milliseconds, after the [failures]th failure in a row (spec section 5). */
fun retryDelay(failures: Int, status: Int? = null): Long {
    val delay = min(5000L shl min(max(1, failures) - 1, 16), 300_000L)
    return if (status == 429) max(delay, 60_000L) else delay
}

/** Turns a refusal that ends the run into its answer. */
private fun refused(error: SyncHttpException): Exception = when (error.status) {
    404 -> Stop(SyncResult.Removed)
    409 -> Stop(SyncResult.KeyChanged)
    426 -> Stop(SyncResult.Update)
    else -> error
}

// ---- Joining (section 8) ---------------------------------------------------------------------

private val builtIn: Map<String, String> by lazy {
    val rows = LinkedHashMap<String, String>()
    for (c in defaultCategories) rows[recordKey("categories", c.id)] = canonical(FinioJson.encodeToJsonElement(Category.serializer(), c))
    for (l in defaultLabels) rows[recordKey("labels", l.id)] = canonical(FinioJson.encodeToJsonElement(Label.serializer(), l))
    rows
}

/** Anything the user made: a row beyond the settings and the built-in categories and labels. */
fun hasOwnData(records: SyncRecords): Boolean =
    records.any { (key, r) -> r.c != "settings" && builtIn[key] != canonical(r.data) }

private fun countRecords(collections: List<String>): RecordCounts =
    collections.filter { it != "settings" }.groupingBy { it }.eachCount()

/**
 * Two devices give the same bank account different ids, so accounts are matched by name. Each synced
 * transaction explains at most one of this device's.
 */
fun joinPreview(local: SyncRecords, pulled: List<PulledRecord>): JoinPreview {
    val synced = LinkedHashMap<String, SyncRecord>()
    for (t in pulled.sortedBy { it.seq }) {
        val key = recordKey(t.c, t.id)
        synced.remove(key)
        val data = if (t.deleted || t.s != SYNC_SCHEMA) null else validateRecord(t.c, t.id, t.data)
        if (data != null) synced[key] = SyncRecord(t.c, t.id, data)
    }

    // `new Date`, as the web reads it. A day the month lacks is left as written rather than thrown at.
    fun day(value: JsonElement?): String {
        val text = jsString(value)
        return parseJsDate(text)?.let(::indiaDate) ?: text
    }

    fun signature(records: SyncRecords, data: JsonObject): String {
        fun name(id: JsonElement?): String {
            val text = id.stringOrNull() ?: return ""
            val account = records[recordKey("accounts", text)]?.data
            return jsTrim(account?.get("name").stringOrNull() ?: text).lowercase()
        }
        return jsonStringify(
            JsonArray(
                listOf(
                    JsonPrimitive(day(data["date"])),
                    data["amount"] ?: JsonNull,
                    data["type"] ?: JsonNull,
                    JsonPrimitive(name(data["accountId"])),
                    JsonPrimitive(name(data["toAccountId"])),
                ),
            ),
        )
    }
    val unmatched = HashMap<String, Int>()
    for ((key, r) in synced) {
        if (r.c != "transactions" || key in local) continue
        val s = signature(synced, r.data)
        unmatched[s] = (unmatched[s] ?: 0) + 1
    }
    var duplicates = 0
    for ((key, r) in local) {
        if (r.c != "transactions" || key in synced) continue
        val s = signature(local, r.data)
        val left = unmatched[s] ?: 0
        if (left == 0) continue
        unmatched[s] = left - 1
        duplicates += 1
    }

    return JoinPreview(countRecords(local.values.map { it.c }), countRecords(synced.values.map { it.c }), duplicates)
}

/**
 * Built-in categories and labels the server copy does not have: they were deleted before it was set
 * up, so no tombstone says so, and joining would bring them back. As tombstones, rule 4.2 removes
 * them. [keep] is what stays on this device; a built-in it uses is left alone.
 */
private fun absentBuiltIns(pulled: List<PulledRecord>, keep: SyncRecords): List<PulledRecord> {
    // A copy without categories was never filled, and says nothing.
    if (pulled.none { it.c == "categories" && !it.deleted }) return emptyList()
    val there = pulled.mapTo(HashSet()) { recordKey(it.c, it.id) }
    val used = HashSet<String>()
    fun use(value: JsonElement?) {
        value.stringOrNull()?.let { used += it }
    }
    for (record in keep.values) {
        if (record.c == "categories" || record.c == "labels") continue
        use(record.data["categoryId"])
        use(record.data["labelId"])
        (record.data["splits"] as? JsonArray)?.forEach { use((it as? JsonObject)?.get("categoryId")) }
        (record.data["labels"] as? JsonArray)?.forEach(::use)
    }
    return builtIn.keys
        .filter { it !in there }
        .map { key ->
            val (c, id) = key.split(':')
            PulledRecord(SYNC_SCHEMA, c, id, 0, deleted = true)
        }
        .filter { it.id !in used && Regex("(cat|lbl)-\\d+").matches(it.id) }
}

// ---- The engine ------------------------------------------------------------------------------

/**
 * The web's `createSyncEngine`. One [sync] at a time; call [turnOff] for sign-out, account deletion
 * and "Not now". Network failures and 429 throw: wait [retryDelay] and call again.
 */
class SyncEngine(private val ports: SyncPorts) {
    private val transport = ports.transport
    private val storage = ports.storage
    private val ledger = ports.ledger
    private val appVersion = ports.appVersion

    /** Goes up when sync is turned off, which ends whatever is running. */
    @Volatile
    private var epoch = 0

    /** What one run holds on to. */
    private inner class Run(val userId: Int, private val started: Int) {
        /** Throws once the run has been aborted: signed out, turned off, another account. */
        fun check() {
            if (epoch != started || ports.userId() != userId) throw Stop(SyncResult.Aborted)
        }
    }

    private suspend fun locked(body: suspend (Run) -> SyncResult): SyncResult {
        val started = epoch
        return ports.lock.withLock {
            withContext(Dispatchers.Default) {
                val userId = ports.userId() ?: return@withContext SyncResult.SignedOut
                val run = Run(userId, started)
                try {
                    run.check()
                    ledger.refresh()
                    body(run)
                } catch (stop: Stop) {
                    stop.result
                }
            }
        }
    }

    private suspend fun unlink() {
        storage.remove()
        ledger.setLink(null)
    }

    private suspend fun saveLedger() {
        if (!ledger.save()) throw Stop(SyncResult.Storage)
    }

    private fun openRows(run: Run, keys: StoredKeys, rows: List<ServerRow>): List<PulledRecord> {
        val opened = rows.map { row ->
            val plain = openRow(keys.keys, run.userId, SealedRow(row.rowKey, row.iv, row.ciphertext, row.deleted))
            PulledRecord(
                s = plain.s, c = plain.c, id = plain.id, seq = row.seq, deleted = row.deleted,
                data = plain.d, with = plain.with?.takeIf { it.isNotEmpty() },
            )
        }
        run.check()
        return opened
    }

    private class Pulled(val rows: List<PulledRecord>, val head: Long)

    /** Every page after `since`, decrypted. Null when the server says to start over (410). */
    private suspend fun pull(run: Run, keys: StoredKeys, from: Long): Pulled? {
        val rows = mutableListOf<ServerRow>()
        var since = from
        while (true) {
            val page = try {
                transport.pull(since, from, PAGE_ROWS)
            } catch (error: SyncHttpException) {
                if (error.status == 410) return null
                throw refused(error)
            }
            run.check()
            if (page.keyId != keys.keyId) throw Stop(SyncResult.KeyChanged)
            rows += page.rows
            // A short answer must not pass for the whole copy: what it lacks would count as deleted.
            if (page.hasMore && page.rows.isEmpty()) throw Stop(SyncResult.Retry)
            if (!page.hasMore) return Pulled(openRows(run, keys, rows), page.head)
            since = page.rows.last().seq
        }
    }

    /** A pull that was applied but not recorded before a crash, or one that never reached the ledger. */
    private fun foldIncoming(file: SyncFile) {
        val incoming = file.incoming
        file.incoming = null
        val link = ledger.link()
        if (incoming == null || link?.linkId != file.linkId || link.gen < incoming.gen) return
        if (file.rekeyed) keepOnly(file, incoming.rows)
        file.rekeyed = false
        file.joining = false
        file.base = LinkedHashMap(foldPulled(foldOutbox(file.base, file.outbox, incoming.rows), incoming.rows))
        for (t in incoming.rows) file.outbox.remove(recordKey(t.c, t.id))
        file.lastSeq = incoming.head
        file.gen = incoming.gen
    }

    /**
     * After another key: what the new copy does not hold may simply never have reached the device that
     * set it up, so nothing counts as deleted. A row this device still has is forgotten here and pushed
     * again. One it has deleted stays in the base, so the deletion still stands; at `seq` 0, because the
     * old copy's numbers mean nothing now.
     */
    private fun keepOnly(file: SyncFile, rows: List<PulledRecord>) {
        val there = rows.mapTo(HashSet()) { recordKey(it.c, it.id) }
        val current = ledger.records()
        val kept = LinkedHashMap<String, BaseEntry>()
        for ((key, entry) in file.base) {
            if (key in there) kept[key] = entry
            else if (key !in current) kept[key] = entry.copy(seq = 0)
        }
        file.base = kept
    }

    /** Step 4: journal, merge into the ledger in one action, save the ledger, then the sync file. */
    private suspend fun applyPulled(
        run: Run,
        file: SyncFile,
        rows: List<PulledRecord>,
        head: Long,
        replace: Boolean = false,
        joining: Boolean = false,
    ): Boolean {
        var changed = false
        // Also when nothing came: a new copy that is still empty says nothing about what was deleted.
        fun forget() {
            if (file.rekeyed) keepOnly(file, rows)
        }
        if (rows.isEmpty()) forget()
        else {
            val link = ledger.link() ?: throw Stop(SyncResult.Aborted)
            file.incoming = Incoming(link.gen + 1, rows, head)
            storage.save(file)
            run.check()
            var replaced: SyncApplied? = null
            // The safety copy, taken again if something was recorded while it was being written.
            while (replace && replaced == null) {
                ledger.refresh()
                val copied = recordsFingerprint(ledger.records())
                ledger.keepCopy()
                run.check()
                ledger.refresh()
                replaced = ledger.replace(rows, copied)
            }
            // Another window may have saved while we were waiting.
            ledger.refresh()
            val merged = replaced ?: run {
                forget()
                ledger.apply(rows, foldOutbox(file.base, file.outbox, rows), joining)
            }
            saveLedger()
            changed = merged.changed
            file.base = LinkedHashMap(merged.base)
            file.conflicts = addConflicts(file.conflicts, merged.conflicts, ports.now().toIso())
            for (t in rows) file.outbox.remove(recordKey(t.c, t.id))
        }
        file.lastSeq = head
        file.gen = ledger.link()?.gen ?: file.gen
        file.incoming = null
        file.rekeyed = false
        file.joining = false
        storage.save(file)
        run.check()
        return changed
    }

    /** Step 3 and 4. `conflicts` are the rows a push was refused for, merged along with the pull. */
    private suspend fun pullAndApply(
        run: Run,
        file: SyncFile,
        keys: StoredKeys,
        conflicts: List<PulledRecord> = emptyList(),
    ): Boolean {
        var pulled = pull(run, keys, file.lastSeq)
        if (pulled == null) {
            file.lastSeq = 0
            storage.save(file)
            // The server only refuses a pull that started part-way.
            pulled = pull(run, keys, 0) ?: throw Stop(SyncResult.Retry)
        }
        // A pull from the start returns every row there is, so what is missing was deleted long ago.
        val found = conflicts + pulled.rows
        val rows = if (file.lastSeq == 0L && !file.rekeyed) found + missingAsTombstones(file.base, found) else found
        return applyPulled(run, file, rows, pulled.head)
    }

    private class Sealed(val change: PendingChange, val row: PushRow)

    /** Step 5 for one batch: journal, send, record the answers. Returns the rows that conflicted. */
    private suspend fun send(run: Run, file: SyncFile, batch: List<Sealed>, keys: StoredKeys): List<PulledRecord> {
        for (sealed in batch) {
            val change = sealed.change
            file.outbox[recordKey(change.c, change.id)] = OutboxEntry(change.deleted, change.data, change.local, change.with)
        }
        storage.save(file)
        run.check()

        val answer = try {
            transport.push(PushBody(keyId = file.keyId, schema = SYNC_SCHEMA, rows = batch.map { it.row }))
        } catch (error: SyncHttpException) {
            throw refused(error)
        }
        run.check()

        val sent = batch.associate { it.row.rowKey to it.change }
        for (accepted in answer.accepted) {
            val change = sent[accepted.rowKey] ?: continue
            val key = recordKey(change.c, change.id)
            file.base[key] = acceptedEntry(file.base[key], change, accepted.seq)
            file.outbox.remove(key)
        }
        val conflicts = openRows(run, keys, answer.conflicts)
        for (t in conflicts) file.outbox.remove(recordKey(t.c, t.id))
        if (answer.accepted.isNotEmpty()) {
            ledger.bumpGen()
            saveLedger()
            file.gen = ledger.link()?.gen ?: file.gen
        }
        storage.save(file)
        run.check()
        return conflicts
    }

    private fun seal(run: Run, keys: StoredKeys, changes: List<PendingChange>): Pair<List<Sealed>, List<RecordRef>> {
        val sealed = mutableListOf<Sealed>()
        val tooLarge = mutableListOf<RecordRef>()
        for (change in changes) {
            val plain = SyncPlainRow(SYNC_SCHEMA, change.c, change.id, change.data, change.with)
            val row = sealRow(keys.keys, run.userId, plain, change.deleted)
            // The server would refuse the whole push for one such row.
            if (row.ciphertext.length > MAX_CIPHERTEXT) tooLarge += RecordRef(change.c, change.id)
            else sealed += Sealed(change, PushRow(row.rowKey, change.baseSeq, row.iv, row.ciphertext, row.deleted))
        }
        run.check()
        return sealed to tooLarge
    }

    /** Step 5: push what is pending, merging conflicts and trying again. */
    private suspend fun pushAll(
        run: Run,
        file: SyncFile,
        keys: StoredKeys,
        approved: Set<String>,
        changedByPull: Boolean,
    ): SyncResult {
        var changed = changedByPull
        for (round in 0..MAX_CONFLICT_ROUNDS) {
            val changes = pendingChanges(ledger.records(), file.base)
            val unasked = changes.filter { !(it.deleted && recordKey(it.c, it.id) in approved) }
            val collections = deletionGuard(unasked, file.base)
            if (collections.isNotEmpty()) {
                val asked = changes.filter { it.deleted }.map { recordKey(it.c, it.id) }
                val count = unasked.count { it.deleted && it.c in collections }
                return SyncResult.ConfirmDeletions(collections, count, asked)
            }

            // What is about to be recorded as sent has to be on disk first: after a crash, a row the
            // server has and the ledger lost would read as deleted here. (On the web every change is
            // written as it is made; here the writer waits a moment.)
            if (changes.isNotEmpty()) saveLedger()
            val (sealed, tooLarge) = seal(run, keys, changes)
            var conflicts = emptyList<PulledRecord>()
            var start = 0
            while (start < sealed.size && conflicts.isEmpty()) {
                var end = start
                // 200 bytes: the rest of the body around the rows.
                var bytes = 200
                while (end < sealed.size && end - start < PUSH_ROWS) {
                    bytes += jsonStringify(FinioJson.encodeToJsonElement(PushRow.serializer(), sealed[end].row)).length + 1
                    if (bytes > PUSH_BYTES && end > start) break
                    end += 1
                }
                conflicts = send(run, file, sealed.subList(start, end), keys)
                start = end
            }
            if (conflicts.isEmpty()) {
                file.syncedAt = ports.now().toIso()
                storage.save(file)
                return SyncResult.Ok(changed, tooLarge)
            }
            // Whoever got in the way may have changed more than these rows (the other half of a linked
            // pair), so pull again too. A push itself never moves `lastSeq`.
            changed = pullAndApply(run, file, keys, conflicts) || changed
        }
        return SyncResult.Retry
    }

    private suspend fun serverState(run: Run): ServerState? {
        val state = transport.getState()
        run.check()
        return state
    }

    private fun newFile(userId: Int, keyId: String, keyVersion: Int, linkId: String) =
        SyncFile(userId = userId, keyId = keyId, keyVersion = keyVersion, linkId = linkId, app = appVersion)

    /** Links this ledger to the server copy and starts from an empty base. */
    private suspend fun link(run: Run, state: ServerState, keys: StoredKeys, mode: String, quiet: Boolean): SyncResult {
        val pulled = pull(run, keys, 0) ?: throw Stop(SyncResult.Retry)
        val replace = mode == "use" && pulled.rows.any { !it.deleted }
        run.check()
        val linkId = ports.newLinkId()
        val file = newFile(run.userId, keys.keyId, state.version, linkId)
        file.joining = true
        ledger.setLink(SyncLink(linkId, 0))
        saveLedger()
        storage.save(file)
        run.check()
        val absent = absentBuiltIns(pulled.rows, if (replace) emptyMap() else ledger.records())
        val changed = applyPulled(run, file, pulled.rows + absent, pulled.head, replace, joining = true)
        // Differences from a device that had nothing of its own are not changes anyone made.
        if (quiet || replace) {
            file.conflicts = emptyList()
            storage.save(file)
        }
        return pushAll(run, file, keys, emptySet(), changed)
    }

    /** A device without a base: download, or ask what to do with its own data. */
    private suspend fun joinRun(run: Run, state: ServerState, keys: StoredKeys): SyncResult {
        val records = ledger.records()
        if (!hasOwnData(records)) return link(run, state, keys, "combine", true)
        val pulled = pull(run, keys, 0) ?: throw Stop(SyncResult.Retry)
        // Nothing on the other side, so there is nothing to choose.
        if (pulled.rows.all { it.deleted }) return link(run, state, keys, "combine", true)
        return SyncResult.Join(joinPreview(records, pulled.rows))
    }

    private class Opened(val file: SyncFile?, val keys: StoredKeys, val state: ServerState)

    /** Steps 1 and 2: what both a sync and a "Join" need before they can start. */
    private suspend fun open(run: Run): Opened {
        val file = storage.load()
        val keys = storage.loadKeys()
        run.check()
        if ((file != null && file.userId != run.userId) || (keys != null && keys.userId != run.userId)) {
            unlink()
            throw Stop(SyncResult.Off)
        }
        val keyId = file?.keyId ?: keys?.keyId ?: throw Stop(SyncResult.Off)
        saveLedger()
        val state = serverState(run) ?: throw Stop(SyncResult.Removed)
        if (state.keyId != keyId) throw Stop(SyncResult.KeyChanged)
        if (keys == null || keys.keyId != state.keyId) throw Stop(SyncResult.Locked)
        if (state.minSchema > SYNC_SCHEMA) throw Stop(SyncResult.Update)
        return Opened(file, keys, state)
    }

    private suspend fun syncRun(run: Run, approved: Set<String> = emptySet()): SyncResult {
        val opened = open(run)
        val keys = opened.keys
        val state = opened.state
        val file = opened.file ?: return joinRun(run, state, keys)

        foldIncoming(file)
        if (file.joining || !isBaseTrusted(file.userId, file.linkId, file.gen, run.userId, ledger.link())) {
            // Keys stay: the device joins again.
            storage.remove()
            storage.saveKeys(keys)
            ledger.setLink(null)
            return joinRun(run, state, keys)
        }
        if (state.version != file.keyVersion) {
            ports.passphraseChanged()
            file.keyVersion = state.version
        }
        // The server's database went back in time: combining deletes nothing.
        val newest = file.base.values.fold(file.lastSeq) { n, e -> max(n, e.seq) }
        if (!file.rekeyed && state.seq < newest) {
            file.base = LinkedHashMap()
            file.outbox = LinkedHashMap()
            file.lastSeq = 0
        }
        if (file.schema != SYNC_SCHEMA || file.app != appVersion) {
            file.schema = SYNC_SCHEMA
            file.app = appVersion
            file.lastSeq = 0
        }
        storage.save(file)
        run.check()

        val changed = pullAndApply(run, file, keys)
        return pushAll(run, file, keys, approved, changed)
    }

    private suspend fun setUpRun(run: Run, passphrase: String): SyncResult {
        if (serverState(run) != null) return SyncResult.Exists
        saveLedger()
        val (syncKey, keyId) = generateSyncKey()
        val salt = generateBackupSalt()
        val userKey = deriveUserKey(passphrase, salt, ports.iterations)
        val wrappedKey = wrapSyncKey(userKey, syncKey, run.userId, keyId)
        val keys = StoredKeys(run.userId, keyId, syncKey)
        run.check()
        val state = try {
            transport.putState(KeyUpload(keyId, wrappedKey, salt, ports.iterations, expectedVersion = 0))
        } catch (error: SyncHttpException) {
            if (error.status == 409) return SyncResult.Exists
            throw error
        }
        run.check()
        storage.remove()
        storage.saveKeys(keys)
        val linkId = ports.newLinkId()
        ledger.setLink(SyncLink(linkId, 0))
        saveLedger()
        storage.save(newFile(run.userId, keyId, state.version, linkId))
        return syncRun(run)
    }

    private fun unwrap(userId: Int, state: ServerState, passphrase: String): ByteArray {
        val userKey = deriveUserKey(passphrase, state.salt, state.iterations)
        return try {
            unwrapSyncKey(userKey, state.wrappedKey, userId, state.keyId)
        } catch (_: Exception) {
            throw WrongPassphraseError()
        }
    }

    /** One sync. */
    suspend fun sync(): SyncResult = locked { syncRun(it) }

    /** Creates the server copy from this device. */
    suspend fun setUp(passphrase: String): SyncResult = locked { setUpRun(it, passphrase) }

    /** Takes the passphrase: to join, after another key, or after a passphrase change. */
    suspend fun unlock(passphrase: String): SyncResult = locked { run ->
        val state = serverState(run) ?: return@locked SyncResult.Removed
        val keys = StoredKeys(run.userId, state.keyId, unwrap(run.userId, state, passphrase))
        val file = storage.load()
        run.check()
        if (file != null && file.userId != run.userId) unlink()
        else if (file != null) {
            if (file.keyId != state.keyId) {
                foldIncoming(file)
                // The outbox stays: a row sent without an answer may be in the new copy, and
                // forgetting that would undo a deletion made here since.
                file.keyId = state.keyId
                file.lastSeq = 0
                file.rekeyed = true
            }
            file.keyVersion = state.version
            storage.save(file)
        }
        storage.saveKeys(keys)
        syncRun(run)
    }

    /** The answer to [SyncResult.Join]: `"use"` or `"combine"`. */
    suspend fun join(mode: String): SyncResult = locked { run ->
        require(mode == "use" || mode == "combine") { "Unknown join mode $mode" }
        val opened = open(run)
        if (opened.file != null) syncRun(run) else link(run, opened.state, opened.keys, mode, false)
    }

    /**
     * The answer to [SyncResult.ConfirmDeletions]: `"delete"` everywhere, or `"restore"` them. Only the
     * [keys] that were asked about are approved; later deletions are guarded again.
     */
    suspend fun confirmDeletions(answer: String, keys: List<String> = emptyList()): SyncResult = locked { run ->
        require(answer == "delete" || answer == "restore") { "Unknown answer $answer" }
        if (answer == "delete") return@locked syncRun(run, keys.toSet())
        val file = storage.load()
        run.check()
        if (file != null) {
            for (change in pendingChanges(ledger.records(), file.base)) {
                if (change.deleted) file.base.remove(recordKey(change.c, change.id))
            }
            file.lastSeq = 0
            storage.save(file)
        }
        syncRun(run)
    }

    /** Rewraps the same sync key. Throws [WrongPassphraseError], or [SyncHttpException] 409. */
    suspend fun changePassphrase(current: String, next: String) {
        ports.lock.withLock {
            withContext(Dispatchers.Default) {
                val userId = ports.userId()
                val state = if (userId == null) null else transport.getState()
                check(userId != null && state != null) { "Sync is not set up." }
                val syncKey = unwrap(userId, state, current)
                val salt = generateBackupSalt()
                val userKey = deriveUserKey(next, salt, ports.iterations)
                val saved = transport.putState(
                    KeyUpload(
                        keyId = state.keyId,
                        wrappedKey = wrapSyncKey(userKey, syncKey, userId, state.keyId),
                        salt = salt,
                        iterations = ports.iterations,
                        expectedVersion = state.version,
                    ),
                )
                val file = storage.load()
                if (file != null) storage.save(file.copy(keyVersion = saved.version))
            }
        }
    }

    /** Forgotten passphrase: deletes the server copy and sets it up again from this device. */
    suspend fun resetSync(passphrase: String): SyncResult = locked { run ->
        // Only from a device that still syncs with this copy: never one somebody else set up since.
        val file = storage.load() ?: return@locked SyncResult.Off
        val state = serverState(run)
        if (state != null && state.keyId != file.keyId) return@locked SyncResult.KeyChanged
        // Best effort: take in what the other devices sent before it goes. Not when this device
        // cannot read or keep it, or has to be asked about joining first.
        val taken = try {
            syncRun(run)
        } catch (error: CancellationException) {
            throw error
        } catch (stop: Stop) {
            val keep = setOf(SyncResult.Update, SyncResult.Storage, SyncResult.KeyChanged, SyncResult.Locked)
            if (stop.result in keep) throw stop
            null
        } catch (_: Exception) {
            null
        }
        if (taken is SyncResult.Join) return@locked taken
        run.check()
        transport.deleteState()
        run.check()
        unlink()
        setUpRun(run, passphrase)
    }

    /** Turn off on this device, "Not now", sign-out and account deletion. Stops a running sync. */
    suspend fun turnOff() {
        synchronized(this) { epoch += 1 }
        // Signing out must not be forgotten because its screen closed while a sync held the lock.
        withContext(NonCancellable) { ports.lock.withLock { unlink() } }
    }

    data class Status(
        val on: Boolean,
        val pending: Int,
        val conflicts: List<Conflict>,
        val syncedAt: String?,
        /** A join whose first pull has not reached the ledger yet. */
        val joining: Boolean = false,
        /** A sync file or keys are stored (the web's `linked` port): [on], or waiting on a choice. */
        val linked: Boolean = on,
    )

    /** For the status line. */
    suspend fun status(): Status {
        val file = storage.load()
        return Status(
            on = file != null,
            pending = file?.let { pendingChanges(ledger.records(), it.base).size } ?: 0,
            conflicts = file?.conflicts ?: emptyList(),
            syncedAt = file?.syncedAt,
            joining = file?.joining == true,
            linked = file != null || storage.loadKeys() != null,
        )
    }
}

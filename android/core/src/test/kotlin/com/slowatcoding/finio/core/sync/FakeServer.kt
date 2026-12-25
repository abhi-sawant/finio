package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.model.FinioJson
import kotlin.math.max
import kotlin.math.min

/** The server of spec/sync.md section 7, in memory. Port of web/src/sync/fakeServer.ts. */
private const val DAY_MS = 86_400_000L
private const val TOMBSTONE_DAYS = 180
private const val MAX_PAGE_BYTES = 900 * 1024

data class Stored(val row: ServerRow, val updatedAt: Long)

class Copy(var state: ServerState, val rows: LinkedHashMap<String, Stored> = LinkedHashMap()) {
    fun dump() = Copy(state, LinkedHashMap(rows))
}

private fun check400(ok: Boolean, status: Int = 400) {
    if (!ok) throw SyncHttpException(status)
}

private val TOKEN = Regex("[A-Za-z0-9_-]{16,64}")
private val WRAPPED = Regex("[A-Za-z0-9_-]{16}\\.[A-Za-z0-9_-]{1,200}")
private val ROW_KEY = Regex("[A-Za-z0-9_-]{43}")
private val IV = Regex("[A-Za-z0-9_-]{16}")

class FakeServer(val now: () -> Long, var pageRows: Int = 500) {
    var copy: Copy? = null

    /** Every push as it arrived, for tests that look at batching and order. */
    val pushes = mutableListOf<PushBody>()

    private fun present(): ServerState {
        val c = copy!!
        return c.state.copy(bytesUsed = c.rows.values.sumOf { it.row.ciphertext.length.toLong() })
    }

    // Replaceable, so a test can get in the way of a request.
    var deleteState: suspend () -> Unit = { copy = null }

    var pull: suspend (Long, Long, Int) -> PullPage = { since, from, limit ->
        check400(copy != null, 404)
        val c = copy!!
        check400(!(from > 0 && from < c.state.purgedSeq), 410)
        val found = c.rows.values.map { it.row }.filter { it.seq > since && it.seq <= c.state.seq }.sortedBy { it.seq }
        val max = max(1, min(pageRows, limit))
        var count = 0
        var bytes = 0
        for (row in found) {
            bytes += row.ciphertext.length + 150
            if (count == max || (count > 0 && bytes > MAX_PAGE_BYTES)) break
            count += 1
        }
        PullPage(found.take(count), c.state.seq, count < found.size, c.state.keyId)
    }

    var push: suspend (PushBody) -> PushAnswer = { body ->
        val size = FinioJson.encodeToString(PushBody.serializer(), body).length
        check400(size <= 1024 * 1024 && body.rows.size <= 500, 413)
        check400(body.rows.map { it.rowKey }.toSet().size == body.rows.size)
        for (row in body.rows) {
            check400(ROW_KEY.matches(row.rowKey) && IV.matches(row.iv))
            check400(row.ciphertext.length <= 700_000, 413)
        }
        check400(copy != null, 404)
        val c = copy!!
        check400(c.state.keyId == body.keyId, 409)
        check400(body.schema >= c.state.minSchema, 426)
        pushes += body

        var purged = c.state.purgedSeq
        c.rows.entries.removeAll { (_, stored) ->
            val old = stored.row.deleted && stored.updatedAt < now() - TOMBSTONE_DAYS * DAY_MS
            if (old) purged = max(purged, stored.row.seq)
            old
        }
        var seq = c.state.seq
        val accepted = mutableListOf<AcceptedRow>()
        val conflicts = mutableListOf<ServerRow>()
        for (row in body.rows) {
            val current = c.rows[row.rowKey]
            if (current != null && current.row.seq != row.baseSeq) {
                conflicts += current.row
                continue
            }
            seq += 1
            c.rows[row.rowKey] = Stored(ServerRow(row.rowKey, seq, row.iv, row.ciphertext, row.deleted), now())
            accepted += AcceptedRow(row.rowKey, seq)
        }
        c.state = c.state.copy(seq = seq, purgedSeq = purged, minSchema = max(c.state.minSchema, body.minSchema ?: 0))
        PushAnswer(accepted, conflicts, seq)
    }

    val transport: SyncTransport = object : SyncTransport {
        override suspend fun getState(): ServerState? = if (copy == null) null else present()

        override suspend fun putState(body: KeyUpload): ServerState {
            check400(TOKEN.matches(body.keyId))
            check400(WRAPPED.matches(body.wrappedKey))
            check400(TOKEN.matches(body.salt))
            if (body.expectedVersion == 0) {
                check400(copy == null, 409)
                copy = Copy(
                    ServerState(0, 0, 1, 0, body.keyId, body.wrappedKey, body.salt, body.iterations, 1),
                )
            } else {
                val state = copy?.state
                check400(state != null && state.version == body.expectedVersion && state.keyId == body.keyId, 409)
                copy!!.state = state!!.copy(
                    wrappedKey = body.wrappedKey, salt = body.salt, iterations = body.iterations,
                    version = body.expectedVersion + 1,
                )
            }
            return present()
        }

        override suspend fun deleteState() = this@FakeServer.deleteState()

        override suspend fun pull(since: Long, from: Long, limit: Int): PullPage = this@FakeServer.pull(since, from, limit)

        override suspend fun push(body: PushBody): PushAnswer = this@FakeServer.push(body)
    }
}

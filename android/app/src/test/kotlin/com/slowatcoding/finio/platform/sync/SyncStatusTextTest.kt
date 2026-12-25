package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.sync.SyncResult
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant

class SyncStatusTextTest {
    private val now = Instant.parse("2026-12-24T12:00:00Z")
    private fun view(s: SyncState, expired: Boolean = false) = syncStatusView(s, expired, now)
    private val on = SyncState(loaded = true, fileOn = true)

    @Test
    fun ago() {
        assertEquals("just now", syncAgo("2026-12-24T11:59:01Z", now))
        assertEquals("1 min ago", syncAgo("2026-12-24T11:59:00Z", now))
        assertEquals("23 hr ago", syncAgo("2026-12-23T12:00:01Z", now))
    }

    @Test
    fun titles() {
        assertEquals("Not synced yet", view(on).title)
        assertEquals("Up to date · just now", view(on.copy(syncedAt = now.toString())).title)
        assertEquals("1 change waiting", view(on.copy(pending = 1)).title)
        assertEquals("Offline", view(on.copy(failure = SyncFailure.Offline)).title)
        assertEquals("Offline, 2 changes waiting", view(on.copy(online = false, pending = 2)).title)
        assertEquals("Trying again soon.", view(on.copy(failure = SyncFailure.Other)).detail)
        assertEquals("Trying again soon. 1 change waiting.", view(on.copy(failure = SyncFailure.Other, pending = 1)).detail)
        assertEquals(
            "1 deletion hasn't synced.",
            view(on.copy(result = SyncResult.ConfirmDeletions(listOf("goals"), 1))).detail,
        )
        assertEquals("Sync paused. Your session expired.", view(on.copy(result = SyncResult.Locked), expired = true).title)
        assertEquals("Syncing…", view(on.copy(running = true, failure = SyncFailure.Offline)).title)
        assertEquals("This server doesn't support sync.", view(on.copy(noServer = true, running = true)).title)
    }

    @Test
    fun whichRowsAreOffered() {
        assertEquals(true, view(on).syncNow)
        assertEquals(true, view(on.copy(failure = SyncFailure.Full)).passphrase)
        for (result in listOf(SyncResult.Locked, SyncResult.KeyChanged, SyncResult.Removed, SyncResult.Update)) {
            assertEquals(false, view(on.copy(result = result)).syncNow)
            assertEquals(false, view(on.copy(result = result)).passphrase)
        }
    }

    @Test
    fun recordTypesReadAsAList() {
        assertEquals("transactions", collectionList(listOf("transactions")))
        assertEquals("transactions and savings goals", collectionList(listOf("transactions", "goals")))
        assertEquals("transactions, budgets and accounts", collectionList(listOf("transactions", "budgets", "accounts")))
    }
}

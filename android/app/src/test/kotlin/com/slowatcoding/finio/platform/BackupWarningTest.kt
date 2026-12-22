package com.slowatcoding.finio.platform

import com.slowatcoding.finio.platform.backup.BackupWarning
import com.slowatcoding.finio.platform.backup.backupWarning
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant

class BackupWarningTest {
    private val now = Instant.parse("2026-06-20T12:00:00.000Z")
    private val fresh = "2026-06-19T12:00:00.000Z"
    private val old = "2026-06-01T12:00:00.000Z"

    private fun warn(
        hasData: Boolean = true,
        signedIn: Boolean = false,
        expired: Boolean = false,
        cloud: String? = null,
        local: Boolean = false,
        folder: Boolean = false,
        localDay: String? = null,
        since: String? = old,
    ) = backupWarning(hasData, signedIn, expired, cloud, local, folder, localDay, since, now)

    @Test
    fun quietWhenNoBackupWasAskedFor() = assertNull(warn())

    @Test
    fun quietWithNothingToBackUp() = assertNull(warn(hasData = false, signedIn = true, expired = true, local = true))

    @Test
    fun anExpiredLoginAlwaysShows() {
        assertEquals(BackupWarning.SessionExpired, warn(signedIn = true, expired = true, cloud = fresh))
        assertEquals(BackupWarning.SessionExpired, warn(signedIn = true, expired = true, local = true, folder = true, localDay = "2026-06-20"))
    }

    @Test
    fun aMissingFolderShowsUnlessTheCloudIsCurrent() {
        assertEquals(BackupWarning.NoFolder, warn(local = true))
        // Permission taken away since yesterday's file.
        assertEquals(BackupWarning.NoFolder, warn(local = true, localDay = "2026-06-19"))
        assertNull(warn(local = true, signedIn = true, cloud = fresh))
    }

    @Test
    fun staleAfterAWeek() {
        assertNull(warn(local = true, folder = true, localDay = "2026-06-14"))
        assertEquals(BackupWarning.Stale, warn(local = true, folder = true, localDay = "2026-06-10"))
        assertEquals(BackupWarning.Stale, warn(signedIn = true, cloud = old))
        // The other kind still works.
        assertNull(warn(signedIn = true, cloud = old, local = true, folder = true, localDay = "2026-06-20"))
    }

    @Test
    fun neverBackedUpCountsFromTheFirstDay() {
        assertNull(warn(signedIn = true, since = fresh))
        assertEquals(BackupWarning.Stale, warn(signedIn = true, since = old))
    }
}

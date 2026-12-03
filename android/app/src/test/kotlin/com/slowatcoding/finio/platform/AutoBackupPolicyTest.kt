package com.slowatcoding.finio.platform

import com.slowatcoding.finio.platform.backup.shouldPromptForBackupUnlock
import com.slowatcoding.finio.platform.backup.shouldRunCloudBackup
import com.slowatcoding.finio.platform.backup.shouldRunLocalBackup
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class AutoBackupPolicyTest {
    @Test fun localRunsOncePerDayWhenEnabledWithData() {
        assertTrue(shouldRunLocalBackup(true, true, null, "2026-10-05"))
        assertTrue(shouldRunLocalBackup(true, true, "2026-10-04", "2026-10-05"))
        assertFalse(shouldRunLocalBackup(true, true, "2026-10-05", "2026-10-05"))
        assertFalse(shouldRunLocalBackup(false, true, null, "2026-10-05"))
        assertFalse(shouldRunLocalBackup(true, false, null, "2026-10-05"))
    }

    private val now = Instant.parse("2026-10-05T12:00:00.000Z").toEpochMilli()

    @Test fun cloudNeedsTokenUnlockedAndData() {
        assertFalse(shouldRunCloudBackup(false, false, true, null, now))
        assertFalse(shouldRunCloudBackup(true, true, true, null, now))
        assertFalse(shouldRunCloudBackup(true, false, false, null, now))
        assertTrue(shouldRunCloudBackup(true, false, true, null, now))
    }

    @Test fun cloudWaitsTwentyFourHours() {
        assertFalse(shouldRunCloudBackup(true, false, true, "2026-10-04T12:00:00.001Z", now))
        assertTrue(shouldRunCloudBackup(true, false, true, "2026-10-04T12:00:00.000Z", now))
        assertTrue(shouldRunCloudBackup(true, false, true, "2026-09-01T00:00:00.000Z", now))
    }

    @Test fun unparseableLastBackupNeverUploadsLikeTheWebNaN() {
        assertFalse(shouldRunCloudBackup(true, false, true, "garbage", now))
    }

    // ---- shouldPromptForBackupUnlock (web backupPrompt.test.ts) — tests run in Asia/Kolkata ----

    private val morning = Instant.parse("2026-12-03T03:30:00Z") // 09:00 IST, 3 Dec 2026

    private fun prompt(
        hasToken: Boolean = true,
        sessionExpired: Boolean = false,
        cryptoEnabled: Boolean = true,
        hasSessionKey: Boolean = false,
        hasData: Boolean = true,
        lastBackupAt: String? = "2026-12-02T03:35:00Z", // yesterday 09:05 IST
        lastPromptDate: String? = "2026-12-02",
    ) = shouldPromptForBackupUnlock(
        hasToken, sessionExpired, cryptoEnabled, hasSessionKey, hasData, lastBackupAt, lastPromptDate, morning,
    )

    @Test fun promptsOnFirstOpenOfANewDayWhenLockedAndDue() {
        assertTrue(prompt())
        assertTrue(prompt(lastBackupAt = null, lastPromptDate = null))
    }

    @Test fun promptsEvenUnder24hWhenTheLastBackupWasYesterday() {
        // 23h50m ago — the 24h cadence would skip it, a daily habit must not.
        assertTrue(prompt(lastBackupAt = "2026-12-02T03:40:00Z"))
    }

    @Test fun promptsOncePerDayAndOnlyWhenTodayHasNoBackup() {
        assertFalse(prompt(lastPromptDate = "2026-12-03"))
        assertFalse(prompt(lastBackupAt = "2026-12-02T19:00:00Z")) // 00:30 IST today
    }

    @Test fun unparseableLastBackupCountsAsNeverBackedUp() {
        assertTrue(prompt(lastBackupAt = "garbage"))
    }

    @Test fun staysQuietWhenThereIsNothingToUnlockOrBackUp() {
        assertFalse(prompt(hasToken = false))
        assertFalse(prompt(sessionExpired = true))
        assertFalse(prompt(cryptoEnabled = false))
        assertFalse(prompt(hasSessionKey = true))
        assertFalse(prompt(hasData = false))
    }
}

package com.slowatcoding.finio.platform.backup

import com.slowatcoding.finio.core.format.todayKey
import com.slowatcoding.finio.core.js.parseJsDate
import java.time.Duration
import java.time.Instant
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged

/*
 * The pure decisions from web/src/services/backup.ts, separated so they are unit-tested.
 */

/**
 * Port of web/src/utils/backupPrompt.ts: whether to greet the user with the "unlock cloud backup"
 * prompt on this foreground pass. The session key is memory-only, so after every process start the
 * silent daily upload skips; this is the ask — at most once per local day, and only when it would
 * lead to a backup (signed in, encrypted, locked, has data, nothing backed up yet today).
 * An unparseable [lastBackupAt] counts as "never backed up" so it can't silence the prompt forever.
 */
fun shouldPromptForBackupUnlock(
    hasToken: Boolean,
    sessionExpired: Boolean,
    cryptoEnabled: Boolean,
    hasSessionKey: Boolean,
    hasData: Boolean,
    lastBackupAt: String?,
    lastPromptDate: String?,
    now: Instant,
): Boolean {
    val today = todayKey(now)
    if (!hasToken || sessionExpired) return false
    if (!cryptoEnabled || hasSessionKey) return false
    if (!hasData) return false
    if (lastPromptDate == today) return false
    val last = lastBackupAt?.let { parseJsDate(it) }
    if (last != null && todayKey(last) == today) return false
    return true
}

/** Whether the foreground pass (web `Layout.tsx` effects) may run now. */
fun foregroundPassDue(hydrated: Boolean, unlocked: Boolean, onboarded: Boolean, screenReady: Boolean, pending: Boolean): Boolean =
    hydrated && unlocked && onboarded && screenReady && pending

/**
 * Whether the pass need not wait for a screen. A worker starts the process without one: with sync on,
 * rows posted there would come before anything had been heard from the other devices. With sync off
 * there is nothing to wait for.
 */
fun screenReady(onScreen: Boolean, syncOn: Boolean): Boolean = onScreen || !syncOn

/** [screenReady] as it changes. With sync off it says so once, whatever the screen does. */
fun screenReadiness(onScreen: Flow<Boolean>, syncOn: Flow<Boolean>): Flow<Boolean> =
    combine(onScreen, syncOn, ::screenReady).distinctUntilChanged()

/** Why automatic backup needs the user, worst first. */
enum class BackupWarning { SessionExpired, NoFolder, Stale }

/** Days without a finished backup before Home says so. */
const val STALE_BACKUP_DAYS = 7L

/** When data last reached the cloud account or the backup folder. */
fun lastBackupTime(lastBackupAt: String?, lastLocalBackupAt: String?): Instant? = listOfNotNull(
    lastBackupAt?.let { parseJsDate(it) },
    // A bare day key: start of that day, here.
    lastLocalBackupAt?.let { parseJsDate("${it}T00:00") },
).maxOrNull()

/**
 * Whether Home should warn that the backups the user turned on have stopped. Background runs skip
 * without a word (no folder, a lost permission, a locked passphrase, no network), so without this
 * the first sign would be a restore with nothing to restore. Someone who turned on neither kind of
 * backup is never warned. [since] is when they started using Finio, for a backup that has never run.
 */
fun backupWarning(
    hasData: Boolean,
    signedIn: Boolean,
    sessionExpired: Boolean,
    lastBackupAt: String?,
    autoLocalBackup: Boolean,
    folderGranted: Boolean,
    lastLocalBackupAt: String?,
    since: String?,
    now: Instant,
): BackupWarning? {
    if (!hasData) return null
    if (signedIn && sessionExpired) return BackupWarning.SessionExpired
    fun recent(at: Instant?) = at != null && Duration.between(at, now).toDays() < STALE_BACKUP_DAYS
    if (signedIn && recent(lastBackupTime(lastBackupAt, null))) return null
    if (autoLocalBackup && !folderGranted) return BackupWarning.NoFolder
    if (autoLocalBackup && recent(lastBackupTime(null, lastLocalBackupAt))) return null
    if (!signedIn && !autoLocalBackup) return null
    val last = lastBackupTime(lastBackupAt.takeIf { signedIn }, lastLocalBackupAt) ?: since?.let { parseJsDate(it) }
    return if (last == null || recent(last)) null else BackupWarning.Stale
}

/** `autoLocalBackupIfNeeded`: enabled → has data → not already done today. */
fun shouldRunLocalBackup(
    enabled: Boolean,
    hasData: Boolean,
    lastLocalBackupAt: String?,
    today: String,
): Boolean = enabled && hasData && lastLocalBackupAt != today

/**
 * `autoBackupIfNeeded`, in the web's order: signed in → not E2EE-locked → has data → never
 * backed up, or ≥24h since [lastBackupAt]. An unparseable [lastBackupAt] is `NaN` hours on the
 * web, which fails `>= 24` — so it never uploads; mirrored faithfully.
 */
fun shouldRunCloudBackup(
    hasToken: Boolean,
    encryptionLocked: Boolean,
    hasData: Boolean,
    lastBackupAt: String?,
    now: Long,
): Boolean {
    if (!hasToken) return false
    if (encryptionLocked) return false
    if (!hasData) return false
    if (lastBackupAt == null) return true
    val last = parseJsDate(lastBackupAt) ?: return false
    val hoursSinceLast = (now - last.toEpochMilli()) / (1000.0 * 60 * 60)
    return hoursSinceLast >= 24
}

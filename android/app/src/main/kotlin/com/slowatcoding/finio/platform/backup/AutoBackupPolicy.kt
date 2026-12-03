package com.slowatcoding.finio.platform.backup

import com.slowatcoding.finio.core.format.todayKey
import com.slowatcoding.finio.core.js.parseJsDate
import java.time.Instant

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

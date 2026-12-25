package com.slowatcoding.finio.platform.backup

import javax.crypto.SecretKey
import kotlinx.serialization.json.JsonObject

/*
 * The seams between the platform backup workers and the app's real stores. The app layer
 * implements these over core FinanceStore / AuthState / BackupCryptoState and exposes them by
 * making its `Application` implement [AutoBackupHost] — WorkManager instantiates workers itself,
 * so that is the one place a worker can reach the live stores from.
 */

/** Read side of the finance store, as `backup.ts` uses `useFinanceStore.getState()`. */
interface BackupDataSource {
    /**
     * False when accounts, transactions, budgets, recurring, goals and people are ALL empty —
     * the web's "nothing worth backing up" guard (a fresh install must never overwrite a real
     * cloud backup with an empty one).
     */
    suspend fun hasBackupWorthyData(): Boolean

    /** `collectBackupPayload()` — the 16 backup keys, WITHOUT `withBackupMeta`. */
    suspend fun payload(): JsonObject

    /** `settings.autoLocalBackup`. */
    suspend fun autoLocalBackupEnabled(): Boolean

    /** `lastLocalBackupAt` — a `yyyy-MM-dd` day key, or null. */
    suspend fun lastLocalBackupAt(): String?

    suspend fun setLastLocalBackupAt(dayKey: String)
}

/** The auth + backup-crypto slice `uploadBackup`/`autoBackupIfNeeded` read. */
interface CloudBackupSession {
    /** JWT, or null when signed out. */
    suspend fun token(): String?

    /** The signed-in account's id, or null when signed out. */
    suspend fun userId(): Int?

    /** ISO timestamp of the last successful upload (`useAuthStore.lastBackupAt`). */
    suspend fun lastBackupAt(): String?

    /** Ignored unless [userId] is still the signed-in account. */
    suspend fun setLastBackupAt(userId: Int?, iso: String)

    /** `useAuthStore.cloudLinked`: this device has already synced with the account's backup. */
    suspend fun isCloudLinked(): Boolean

    /** `useBackupCryptoStore.plaintextOverSalt`. */
    suspend fun plaintextOverSalt(): String?

    /** Ask the user what to do; the dialog shows as soon as the app is open and unlocked. */
    suspend fun onCloudConflict(conflict: CloudConflict)

    /** True once the server has rejected the stored token (401) and the user hasn't signed in again. */
    suspend fun isSessionExpired(): Boolean

    /** [token] was rejected: flag the login as expired, unless another token has replaced it. */
    suspend fun markSessionExpired(token: String)

    /**
     * E2EE state. [CloudEncryption.Ready] only when a session key is cached in memory AND was
     * derived for the configured salt (web `hasUsableSessionKey`).
     */
    suspend fun encryption(): CloudEncryption
}

/**
 * Why a cloud upload is waiting for the user (web `CloudConflictKind`): this device has never synced
 * with the account, which already holds a backup; or the account's backups are encrypted but this
 * device would upload readable data.
 */
enum class CloudConflictKind { Exists, Encrypted }

/** [replaceCloud]: the user already chose to back this device up over the existing backup. */
data class CloudConflict(val kind: CloudConflictKind, val replaceCloud: Boolean)

/** An upload stopped before sending anything because the user has to decide first. The dialog has
 *  already been requested by the time this is thrown, so callers have nothing to report. */
class CloudConflictError(kind: CloudConflictKind) : Exception(
    when (kind) {
        CloudConflictKind.Exists -> "This account already has a backup. Choose what to keep first."
        CloudConflictKind.Encrypted -> "This account's backups are encrypted. Enter the passphrase first."
    },
)

sealed interface CloudEncryption {
    /** Encryption off — upload the plaintext payload. */
    data object Off : CloudEncryption

    /** Encryption on but no usable session key — background uploads skip silently. */
    data object Locked : CloudEncryption

    /** Encryption on and unlocked for this session. */
    data class Ready(val key: SecretKey, val salt: String, val iterations: Int) : CloudEncryption
}

/** Implemented by the app's `Application`. Return null while the stores aren't ready. */
interface AutoBackupHost {
    fun backupDataSource(): BackupDataSource?
    fun cloudBackupSession(): CloudBackupSession?
}

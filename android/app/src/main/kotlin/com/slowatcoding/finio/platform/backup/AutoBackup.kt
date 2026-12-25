package com.slowatcoding.finio.platform.backup

import android.content.Context
import com.slowatcoding.finio.core.backup.withBackupMeta
import com.slowatcoding.finio.core.crypto.BackupEnvelope
import com.slowatcoding.finio.core.crypto.decodeEnvelope
import com.slowatcoding.finio.core.crypto.encryptJson
import com.slowatcoding.finio.core.crypto.packEnvelope
import com.slowatcoding.finio.core.format.todayKey
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.platform.api.ApiException
import com.slowatcoding.finio.platform.api.FinioApi
import com.slowatcoding.finio.platform.files.BackupFolder
import com.slowatcoding.finio.platform.files.MAX_LOCAL_BACKUPS
import com.slowatcoding.finio.platform.files.backupFileName
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import java.time.Instant
import java.util.concurrent.atomic.AtomicBoolean

/*
 * Port of the automatic halves of web/src/services/backup.ts (`autoLocalBackupIfNeeded`,
 * `uploadBackup`, `autoBackupIfNeeded`). Called by the workers and by the app on start/resume.
 * Restore/decrypt (`decodeBackupResponse`) stays with the app layer's Settings flows.
 */
object AutoBackup {

    /** Pretty JSON with 2-space indent — the web's `JSON.stringify(data, null, 2)`. */
    @OptIn(ExperimentalSerializationApi::class)
    val PrettyJson: Json = Json {
        prettyPrint = true
        prettyPrintIndent = "  "
    }

    /** Envelope encoding must keep `v`/`enc`/`kdf` defaults — they mark it as encrypted. */
    private val EnvelopeJson = Json { encodeDefaults = true }

    private val backupInProgress = AtomicBoolean(false)

    enum class LocalOutcome { Written, Skipped, NoFolder, Failed }

    /**
     * Daily local backup into the user's chosen SAF folder. Unlike the web there is no download
     * fallback: with no folder (or a revoked grant) it skips silently — never prompts — and does
     * NOT stamp `lastLocalBackupAt`, so it runs as soon as a folder is granted.
     */
    suspend fun autoLocalBackupIfNeeded(
        context: Context,
        source: BackupDataSource,
        folder: BackupFolder = BackupFolder(context),
        today: String = todayKey(),
    ): LocalOutcome {
        if (!shouldRunLocalBackup(
                enabled = source.autoLocalBackupEnabled(),
                hasData = source.hasBackupWorthyData(),
                lastLocalBackupAt = source.lastLocalBackupAt(),
                today = today,
            )
        ) return LocalOutcome.Skipped
        if (!folder.isGranted()) return LocalOutcome.NoFolder
        return try {
            val data = withBackupMeta(source.payload())
            folder.writeBackupAndRotate(
                backupFileName(today),
                PrettyJson.encodeToString(JsonObject.serializer(), data),
                MAX_LOCAL_BACKUPS,
            )
            source.setLastLocalBackupAt(today)
            LocalOutcome.Written
        } catch (_: Exception) {
            LocalOutcome.Failed // best-effort, like the web's silent catch
        }
    }

    /** The account's newest backup as stored, or null when it has none. */
    suspend fun fetchLatestRaw(api: FinioApi, token: String): JsonObject? =
        try {
            api.getLatestBackup(token)
        } catch (e: ApiException) {
            if (e.status == 404) null else throw e
        }

    /** An upload that outlived its sign-in must not send, or ask about, anything. */
    private suspend fun assertSameAccount(session: CloudBackupSession, userId: Int?) =
        check(session.userId() == userId) { "The signed-in account changed. Nothing was uploaded." }

    /**
     * Two uploads must never happen silently: a device's first one over a backup it has never seen
     * (a new phone would replace the real data with an almost empty app), and a readable one to an
     * account whose backups another device encrypts. Any failure to check also stops the upload.
     */
    private suspend fun assertUploadIsSafe(
        session: CloudBackupSession,
        api: FinioApi,
        token: String,
        replaceCloud: Boolean,
    ) {
        val userId = session.userId()
        // `lastBackupAt` alone means a device that was backing up before `cloudLinked` existed.
        val firstUpload = !replaceCloud && !session.isCloudLinked() && session.lastBackupAt() == null
        val plaintext = session.encryption() == CloudEncryption.Off
        if (!firstUpload && !plaintext) return

        val latest = fetchLatestRaw(api, token) ?: return
        val cloudSalt = decodeEnvelope(latest)?.salt
        val kind = when {
            firstUpload -> CloudConflictKind.Exists
            cloudSalt != null && cloudSalt != session.plaintextOverSalt() -> CloudConflictKind.Encrypted
            else -> return
        }
        assertSameAccount(session, userId)
        session.onCloudConflict(CloudConflict(kind, replaceCloud))
        throw CloudConflictError(kind)
    }

    /** Runs [block], flagging the login as gone if the server answers 401 to [token]. */
    private suspend fun <T> flaggingExpiry(session: CloudBackupSession, token: String, block: suspend () -> T): T =
        try {
            block()
        } catch (e: ApiException) {
            // A 401 means the login is gone (expired, or revoked by a password change). Flag it so
            // backups don't keep failing silently — the UI and the worker both surface it.
            if (e.status == 401) session.markSessionExpired(token)
            throw e
        }

    /**
     * `uploadBackup()` — also the manual "Back up now". Throws when signed out or E2EE-locked,
     * with the web's messages; network/API errors propagate (IOException / ApiException).
     * Throws [CloudConflictError] when the user has to decide first; [replaceCloud] means they have
     * seen that the account holds a backup and chose this device's data.
     * Returns the ISO timestamp stamped into `lastBackupAt`.
     */
    suspend fun uploadBackup(
        source: BackupDataSource,
        session: CloudBackupSession,
        api: FinioApi,
        now: Instant = Instant.now(),
        replaceCloud: Boolean = false,
    ): String {
        val userId = session.userId()
        val token = session.token() ?: throw IllegalStateException("Not signed in")
        flaggingExpiry(session, token) { assertUploadIsSafe(session, api, token, replaceCloud) }
        val payload = source.payload()
        val body: String = when (val enc = session.encryption()) {
            CloudEncryption.Off -> Json.encodeToString(JsonObject.serializer(), payload)
            CloudEncryption.Locked ->
                throw IllegalStateException("Cloud backup is locked — enter your passphrase to continue.")
            is CloudEncryption.Ready -> {
                val sealed = encryptJson(enc.key, payload)
                val envelope = packEnvelope(enc.salt, enc.iterations, sealed.iv, sealed.ciphertext)
                EnvelopeJson.encodeToString(BackupEnvelope.serializer(), envelope)
            }
        }
        assertSameAccount(session, userId)
        flaggingExpiry(session, token) { api.uploadBackup(token, body) }
        val stamp = now.toIso()
        session.setLastBackupAt(userId, stamp)
        return stamp
    }

    /**
     * `backupAfterUnlock()`: the upload that follows the daily unlock prompt — the user just typed
     * their passphrase, so back up now. Shares [backupInProgress] with [autoBackupIfNeeded] so the
     * two (and the worker) can never upload concurrently. Returns false if one was already running.
     */
    suspend fun backupAfterUnlock(
        source: BackupDataSource,
        session: CloudBackupSession,
        api: FinioApi,
    ): Boolean {
        if (!backupInProgress.compareAndSet(false, true)) return false
        try {
            uploadBackup(source, session, api)
            return true
        } finally {
            backupInProgress.set(false)
        }
    }

    /**
     * `autoBackupIfNeeded()`: at most once per 24h, never prompting. Returns true if it
     * uploaded. Errors from the upload itself propagate (the worker treats them as best-effort).
     */
    suspend fun autoBackupIfNeeded(
        source: BackupDataSource,
        session: CloudBackupSession,
        api: FinioApi,
        now: Long = System.currentTimeMillis(),
    ): Boolean {
        if (!backupInProgress.compareAndSet(false, true)) return false
        try {
            val token = session.token()
            // Already rejected once: don't hammer the server, but throw so the caller can tell
            // the user instead of the backup quietly never running.
            if (token != null && session.isSessionExpired()) throw ApiException("Session expired", 401)
            val locked = token != null && session.encryption() is CloudEncryption.Locked
            val hasData = token != null && source.hasBackupWorthyData()
            val lastBackupAt = session.lastBackupAt()
            if (token != null && !locked && !hasData && lastBackupAt == null && !session.isCloudLinked()) {
                // Nothing to upload, but a new device that just signed in should be offered its backup.
                flaggingExpiry(session, token) { assertUploadIsSafe(session, api, token, replaceCloud = false) }
            }
            val run = shouldRunCloudBackup(
                hasToken = token != null,
                encryptionLocked = locked,
                hasData = hasData,
                lastBackupAt = lastBackupAt,
                now = now,
            )
            if (!run) return false
            uploadBackup(source, session, api, Instant.ofEpochMilli(now))
            return true
        } finally {
            backupInProgress.set(false)
        }
    }
}

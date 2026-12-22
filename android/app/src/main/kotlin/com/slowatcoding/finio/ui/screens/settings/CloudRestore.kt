package com.slowatcoding.finio.ui.screens.settings

import com.slowatcoding.finio.core.crypto.createVerifier
import com.slowatcoding.finio.core.crypto.decodeEnvelope
import com.slowatcoding.finio.core.crypto.decryptJson
import com.slowatcoding.finio.core.crypto.deriveEncryptionKey
import com.slowatcoding.finio.core.importing.ValidatedBackup
import com.slowatcoding.finio.core.importing.validateBackup
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.BackupCryptoConfig
import com.slowatcoding.finio.di.AppContainer
import com.slowatcoding.finio.platform.api.BackupListEntry
import com.slowatcoding.finio.platform.backup.AutoBackup
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import javax.crypto.SecretKey

/*
 * The restore half of web/src/services/backup.ts (`decodeBackupResponse`, `fetchCloudBackup`,
 * `adoptCloudEncryption`, `declineCloudEncryption`, `listCloudBackups`, `deleteCloudBackup`, `PassphraseRequiredError`) —
 * the Settings-only flows the platform layer leaves to the app. Upload lives in
 * platform `AutoBackup.uploadBackup`.
 */

/**
 * Thrown when a cloud restore hits an encrypted backup and no usable key is cached — the
 * Backup section catches this specifically to prompt for the passphrase and retry.
 */
class PassphraseRequiredError : Exception("This backup is encrypted. Enter your passphrase to restore it.")

object CloudRestore {

    private fun AppContainer.requireToken(): String =
        auth.current.token?.takeIf { it.isNotEmpty() } ?: throw IllegalStateException("Not signed in")

    /**
     * Decrypts an encrypted envelope (legacy plaintext passes straight through). A key derived
     * from [passphrase] that doesn't match the cached session key is adopted as the session key,
     * and local config is seeded from the envelope's salt/iterations when it doesn't match —
     * which is what makes a restore on a brand-new device self-healing.
     */
    suspend fun decodeBackupResponse(container: AppContainer, raw: JsonElement, passphrase: String?): JsonElement {
        val envelope = decodeEnvelope(raw) ?: return raw
        val crypto = container.backupCrypto

        val cached = crypto.cachedKey(envelope.salt)
        val key: SecretKey = cached ?: run {
            if (passphrase.isNullOrEmpty()) throw PassphraseRequiredError()
            withContext(Dispatchers.Default) { deriveEncryptionKey(passphrase, envelope.salt, envelope.iterations) }
        }

        val plaintext = try {
            withContext(Dispatchers.Default) { decryptJson(key, envelope.iv, envelope.ciphertext) }
        } catch (_: Exception) {
            throw IllegalStateException("Incorrect passphrase")
        }

        if (cached == null) {
            crypto.setSessionKey(key, envelope.salt)
            val config = crypto.current.config
            if (config == null || config.salt != envelope.salt) {
                val verifier = withContext(Dispatchers.Default) { createVerifier(key) }
                crypto.setConfig(
                    BackupCryptoConfig(
                        enabled = true,
                        salt = envelope.salt,
                        iterations = envelope.iterations,
                        verifierIv = verifier.iv,
                        verifierCiphertext = verifier.ciphertext,
                        createdAt = nowInstant().toIso(),
                    ),
                )
            }
        }
        return plaintext
    }

    /**
     * Downloads, decrypts and validates a cloud backup without applying it: the caller shows the
     * same preview as for a file, then calls `AppContainer.applyImport`. [date] null = the latest.
     */
    suspend fun fetchCloudBackup(container: AppContainer, date: String?, passphrase: String? = null): ValidatedBackup {
        val token = container.requireToken()
        val res = if (date == null) container.api.getLatestBackup(token) else container.api.getBackup(token, date)
        val decoded = decodeBackupResponse(container, res, passphrase)
        return withContext(Dispatchers.Default) { validateBackup(decoded) }
    }

    /** Takes on the account's encryption (passphrase, salt, key) without touching local data. */
    suspend fun adoptCloudEncryption(container: AppContainer, passphrase: String) {
        val latest = AutoBackup.fetchLatestRaw(container.api, container.requireToken()) ?: return
        decodeBackupResponse(container, latest, passphrase)
    }

    /** Records that readable uploads are fine although the account's latest backup is encrypted. */
    suspend fun declineCloudEncryption(container: AppContainer) {
        val latest = AutoBackup.fetchLatestRaw(container.api, container.requireToken())
        decodeEnvelope(latest)?.let { container.backupCrypto.allowPlaintextOver(it.salt) }
    }

    suspend fun listCloudBackups(container: AppContainer): List<BackupListEntry> =
        container.api.listBackups(container.requireToken()).backups

    suspend fun deleteCloudBackup(container: AppContainer, date: String) {
        container.api.deleteBackup(container.requireToken(), date)
    }
}

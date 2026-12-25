package com.slowatcoding.finio.core.store

import com.slowatcoding.finio.core.model.BackupCryptoConfig
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import javax.crypto.SecretKey

// Port of web/src/store/useBackupCryptoStore.ts (`finio-backup-crypto`). Key material must never
// sit inside the payload it protects, so this lives apart from the finance state, and the derived
// session key is held in memory only — [PersistedBackupCrypto] carries the config and nothing else.

/** What is persisted — the web `partialize` allow-list. */
@Serializable
data class PersistedBackupCrypto(
    val config: BackupCryptoConfig? = null,
    /** `yyyy-MM-dd` of the last day the daily "unlock cloud backup" prompt was shown, so it greets
     *  the user once per day rather than on every launch. Not secret, and never in `Settings`. */
    val lastUnlockPromptDate: String? = null,
    /**
     * The user chose readable uploads although the account holds a backup encrypted with this salt:
     * they turned encryption off here, or declined it when asked. Any other salt asks again, since
     * it means another device has set encryption up since.
     */
    val plaintextOverSalt: String? = null,
    /**
     * Sync reported that the passphrase was changed on another device, so [config] is out of date:
     * nothing is uploaded until the new one is entered (spec/sync-ui.md section 6).
     */
    val passphraseChanged: Boolean = false,
)

/**
 * Whether a key that just opened a backup becomes this device's backup key. With sync on there is one
 * passphrase and an old backup may still be under an earlier one, so restoring it must not switch the
 * backups back to that; [adopt] is the user asking for exactly this.
 */
fun takesOnBackupKey(
    cached: Boolean,
    adopt: Boolean,
    configSalt: String?,
    envelopeSalt: String,
    syncLinked: Boolean,
    passphraseChanged: Boolean,
): Boolean = !cached && (adopt || configSalt == envelopeSalt || (!syncLinked && !passphraseChanged))

data class BackupCryptoUiState(
    /** Null when backup encryption has never been set up, or has been disabled. */
    val config: BackupCryptoConfig? = null,
    /** Cached for this process so automatic backups can run without a prompt. Never persisted. */
    val sessionKey: SecretKey? = null,
    /** The salt [sessionKey] was derived from, so a rotated passphrase reads as "locked". */
    val sessionKeySalt: String? = null,
    /** See [PersistedBackupCrypto.lastUnlockPromptDate]. */
    val lastUnlockPromptDate: String? = null,
    /** See [PersistedBackupCrypto.plaintextOverSalt]. */
    val plaintextOverSalt: String? = null,
    /** See [PersistedBackupCrypto.passphraseChanged]. */
    val passphraseChanged: Boolean = false,
) {
    fun persisted() = PersistedBackupCrypto(config, lastUnlockPromptDate, plaintextOverSalt, passphraseChanged)
}

class BackupCryptoState(private val persist: (PersistedBackupCrypto) -> Unit = {}) {
    private val lock = Any()
    private val _state = MutableStateFlow(BackupCryptoUiState())
    val state: StateFlow<BackupCryptoUiState> = _state.asStateFlow()
    val current: BackupCryptoUiState get() = _state.value

    private fun update(f: (BackupCryptoUiState) -> BackupCryptoUiState) = synchronized(lock) {
        val before = _state.value
        val after = f(before)
        _state.value = after
        if (after.persisted() != before.persisted()) persist(after.persisted())
    }

    /** Load the persisted config. Every session starts with no cached key. */
    fun hydrate(persisted: PersistedBackupCrypto?) = synchronized(lock) {
        _state.value = BackupCryptoUiState(
            config = persisted?.config,
            lastUnlockPromptDate = persisted?.lastUnlockPromptDate,
            plaintextOverSalt = persisted?.plaintextOverSalt,
            passphraseChanged = persisted?.passphraseChanged == true,
        )
    }

    fun setConfig(config: BackupCryptoConfig) =
        update { it.copy(config = config, plaintextOverSalt = null, passphraseChanged = false) }

    /** Only while encryption is on: with it off there is no passphrase to be out of date. */
    fun markPassphraseChanged() = update { if (it.config?.enabled == true) it.copy(passphraseChanged = true) else it }

    /** Turning encryption off drops the config and key but keeps the prompt date — it is a
     *  once-a-day throttle, not part of the encryption setup. */
    fun clearConfig() = update {
        BackupCryptoUiState(
            lastUnlockPromptDate = it.lastUnlockPromptDate,
            plaintextOverSalt = it.config?.salt ?: it.plaintextOverSalt,
        )
    }

    fun allowPlaintextOver(salt: String) = update { it.copy(plaintextOverSalt = salt) }

    fun setLastUnlockPromptDate(date: String) = update { it.copy(lastUnlockPromptDate = date) }

    fun setSessionKey(key: SecretKey?, salt: String?) = update { it.copy(sessionKey = key, sessionKeySalt = salt) }

    /** The cached key, if it was derived from [salt] — `getCachedKey` in web/src/services/backup.ts. */
    fun cachedKey(salt: String): SecretKey? =
        current.let { if (!it.passphraseChanged && it.sessionKey != null && it.sessionKeySalt == salt) it.sessionKey else null }

    /** Encryption is on but this session holds no usable key ("Cloud backup locked"). */
    val isLocked: Boolean
        get() = current.config?.let { it.enabled && cachedKey(it.salt) == null } ?: false
}

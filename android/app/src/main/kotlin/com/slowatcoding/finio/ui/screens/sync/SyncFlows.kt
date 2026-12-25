package com.slowatcoding.finio.ui.screens.sync

import com.slowatcoding.finio.core.backup.hasBackupData
import com.slowatcoding.finio.core.crypto.BACKUP_KEY_ITERATIONS
import com.slowatcoding.finio.core.crypto.createVerifier
import com.slowatcoding.finio.core.crypto.decodeEnvelope
import com.slowatcoding.finio.core.crypto.deriveEncryptionKey
import com.slowatcoding.finio.core.crypto.generateBackupSalt
import com.slowatcoding.finio.core.crypto.verifyPassphraseAgainstConfig
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.BackupCryptoConfig
import com.slowatcoding.finio.core.sync.JoinPreview
import com.slowatcoding.finio.core.sync.SyncHttpException
import com.slowatcoding.finio.core.sync.SyncResult
import com.slowatcoding.finio.core.sync.WrongPassphraseError
import com.slowatcoding.finio.core.sync.deriveUserKey
import com.slowatcoding.finio.core.sync.unwrapSyncKey
import com.slowatcoding.finio.core.util.getErrorMessage
import com.slowatcoding.finio.di.AppContainer
import com.slowatcoding.finio.di.AppSync
import com.slowatcoding.finio.di.SafetyCopyException
import com.slowatcoding.finio.platform.api.ApiException
import com.slowatcoding.finio.platform.backup.AutoBackup
import com.slowatcoding.finio.platform.backup.CloudConflictError
import com.slowatcoding.finio.platform.sync.SyncStorageException
import com.slowatcoding.finio.platform.sync.SyncTrigger
import com.slowatcoding.finio.platform.sync.keepBackupChoice
import com.slowatcoding.finio.ui.components.toast
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException

internal const val ENTER_TEXT = "Enter the passphrase you chose when you turned on sync."
internal const val ENTER_NEW_TEXT = "Enter the new passphrase."
private const val ALREADY_SET_UP = "Sync is already set up for this account. Enter its passphrase."
private const val GENERIC = "Something went wrong. Please try again."

/** The dialogs of spec/sync-ui.md, one at a time. */
sealed interface SyncDialog {
    /** [backupPassphrase]: sync takes the backup passphrase, which is already set. */
    data class TurnOn(val backupPassphrase: Boolean, val latestEncrypted: Boolean) : SyncDialog

    /** [backupOnly] only checks the passphrase and takes it for the backups. */
    data class Enter(val text: String, val backupOnly: Boolean = false, val thenBackUp: Boolean = false) : SyncDialog

    data class Join(val preview: JoinPreview, val combining: Boolean = false) : SyncDialog
    /** [keys]: what was waiting when this was asked; "Delete everywhere" approves only those. */
    data class Deletions(val collections: List<String>, val count: Int, val keys: List<String>) : SyncDialog
    data class Records(val tooLarge: Boolean) : SyncDialog
    data object ChangePassphrase : SyncDialog
    data object Reset : SyncDialog

    /** This device or every device. */
    data class ApplyWhere(val action: suspend () -> Unit) : SyncDialog

    data class DeleteReadable(val dates: List<String>) : SyncDialog

    /** Backup encryption while sync is on: the sync passphrase is the backup one. */
    data object BackupWithSyncPassphrase : SyncDialog

    /** The passphrase was changed elsewhere and the synced data is gone: choose a new one. */
    data object SetBackupPassphrase : SyncDialog
}

data class SyncDialogState(val dialog: SyncDialog, val busy: Boolean = false, val error: String? = null)

/** What became of a passphrase given to join or to get back in. */
sealed interface EnterOutcome {
    data object Synced : EnterOutcome
    data class Choose(val preview: JoinPreview) : EnterOutcome

    /** Accepted, and the Sync section shows what is left to do. */
    data class Waiting(val result: SyncResult) : EnterOutcome
    data class Failed(val message: String) : EnterOutcome
}

/** A message for a dialog, in the words of spec/sync-ui.md section 5. */
fun syncErrorMessage(error: Throwable): String = when {
    error is WrongPassphraseError -> "Incorrect passphrase"
    error is SafetyCopyException -> "Couldn't keep a copy of your data, so nothing was replaced."
    error is SyncStorageException -> "Couldn't save on this device"
    error is IOException -> "Can't reach the Finio server. Check your connection and try again."
    (error as? SyncHttpException)?.status == 429 || (error as? ApiException)?.status == 429 ->
        "Too many tries. Wait a little and try again."
    error is SyncHttpException -> error.serverMessage ?: GENERIC
    error is ApiException -> error.message ?: GENERIC
    else -> GENERIC
}

/**
 * The state and the actions of every sync dialog. It lives on the container, not in a screen: a dialog
 * comes back after a lock as it was, and a call in progress is neither cancelled nor started twice.
 * Main thread only.
 */
class SyncFlows(private val container: AppContainer, private val sync: AppSync) {
    private val scope get() = container.scope
    private val coordinator get() = sync.coordinator

    private val _dialog = MutableStateFlow<SyncDialogState?>(null)
    val dialog: StateFlow<SyncDialogState?> = _dialog.asStateFlow()

    private val _checking = MutableStateFlow(false)

    /** "Turn on sync" is reading `GET /sync`. */
    val checking: StateFlow<Boolean> = _checking.asStateFlow()

    fun open(dialog: SyncDialog) {
        coordinator.hold(true)
        _dialog.value = SyncDialogState(dialog)
    }

    fun close() {
        _dialog.value = null
        coordinator.hold(false)
    }

    fun clearError() = _dialog.update { it?.copy(error = null) }

    private fun fail(message: String) = _dialog.update { it?.copy(busy = false, error = message) }

    /** One action of the open dialog at a time, on the container's scope. */
    private fun act(onError: suspend (Exception) -> Unit = { fail(syncErrorMessage(it)) }, block: suspend () -> Unit) {
        val state = _dialog.value ?: return
        if (state.busy) return
        _dialog.value = state.copy(busy = true, error = null)
        sync.resetPulling()
        scope.launch {
            try {
                block()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                onError(error)
            } finally {
                _dialog.update { it?.copy(busy = false) }
            }
        }
    }

    private suspend fun isLinked(): Boolean {
        coordinator.refresh()
        return coordinator.state.value.on
    }

    /** After `setUp`, `unlock` or `join` threw, the device may be linked already: then show that. */
    private suspend fun linkedAnyway(error: Exception) {
        coordinator.refresh()
        if (error !is WrongPassphraseError && coordinator.state.value.on) {
            close()
            toast.error(syncErrorMessage(error))
        } else {
            fail(syncErrorMessage(error))
        }
    }

    // ---- Opening ----------------------------------------------------------------------------

    /** "Turn on sync" and "Turn on again": which dialog depends on whether the account has synced data. */
    fun turnOn() {
        if (_checking.value) return
        _checking.value = true
        scope.launch {
            try {
                val state = sync.transport.getState()
                if (state != null) {
                    open(SyncDialog.Enter(ENTER_TEXT))
                } else {
                    val crypto = container.backupCrypto.current
                    val own = crypto.config?.enabled == true && !crypto.passphraseChanged
                    open(SyncDialog.TurnOn(backupPassphrase = own, latestEncrypted = !own && latestBackupEncrypted()))
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                toast.error(syncErrorMessage(error))
            } finally {
                _checking.value = false
            }
        }
    }

    /** The state's own button, apart from "Sign in again". */
    fun resolve() {
        when (val result = coordinator.state.value.result) {
            is SyncResult.Join -> open(SyncDialog.Join(result.preview))
            is SyncResult.ConfirmDeletions -> open(SyncDialog.Deletions(result.collections, result.count, result.keys))
            SyncResult.Locked -> open(SyncDialog.Enter(ENTER_TEXT))
            SyncResult.KeyChanged -> open(SyncDialog.Enter(ENTER_NEW_TEXT))
            SyncResult.Removed -> turnOn()
            else -> Unit
        }
    }

    /** Where the old backup passphrase would be asked, after it was changed on another device. */
    fun enterNewPassphrase(thenBackUp: Boolean = false) {
        val result = coordinator.state.value.result
        if (result == SyncResult.Locked || result == SyncResult.KeyChanged) {
            open(SyncDialog.Enter(ENTER_NEW_TEXT, thenBackUp = thenBackUp))
        } else {
            open(SyncDialog.Enter(ENTER_NEW_TEXT, backupOnly = true, thenBackUp = thenBackUp))
        }
    }

    // ---- Turn on ----------------------------------------------------------------------------

    fun setUp(passphrase: String, confirmation: String, encryptBackups: Boolean) {
        val dialog = _dialog.value?.dialog as? SyncDialog.TurnOn ?: return
        if (!dialog.backupPassphrase) {
            val problem = newPassphraseProblem(passphrase, confirmation)
            if (problem != null) return fail(problem)
        }
        val encrypt = !dialog.backupPassphrase && encryptBackups
        // Sync is on but set-up did not finish, so there is no upload to make yet. The ticked box still
        // holds: the next backup must not go up readable.
        suspend fun keepChoice() {
            if (!keepBackupChoice(encrypt, { setBackupPassphrase(passphrase) }, { moveBackupsTo(passphrase) })) {
                toast.error("Couldn't encrypt your cloud backups")
            }
        }
        act({ error ->
            // The device may be linked by now: backups then follow the passphrase it was linked with.
            if (error !is WrongPassphraseError && isLinked()) keepChoice()
            linkedAnyway(error)
        }) {
            if (dialog.backupPassphrase && !isBackupPassphrase(passphrase)) return@act fail("Incorrect passphrase")
            when (coordinator.perform { sync.engine.setUp(passphrase) }) {
                is SyncResult.Ok, is SyncResult.ConfirmDeletions -> {
                    close()
                    toast.success("Sync is on")
                    // One passphrase: backups that are already encrypted move to this one.
                    if (encrypt) scope.launch { encryptBackupsWith(passphrase) }
                    else moveBackupsTo(passphrase)
                }
                SyncResult.Exists -> open(SyncDialog.Enter(ALREADY_SET_UP))
                is SyncResult.Storage -> if (isLinked()) {
                    keepChoice()
                    close()
                } else {
                    fail("Couldn't save on this device")
                }
                else -> if (isLinked()) {
                    keepChoice()
                    close()
                } else {
                    fail(GENERIC)
                }
            }
        }
    }

    /** "Also encrypt cloud backups with it": set, upload, then offer to delete what is readable. */
    private suspend fun encryptBackupsWith(passphrase: String) {
        try {
            setBackupPassphrase(passphrase)
            if (container.financeStore.current.hasBackupData()) {
                withContext(Dispatchers.IO) {
                    AutoBackup.uploadBackup(container.backupDataSource, container.cloudBackupSession, container.api)
                }
            }
        } catch (error: CancellationException) {
            throw error
        } catch (_: CloudConflictError) {
            return // Its own dialog has taken over.
        } catch (error: Exception) {
            toast.error(getErrorMessage(error, "Backup failed"))
            return
        }
        try {
            val token = container.auth.current.token ?: return
            val readable = container.api.listBackups(token).backups.map { it.backupDate }
                .filter { decodeEnvelope(container.api.getBackup(token, it)) == null }
            // Another dialog may be up by now; the offer is not worth replacing it.
            if (readable.isNotEmpty() && _dialog.value == null) open(SyncDialog.DeleteReadable(readable))
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            toast.error("Couldn't delete the readable backups")
        }
    }

    fun deleteReadableBackups() {
        val dialog = _dialog.value?.dialog as? SyncDialog.DeleteReadable ?: return
        act({
            close()
            toast.error("Couldn't delete the readable backups")
        }) {
            val token = container.auth.current.token ?: return@act close()
            for (date in dialog.dates) container.api.deleteBackup(token, date)
            close()
        }
    }

    // ---- Passphrase -------------------------------------------------------------------------

    /** Joins, or gets back in. Also onboarding's step. */
    suspend fun addThisDevice(passphrase: String): EnterOutcome = try {
        if (!matchesSyncedData(passphrase)) {
            // A linked device finds out for itself and says so.
            coordinator.request(SyncTrigger.Manual)
            EnterOutcome.Waiting(SyncResult.Removed)
        } else {
            // Before the sync: the passphrase opened the key, so it holds whatever becomes of the run.
            takePassphraseForBackups(passphrase)
            when (val result = coordinator.perform { sync.engine.unlock(passphrase) }) {
                is SyncResult.Ok -> EnterOutcome.Synced
                is SyncResult.Join -> EnterOutcome.Choose(result.preview)
                else -> EnterOutcome.Waiting(result)
            }
        }
    } catch (error: CancellationException) {
        throw error
    } catch (error: Exception) {
        EnterOutcome.Failed(syncErrorMessage(error))
    }

    /** Onboarding's answer to a join: nothing here yet is worth asking about, so combine (web `DeviceStep`). */
    suspend fun combine(): EnterOutcome = try {
        val result = coordinator.perform {
            val first = sync.engine.join("combine")
            if (first is SyncResult.Join) sync.engine.join("combine") else first
        }
        if (result is SyncResult.Ok) EnterOutcome.Synced else EnterOutcome.Waiting(result)
    } catch (error: CancellationException) {
        throw error
    } catch (error: Exception) {
        EnterOutcome.Failed(syncErrorMessage(error))
    }

    fun enter(passphrase: String) {
        val dialog = _dialog.value?.dialog as? SyncDialog.Enter ?: return
        if (passphrase.isEmpty()) return
        if (dialog.backupOnly) return checkForBackups(passphrase, dialog.thenBackUp)
        act {
            when (val outcome = addThisDevice(passphrase)) {
                EnterOutcome.Synced -> {
                    close()
                    toast.success("Sync is on")
                    if (dialog.thenBackUp) container.backupAfterUnlock()
                }
                is EnterOutcome.Choose -> open(SyncDialog.Join(outcome.preview))
                is EnterOutcome.Waiting -> close()
                is EnterOutcome.Failed -> {
                    coordinator.refresh()
                    if (outcome.message != "Incorrect passphrase" && coordinator.state.value.on) {
                        close()
                        toast.error(outcome.message)
                    } else {
                        fail(outcome.message)
                    }
                }
            }
        }
    }

    /** Never `unlock()` here: with sync off that would start joining. */
    private fun checkForBackups(passphrase: String, thenBackUp: Boolean) = act {
        if (!matchesSyncedData(passphrase)) return@act open(SyncDialog.SetBackupPassphrase)
        setBackupPassphrase(passphrase)
        close()
        if (thenBackUp) container.backupAfterUnlock() else toast.success("Cloud backup unlocked for this session")
    }

    fun encryptWithSyncPassphrase(passphrase: String) = act {
        if (!matchesSyncedData(passphrase)) return@act open(SyncDialog.SetBackupPassphrase)
        setBackupPassphrase(passphrase)
        close()
        toast.success("Cloud backups are now encrypted")
    }

    fun setNewBackupPassphrase(passphrase: String, confirmation: String) {
        val problem = newPassphraseProblem(passphrase, confirmation)
        if (problem != null) return fail(problem)
        act {
            setBackupPassphrase(passphrase)
            close()
            toast.success("Cloud backups are now encrypted")
        }
    }

    // ---- Join, deletions --------------------------------------------------------------------

    fun showCombine(combining: Boolean) = _dialog.update { state ->
        val join = state?.dialog as? SyncDialog.Join
        if (state == null || join == null || state.busy) state else SyncDialogState(join.copy(combining = combining))
    }

    fun join(mode: String) {
        val userId = container.auth.current.user?.id
        act({ error ->
            // Linked, but with the choice not yet taken effect, is not joined: the question stays.
            val status = runCatching { sync.engine.status() }.getOrNull()
            coordinator.refresh()
            if (status != null && status.on && !status.joining) {
                linkedToCloud(userId)
                close()
                toast.error(syncErrorMessage(error))
            } else {
                fail(syncErrorMessage(error))
            }
        }) {
            val result = coordinator.perform {
                val first = sync.engine.join(mode)
                // A join that died half-way asks once more before it can be answered.
                if (first is SyncResult.Join) sync.engine.join(mode) else first
            }
            close()
            coordinator.refresh()
            if (coordinator.state.value.on) linkedToCloud(userId)
            if (result is SyncResult.Ok) toast.success("Sync is on")
        }
    }

    /** The first backup of a device that joined must not ask about the account's existing one. */
    fun linkedToCloud(userId: Int?) {
        container.auth.markCloudLinked(userId)
        container.dismissCloudConflict()
    }

    /** "Not now": sync stays off on this device. */
    fun notNow() = act {
        coordinator.turnOff()
        close()
    }

    fun answerDeletions(delete: Boolean) = act {
        val keys = (_dialog.value?.dialog as? SyncDialog.Deletions)?.keys.orEmpty()
        when (val result = coordinator.perform { sync.engine.confirmDeletions(if (delete) "delete" else "restore", keys) }) {
            is SyncResult.ConfirmDeletions -> open(SyncDialog.Deletions(result.collections, result.count, result.keys))
            is SyncResult.Ok -> {
                close()
                toast.success(if (delete) "Deletions synced" else "Records brought back")
            }
            else -> close()
        }
    }

    // ---- Change passphrase, reset -----------------------------------------------------------

    fun changePassphrase(current: String, next: String, confirmation: String) {
        val problem = newPassphraseProblem(next, confirmation)
        if (problem != null) return fail(problem)
        act({ error ->
            fail(
                when {
                    (error as? SyncHttpException)?.status == 409 ->
                        "The passphrase was just changed on another device. Try again with that one."
                    error is IOException ->
                        "Couldn't confirm the change. If the current passphrase stops working, use the new one."
                    else -> syncErrorMessage(error)
                },
            )
        }) {
            coordinator.perform { sync.engine.changePassphrase(current, next) }
            moveBackupsTo(next)
            close()
            toast.success("Passphrase changed")
        }
    }

    fun resetSync(passphrase: String, confirmation: String) {
        val problem = newPassphraseProblem(passphrase, confirmation)
        if (problem != null) return fail(problem)
        val gone = "The old synced data was deleted, but sync couldn't be turned on again. Turn on sync to finish."
        var before: String? = null
        act({ error ->
            if (!isLinked()) return@act fail(gone)
            // Linked to the new copy already, if there is one under another key that this passphrase
            // opens. The old copy may open with it too, and then nothing was reset.
            val state = runCatching { sync.transport.getState() }.getOrNull()
            if (state != null && state.keyId != before && runCatching { matchesSyncedData(passphrase) }.getOrDefault(false)) {
                moveBackupsTo(passphrase)
                close()
            } else {
                fail(syncErrorMessage(error))
            }
        }) {
            before = sync.linkedKeyId()
            when (val result = coordinator.perform { sync.engine.resetSync(passphrase) }) {
                is SyncResult.Ok, is SyncResult.ConfirmDeletions -> {
                    moveBackupsTo(passphrase)
                    close()
                    toast.success("Sync was reset")
                }
                // Nothing was deleted in these.
                is SyncResult.Join -> open(SyncDialog.Join(result.preview))
                SyncResult.KeyChanged, SyncResult.Locked, SyncResult.Update, SyncResult.Off,
                SyncResult.SignedOut, SyncResult.Aborted,
                -> close()
                SyncResult.Exists -> open(SyncDialog.Enter(ALREADY_SET_UP))
                SyncResult.Storage -> if (isLinked()) close() else fail(gone)
                else -> if (isLinked()) {
                    moveBackupsTo(passphrase)
                    close()
                } else {
                    fail(gone)
                }
            }
        }
    }

    // ---- This device or every device --------------------------------------------------------

    /** Runs [action] at once with sync off; with it on, asks first where it should apply. */
    fun whereToApply(action: suspend () -> Unit) {
        scope.launch {
            coordinator.refresh()
            // A ledger still carrying a link counts too (web `isSyncOn`).
            val on = coordinator.state.value.on || container.financeStore.current.syncLink != null
            if (on) open(SyncDialog.ApplyWhere(action)) else action()
        }
    }

    fun apply(thisDeviceOnly: Boolean) {
        val dialog = _dialog.value?.dialog as? SyncDialog.ApplyWhere ?: return
        act {
            if (thisDeviceOnly) coordinator.turnOff()
            close()
            dialog.action()
        }
    }

    // ---- Passphrases ------------------------------------------------------------------------

    private fun newPassphraseProblem(passphrase: String, confirmation: String): String? = when {
        passphrase.length < 8 -> "Use at least 8 characters"
        passphrase != confirmation -> "Those didn't match. Try again."
        else -> null
    }

    private suspend fun isBackupPassphrase(passphrase: String): Boolean {
        val config = container.backupCrypto.current.config ?: return false
        return withContext(Dispatchers.Default) {
            val key = deriveEncryptionKey(passphrase, config.salt, config.iterations)
            verifyPassphraseAgainstConfig(key, config.verifierIv, config.verifierCiphertext)
        }
    }

    /** Checks against the synced data. False when there is none; throws when the passphrase is wrong. */
    private suspend fun matchesSyncedData(passphrase: String): Boolean {
        val state = sync.transport.getState() ?: return false
        val userId = container.auth.current.user?.id ?: return false
        withContext(Dispatchers.Default) {
            val userKey = deriveUserKey(passphrase, state.salt, state.iterations)
            try {
                unwrapSyncKey(userKey, state.wrappedKey, userId, state.keyId)
            } catch (_: Exception) {
                throw WrongPassphraseError()
            }
        }
        return true
    }

    private suspend fun latestBackupEncrypted(): Boolean = try {
        val token = container.auth.current.token.orEmpty()
        decodeEnvelope(AutoBackup.fetchLatestRaw(container.api, token)) != null
    } catch (error: CancellationException) {
        throw error
    } catch (_: Exception) {
        false
    }

    /** "After any success": where backups are encrypted, they take the passphrase of sync. */
    private suspend fun takePassphraseForBackups(passphrase: String) {
        if (container.backupCrypto.current.config?.enabled == true || latestBackupEncrypted()) setBackupPassphrase(passphrase)
    }

    /**
     * After sync's passphrase was set or changed: backups that are encrypted here move to it. This
     * never turns that on. If it can't be done, backups stop until the passphrase is entered again;
     * sync itself has already changed, so nothing is thrown.
     */
    private suspend fun moveBackupsTo(passphrase: String) {
        if (container.backupCrypto.current.config?.enabled != true) return
        try {
            setBackupPassphrase(passphrase)
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            container.backupCrypto.markPassphraseChanged()
        }
    }

    /** Encrypts backups with [passphrase] from now on. Keeps the salt when it is already the one. */
    private suspend fun setBackupPassphrase(passphrase: String) {
        val config = container.backupCrypto.current.config
        if (config?.enabled == true) {
            val (key, same) = withContext(Dispatchers.Default) {
                val derived = deriveEncryptionKey(passphrase, config.salt, config.iterations)
                derived to verifyPassphraseAgainstConfig(derived, config.verifierIv, config.verifierCiphertext)
            }
            if (same) {
                container.backupCrypto.setConfig(config)
                container.backupCrypto.setSessionKey(key, config.salt)
                return
            }
        }
        val salt = generateBackupSalt()
        val (key, verifier) = withContext(Dispatchers.Default) {
            val derived = deriveEncryptionKey(passphrase, salt, BACKUP_KEY_ITERATIONS)
            derived to createVerifier(derived)
        }
        container.backupCrypto.setConfig(
            BackupCryptoConfig(
                enabled = true,
                salt = salt,
                iterations = BACKUP_KEY_ITERATIONS,
                verifierIv = verifier.iv,
                verifierCiphertext = verifier.ciphertext,
                createdAt = nowInstant().toIso(),
            ),
        )
        container.backupCrypto.setSessionKey(key, salt)
    }
}

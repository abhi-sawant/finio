package com.slowatcoding.finio.ui.screens.settings

import com.slowatcoding.finio.core.backup.hasBackupData
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.slowatcoding.finio.core.util.getErrorMessage
import com.slowatcoding.finio.di.appContainer
import com.slowatcoding.finio.platform.backup.AutoBackup
import com.slowatcoding.finio.platform.backup.CloudConflictError
import com.slowatcoding.finio.platform.backup.CloudConflictKind
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.toast
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Port of web/src/components/CloudConflictDialog.tsx: asks before a cloud upload that could cost
 * the user something — a new device's first backup over one the account already holds, or a
 * readable backup where the others are encrypted. Raised by `AutoBackup.uploadBackup`; nothing is
 * sent until the user chooses.
 *
 * Hosted from `FinioRoot`'s unlocked branch, so it can never draw over the lock screen.
 */
@Composable
fun CloudConflictDialog() {
    val container = appContainer()
    val conflict by container.cloudConflict.collectAsStateWithLifecycle()
    var preview by remember { mutableStateOf<ImportPreview?>(null) }

    preview?.let { p -> ImportPreviewDialog(p, onDismiss = { preview = null }) }

    val current = conflict ?: return
    val state by collectFinanceState()
    val hasData = state.hasBackupData()
    val scope = rememberCoroutineScope()

    // Restoring turned out to need the passphrase of an encrypted backup.
    var restoreLocked by remember { mutableStateOf(false) }
    var passphrase by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    val encrypted = current.kind == CloudConflictKind.Encrypted
    val askPassphrase = encrypted || restoreLocked

    fun dismiss() = container.dismissCloudConflict()

    /** Runs one choice. A [CloudConflictError] means the next question is already showing. */
    fun run(action: suspend () -> Unit) {
        if (busy) return
        busy = true
        error = null
        scope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (_: PassphraseRequiredError) {
                restoreLocked = true
            } catch (_: CloudConflictError) {
                // Still open, now with the new question.
            } catch (e: Exception) {
                error = getErrorMessage(e, "Something went wrong. Please try again.")
            } finally {
                busy = false
            }
        }
    }

    fun restore() = run {
        val backup = CloudRestore.fetchCloudBackup(container, null, passphrase.ifEmpty { null })
        dismiss()
        preview = ImportPreview(backup, "Latest cloud backup", fromCloud = true)
    }

    suspend fun upload(replaceCloud: Boolean) {
        withContext(Dispatchers.IO) {
            AutoBackup.uploadBackup(
                container.backupDataSource,
                container.cloudBackupSession,
                container.api,
                replaceCloud = replaceCloud,
            )
        }
        dismiss()
        toast.success("Cloud backup complete")
    }

    fun keepDevice() = run {
        if (hasData) {
            upload(replaceCloud = true)
        } else {
            // Nothing to upload yet; later backups may go ahead without asking again.
            container.auth.markCloudLinked(container.auth.current.user?.id)
            dismiss()
        }
    }

    fun submitPassphrase() {
        if (passphrase.isEmpty()) return
        if (restoreLocked) return restore()
        run {
            CloudRestore.adoptCloudEncryption(container, passphrase)
            upload(current.replaceCloud)
        }
    }

    fun uploadReadable() = run {
        CloudRestore.declineCloudEncryption(container)
        upload(current.replaceCloud)
    }

    SecretDialogShell(
        onDismissRequest = { if (!busy) dismiss() },
        title = when {
            restoreLocked -> "Enter backup passphrase"
            encrypted -> "Your cloud backups are encrypted"
            else -> "This account already has a backup"
        },
        description = when {
            restoreLocked ->
                "This backup is encrypted. Enter the passphrase it was encrypted with to restore it."
            encrypted ->
                "Enter the passphrase you set on your other device, so backups from this one are encrypted too. " +
                    "Nothing has been uploaded yet."
            hasData ->
                "Nothing has been uploaded from this device yet. Restore the backup, or keep what is on this " +
                    "device and back that up instead. If a backup was already made today, it will be replaced; " +
                    "earlier days stay in Backup history."
            else -> "Restore it to this device, or start fresh here. The backup stays in Backup history."
        },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (askPassphrase) {
                PassphraseForm(
                    value = passphrase,
                    onValueChange = {
                        error = null
                        passphrase = it
                    },
                    placeholder = "Passphrase",
                    error = error,
                    busy = busy,
                    buttonLabel = when {
                        busy -> "Checking…"
                        restoreLocked -> "Continue"
                        else -> "Encrypt & back up"
                    },
                    focusKey = Unit,
                    onSubmit = ::submitPassphrase,
                )
            } else {
                SecretDialogError(error)
                FinioButton(
                    if (busy) "Please wait…" else "Restore the backup",
                    onClick = { restore() },
                    enabled = !busy,
                    size = ButtonSize.Lg,
                    modifier = Modifier.fillMaxWidth(),
                )
                FinioButton(
                    if (hasData) "Keep this device’s data" else "Start fresh",
                    onClick = { keepDevice() },
                    enabled = !busy,
                    variant = ButtonVariant.Secondary,
                    size = ButtonSize.Lg,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (encrypted && !restoreLocked) {
                FinioButton(
                    "Back up without encryption",
                    onClick = { uploadReadable() },
                    enabled = !busy,
                    variant = ButtonVariant.Secondary,
                    size = ButtonSize.Lg,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            FinioButton(
                "Not now",
                onClick = { dismiss() },
                enabled = !busy,
                variant = ButtonVariant.Ghost,
                size = ButtonSize.Lg,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

package com.slowatcoding.finio.ui.screens.settings

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.slowatcoding.finio.core.crypto.deriveEncryptionKey
import com.slowatcoding.finio.core.crypto.verifyPassphraseAgainstConfig
import com.slowatcoding.finio.di.appContainer
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FinioButton
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Port of web/src/components/BackupUnlockPrompt.tsx: greets the user with the backup-passphrase
 * prompt on the first foreground pass of each day, then uploads the cloud backup the moment they
 * unlock — no second tap.
 *
 * Why: the derived key is memory-only, so every process start is locked and the silent daily
 * upload skips; without this, encrypted users quietly stop backing up. Dismissing is fine — the
 * Settings "Cloud backup locked" row remains and the prompt won't return until tomorrow.
 *
 * Hosted once from `FinioRoot`'s unlocked branch (like [UnhidePinDialogs]) so it can never draw
 * over the lock screen. The decision lives in `AppContainer.maybePromptBackupUnlock`.
 */
@Composable
fun BackupUnlockDialog() {
    val container = appContainer()
    val open by container.backupUnlockPrompt.collectAsStateWithLifecycle()
    val syncDialog by container.sync.flows.dialog.collectAsStateWithLifecycle()
    // Never over a sync dialog.
    if (!open || syncDialog != null) return

    val scope = rememberCoroutineScope()
    var passphrase by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun close() = container.dismissBackupUnlockPrompt()

    fun submit() {
        if (busy || passphrase.isEmpty()) return
        val config = container.backupCrypto.current.config
        if (config == null || !config.enabled) {
            close()
            return
        }
        val entry = passphrase
        error = null
        busy = true
        scope.launch {
            val (key, ok) = withContext(Dispatchers.Default) {
                val k = deriveEncryptionKey(entry, config.salt, config.iterations)
                k to verifyPassphraseAgainstConfig(k, config.verifierIv, config.verifierCiphertext)
            }
            busy = false
            if (!ok) {
                error = "Incorrect passphrase"
                passphrase = ""
                return@launch
            }
            container.backupCrypto.setSessionKey(key, config.salt)
            close()
            // Unlocked — back up right away. The key stays cached whatever happens to the upload.
            container.backupAfterUnlock()
        }
    }

    SecretDialogShell(
        onDismissRequest = { if (!busy) close() },
        title = "Back up to the cloud",
        description = "Enter your backup passphrase to unlock encrypted backups. " +
            "Finio will back up your data as soon as you do.",
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PassphraseForm(
                value = passphrase,
                onValueChange = {
                    if (error != null) error = null
                    passphrase = it
                },
                placeholder = "Passphrase",
                error = error,
                busy = busy,
                buttonLabel = if (busy) "Unlocking…" else "Unlock & back up",
                focusKey = Unit,
                onSubmit = ::submit,
            )
            FinioButton(
                "Not now",
                onClick = { close() },
                variant = ButtonVariant.Ghost,
                size = ButtonSize.Lg,
                enabled = !busy,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

package com.slowatcoding.finio.ui.screens.onboarding

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.sync.SyncResult
import com.slowatcoding.finio.core.util.greetingName
import com.slowatcoding.finio.di.appContainer
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.screens.settings.SecretDialogError
import com.slowatcoding.finio.ui.screens.sync.ENTER_TEXT
import com.slowatcoding.finio.ui.screens.sync.EnterOutcome
import com.slowatcoding.finio.ui.screens.sync.FORGOT_TEXT
import com.slowatcoding.finio.ui.screens.sync.SyncPasswordField
import com.slowatcoding.finio.ui.screens.sync.syncErrorMessage
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private const val NOT_SET_UP = "Sync isn't turned on for this account. Turn it on under Settings, Cloud account " +
    "on your other device, then try again."

/**
 * "I use Finio on another device" (spec/sync-ui.md, Onboarding): sign in, then the passphrase, and the
 * data downloads. No account is made, and only the name and `onboardedAt` are written: the month and
 * week start and the tracking mode come with the data.
 */
@Composable
internal fun AnotherDeviceStep(name: String, onSignIn: () -> Unit, onBack: () -> Unit) {
    val container = appContainer()
    val sync = container.sync
    val auth by container.auth.state.collectAsStateWithLifecycle()
    val syncState by sync.coordinator.state.collectAsStateWithLifecycle()
    val pulling by sync.pulling.collectAsStateWithLifecycle()

    var hasSyncedData by rememberSaveable { mutableStateOf(false) }
    var notSetUp by rememberSaveable { mutableStateOf(false) }
    var passphrase by remember { mutableStateOf("") }
    var forgot by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    // A download outlives a rotation, which forgets [busy]; the run itself is still known.
    val working = busy || syncState.running
    // Leaving half-way would turn sync off under the download.
    BackHandler(enabled = working) {}

    fun complete() {
        container.financeStore.updateSettings {
            // This path asks no name of its own, and the name is not synced.
            it.copy(userName = greetingName(name, container.auth.current.user?.name), onboardedAt = it.onboardedAt ?: nowInstant().toIso())
        }
        sync.flows.linkedToCloud(container.auth.current.user?.id)
    }

    // Also when a later run gets through, after one that failed here.
    LaunchedEffect(syncState.fileOn, syncState.result) {
        if (syncState.fileOn && syncState.result is SyncResult.Ok) complete()
    }

    fun read() {
        if (busy) return
        busy = true
        error = null
        container.scope.launch {
            try {
                val found = sync.transport.getState() != null
                hasSyncedData = found
                notSetUp = !found
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = syncErrorMessage(e)
            } finally {
                busy = false
            }
        }
    }

    fun enter() {
        if (busy || passphrase.isEmpty()) return
        busy = true
        error = null
        sync.resetPulling()
        // The container's scope: the download goes on if this screen is left.
        container.scope.launch {
            try {
                var outcome = sync.flows.addThisDevice(passphrase)
                if (outcome is EnterOutcome.Choose) outcome = sync.flows.combine()
                when (outcome) {
                    EnterOutcome.Synced -> complete()
                    is EnterOutcome.Choose -> Unit
                    is EnterOutcome.Waiting -> when (outcome.result) {
                        SyncResult.Update -> error = "Update Finio to keep syncing"
                        SyncResult.Removed -> {
                            hasSyncedData = false
                            notSetUp = true
                        }
                        SyncResult.Storage -> error = "Couldn't save on this device"
                        else -> error = "Something went wrong. Please try again."
                    }
                    is EnterOutcome.Failed -> error = outcome.message
                }
            } finally {
                busy = false
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        when {
            // An expired session is signed in again from the same button.
            !auth.isSignedIn || auth.sessionExpired -> FinioButton(
                "Sign in to the cloud",
                onClick = onSignIn,
                modifier = Modifier.fillMaxWidth(),
                size = ButtonSize.Lg,
                leadingIcon = LucideIcons.Cloud,
            )

            !hasSyncedData -> {
                if (notSetUp) Text(NOT_SET_UP, style = FinioType.body, color = FinioTheme.colors.foreground)
                SecretDialogError(error)
                FinioButton(
                    if (notSetUp) "Try again" else "Continue",
                    onClick = ::read,
                    modifier = Modifier.fillMaxWidth(),
                    size = ButtonSize.Lg,
                    enabled = !busy,
                )
            }

            else -> {
                Text(ENTER_TEXT, style = FinioType.caption, color = FinioTheme.colors.mutedForeground)
                SyncPasswordField("Passphrase", passphrase, !busy, { passphrase = it; error = null }, onDone = ::enter)
                FinioButton(
                    "Forgot passphrase?",
                    onClick = { forgot = true },
                    variant = ButtonVariant.Link,
                    size = ButtonSize.Sm,
                    enabled = !busy,
                )
                if (forgot) Text(FORGOT_TEXT, style = FinioType.caption, color = FinioTheme.colors.mutedForeground)
                SecretDialogError(error)
                FinioButton(
                    when {
                        !busy -> "Continue"
                        pulling -> "Syncing…"
                        else -> "Checking…"
                    },
                    onClick = ::enter,
                    modifier = Modifier.fillMaxWidth(),
                    size = ButtonSize.Lg,
                    enabled = !busy && passphrase.isNotEmpty(),
                )
            }
        }
        FinioButton("Back", onClick = onBack, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = LucideIcons.ArrowLeft, enabled = !working)
    }
}

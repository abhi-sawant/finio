package com.slowatcoding.finio.ui.screens.sync

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.slowatcoding.finio.di.appContainer
import com.slowatcoding.finio.platform.sync.SyncStateButton
import com.slowatcoding.finio.platform.sync.counted
import com.slowatcoding.finio.platform.sync.syncStatusView
import com.slowatcoding.finio.core.sync.SyncResult
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.LocalConfirm
import com.slowatcoding.finio.ui.components.toast
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.screens.settings.RowTone
import com.slowatcoding.finio.ui.screens.settings.SettingsRow
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant

/** The "Sync" section under the cloud account (spec/sync-ui.md sections 1 to 3). */
@Composable
fun SyncSection(nav: FinioNavigator) {
    val container = appContainer()
    val sync = container.sync
    val auth by container.auth.state.collectAsStateWithLifecycle()
    val state by sync.coordinator.state.collectAsStateWithLifecycle()
    val available by sync.availability.state.collectAsStateWithLifecycle()
    val checking by sync.flows.checking.collectAsStateWithLifecycle()
    val confirm = LocalConfirm.current
    val scope = rememberCoroutineScope()

    DisposableEffect(sync) {
        sync.cloudPageOpen = true
        onDispose { sync.cloudPageOpen = false }
    }
    LaunchedEffect(auth.token) {
        sync.availability.refresh()
        if (auth.isSignedIn) sync.coordinator.refresh()
    }
    // "{n} min ago" moves on.
    var now by remember { mutableStateOf(Instant.now()) }
    LaunchedEffect(state.syncedAt, state.running) {
        while (true) {
            now = Instant.now()
            delay(60_000)
        }
    }

    val signedIn = auth.isSignedIn
    val linked = signedIn && (state.on || state.result is SyncResult.Join)
    if (!linked && available != true) return

    fun turnOff() {
        scope.launch {
            val waiting = if (state.pending > 0) "${counted(state.pending, "change")} ${if (state.pending == 1) "hasn't" else "haven't"} synced yet. " else ""
            val confirmed = confirm.confirm(
                title = "Turn off sync on this device?",
                description = waiting +
                    "Your data stays on this device. Your other devices keep syncing, and the synced data stays on the server.",
                confirmLabel = "Turn off",
            )
            if (confirmed) {
                try {
                    sync.coordinator.turnOff()
                    toast.success("Sync is off on this device")
                } catch (e: Exception) {
                    toast.error(syncErrorMessage(e))
                }
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Sync", Modifier.semantics { heading() }, style = FinioType.bodyMedium, color = FinioTheme.colors.foreground)
        FinioCard(contentPadding = PaddingValues(0.dp)) {
            when {
                !signedIn -> SettingsRow(
                    LucideIcons.Repeat,
                    "Sync between your devices",
                    subtitle = "Sign in to use sync.",
                    chevron = true,
                    onClick = { nav.navigate(Routes.Login) },
                )

                !linked -> SettingsRow(
                    LucideIcons.Repeat,
                    "Turn on sync",
                    subtitle = if (checking) "Checking…" else "Keep your devices up to date. Always encrypted.",
                    enabled = !checking,
                    onClick = sync.flows::turnOn,
                )

                else -> {
                    val view = syncStatusView(
                        if (available == false) state.copy(noServer = true) else state,
                        auth.sessionExpired,
                        now,
                    )
                    Row(
                        Modifier.fillMaxWidth().padding(16.dp).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(LucideIcons.Repeat, null, Modifier.size(18.dp), tint = FinioTheme.colors.mutedForeground)
                        Column(Modifier.weight(1f)) {
                            Text(view.title, style = FinioType.bodyMedium, color = FinioTheme.colors.foreground)
                            view.detail?.let { Text(it, style = FinioType.caption, color = FinioTheme.colors.mutedForeground) }
                        }
                    }
                    view.button?.let { button ->
                        FinioButton(
                            if (button == SyncStateButton.TurnOnAgain && checking) "Checking…" else button.label,
                            onClick = {
                                if (button == SyncStateButton.SignIn) nav.navigate(Routes.Login) else sync.flows.resolve()
                            },
                            modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, bottom = 16.dp),
                            size = ButtonSize.Lg,
                            enabled = !checking,
                        )
                    }
                    if (view.syncNow) {
                        FinioDivider()
                        SettingsRow(
                            LucideIcons.RotateCcw,
                            "Sync now",
                            onClick = { sync.coordinator.request(com.slowatcoding.finio.platform.sync.SyncTrigger.Manual) },
                        )
                    }
                    if (!view.noServer && state.conflicts.isNotEmpty()) {
                        FinioDivider()
                        SettingsRow(
                            LucideIcons.ArrowLeftRight,
                            "Changed on both devices",
                            subtitle = counted(state.conflicts.size, "record"),
                            chevron = true,
                            onClick = { sync.flows.open(SyncDialog.Records(tooLarge = false)) },
                        )
                    }
                    if (!view.noServer && state.tooLarge.isNotEmpty()) {
                        val n = state.tooLarge.size
                        FinioDivider()
                        SettingsRow(
                            LucideIcons.TriangleAlert,
                            "Too large to sync",
                            subtitle = "${counted(n, "record")} ${if (n == 1) "stays" else "stay"} on this device only.",
                            tone = RowTone.Warning,
                            chevron = true,
                            onClick = { sync.flows.open(SyncDialog.Records(tooLarge = true)) },
                        )
                    }
                    if (view.passphrase) {
                        FinioDivider()
                        SettingsRow(
                            LucideIcons.KeyRound,
                            "Change passphrase",
                            chevron = true,
                            onClick = { sync.flows.open(SyncDialog.ChangePassphrase) },
                        )
                    }
                    FinioDivider()
                    SettingsRow(LucideIcons.LogOut, "Turn off on this device", onClick = ::turnOff)
                    if (view.passphrase) {
                        FinioDivider()
                        SettingsRow(
                            LucideIcons.Trash2,
                            "Reset sync",
                            tone = RowTone.Destructive,
                            onClick = { sync.flows.open(SyncDialog.Reset) },
                        )
                    }
                }
            }
        }
    }
}

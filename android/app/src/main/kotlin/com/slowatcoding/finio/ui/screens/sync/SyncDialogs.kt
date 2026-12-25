package com.slowatcoding.finio.ui.screens.sync

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.importing.ImportEntity
import com.slowatcoding.finio.di.appContainer
import com.slowatcoding.finio.platform.sync.collectionLabel
import com.slowatcoding.finio.platform.sync.collectionList
import com.slowatcoding.finio.platform.sync.counted
import com.slowatcoding.finio.platform.sync.recordName
import com.slowatcoding.finio.platform.sync.recordType
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCheckbox
import com.slowatcoding.finio.ui.components.FinioDialog
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.FinioTextField
import com.slowatcoding.finio.ui.navigation.LocalFinioNavigator
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.screens.settings.SecretDialogError
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType

/**
 * Every sync dialog (spec/sync-ui.md section 5), hosted once by `FinioRoot` in the app and in
 * onboarding, never over the lock screen. What is open lives in [SyncFlows]; typed passphrases live
 * only here, so a lock drops them.
 */
@Composable
fun SyncDialogs() {
    val container = appContainer()
    val flows = container.sync.flows
    val state by flows.dialog.collectAsStateWithLifecycle()
    val current = state ?: return
    val pulling by container.sync.pulling.collectAsStateWithLifecycle()

    // A new dialog starts with empty fields.
    key(current.dialog::class) {
        when (val dialog = current.dialog) {
            is SyncDialog.TurnOn -> TurnOnDialog(flows, current, dialog)
            is SyncDialog.Enter -> EnterDialog(flows, current, dialog, pulling)
            is SyncDialog.Join -> JoinDialog(flows, current, dialog)
            is SyncDialog.Deletions -> DeletionsDialog(flows, current, dialog)
            is SyncDialog.Records -> RecordsDialog(flows, dialog)
            SyncDialog.ChangePassphrase -> ChangePassphraseDialog(flows, current)
            SyncDialog.Reset -> ResetDialog(flows, current)
            is SyncDialog.ApplyWhere -> ApplyWhereDialog(flows, current)
            is SyncDialog.DeleteReadable -> DeleteReadableDialog(flows, current, dialog)
            SyncDialog.BackupWithSyncPassphrase -> BackupWithSyncDialog(flows, current)
            SyncDialog.SetBackupPassphrase -> SetBackupPassphraseDialog(flows, current)
        }
    }
}

/** A dialog that cannot be dismissed while it works. */
@Composable
private fun Shell(
    flows: SyncFlows,
    state: SyncDialogState,
    title: String,
    description: String? = null,
    content: @Composable () -> Unit,
) {
    FinioDialog(
        onDismissRequest = { if (!state.busy) flows.close() },
        title = title,
        description = description,
        showCloseButton = !state.busy,
        dismissOnScrimClick = !state.busy,
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { content() }
    }
}

@Composable
internal fun SyncPasswordField(
    label: String,
    value: String,
    enabled: Boolean,
    onValueChange: (String) -> Unit,
    last: Boolean = true,
    onDone: () -> Unit = {},
) {
    Column {
        Text(label, Modifier.padding(bottom = 6.dp), style = FinioType.label, color = FinioTheme.colors.foreground)
        FinioTextField(
            value = value,
            onValueChange = onValueChange,
            enabled = enabled,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Password,
                imeAction = if (last) ImeAction.Done else ImeAction.Next,
                autoCorrectEnabled = false,
            ),
            keyboardActions = if (last) KeyboardActions(onDone = { onDone() }) else KeyboardActions.Default,
        )
    }
}

@Composable
private fun Wide(
    text: String,
    onClick: () -> Unit,
    enabled: Boolean,
    variant: ButtonVariant = ButtonVariant.Default,
) {
    FinioButton(text, onClick = onClick, enabled = enabled, variant = variant, size = ButtonSize.Lg, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun Note(text: String) {
    Text(text, style = FinioType.caption, color = FinioTheme.colors.mutedForeground)
}

@Composable
private fun TurnOnDialog(flows: SyncFlows, state: SyncDialogState, dialog: SyncDialog.TurnOn) {
    var passphrase by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    var encrypt by remember { mutableStateOf(true) }
    val ready = !state.busy && passphrase.isNotEmpty() && (dialog.backupPassphrase || confirmation.isNotEmpty())
    fun submit() {
        if (ready) flows.setUp(passphrase, confirmation, encrypt)
    }
    Shell(
        flows,
        state,
        "Turn on sync",
        if (dialog.backupPassphrase) {
            "Sync uses your backup passphrase. It is never sent to the server."
        } else {
            "Choose a passphrase. You need it on every device, and it can't be recovered if you forget it."
        },
    ) {
        SyncPasswordField(
            if (dialog.backupPassphrase) "Backup passphrase" else "Passphrase",
            passphrase,
            !state.busy,
            { passphrase = it; flows.clearError() },
            last = dialog.backupPassphrase,
            onDone = ::submit,
        )
        if (!dialog.backupPassphrase) {
            SyncPasswordField("Confirm passphrase", confirmation, !state.busy, { confirmation = it; flows.clearError() }, onDone = ::submit)
            Row(
                Modifier.fillMaxWidth().clickable(enabled = !state.busy, role = Role.Checkbox) { encrypt = !encrypt },
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                FinioCheckbox(checked = encrypt, onCheckedChange = { if (!state.busy) encrypt = it })
                Text("Also encrypt cloud backups with it", style = FinioType.body, color = FinioTheme.colors.foreground)
            }
            if (dialog.latestEncrypted) Note("Your cloud backups are encrypted. Use the same passphrase to have one for both.")
        }
        SecretDialogError(state.error)
        Wide(if (state.busy) "Turning on…" else "Turn on sync", ::submit, ready)
    }
}

internal const val FORGOT_TEXT = "On a device that is still syncing, open Settings, Cloud account and choose Reset sync. " +
    "If no device is syncing, you can only delete the cloud account, which also deletes its backups."

@Composable
private fun EnterDialog(flows: SyncFlows, state: SyncDialogState, dialog: SyncDialog.Enter, pulling: Boolean) {
    var passphrase by remember { mutableStateOf("") }
    var forgot by remember { mutableStateOf(false) }
    val ready = !state.busy && passphrase.isNotEmpty()
    fun submit() {
        if (ready) flows.enter(passphrase)
    }
    Shell(flows, state, "Enter your passphrase", dialog.text) {
        SyncPasswordField("Passphrase", passphrase, !state.busy, { passphrase = it; flows.clearError() }, onDone = ::submit)
        FinioButton(
            "Forgot passphrase?",
            onClick = { forgot = true },
            variant = ButtonVariant.Link,
            size = ButtonSize.Sm,
            enabled = !state.busy,
        )
        if (forgot) Note(FORGOT_TEXT)
        SecretDialogError(state.error)
        Wide(
            when {
                !state.busy -> "Continue"
                pulling -> "Syncing…"
                else -> "Checking…"
            },
            ::submit,
            ready,
        )
    }
}

@Composable
private fun JoinDialog(flows: SyncFlows, state: SyncDialogState, dialog: SyncDialog.Join) {
    FinioDialog(
        // Back means "Not now"; a tap outside does nothing.
        onDismissRequest = { flows.notNow() },
        title = if (dialog.combining) "Combine both" else "This device has its own data",
        description = if (dialog.combining) null else "Choose what to do with it.",
        showCloseButton = false,
        dismissOnScrimClick = false,
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (!dialog.combining) {
                Wide(if (state.busy) "Syncing…" else "Use the synced data", { flows.join("use") }, !state.busy)
                Note("Recommended. What is on this device is replaced. A copy is kept, and you can undo from Backup & data.")
                SecretDialogError(state.error)
                Wide("Combine both", { flows.showCombine(true) }, !state.busy, ButtonVariant.Secondary)
                Wide("Not now", { flows.notNow() }, !state.busy, ButtonVariant.Ghost)
            } else {
                val preview = dialog.preview
                Column {
                    CountRow("", "This device", "Synced data", header = true)
                    ImportEntity.entries.forEach { entity ->
                        val local = preview.local[entity.key] ?: 0
                        val synced = preview.synced[entity.key] ?: 0
                        if (local == 0 && synced == 0) return@forEach
                        FinioDivider()
                        CountRow(collectionLabel(entity.key), local.toString(), synced.toString())
                    }
                }
                Note("Nothing is removed. Accounts with the same name stay separate.")
                val n = preview.duplicates
                if (n > 0) {
                    Text(
                        "${counted(n, "transaction")} on this device ${if (n == 1) "looks like one" else "look like ones"} " +
                            "already synced. ${if (n == 1) "It" else "They"} will appear twice.",
                        style = FinioType.label,
                        color = FinioTheme.colors.warning,
                    )
                }
                SecretDialogError(state.error)
                Wide(if (state.busy) "Syncing…" else "Combine", { flows.join("combine") }, !state.busy)
                Wide("Back", { flows.showCombine(false) }, !state.busy, ButtonVariant.Ghost)
            }
        }
    }
}

@Composable
private fun CountRow(label: String, local: String, synced: String, header: Boolean = false) {
    val colors = FinioTheme.colors
    val style = if (header) FinioType.label else FinioType.body
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, Modifier.weight(1.4f), style = style, color = colors.mutedForeground)
        Text(local, Modifier.weight(1f), style = style, color = colors.foreground, textAlign = TextAlign.End)
        Text(synced, Modifier.weight(1f), style = style, color = colors.foreground, textAlign = TextAlign.End)
    }
}

@Composable
private fun DeletionsDialog(flows: SyncFlows, state: SyncDialogState, dialog: SyncDialog.Deletions) {
    val n = dialog.count
    Shell(
        flows,
        state,
        "Delete on your other devices too?",
        "${counted(n, "record")} ${if (n == 1) "was" else "were"} deleted on this device: " +
            "${collectionList(dialog.collections)}. Nothing has been deleted anywhere else yet.",
    ) {
        SecretDialogError(state.error)
        Wide("Delete everywhere", { flows.answerDeletions(true) }, !state.busy, ButtonVariant.Destructive)
        Wide("Bring them back", { flows.answerDeletions(false) }, !state.busy, ButtonVariant.Secondary)
        Wide("Not now", flows::close, !state.busy, ButtonVariant.Ghost)
    }
}

private class RecordLine(val collection: String, val id: String, val at: String?)

@Composable
private fun RecordsDialog(flows: SyncFlows, dialog: SyncDialog.Records) {
    val container = appContainer()
    val syncState by container.sync.coordinator.state.collectAsStateWithLifecycle()
    val finance by collectFinanceState()
    val nav = LocalFinioNavigator.current
    val lines = if (dialog.tooLarge) {
        syncState.tooLarge.map { RecordLine(it.c, it.id, null) }
    } else {
        syncState.conflicts.sortedByDescending { it.at }.map { RecordLine(it.c, it.id, it.at) }
    }

    fun show(line: RecordLine) {
        flows.close()
        nav.navigate(
            when (line.collection) {
                "transactions" ->
                    if (finance.transactions.any { it.id == line.id }) Routes.EditTransaction(line.id) else Routes.Transactions
                "accounts" -> if (finance.accounts.any { it.id == line.id }) Routes.Account(line.id) else Routes.Accounts
                "categories" -> Routes.ManageCategories
                "labels" -> Routes.ManageLabels
                "budgets" -> Routes.Budgets
                "recurring" -> Routes.Recurring
                "templates" -> Routes.Templates
                "goals", "goalContributions" -> Routes.Goals
                "people", "debtEntries" -> Routes.Debts
                "loans", "loanPrepayments" -> Routes.Loans
                "netWorthSnapshots" -> Routes.Analytics
                else -> Routes.SettingsCategory("profile")
            },
        )
    }

    FinioDialog(
        onDismissRequest = flows::close,
        title = if (dialog.tooLarge) "Too large to sync" else "Changed on both devices",
        description = if (dialog.tooLarge) {
            "These are too big to sync and stay on this device. Shorten their notes, then sync again."
        } else {
            "The same detail was changed on two devices. The change that synced first was kept. Check these."
        },
    ) {
        Column {
            lines.forEachIndexed { i, line ->
                if (i > 0) FinioDivider()
                Column(Modifier.fillMaxWidth().clickable(role = Role.Button) { show(line) }.padding(vertical = 12.dp)) {
                    Text(recordName(finance, line.collection, line.id), style = FinioType.bodyMedium, color = FinioTheme.colors.foreground)
                    Note(recordType(line.collection) + (line.at?.let { " · ${formatShortDate(it)}" } ?: ""))
                }
            }
        }
    }
}

@Composable
private fun ChangePassphraseDialog(flows: SyncFlows, state: SyncDialogState) {
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    val ready = !state.busy && current.isNotEmpty() && next.isNotEmpty() && confirmation.isNotEmpty()
    fun submit() {
        if (ready) flows.changePassphrase(current, next, confirmation)
    }
    Shell(
        flows,
        state,
        "Change passphrase",
        "Your other devices will ask for the new passphrase before they back up again. Devices already syncing " +
            "keep syncing. To stop them, use Reset sync.",
    ) {
        SyncPasswordField("Current passphrase", current, !state.busy, { current = it; flows.clearError() }, last = false)
        SyncPasswordField("New passphrase", next, !state.busy, { next = it; flows.clearError() }, last = false)
        SyncPasswordField("Confirm new passphrase", confirmation, !state.busy, { confirmation = it; flows.clearError() }, onDone = ::submit)
        SecretDialogError(state.error)
        Wide(if (state.busy) "Changing…" else "Change passphrase", ::submit, ready)
    }
}

@Composable
private fun ResetDialog(flows: SyncFlows, state: SyncDialogState) {
    var passphrase by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    val ready = !state.busy && passphrase.isNotEmpty() && confirmation.isNotEmpty()
    fun submit() {
        if (ready) flows.resetSync(passphrase, confirmation)
    }
    Shell(
        flows,
        state,
        "Reset sync",
        "The synced data is deleted and made again from this device, with a new passphrase. Your other devices stop " +
            "syncing until you enter it on them. Use this if you forgot your passphrase, or to shut out a device.",
    ) {
        SyncPasswordField("New passphrase", passphrase, !state.busy, { passphrase = it; flows.clearError() }, last = false)
        SyncPasswordField("Confirm passphrase", confirmation, !state.busy, { confirmation = it; flows.clearError() }, onDone = ::submit)
        SecretDialogError(state.error)
        Wide(if (state.busy) "Resetting…" else "Reset sync", ::submit, ready, ButtonVariant.Destructive)
    }
}

@Composable
private fun ApplyWhereDialog(flows: SyncFlows, state: SyncDialogState) {
    Shell(
        flows,
        state,
        "Where should this apply?",
        "Sync is on, so this can change your other devices too. Finio may ask once more before many records are deleted there.",
    ) {
        Wide("This device only", { flows.apply(thisDeviceOnly = true) }, !state.busy)
        Note("Turns off sync here first.")
        SecretDialogError(state.error)
        Wide("Every device", { flows.apply(thisDeviceOnly = false) }, !state.busy, ButtonVariant.Secondary)
        Wide("Cancel", flows::close, !state.busy, ButtonVariant.Ghost)
    }
}

@Composable
private fun DeleteReadableDialog(flows: SyncFlows, state: SyncDialogState, dialog: SyncDialog.DeleteReadable) {
    val n = dialog.dates.size
    Shell(
        flows,
        state,
        "Delete readable backups?",
        if (n == 1) "1 older backup on the server is not encrypted. Delete it?"
        else "$n older backups on the server are not encrypted. Delete them?",
    ) {
        Wide("Delete", flows::deleteReadableBackups, !state.busy, ButtonVariant.Destructive)
        Wide("Keep", flows::close, !state.busy, ButtonVariant.Secondary)
    }
}

@Composable
private fun BackupWithSyncDialog(flows: SyncFlows, state: SyncDialogState) {
    var passphrase by remember { mutableStateOf("") }
    val ready = !state.busy && passphrase.isNotEmpty()
    fun submit() {
        if (ready) flows.encryptWithSyncPassphrase(passphrase)
    }
    Shell(flows, state, "Set a backup passphrase", "Backups use the same passphrase as sync.") {
        SyncPasswordField("Sync passphrase", passphrase, !state.busy, { passphrase = it; flows.clearError() }, onDone = ::submit)
        SecretDialogError(state.error)
        Wide(if (state.busy) "Checking…" else "Continue", ::submit, ready)
    }
}

@Composable
private fun SetBackupPassphraseDialog(flows: SyncFlows, state: SyncDialogState) {
    var passphrase by remember { mutableStateOf("") }
    var confirmation by remember { mutableStateOf("") }
    val ready = !state.busy && passphrase.isNotEmpty() && confirmation.isNotEmpty()
    fun submit() {
        if (ready) flows.setNewBackupPassphrase(passphrase, confirmation)
    }
    Shell(
        flows,
        state,
        "Set a backup passphrase",
        "Choose a passphrase you'll remember — it's separate from your account password and can't be recovered if lost.",
    ) {
        SyncPasswordField("Passphrase", passphrase, !state.busy, { passphrase = it; flows.clearError() }, last = false)
        SyncPasswordField("Confirm passphrase", confirmation, !state.busy, { confirmation = it; flows.clearError() }, onDone = ::submit)
        SecretDialogError(state.error)
        Wide(if (state.busy) "Saving…" else "Continue", ::submit, ready)
    }
}

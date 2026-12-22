package com.slowatcoding.finio.ui.screens.alerts

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.share.PaymentAlert
import com.slowatcoding.finio.core.share.recordedAs
import com.slowatcoding.finio.platform.alerts.NotificationAccess
import com.slowatcoding.finio.ui.common.BackButton
import com.slowatcoding.finio.ui.common.HideAmountsToggle
import com.slowatcoding.finio.ui.common.MoneyFormatter
import com.slowatcoding.finio.di.appContainer
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.common.undoToast
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.EmptyState
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioScreen
import com.slowatcoding.finio.ui.components.FormMaxWidth
import com.slowatcoding.finio.ui.components.ScreenTitle
import com.slowatcoding.finio.ui.components.SwitchField
import com.slowatcoding.finio.ui.components.toast
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType

/**
 * Route `/payment-inbox` (Android only — a web page can't read notifications): payments spotted in
 * bank, payment and SMS notifications. Nothing here is in the ledger until it is added, one by one.
 */
@Composable
fun PaymentInboxScreen(nav: FinioNavigator) {
    val inbox = appContainer().paymentAlerts
    val stored by inbox.state.collectAsStateWithLifecycle()
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val context = LocalContext.current
    val colors = FinioTheme.colors

    // Granted and taken away in the system's settings, so it is read again on every return.
    var granted by remember { mutableStateOf(NotificationAccess.isGranted(context)) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { granted = NotificationAccess.isGranted(context) }

    fun open(intent: Intent) {
        try {
            context.startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            toast.error("Open your phone's settings and search for \"notification access\"")
        }
    }

    FinioScreen(maxWidth = FormMaxWidth, header = {
        BackButton(nav)
        ScreenTitle("Payment inbox")
        HideAmountsToggle()
    }) {
        FinioCard(Modifier.fillMaxWidth()) {
            SwitchField(
                title = "Collect payment notifications",
                description = "From your bank, payment and SMS apps. Chats and emails are skipped.",
                checked = stored.enabled,
                onCheckedChange = {
                    inbox.setEnabled(it)
                    if (it && !granted) open(NotificationAccess.settingsIntent(context))
                },
                interactiveRow = true,
            )
            Text(
                "Only notifications that say money moved are kept. They stay on this phone, are never part of a backup, and nothing " +
                    "is added to Finio until you add it.",
                Modifier.padding(top = 12.dp),
                style = FinioType.caption,
                color = colors.mutedForeground,
            )
            if (stored.enabled && !granted) {
                Text(
                    "Android needs your permission first: allow Finio under Notification access.",
                    Modifier.padding(top = 12.dp),
                    style = FinioType.bodyMedium,
                    color = colors.foreground,
                )
                FinioButton(
                    "Open notification access",
                    onClick = { open(NotificationAccess.settingsIntent(context)) },
                    modifier = Modifier.padding(top = 8.dp).fillMaxWidth(),
                )
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    Text(
                        "If Android says the setting is restricted, open App info, tap the menu at the top right and choose " +
                            "\"Allow restricted settings\", then try again.",
                        Modifier.padding(top = 12.dp),
                        style = FinioType.caption,
                        color = colors.mutedForeground,
                    )
                    FinioButton(
                        "Open App info",
                        onClick = { open(NotificationAccess.appInfoIntent(context)) },
                        modifier = Modifier.padding(top = 8.dp).fillMaxWidth(),
                        variant = ButtonVariant.Outline,
                    )
                }
            }
        }

        if (stored.alerts.isEmpty()) {
            EmptyState(
                "Nothing to check",
                description = if (stored.enabled && granted) "New payments show up here as their notifications arrive."
                else "Turn this on and payments show up here as their notifications arrive.",
                icon = LucideIcons.BellRing,
            )
        }
        stored.alerts.forEach { alert ->
            val recorded = remember(alert, state.transactions) { recordedAs(alert, state.transactions) != null }
            AlertCard(
                alert,
                recorded,
                money,
                onAdd = { nav.navigate(Routes.AddTransaction.from(alert)) },
                onDismiss = {
                    inbox.remove(alert.id)
                    undoToast("Dismissed") { inbox.restore(listOf(alert)) }
                },
            )
        }
        if (stored.alerts.size > 1) {
            FinioButton(
                "Dismiss all",
                onClick = {
                    val all = stored.alerts
                    inbox.clear()
                    undoToast("Dismissed ${all.size} payments") { inbox.restore(all) }
                },
                modifier = Modifier.fillMaxWidth(),
                variant = ButtonVariant.Outline,
            )
        }
    }
}

@Composable
private fun AlertCard(alert: PaymentAlert, recorded: Boolean, money: MoneyFormatter, onAdd: () -> Unit, onDismiss: () -> Unit) {
    val colors = FinioTheme.colors
    val income = alert.type == TransactionType.Income
    FinioCard(Modifier.fillMaxWidth()) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    alert.party ?: if (income) "Money received" else "Payment",
                    style = FinioType.bodyMedium,
                    color = colors.foreground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    "${alert.appName} · ${formatShortDate(alert.day)}",
                    style = FinioType.caption,
                    color = colors.mutedForeground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                (if (income) "+" else "-") + money(alert.amount),
                style = FinioType.rowValue,
                color = if (income) colors.positive else colors.foreground,
            )
        }
        // The text names the amount, and often the balance too.
        if (!money.hidden) {
            Text(
                alert.text,
                Modifier.padding(top = 8.dp),
                style = FinioType.caption,
                color = colors.mutedForeground,
                maxLines = 4,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (recorded) {
            Row(
                Modifier.padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(LucideIcons.CircleCheck, null, Modifier.size(14.dp), tint = colors.positive)
                Text("Looks like you already recorded this", style = FinioType.label, color = colors.foreground)
            }
        }
        Row(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FinioButton(
                if (recorded) "Add anyway" else "Add",
                onClick = onAdd,
                modifier = Modifier.weight(1f),
                variant = if (recorded) ButtonVariant.Outline else ButtonVariant.Default,
            )
            FinioButton("Dismiss", onClick = onDismiss, modifier = Modifier.weight(1f), variant = ButtonVariant.Secondary)
        }
    }
}

package com.slowatcoding.finio.ui.screens.accounts

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.calc.investmentSummary
import com.slowatcoding.finio.core.format.formatPercentChange
import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.js.finioZone
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.InvestmentValuation
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.financeStore
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.common.rememberToday
import com.slowatcoding.finio.ui.common.undoToast
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FieldLabel
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioDatePicker
import com.slowatcoding.finio.ui.components.FinioDialog
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.NumberPad
import com.slowatcoding.finio.ui.components.toast
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.screens.budgets.jsNumberString
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import java.time.LocalDate
import java.time.LocalTime
import kotlin.math.abs

private const val SHOWN_VALUES = 5

/**
 * Port of components/accounts/InvestmentPanel.tsx: what went into an investment, what it gained, and
 * the values entered so far. [transactions] are the posted ones: what happens tomorrow isn't in
 * today's value.
 */
@Composable
fun InvestmentPanel(account: Account, transactions: List<Transaction>) {
    val store = financeStore()
    val money = rememberMoneyFormatter()
    val colors = FinioTheme.colors
    val today = rememberToday()
    var open by rememberSaveable { mutableStateOf(false) }
    var all by rememberSaveable { mutableStateOf(false) }

    val summary = remember(account, transactions, today) { investmentSummary(account, transactions, nowInstant()) }
    val valuations = account.investment?.valuations.orEmpty().reversed()
    val shown = if (all) valuations else valuations.take(SHOWN_VALUES)

    FinioCard(Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f).semantics(mergeDescendants = true) { }) {
                    Text(if (summary.invested < 0) "Taken out so far" else "Money put in", style = FinioType.label, color = colors.mutedForeground)
                    Text(money(abs(summary.invested)), style = FinioType.rowValue, color = colors.foreground)
                }
                Column(Modifier.weight(1f).semantics(mergeDescendants = true) { }, horizontalAlignment = Alignment.End) {
                    Text(if (summary.gain < 0) "Loss" else "Gain", style = FinioType.label, color = colors.mutedForeground)
                    val ratio = summary.gainRatio
                    Text(
                        money(abs(summary.gain)) + if (ratio != null && summary.gain != 0.0) " (${formatPercentChange(ratio)})" else "",
                        style = FinioType.rowValue,
                        color = when {
                            summary.gain > 0 -> colors.positive
                            summary.gain < 0 -> colors.destructive
                            else -> colors.foreground
                        },
                    )
                }
            }
            Text(
                summary.valuedAt?.let { "Value entered on ${formatShortDate(it)}. Money moved since then is counted on top." }
                    ?: "No value entered yet, so this shows the money put in.",
                style = FinioType.caption,
                color = colors.mutedForeground,
            )
            FinioButton(
                "Update value",
                onClick = { open = true },
                modifier = Modifier.fillMaxWidth(),
                variant = ButtonVariant.Outline,
                leadingIcon = LucideIcons.TrendingUp,
            )
            if (valuations.isNotEmpty()) {
                Column {
                    Text("Values entered", Modifier.semantics { heading() }, style = FinioType.label, color = colors.mutedForeground)
                    shown.forEachIndexed { i, v ->
                        if (i > 0) FinioDivider()
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(formatShortDate(v.date), Modifier.weight(1f), style = FinioType.body, color = colors.foreground)
                            Text(money(v.value), style = FinioType.bodyMedium, color = colors.foreground)
                            Box(
                                Modifier
                                    .size(44.dp)
                                    .clickable(role = Role.Button) {
                                        store.deleteValuation(account.id, v.date)
                                        undoToast("Value deleted") { store.addValuation(account.id, v) }
                                    }
                                    .semantics { contentDescription = "Delete the value from ${formatShortDate(v.date)}" },
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(LucideIcons.X, null, Modifier.size(14.dp), tint = colors.mutedForeground)
                            }
                        }
                    }
                    if (valuations.size > shown.size) {
                        Box(
                            Modifier.heightIn(min = 44.dp).clickable(role = Role.Button) { all = true },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("Show all ${valuations.size}", style = FinioType.label, color = colors.primary)
                        }
                    }
                }
            }
        }
    }

    if (open) UpdateValueDialog(account, summary.value, onDismissRequest = { open = false })
}

@Composable
private fun UpdateValueDialog(account: Account, worth: Double, onDismissRequest: () -> Unit) {
    val store = financeStore()
    val state by collectFinanceState()
    val today = LocalDate.now(finioZone)
    var value by rememberSaveable { mutableStateOf(if (state.settings.hideAmounts) "0" else jsNumberString(worth)) }
    var day by rememberSaveable { mutableStateOf(today) }

    val save = save@{
        val amount = jsParseFloat(value)
        if (amount == null || amount < 0) {
            toast.error("Enter a value")
            return@save
        }
        // Today's value is as of now, so money moved later today still counts on top of it. An
        // earlier day's is as of the end of that day.
        val at = if (day == today) nowInstant() else day.atTime(LocalTime.of(23, 59, 59, 999_000_000)).atZone(finioZone).toInstant()
        val date = at.toIso()
        store.addValuation(account.id, InvestmentValuation(date = date, value = amount))
        onDismissRequest()
        undoToast("Value updated") { store.deleteValuation(account.id, date) }
    }

    FinioDialog(onDismissRequest = onDismissRequest, title = "Update value") {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("What \"${account.name}\" is worth", style = FinioType.label, color = FinioTheme.colors.mutedForeground)
            NumberPad(value, { value = it })
            Column {
                FieldLabel("On")
                FinioDatePicker(day, { day = it }, Modifier.fillMaxWidth(), maxDate = today, label = "On")
            }
            FinioButton("Save value", onClick = save, modifier = Modifier.fillMaxWidth(), size = ButtonSize.Lg)
        }
    }
}

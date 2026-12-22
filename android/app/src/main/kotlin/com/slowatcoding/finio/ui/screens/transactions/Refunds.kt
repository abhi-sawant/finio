package com.slowatcoding.finio.ui.screens.transactions

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.calc.refundCandidates
import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.ui.common.MoneyFormatter
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioDialog
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.FinioTextField
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import java.time.Instant

// Port of web/src/components/transactions/Refunds.tsx.

private const val CANDIDATES = 30

private fun nameOf(t: Transaction): String = t.note.ifEmpty { t.merchant.orEmpty() }.ifEmpty { "Expense" }

/** On the refund: which expense it gives money back for. [left] is what this refund could still give back. */
@Composable
internal fun RefundOfCard(expense: Transaction, left: Double, amount: Double, money: MoneyFormatter, onRemove: () -> Unit) {
    val colors = FinioTheme.colors
    FinioCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(LucideIcons.Undo2, null, Modifier.size(18.dp), tint = colors.primary)
            Column(Modifier.weight(1f)) {
                Text(
                    "Refund of ${nameOf(expense)}",
                    style = FinioType.bodyMedium,
                    color = colors.foreground,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text("${money(expense.amount)} on ${formatShortDate(expense.date)}", style = FinioType.caption, color = colors.mutedForeground)
            }
            Box(
                Modifier.size(44.dp).clickable(role = Role.Button, onClick = onRemove).semantics { contentDescription = "Not a refund" },
                contentAlignment = Alignment.Center,
            ) {
                Icon(LucideIcons.X, null, Modifier.size(16.dp), tint = colors.mutedForeground)
            }
        }
        Text(
            if (amount > left) "Only ${money(left)} of it is left to refund. The rest counts as income."
            else "Comes off that expense and its category instead of counting as income.",
            Modifier.padding(top = 8.dp),
            style = FinioType.caption,
            color = colors.mutedForeground,
        )
    }
}

/** On the expense: the money that came back, and a way to record more. */
@Composable
internal fun RefundsCard(
    refunds: List<Transaction>,
    left: Double,
    money: MoneyFormatter,
    enabled: Boolean,
    onOpen: (String) -> Unit,
    onRecord: () -> Unit,
) {
    val colors = FinioTheme.colors
    if (refunds.isNotEmpty()) {
        FinioCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(0.dp)) {
            refunds.forEachIndexed { i, t ->
                if (i > 0) FinioDivider()
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 44.dp)
                        .clickable(enabled = enabled, role = Role.Button) { onOpen(t.id) }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Refunded on ${formatShortDate(t.date)}", Modifier.weight(1f), style = FinioType.body, color = colors.foreground)
                    Text(money(t.amount), style = FinioType.rowValue, color = colors.positive)
                    Icon(LucideIcons.ChevronRight, null, Modifier.size(14.dp), tint = colors.mutedForeground)
                }
            }
        }
    }
    if (left > 0) {
        FinioButton(
            "Record refund",
            onClick = onRecord,
            modifier = Modifier.fillMaxWidth(),
            variant = ButtonVariant.Secondary,
            enabled = enabled,
            leadingIcon = LucideIcons.Undo2,
        )
    }
}

/** Pick the expense an income gives back. Render it only while open. */
@Composable
internal fun RefundPicker(
    transactions: List<Transaction>,
    refundId: String?,
    refundDate: Instant,
    merchant: String,
    note: String,
    money: MoneyFormatter,
    onPick: (Transaction) -> Unit,
    onDismissRequest: () -> Unit,
) {
    val colors = FinioTheme.colors
    var query by rememberSaveable { mutableStateOf("") }
    val rows = remember(transactions, query) {
        refundCandidates(transactions, refundId, refundDate, merchant, note, query, CANDIDATES)
    }
    FinioDialog(onDismissRequest = onDismissRequest, title = "What was refunded?") {
        FinioTextField(query, { query = it }, label = "Search expenses", placeholder = "Search by merchant, note or amount")
        if (rows.isEmpty()) {
            Text(
                "No expense before this date matches.",
                Modifier.fillMaxWidth().padding(vertical = 24.dp),
                style = FinioType.body,
                color = colors.mutedForeground,
                textAlign = TextAlign.Center,
            )
        } else {
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 320.dp)) {
                items(rows, key = { it.id }) { t ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .clickable(role = Role.Button) { onPick(t) }
                            .padding(horizontal = 4.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(nameOf(t), style = FinioType.bodyMedium, color = colors.foreground, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(formatShortDate(t.date), style = FinioType.caption, color = colors.mutedForeground)
                        }
                        Text(money(t.amount), style = FinioType.rowValue, color = colors.foreground)
                    }
                    FinioDivider()
                }
            }
        }
    }
}

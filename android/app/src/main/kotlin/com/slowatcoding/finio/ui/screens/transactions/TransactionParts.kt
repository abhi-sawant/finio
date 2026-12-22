package com.slowatcoding.finio.ui.screens.transactions

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.Category
import com.slowatcoding.finio.core.model.Label
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.ui.common.ActionMenu
import com.slowatcoding.finio.ui.common.MenuAction
import com.slowatcoding.finio.ui.common.MoneyFormatter
import com.slowatcoding.finio.ui.components.RowLabel
import com.slowatcoding.finio.ui.components.SelectOption
import com.slowatcoding.finio.ui.components.TransactionRow
import com.slowatcoding.finio.ui.components.parseHexColor
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.mudra.label
import com.slowatcoding.finio.ui.theme.FinioTheme

/** JS `parseFloat`: the longest numeric prefix after leading whitespace, NaN when there is none. */
internal fun parseFloatJs(raw: String): Double {
    val m = Regex("""^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?""").find(raw) ?: return Double.NaN
    return m.value.trim().toDoubleOrNull() ?: Double.NaN
}

/** An `<input maxLength>`: refuse the edit past [max] code points (keep the previous value). */
internal fun withinLength(value: String, max: Int): Boolean = value.codePointCount(0, value.length) <= max

/** An account in a picker: its name, with its human type name ("Credit card") muted — below it in the list, inline in the closed field (AddTransaction.tsx `accountOption`). */
internal fun accountOptions(accounts: List<Account>): List<SelectOption<String>> =
    accounts.map { SelectOption(it.id, it.name, description = it.type.label, selectedTrailing = it.type.label) }

/** TransactionItem.tsx's long-press actions. */
internal enum class TransactionRowAction { Select, Duplicate, Template, Delete }

/**
 * TransactionItem.tsx: the row's title/subtitle/labels derived from the lookups, plus the
 * row menu (Select / Duplicate / Save as template / Delete), opened by its button or a long press —
 * absent in selection mode. [delta] and [balanceAfter] show the row from one account's side, and
 * [date] adds the day to the subtitle where the list isn't grouped by day.
 */
@Composable
internal fun TransactionItem(
    transaction: Transaction,
    categories: Map<String, Category>,
    accounts: Map<String, Account>,
    labels: Map<String, Label>,
    money: MoneyFormatter,
    onClick: () -> Unit,
    onLongPressAction: ((TransactionRowAction, Transaction) -> Unit)?,
    selectionMode: Boolean = false,
    selected: Boolean = false,
    delta: Double? = null,
    balanceAfter: Double? = null,
    date: String? = null,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val t = transaction
    val isSplit = !t.splits.isNullOrEmpty()
    val category = categories[t.categoryId]
    val account = accounts[t.accountId]
    val toAccount = t.toAccountId?.takeIf { it.isNotEmpty() }?.let { accounts[it] }
    val splitTitle = if (isSplit) t.splits!!.joinToString(" + ") { categories[it.categoryId]?.name ?: "Unknown" } else null
    val primary = t.note.ifEmpty { t.merchant ?: splitTitle ?: category?.name ?: "Transaction" }
    val secondary = if (t.type == TransactionType.Transfer && toAccount != null) {
        "${account?.name ?: "?"} → ${toAccount.name}"
    } else {
        "${if (!t.refundOf.isNullOrEmpty()) "Refund" else splitTitle ?: category?.name ?: "Uncategorized"} · ${account?.name ?: "Unknown account"}"
    }
    val rowLabels = remember(t.labels, labels) {
        t.labels.mapNotNull { id -> labels[id]?.let { RowLabel(it.name, parseHexColor(it.color)) } }
    }
    val longPressEnabled = onLongPressAction != null && !selectionMode

    Row(verticalAlignment = Alignment.CenterVertically) {
        TransactionRow(
            title = primary,
            subtitle = if (date != null) "$secondary · $date" else secondary,
            amount = money(t.amount),
            type = t.type,
            modifier = Modifier.weight(1f),
            recurring = !t.recurringId.isNullOrEmpty(),
            labels = rowLabels,
            onClick = onClick,
            onLongClick = if (longPressEnabled) ({ menuOpen = true }) else null,
            selectionMode = selectionMode,
            selected = selected,
            delta = delta,
            balanceAfter = balanceAfter?.let { money(it) },
        )
        if (longPressEnabled) Box {
            Box(
                Modifier
                    .size(width = 40.dp, height = 48.dp)
                    .clickable(role = Role.Button) { menuOpen = true }
                    .semantics { contentDescription = "More actions for $primary" },
                contentAlignment = Alignment.Center,
            ) {
                Icon(LucideIcons.MoreVertical, null, Modifier.size(16.dp), tint = FinioTheme.colors.mutedForeground)
            }
            if (menuOpen) {
                val act = { a: TransactionRowAction -> onLongPressAction!!(a, t) }
                ActionMenu(
                    onDismissRequest = { menuOpen = false },
                    actions = listOf(
                        MenuAction("Select", LucideIcons.CheckSquare) { act(TransactionRowAction.Select) },
                        MenuAction("Duplicate", LucideIcons.Copy) { act(TransactionRowAction.Duplicate) },
                        MenuAction("Save as template", LucideIcons.BookmarkPlus) { act(TransactionRowAction.Template) },
                        MenuAction("Delete", LucideIcons.Trash2, destructive = true, separatorBefore = true) {
                            act(TransactionRowAction.Delete)
                        },
                    ),
                )
            }
        }
    }
}

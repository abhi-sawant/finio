package com.slowatcoding.finio.ui.screens.statements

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
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.calc.StatementMatch
import com.slowatcoding.finio.core.calc.StatementRow
import com.slowatcoding.finio.core.calc.matchStatement
import com.slowatcoding.finio.core.data.MISC_CATEGORY_ID
import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.js.finioZone
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.store.NewTransaction
import com.slowatcoding.finio.core.store.reconciliationAdjustment
import com.slowatcoding.finio.core.store.withUndo
import com.slowatcoding.finio.ui.common.BackButton
import com.slowatcoding.finio.ui.common.HideAmountsToggle
import com.slowatcoding.finio.ui.common.MoneyFormatter
import com.slowatcoding.finio.ui.common.SectionLoader
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.financeStore
import com.slowatcoding.finio.ui.common.rememberDerived
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.common.undoToast
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FieldLabel
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioCheckbox
import com.slowatcoding.finio.ui.components.FinioDatePicker
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.FinioScreen
import com.slowatcoding.finio.ui.components.FinioTextField
import com.slowatcoding.finio.ui.components.FormMaxWidth
import com.slowatcoding.finio.ui.components.LocalConfirm
import com.slowatcoding.finio.ui.components.ScreenTitle
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.screens.transactions.parseFloatJs
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import java.time.LocalDate
import java.time.LocalTime
import kotlin.math.abs
import kotlinx.coroutines.launch

/** Smaller than the web's page: this list isn't lazy. */
internal const val STATEMENT_PAGE_SIZE = 50

/**
 * Port of web/src/pages/MatchStatement.tsx — route `/account/:id/statement`: tick an account's
 * transactions off against the bank's statement until both agree.
 */
@Composable
fun MatchStatementScreen(nav: FinioNavigator, accountId: String) {
    val store = financeStore()
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val confirm = LocalConfirm.current
    val scope = rememberCoroutineScope()
    val colors = FinioTheme.colors
    val today = LocalDate.now(finioZone)

    var day by rememberSaveable { mutableStateOf(today) }
    var typed by rememberSaveable { mutableStateOf("") }
    var showTicked by rememberSaveable { mutableStateOf(false) }
    var shown by rememberSaveable { mutableIntStateOf(STATEMENT_PAGE_SIZE) }

    val account = state.accounts.find { it.id == accountId } ?: return
    val isCredit = account.type == AccountType.Credit
    val entered = parseFloatJs(typed)
    val hasBalance = entered.isFinite()
    // A card statement prints what is owed; the account holds that as a negative balance.
    val statementBalance = if (!hasBalance) 0.0 else if (isCredit) 0.0 - entered else entered
    val match = rememberDerived(accountId, account.openingBalance, state.transactions, day, statementBalance) {
        val until = day.atTime(LocalTime.of(23, 59, 59, 999_000_000)).atZone(finioZone).toInstant()
        matchStatement(accountId, account.openingBalance, state.transactions, until, statementBalance)
    }
    val categoryById = remember(state.categories) { state.categories.associateBy { it.id } }

    fun tickAll(m: StatementMatch) {
        val ids = m.rows.filter { !it.cleared }.map { it.transaction.id }
        val undo = store.withUndo { setCleared(ids, accountId, true) } ?: return
        undoToast("Ticked ${ids.size} transaction${if (ids.size == 1) "" else "s"}", onUndo = undo)
    }

    fun addAdjustment(m: StatementMatch) = scope.launch {
        val adjustment = reconciliationAdjustment(0.0, m.difference)
        val type = adjustment.type ?: return@launch
        val ok = confirm.confirm(
            "Add an adjustment of ${money(adjustment.amount)}?",
            "It is recorded as ${if (type == TransactionType.Income) "income" else "an expense"} under Miscellaneous on " +
                "${formatShortDate(day.toString())}. Look for a missing or mistyped transaction first.",
            confirmLabel = "Add adjustment",
            destructive = false,
        )
        if (!ok) return@launch
        val at = if (day == LocalDate.now(finioZone)) nowInstant() else day.atTime(12, 0).atZone(finioZone).toInstant()
        val id = store.addTransaction(
            NewTransaction(
                type = type,
                amount = adjustment.amount,
                accountId = accountId,
                categoryId = MISC_CATEGORY_ID,
                date = at.toIso(),
                note = "Balance adjustment for ${account.name}",
                labels = emptyList(),
                clearedFor = listOf(accountId),
            ),
        )
        undoToast("Adjustment added") { store.deleteTransaction(id) }
    }

    FinioScreen(maxWidth = FormMaxWidth, header = {
        BackButton(nav)
        ScreenTitle("Match statement")
        HideAmountsToggle()
    }) {
        Text(
            "Tick each transaction you find on the statement for ${account.name}. When the two balances agree, nothing is missing or mistyped.",
            style = FinioType.body,
            color = colors.mutedForeground,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f)) {
                FieldLabel("Statement date")
                FinioDatePicker(day, { day = it }, Modifier.fillMaxWidth(), maxDate = today, label = "Statement date")
            }
            Column(Modifier.weight(1f)) {
                val label = if (isCredit) "Total due on it" else "Closing balance on it"
                FieldLabel(label)
                FinioTextField(
                    typed,
                    { v -> if (v.all { it in '0'..'9' || it == '.' || it == '-' }) typed = v },
                    label = label,
                    placeholder = "0",
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
            }
        }
        if (match == null) {
            SectionLoader()
            return@FinioScreen
        }
        val matches = hasBalance && match.difference == 0.0
        FinioCard(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(Modifier.weight(1f)) {
                    Text("Ticked in Finio", style = FinioType.label, color = colors.mutedForeground)
                    Text(money(if (isCredit) 0.0 - match.clearedBalance else match.clearedBalance), style = FinioType.rowValue, color = colors.foreground)
                }
                Column(Modifier.weight(1f), horizontalAlignment = Alignment.End) {
                    Text("Difference", style = FinioType.label, color = colors.mutedForeground)
                    Text(
                        if (hasBalance) money(abs(match.difference)) else "—",
                        style = FinioType.rowValue,
                        color = if (matches) colors.positive else if (hasBalance) colors.destructive else colors.foreground,
                    )
                }
            }
            if (matches) {
                Row(
                    Modifier.padding(top = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(LucideIcons.CircleCheck, null, Modifier.size(16.dp), tint = colors.positive)
                    Text("Finio matches your statement", style = FinioType.bodyMedium, color = colors.positive)
                }
            } else {
                Text(
                    when {
                        !hasBalance -> "Enter the balance printed on the statement to see how far apart they are."
                        match.unclearedCount > 0 -> "${match.unclearedCount} not ticked yet."
                        else -> "Everything is ticked, so something is missing, extra or has a wrong amount."
                    },
                    Modifier.padding(top = 12.dp),
                    style = FinioType.caption,
                    color = colors.mutedForeground,
                )
            }
            if (hasBalance && !matches && match.unclearedCount == 0) {
                FinioButton(
                    "Add an adjustment",
                    onClick = { addAdjustment(match) },
                    modifier = Modifier.padding(top = 12.dp).fillMaxWidth(),
                    variant = ButtonVariant.Outline,
                )
            }
        }

        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            TextAction(if (showTicked) "Hide ticked" else "Show ticked (${match.rows.size - match.unclearedCount})") { showTicked = !showTicked }
            if (match.unclearedCount > 0) TextAction("Tick all ${match.unclearedCount}") { tickAll(match) }
        }

        val rows = if (showTicked) match.rows else match.rows.filter { !it.cleared }
        if (rows.isEmpty()) {
            Text(
                if (match.rows.isEmpty()) "No transactions up to ${formatShortDate(day.toString())}." else "Every transaction is ticked.",
                Modifier.fillMaxWidth().padding(vertical = 32.dp),
                style = FinioType.body,
                color = colors.mutedForeground,
                textAlign = TextAlign.Center,
            )
        } else {
            FinioCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(0.dp)) {
                rows.take(shown).forEachIndexed { i, row ->
                    if (i > 0) FinioDivider()
                    MatchRow(row, categoryById[row.transaction.categoryId]?.name, money) {
                        store.setCleared(listOf(row.transaction.id), accountId, it)
                    }
                }
            }
        }
        if (rows.size > shown) {
            FinioButton(
                "Show older transactions",
                onClick = { shown += STATEMENT_PAGE_SIZE },
                modifier = Modifier.fillMaxWidth(),
                variant = ButtonVariant.Outline,
            )
        }
    }
}

@Composable
private fun MatchRow(row: StatementRow, category: String?, money: MoneyFormatter, onTick: (Boolean) -> Unit) {
    val colors = FinioTheme.colors
    val t = row.transaction
    val title = t.note.ifEmpty { t.merchant.orEmpty() }.ifEmpty { category ?: "Transaction" }
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .toggleable(row.cleared, role = Role.Checkbox, onValueChange = onTick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FinioCheckbox(row.cleared, onCheckedChange = null)
        Column(Modifier.weight(1f)) {
            Text(title, style = FinioType.bodyMedium, color = colors.foreground, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                formatShortDate(t.date) + if (category != null && category != title) " · $category" else "",
                style = FinioType.caption,
                color = colors.mutedForeground,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Text(
            (if (row.delta > 0) "+" else "-") + money(abs(row.delta)),
            style = FinioType.rowValue,
            color = if (row.delta > 0) colors.positive else colors.foreground,
        )
    }
}

@Composable
internal fun TextAction(text: String, onClick: () -> Unit) {
    Box(Modifier.heightIn(min = 44.dp).clickable(role = Role.Button, onClick = onClick), contentAlignment = Alignment.Center) {
        Text(text, style = FinioType.label, color = FinioTheme.colors.primary)
    }
}

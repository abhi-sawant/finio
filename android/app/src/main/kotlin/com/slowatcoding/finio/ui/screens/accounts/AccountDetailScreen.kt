package com.slowatcoding.finio.ui.screens.accounts

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.calc.accountHistory
import com.slowatcoding.finio.core.calc.isInvestmentAccount
import com.slowatcoding.finio.core.calc.isPaymentAccount
import com.slowatcoding.finio.core.calc.isUpcoming
import com.slowatcoding.finio.core.deposit.accountDisplayValue
import com.slowatcoding.finio.core.format.formatDate
import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.format.localDayKey
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.ui.common.ActionMenu
import com.slowatcoding.finio.ui.common.BackButton
import com.slowatcoding.finio.ui.common.MenuAction
import com.slowatcoding.finio.ui.common.SectionLoader
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.financeStore
import com.slowatcoding.finio.ui.common.rememberDerived
import com.slowatcoding.finio.ui.common.rememberLedger
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.common.rememberToday
import com.slowatcoding.finio.ui.common.rememberTrackerMode
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.FinioScreen
import com.slowatcoding.finio.ui.components.FormMaxWidth
import com.slowatcoding.finio.ui.components.HeaderIconButton
import com.slowatcoding.finio.ui.components.LocalConfirm
import com.slowatcoding.finio.ui.components.ScreenTitle
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.mudra.NoteCard
import com.slowatcoding.finio.ui.mudra.noteFigureStyle
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.screens.transactions.TransactionItem
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import kotlinx.coroutines.launch

/** Smaller than the web's page: this list isn't lazy. */
private const val PAGE_SIZE = 50

/**
 * Port of web/src/pages/AccountDetail.tsx — route `/account/:id`: what one account holds, and
 * everything that moved it with the balance after each. Edit, archive and delete are in the header's menu.
 */
@Composable
fun AccountDetailScreen(nav: FinioNavigator, accountId: String) {
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val trackerMode = rememberTrackerMode()
    val ledger = rememberLedger()
    val accounts = ledger.accounts
    val store = financeStore()
    val confirm = LocalConfirm.current
    val scope = rememberCoroutineScope()
    var menuOpen by remember { mutableStateOf(false) }
    var shown by rememberSaveable { mutableIntStateOf(PAGE_SIZE) }

    val account = accounts.find { it.id == accountId } ?: return
    val history = rememberDerived(accountId, account.openingBalance, state.transactions) {
        accountHistory(accountId, account.openingBalance, state.transactions)
    }
    val days = remember(history, shown) {
        history.orEmpty().take(shown).groupBy { localDayKey(it.transaction.date) }.entries.toList()
    }
    val categoryById = remember(state.categories) { state.categories.associateBy { it.id } }
    val accountById = remember(accounts) { accounts.associateBy { it.id } }
    val labelById = remember(state.labels) { state.labels.associateBy { it.id } }

    val isArchived = !account.archivedAt.isNullOrEmpty()
    // Only an account whose balance is its own money has a statement to import or match.
    val payment = isPaymentAccount(account)
    val value = remember(account, ledger.posted, rememberToday()) { accountDisplayValue(account, ledger.posted, nowInstant()) }

    FinioScreen(maxWidth = FormMaxWidth, header = {
        BackButton(nav)
        ScreenTitle(account.name, Modifier.weight(1f, fill = false).padding(horizontal = 8.dp))
        Box {
            HeaderIconButton(LucideIcons.MoreVertical, "More actions for ${account.name}", onClick = { menuOpen = true })
            if (menuOpen) {
                ActionMenu(
                    onDismissRequest = { menuOpen = false },
                    actions = listOfNotNull(
                        MenuAction("Edit account", LucideIcons.Pencil) { nav.navigate(Routes.EditAccount(accountId)) },
                        if (payment) {
                            MenuAction("Import statement", LucideIcons.FileUp) { nav.navigate(Routes.ImportStatement(accountId)) }
                        } else null,
                        if (payment && !trackerMode) {
                            MenuAction("Match statement", LucideIcons.ListChecks) { nav.navigate(Routes.MatchStatement(accountId)) }
                        } else null,
                        MenuAction(
                            if (isArchived) "Reopen account" else "Archive account",
                            if (isArchived) LucideIcons.ArchiveRestore else LucideIcons.Archive,
                        ) { scope.launch { toggleAccountArchived(store, confirm, account) } },
                        MenuAction("Delete account", LucideIcons.Trash2, destructive = true, separatorBefore = true) {
                            scope.launch { if (confirmAndDeleteAccount(store, confirm, account)) nav.back() }
                        },
                    ),
                )
            }
        }
    }) {
        NoteCard(Modifier.fillMaxWidth()) {
            val colors = FinioTheme.colors // inside the card, so a theme's ink override applies
            Text(
                when {
                    isArchived -> "Closed on ${formatShortDate(account.archivedAt!!)}"
                    else -> accountCaption(account)
                },
                style = FinioType.bodyMedium,
                color = colors.mutedForeground,
            )
            if (!trackerMode || (!payment && !isArchived)) {
                val figure = money(value)
                Text(
                    figure,
                    Modifier.padding(top = 4.dp),
                    style = noteFigureStyle(figure),
                    color = if (value < 0) colors.destructive else colors.foreground,
                    maxLines = 1,
                    softWrap = false,
                )
            }
            if (history != null) {
                Text(
                    "${history.size} transaction${if (history.size == 1) "" else "s"}" +
                        if (!trackerMode && account.openingBalance != 0.0) " · opened with ${money(account.openingBalance)}" else "",
                    Modifier.padding(top = 6.dp),
                    style = FinioType.caption,
                    color = colors.mutedForeground,
                )
            }
        }

        if (isInvestmentAccount(account)) InvestmentPanel(account, ledger.posted)

        val colors = FinioTheme.colors
        if (history == null) {
            SectionLoader()
            return@FinioScreen
        }
        if (history.isEmpty()) {
            Text(
                "Nothing recorded on this account yet.",
                Modifier.fillMaxWidth().padding(vertical = 40.dp),
                style = FinioType.body,
                color = colors.mutedForeground,
                textAlign = TextAlign.Center,
            )
        }
        days.forEach { (_, rows) ->
            Column {
                val first = rows.first().transaction
                Text(
                    (if (isUpcoming(first, nowInstant())) "Upcoming · " else "") + formatDate(first.date),
                    Modifier.padding(start = 8.dp, bottom = 6.dp).semantics { heading() },
                    style = FinioType.label,
                    color = colors.mutedForeground,
                )
                FinioCard(Modifier.fillMaxWidth(), contentPadding = PaddingValues(0.dp)) {
                    rows.forEachIndexed { i, row ->
                        if (i > 0) FinioDivider()
                        TransactionItem(
                            transaction = row.transaction,
                            categories = categoryById,
                            accounts = accountById,
                            labels = labelById,
                            money = money,
                            onClick = { nav.navigate(Routes.EditTransaction(row.transaction.id)) },
                            onLongPressAction = null,
                            delta = row.delta,
                            balanceAfter = row.balanceAfter.takeUnless { trackerMode },
                        )
                    }
                }
            }
        }
        if (history.size > shown) {
            FinioButton("Show older transactions", onClick = { shown += PAGE_SIZE }, Modifier.fillMaxWidth(), variant = ButtonVariant.Outline)
        }
    }
}

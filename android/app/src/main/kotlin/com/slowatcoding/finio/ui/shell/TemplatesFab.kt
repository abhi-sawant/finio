package com.slowatcoding.finio.ui.shell

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.store.NewTransaction
import com.slowatcoding.finio.ui.common.financeStore
import com.slowatcoding.finio.ui.common.undoToast
import com.slowatcoding.finio.ui.components.FinioPopover
import com.slowatcoding.finio.ui.mudra.CoinFab
import com.slowatcoding.finio.ui.screens.transactions.TemplateList

/**
 * The coin FAB (Layout.tsx): tap → Add Transaction; long-press → a "Templates" popover listing
 * the saved templates, one tap adding today's copy with an Undo toast, and a way to the Templates page. Positioned by the shell
 * (16dp from the right, 88dp above the navigation-bar inset).
 */
@Composable
fun TemplatesFab(onAdd: () -> Unit, onManage: () -> Unit, modifier: Modifier = Modifier) {
    val store = financeStore()
    val haptics = LocalHapticFeedback.current
    var open by remember { mutableStateOf(false) }

    Box(modifier) {
        CoinFab(
            onClick = onAdd,
            onLongClick = {
                haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                open = true
            },
        )
        if (open) {
            FinioPopover(onDismissRequest = { open = false }, contentPadding = PaddingValues(10.dp)) {
                TemplateList(
                    onPick = { t ->
                        val newId = store.addTransaction(
                            NewTransaction(
                                type = t.type,
                                amount = t.amount,
                                accountId = t.accountId,
                                toAccountId = t.toAccountId,
                                categoryId = t.categoryId,
                                date = nowInstant().toIso(),
                                note = t.note,
                                merchant = t.merchant,
                                labels = t.labels,
                                splits = t.splits,
                            ),
                        )
                        open = false
                        undoToast("Added \"${t.name}\"") { store.deleteTransaction(newId) }
                    },
                    onManage = {
                        open = false
                        onManage()
                    },
                )
            }
        }
    }
}

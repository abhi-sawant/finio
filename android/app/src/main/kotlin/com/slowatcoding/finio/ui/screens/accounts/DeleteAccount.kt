package com.slowatcoding.finio.ui.screens.accounts

import com.slowatcoding.finio.core.calc.accountDeletionImpact
import com.slowatcoding.finio.core.calc.describeAccountDeletion
import com.slowatcoding.finio.core.deposit.isDepositAccount
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.store.FinanceStore
import com.slowatcoding.finio.core.store.withUndo
import com.slowatcoding.finio.ui.components.ConfirmState
import com.slowatcoding.finio.ui.components.ToastAction
import com.slowatcoding.finio.ui.components.ToastType
import com.slowatcoding.finio.ui.components.toast
import com.slowatcoding.finio.ui.common.undoToast

/**
 * Port of components/accounts/useDeleteAccount.ts — say exactly what goes with the account, delete
 * it, offer Undo. Returns true only if the account was deleted.
 */
suspend fun confirmAndDeleteAccount(store: FinanceStore, confirm: ConfirmState, account: Account): Boolean {
    val state = store.current
    if (showDeleteBlockedToast(state.accounts, account)) return false

    val impact = describeAccountDeletion(
        accountDeletionImpact(account.id, state.transactions, state.recurring, state.loans, state.templates),
    )
    val advice = when {
        isDepositAccount(account) -> "Money moved into it returns to the linked account."
        !account.archivedAt.isNullOrEmpty() -> ""
        else -> "To close the account but keep its history, archive it instead."
    }
    val confirmed = confirm.confirm(
        title = "Delete \"${account.name}\"?",
        description = listOf(impact, advice).filter { it.isNotEmpty() }.joinToString(" "),
        confirmLabel = "Delete account",
    )
    if (!confirmed) return false

    val undo = store.withUndo { deleteAccount(account.id) } ?: return false
    toast.show(ToastType.Success, "\"${account.name}\" deleted", action = ToastAction("Undo", undo), durationMillis = 10_000)
    return true
}

/** Port of useToggleArchive.ts — archive an open account (asking first, with Undo) or reopen a closed one. */
suspend fun toggleAccountArchived(store: FinanceStore, confirm: ConfirmState, account: Account) {
    if (!account.archivedAt.isNullOrEmpty()) {
        store.setAccountArchived(account.id, false)
        toast.success("\"${account.name}\" reopened")
        return
    }
    val confirmed = confirm.confirm(
        title = "Archive \"${account.name}\"?",
        description = "Its transactions stay in your history, but the account drops out of pickers and running totals. You can reopen it any time.",
        confirmLabel = "Archive",
        destructive = false,
    )
    if (!confirmed) return
    store.setAccountArchived(account.id, true)
    undoToast("\"${account.name}\" archived") { store.setAccountArchived(account.id, false) }
}

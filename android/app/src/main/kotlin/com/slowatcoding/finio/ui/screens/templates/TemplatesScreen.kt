package com.slowatcoding.finio.ui.screens.templates

import androidx.compose.foundation.clickable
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
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.model.TransactionTemplate
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.store.withUndo
import com.slowatcoding.finio.ui.common.BackButton
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.financeStore
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.common.undoToast
import com.slowatcoding.finio.ui.components.ButtonSize
import com.slowatcoding.finio.ui.components.ButtonVariant
import com.slowatcoding.finio.ui.components.FinioButton
import com.slowatcoding.finio.ui.components.FinioCard
import com.slowatcoding.finio.ui.components.FinioDivider
import com.slowatcoding.finio.ui.components.FinioIconButton
import com.slowatcoding.finio.ui.components.FinioScreen
import com.slowatcoding.finio.ui.components.FormMaxWidth
import com.slowatcoding.finio.ui.components.HeaderIconButton
import com.slowatcoding.finio.ui.components.HeaderIconTone
import com.slowatcoding.finio.ui.components.ScreenTitle
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType

/**
 * Port of web/src/pages/Templates.tsx — route `/templates`. Every saved template: tap to edit,
 * "Use" to start a transaction from it, the bin to delete it (with Undo).
 */
@Composable
fun TemplatesScreen(nav: FinioNavigator) {
    val store = financeStore()
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val colors = FinioTheme.colors

    fun accountName(id: String?) = state.accounts.find { it.id == id }?.name ?: "Unknown account"

    fun describe(t: TransactionTemplate): String {
        if (t.type == TransactionType.Transfer) return "${accountName(t.accountId)} → ${accountName(t.toAccountId)}"
        val splits = t.splits
        val category = if (!splits.isNullOrEmpty()) "Split (${splits.size})" else state.categories.find { it.id == t.categoryId }?.name
        return listOfNotNull(category, accountName(t.accountId)).joinToString(" · ")
    }

    FinioScreen(maxWidth = FormMaxWidth, header = {
        BackButton(nav)
        ScreenTitle("Templates")
        HeaderIconButton(LucideIcons.Plus, "Add template", onClick = { nav.navigate(Routes.AddTemplate()) }, tone = HeaderIconTone.Primary)
    }) {
        if (state.templates.isNotEmpty()) {
            FinioCard(contentPadding = PaddingValues(horizontal = 16.dp)) {
                state.templates.forEachIndexed { index, t ->
                    if (index > 0) FinioDivider()
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(
                            Modifier
                                .weight(1f)
                                .clickable(role = Role.Button, onClickLabel = "Edit ${t.name}") { nav.navigate(Routes.EditTemplate(t.id)) }
                                .padding(vertical = 12.dp),
                        ) {
                            Text(t.name, style = FinioType.bodyMedium, color = colors.foreground, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                "${money(t.amount)} · ${describe(t)}",
                                style = FinioType.caption,
                                color = colors.mutedForeground,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        FinioButton(
                            "Use",
                            onClick = { nav.navigate(Routes.AddTransaction(template = t.id)) },
                            modifier = Modifier.semantics { contentDescription = "Use ${t.name}" },
                            variant = ButtonVariant.Secondary,
                            size = ButtonSize.Sm,
                        )
                        FinioIconButton(
                            LucideIcons.Trash2,
                            "Delete ${t.name}",
                            onClick = {
                                store.withUndo { deleteTemplate(t.id) }?.let { undoToast("Template deleted", onUndo = it) }
                            },
                            tint = colors.destructive,
                        )
                    }
                }
            }
        } else {
            Column(Modifier.fillMaxWidth().padding(vertical = 48.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Icon(LucideIcons.LayoutTemplate, null, Modifier.padding(bottom = 12.dp).size(28.dp), tint = colors.mutedForeground)
                Text(
                    "No templates yet. Save one for anything you record often, like coffee or a cab.",
                    style = FinioType.body,
                    color = colors.mutedForeground,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

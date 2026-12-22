package com.slowatcoding.finio.ui.screens.transactions

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.model.TransactionTemplate
import com.slowatcoding.finio.ui.common.collectFinanceState
import com.slowatcoding.finio.ui.common.rememberMoneyFormatter
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.theme.FinioShapes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType

/**
 * Port of components/transactions/TemplateList.tsx — the template menu's contents, shared by the
 * coin's long-press and Add transaction. Goes inside a FinioPopover.
 */
@Composable
fun TemplateList(onPick: (TransactionTemplate) -> Unit, onManage: () -> Unit) {
    val state by collectFinanceState()
    val money = rememberMoneyFormatter()
    val colors = FinioTheme.colors

    Column(Modifier.width(236.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Templates", Modifier.padding(start = 4.dp), style = FinioType.label, color = colors.mutedForeground)
            Text(
                "Manage",
                Modifier
                    .clip(FinioShapes.sm)
                    .clickable(role = Role.Button, onClick = onManage)
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                style = FinioType.label,
                color = colors.primary,
            )
        }
        if (state.templates.isEmpty()) {
            Text(
                "No saved templates yet. Long-press a transaction and choose \"Save as template\".",
                Modifier.padding(horizontal = 4.dp, vertical = 8.dp),
                style = FinioType.caption,
                color = colors.mutedForeground,
            )
        } else {
            Column(
                Modifier.heightIn(max = 288.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                state.templates.forEach { t ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(FinioShapes.md)
                            .clickable { onPick(t) }
                            .padding(horizontal = 8.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(LucideIcons.Repeat, null, Modifier.size(13.dp), tint = colors.mutedForeground)
                        Text(
                            t.name,
                            Modifier.weight(1f),
                            style = FinioType.body,
                            color = colors.popoverForeground,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(money(t.amount, compact = true), style = FinioType.caption, color = colors.mutedForeground)
                    }
                }
            }
        }
    }
}

package com.slowatcoding.finio.ui.screens.labels

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.core.calc.shortList
import com.slowatcoding.finio.core.model.Label
import com.slowatcoding.finio.ui.components.parseHexColor
import com.slowatcoding.finio.ui.theme.FinioShapes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType

private const val SHORT_LIST_SIZE = 5

/** Label chips to switch on and off (LabelPicker.tsx): the ones used most first, the rest behind "More". */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LabelPicker(labels: List<Label>, selectedIds: List<String>, onToggle: (String) -> Unit, frequentIds: List<String>) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    val short = remember(labels, frequentIds, selectedIds) { shortList(labels, frequentIds, selectedIds, SHORT_LIST_SIZE) { it.id } }
    val hidden = labels.size - short.size
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        (if (expanded) labels else short).forEach { label ->
            LabelToggle(label.name, parseHexColor(label.color), label.id in selectedIds) { onToggle(label.id) }
        }
        if (hidden > 0) {
            Text(
                if (expanded) "Less" else "$hidden more",
                Modifier
                    .clip(FinioShapes.full)
                    .semantics { stateDescription = if (expanded) "Expanded" else "Collapsed" }
                    .clickable(role = Role.Button) { expanded = !expanded }
                    .padding(horizontal = 12.dp, vertical = 7.dp),
                style = FinioType.label,
                color = FinioTheme.colors.primary,
            )
        }
    }
}

/** A label toggle: muted when off; on, a soft tint of the label's colour with its colour as the border. */
@Composable
private fun LabelToggle(name: String, color: Color, active: Boolean, onClick: () -> Unit) {
    val colors = FinioTheme.colors
    Row(
        Modifier
            .clip(FinioShapes.full)
            .background(if (active) color.copy(alpha = 0.18f) else colors.muted)
            .border(1.dp, if (active) color else Color.Transparent, FinioShapes.full)
            .semantics { selected = active }
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(FinioShapes.full).background(color))
        Text(name, style = FinioType.label, color = if (active) colors.foreground else colors.mutedForeground)
    }
}

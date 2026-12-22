package com.slowatcoding.finio.ui.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.ui.components.chromeGlass
import com.slowatcoding.finio.ui.components.railEdge
import com.slowatcoding.finio.ui.icons.LucideIcons
import com.slowatcoding.finio.ui.navigation.FinioTab
import com.slowatcoding.finio.ui.theme.FinioShapes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import com.slowatcoding.finio.ui.theme.mix

/**
 * The slim side rail (Sidebar.tsx between its `rail` and `lg` widths): the tabs plus Settings down
 * the side of a tablet or a phone on its side, where a bottom bar would cost the most room. Plain
 * palette colours, so every theme wears it. Scrolls when the window is too short for all six.
 */
@Composable
fun SideRail(
    active: FinioTab?,
    settingsActive: Boolean,
    onSelect: (FinioTab) -> Unit,
    onSettings: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = FinioTheme.colors
    Column(
        modifier
            .fillMaxHeight()
            .background(colors.chromeGlass)
            .drawBehind {
                val x = size.width - 0.5.dp.toPx()
                drawLine(colors.glassBorder, Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
            }
            .windowInsetsPadding(railEdge())
            .width(80.dp)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 6.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        FinioTab.entries.forEach { tab ->
            val selected = tab == active
            RailItem(remember(tab, selected) { tab.icon(if (selected) 2.4f else 2f) }, tab.label, selected) { onSelect(tab) }
        }
        RailItem(LucideIcons.Settings, "Settings", settingsActive, onSettings)
    }
}

@Composable
private fun RailItem(icon: ImageVector, label: String, selected: Boolean, onClick: () -> Unit) {
    val colors = FinioTheme.colors
    val tint = if (selected) colors.primary else colors.mutedForeground
    Column(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clip(FinioShapes.sm)
            .background(if (selected) colors.primary.mix(0.1f) else Color.Transparent)
            .tabClickable(selected, onClick)
            .padding(vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
    ) {
        Icon(icon, null, Modifier.size(20.dp), tint = tint)
        Text(label, style = FinioType.label, color = tint, maxLines = 1)
    }
}

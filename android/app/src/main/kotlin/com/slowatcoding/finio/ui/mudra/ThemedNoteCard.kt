package com.slowatcoding.finio.ui.mudra

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.ui.theme.FinioShapes
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.VisualTheme

/**
 * The hero surface for every theme but Mudra (web: `.note-card` in the theme stylesheets). Each world keeps
 * the same job — the one figure per money screen — and paints it its own way:
 *
 * - **Shunya** — nothing: no fill, no outline, just the figure and whatever [scene] draws.
 * - **Kit themes** — the kit's [com.slowatcoding.finio.ui.theme.kits.ThemeKit.heroContainer] and padding.
 */
@Composable
internal fun ThemedNoteCard(
    visual: VisualTheme,
    modifier: Modifier,
    badge: (@Composable () -> Unit)?,
    scene: (@Composable () -> Unit)?,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = FinioTheme.colors
    val shape = FinioShapes.note
    val wide = LocalConfiguration.current.screenWidthDp >= 1024
    val kit = com.slowatcoding.finio.ui.theme.kits.kitFor(visual)

    val container = kit?.heroContainer(shape) ?: Modifier

    val padding = when (visual) {
        VisualTheme.Shunya -> PaddingValues(0.dp, 12.dp, 0.dp, 8.dp)
        else -> if (kit != null) kit.heroPadding(wide) else if (wide) PaddingValues(32.dp, 28.dp, 32.dp, 36.dp) else PaddingValues(22.dp, 22.dp, 22.dp, 28.dp)
    }

    val inner: @Composable () -> Unit = {
        Box(modifier.fillMaxWidth().then(container)) {
            Column(Modifier.padding(padding)) {
                if (scene != null) {
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Box(Modifier.widthIn(max = 340.dp)) { scene() }
                    }
                }
                Column(if (wide) Modifier.widthIn(max = 512.dp) else Modifier, content = content)
            }
            if (badge != null) {
                Box(Modifier.align(Alignment.TopEnd).offset(x = (-14).dp, y = (-18).dp)) { badge() }
            }
        }
    }

    CompositionLocalProvider(LocalContentColor provides colors.foreground) { inner() }
}

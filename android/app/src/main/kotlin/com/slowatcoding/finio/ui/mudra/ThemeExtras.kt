package com.slowatcoding.finio.ui.mudra

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioType
import com.slowatcoding.finio.ui.theme.VisualTheme

/*
 * Pieces that belong to one visual theme each (the web's ui/theme-extras.tsx). Call sites place
 * them unconditionally and each draws nothing unless its own theme is active.
 */

/**
 * Shunya: the period as a hairline of day ticks with today marked, and spend drawn on the same
 * axis. Spend short of the "today" mark reads as under pace without a word of copy.
 */
@Composable
fun MonthLine(elapsed: Float, spentPercent: Float, modifier: Modifier = Modifier) {
    if (FinioTheme.visual != VisualTheme.Shunya) return
    val colors = FinioTheme.colors
    val e = elapsed.coerceIn(0f, 1f)
    val under = spentPercent <= e * 100f
    Column(modifier.fillMaxWidth().clearAndSetSemantics { }) {
        BoxWithConstraints(Modifier.fillMaxWidth().height(46.dp)) {
            Text(
                "Today",
                Modifier.offset(x = maxWidth * e + 6.dp, y = 0.dp),
                style = FinioType.caption,
                color = colors.primary,
            )
            Canvas(Modifier.fillMaxSize()) {
                val w = size.width
                val top = 22.dp.toPx()
                val tickBase = top + 8.dp.toPx()
                for (i in 0..30) {
                    val x = w * i / 30f
                    val key = i == 0 || i == 14 || i == 30
                    val h = (if (key) 8 else 4).dp.toPx()
                    drawLine(
                        colors.mutedForeground.copy(alpha = if (key) 1f else 0.6f),
                        Offset(x, tickBase - h), Offset(x, tickBase), 1.dp.toPx(),
                    )
                }
                val lineY = tickBase + 8.dp.toPx()
                drawLine(colors.border, Offset(0f, lineY), Offset(w, lineY), 1.dp.toPx())
                drawLine(
                    colors.foreground, Offset(0f, lineY), Offset(w * (spentPercent / 100f).coerceIn(0f, 1f), lineY),
                    3.dp.toPx(),
                )
                val nx = w * e
                drawLine(colors.primary, Offset(nx, 0f), Offset(nx, lineY), 1.dp.toPx())
                drawCircle(colors.primary, 3.5.dp.toPx(), Offset(nx, lineY))
            }
        }
        Text(
            if (under) "Under pace" else "Ahead of pace",
            Modifier.fillMaxWidth().padding(top = 4.dp),
            style = FinioType.caption,
            color = if (under) colors.positive else colors.warning,
            textAlign = androidx.compose.ui.text.style.TextAlign.End,
        )
    }
}

/**
 * The hero figure, set the way the active theme sets it: Shunya runs it much larger; the rest use [style] as is.
 * [whole] says the figure is whole rupees (so ".00" can be shown without inventing anything).
 */
@Composable
fun HeroFigure(
    text: String,
    style: TextStyle,
    color: Color,
    whole: Boolean,
    modifier: Modifier = Modifier,
) {
    val colors = FinioTheme.colors
    val visual = FinioTheme.visual
    val kit = com.slowatcoding.finio.ui.theme.kits.kitFor(visual)
    if (kit != null && kit.HeroFigure(text, style, color, whole, modifier)) return
    val scale = when (visual) {
        VisualTheme.Shunya -> 1.75f
        else -> kit?.heroFigureScale ?: 1f
    }
    val sized = if (scale == 1f) style else style.copy(fontSize = style.fontSize * scale, lineHeight = style.lineHeight * scale)
    Text(text, modifier, style = sized, color = color, maxLines = 1, softWrap = false)
}

/** A progress track's height in this theme (Mudra 8dp). */
@Composable
fun progressTrackHeight(): Dp = when (FinioTheme.visual) {
    VisualTheme.Shunya -> 3.dp
    VisualTheme.Mudra -> 8.dp
    else -> com.slowatcoding.finio.ui.theme.kits.kitFor(FinioTheme.visual)?.progressTrackHeight ?: 8.dp
}

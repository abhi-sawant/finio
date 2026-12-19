package com.slowatcoding.finio.ui.theme.kits

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathMeasure
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.slowatcoding.finio.ui.navigation.FinioTab
import com.slowatcoding.finio.ui.shell.tabClickable
import com.slowatcoding.finio.ui.theme.CssShadow
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.cssShadow
import com.slowatcoding.finio.ui.theme.rememberReducedMotion
import com.slowatcoding.finio.ui.theme.rgba

/*
 * Patang's signature pieces (web: themes/patang.css + components/ui/extras/patang.tsx):
 * the tissue kite in the hero's corner, the firki-and-manja footer, the diamond add button and
 * the sky-surface tab bar. All decorative: the hero text already says what they show.
 */

/** The kite colours for one mode: tissue panels, their opacity, and how they mix. */
internal class PatangTissue(
    val mag: Color, val saff: Color, val green: Color, val cyan: Color, val vio: Color,
    val alpha: Float, val blend: BlendMode, val ink: Color,
)

internal fun patangTissue(dark: Boolean) = if (dark) {
    PatangTissue(hex(0xFF5EA8), hex(0xFFB938), hex(0x7DDC5A), hex(0x4CC9F0), hex(0xA98BFF), 0.62f, BlendMode.Screen, hex(0xF1F3FF))
} else {
    PatangTissue(hex(0xE0287A), hex(0xF59E0B), hex(0x3FAE2A), hex(0x19A7D9), hex(0x7B4FD6), 0.78f, BlendMode.Multiply, hex(0x14204A))
}

private val Ease = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)

/** A rhombus with softened corners: the add button (web `.fab::before`, a rotated rounded square). */
internal object PatangDiamond : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val w = size.width
        val h = size.height
        val k = 0.16f // how much of each edge the corner rounding eats
        fun lerp(a: Offset, b: Offset, t: Float) = Offset(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
        val pts = listOf(Offset(w / 2, 0f), Offset(w, h / 2), Offset(w / 2, h), Offset(0f, h / 2))
        val p = Path()
        for (i in pts.indices) {
            val prev = pts[(i + 3) % 4]
            val cur = pts[i]
            val next = pts[(i + 1) % 4]
            val a = lerp(cur, prev, k)
            val b = lerp(cur, next, k)
            if (i == 0) p.moveTo(a.x, a.y) else p.lineTo(a.x, a.y)
            p.quadraticTo(cur.x, cur.y, b.x, b.y)
        }
        p.close()
        return Outline.Generic(p)
    }
}

/** Draws the 200-unit kite (web `.kite` SVG) into a [side]-px square at the origin. */
private fun DrawScope.drawKite(side: Float, t: PatangTissue) {
    val s = side / 200f
    scale(s, s, pivot = Offset.Zero) {
        fun tri(vararg xy: Float) = Path().apply {
            moveTo(xy[0], xy[1]); for (i in 2 until xy.size step 2) lineTo(xy[i], xy[i + 1]); close()
        }
        drawPath(tri(100f, 4f, 100f, 100f, 4f, 100f), t.mag, alpha = t.alpha, blendMode = t.blend)
        drawPath(tri(100f, 4f, 196f, 100f, 100f, 100f), t.saff, alpha = t.alpha, blendMode = t.blend)
        drawPath(tri(4f, 100f, 100f, 100f, 100f, 196f), t.vio, alpha = t.alpha, blendMode = t.blend)
        drawPath(tri(196f, 100f, 100f, 100f, 100f, 196f), t.cyan, alpha = t.alpha, blendMode = t.blend)
        drawPath(tri(152f, 70f, 196f, 114f, 152f, 158f, 108f, 114f), t.green, alpha = t.alpha - 0.1f, blendMode = t.blend)
        val spine = Path().apply { moveTo(100f, 4f); lineTo(100f, 196f); moveTo(4f, 100f); quadraticTo(100f, 52f, 196f, 100f) }
        drawPath(spine, t.ink.copy(alpha = 0.55f), style = Stroke(width = 1.4f))
        drawPath(tri(100f, 4f, 196f, 100f, 100f, 196f, 4f, 100f), t.ink.copy(alpha = 0.35f), style = Stroke(width = 1f))
    }
}

/** The hero surface: a sky-tinted tissue panel with the kite flying off its top-right corner. */
@Composable
internal fun Modifier.patangHero(shape: Shape): Modifier {
    val colors = FinioTheme.colors
    val dark = colors.isDark
    val t = patangTissue(dark)
    val surface = colors.card
    val tint = if (dark) rgba(76, 201, 240, 0.05f) else rgba(25, 167, 217, 0.14f)
    val shadow = if (dark) {
        listOf(CssShadow(y = 16.dp, blur = 32.dp, spread = (-22).dp, color = rgba(6, 8, 30, 0.8f)))
    } else {
        listOf(CssShadow(y = 14.dp, blur = 30.dp, spread = (-22).dp, color = rgba(20, 32, 74, 0.45f)))
    }
    return this
        .cssShadow(shape, shadow)
        .clip(shape)
        // The tissue panes blend (Multiply/Screen) against the surface drawn just below them; an
        // offscreen layer gives them that opaque destination instead of the window's, which
        // otherwise speckles where panes overlap.
        .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
        .drawBehind {
            drawRect(surface)
            drawRect(tint)
            val side = 176.dp.toPx()
            translate(left = size.width - side + 44.dp.toPx(), top = -34.dp.toPx()) { drawKite(side, t) }
        }
}

/**
 * The firki and manja (web `.manja`, a 300×72 drawing): the spool's ring is how much of the
 * budget is left; the string pays out to a small kite that flies higher the more days remain.
 */
@Composable
internal fun PatangManja(spentPercent: Float, isOver: Boolean, elapsed: Float, daysLeft: Int) {
    val colors = FinioTheme.colors
    val t = patangTissue(colors.isDark)
    val period = LocalHeroPeriod.current
    val total = period?.totalDays?.coerceAtLeast(1)
        ?: if (elapsed in 0.01f..0.99f) ((daysLeft) / (1f - elapsed)).toInt().coerceIn(daysLeft.coerceAtLeast(1), 366) else 31
    val left = (if (isOver) 0f else 100f - spentPercent).coerceIn(0f, 100f)
    val ky = 58f - (daysLeft.coerceIn(0, total).toFloat() / total) * 46f
    val ring = if (isOver) colors.destructive else t.mag
    val track = colors.border

    val reduced = rememberReducedMotion()
    val pay = remember(left, ky) { Animatable(if (reduced) 1f else 0f) }
    LaunchedEffect(left, ky, reduced) {
        if (!reduced) { pay.snapTo(0f); pay.animateTo(1f, tween(1300, easing = Ease)) }
    }

    Canvas(
        Modifier
            .padding(top = 10.dp)
            .fillMaxWidth()
            .aspectRatio(300f / 72f)
            .clearAndSetSemantics { },
    ) {
        val s = size.width / 300f
        scale(s, s, pivot = Offset.Zero) {
            // the spool: track, the remaining-budget ring, hub and axle
            val r = 14f
            val c = Offset(22f, 50f)
            drawCircle(track, r, c, style = Stroke(5f))
            if (left > 0f) {
                drawArc(
                    ring, -90f, 360f * left / 100f, useCenter = false,
                    topLeft = Offset(c.x - r, c.y - r), size = Size(2 * r, 2 * r),
                    style = Stroke(5f, cap = StrokeCap.Round),
                )
            }
            drawCircle(t.saff, 6f, c)
            drawLine(t.ink.copy(alpha = 0.6f), Offset(22f, 36f), Offset(22f, 64f), 1.5f)
            drawLine(t.ink.copy(alpha = 0.6f), Offset(8f, 50f), Offset(36f, 50f), 1.5f)

            // the manja, paid out from the spool
            val string = Path().apply { moveTo(34f, 42f); quadraticTo(170f, ky + 26f, 276f, ky + 6f) }
            val m = PathMeasure().apply { setPath(string, false) }
            val shown = Path()
            m.getSegment(0f, m.length * pay.value, shown, true)
            drawPath(shown, t.mag, style = Stroke(1.4f, cap = StrokeCap.Round))

            // the little kite, settling into place
            val settle = (1f - pay.value) * 6f
            translate(282f, ky + settle) {
                val kk = Path().apply { moveTo(0f, -10f); lineTo(8f, 0f); lineTo(0f, 10f); lineTo(-8f, 0f); close() }
                drawPath(kk, t.cyan)
                drawPath(kk, t.ink, style = Stroke(1f))
                drawLine(t.ink.copy(alpha = 0.7f), Offset(0f, -10f), Offset(0f, 10f), 0.9f)
                drawLine(t.ink.copy(alpha = 0.7f), Offset(-8f, 0f), Offset(8f, 0f), 0.9f)
                val tail = Path().apply { moveTo(0f, 10f); relativeQuadraticTo(-3f, 6f, 2f, 10f) }
                drawPath(tail, t.mag, style = Stroke(1.2f))
            }
        }
    }
}

private val TabStyle = TextStyle(fontFamily = PatangFonts.Onest, fontSize = 11.5.sp)

/** The tab bar: the sky's surface with a soft upward shadow; the current tab's icon in magenta. */
@Composable
internal fun PatangTabBar(active: FinioTab?, onSelect: (FinioTab) -> Unit, modifier: Modifier) {
    val colors = FinioTheme.colors
    val shadow = if (colors.isDark) {
        listOf(CssShadow(y = (-10).dp, blur = 26.dp, spread = (-20).dp, color = rgba(3, 4, 16, 0.9f)))
    } else {
        listOf(CssShadow(y = (-10).dp, blur = 26.dp, spread = (-20).dp, color = rgba(20, 32, 74, 0.5f)))
    }
    Row(
        modifier
            .fillMaxWidth()
            .cssShadow(RectangleShape, shadow)
            .background(colors.card)
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(start = 2.dp, end = 2.dp, top = 10.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FinioTab.entries.forEach { tab ->
            val selected = tab == active
            val icon = remember(tab, selected) { tab.icon(if (selected) 2f else 1.6f) }
            Column(
                Modifier.weight(1f).tabClickable(selected) { onSelect(tab) }.padding(vertical = 2.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Icon(icon, contentDescription = null, modifier = Modifier.size(21.dp), tint = if (selected) colors.primary else colors.mutedForeground)
                Text(
                    tab.label,
                    style = TabStyle.copy(fontWeight = FontWeight(if (selected) 600 else 400)),
                    color = if (selected) colors.foreground else colors.mutedForeground,
                    maxLines = 1,
                )
            }
        }
    }
}

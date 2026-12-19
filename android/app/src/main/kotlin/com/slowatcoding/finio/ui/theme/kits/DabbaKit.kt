package com.slowatcoding.finio.ui.theme.kits

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.sp
import com.slowatcoding.finio.ui.shell.tabClickable
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.rememberReducedMotion
import java.util.Calendar
import java.util.Locale
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.R
import com.slowatcoding.finio.ui.mudra.Denomination
import com.slowatcoding.finio.ui.navigation.FinioTab
import com.slowatcoding.finio.ui.theme.CssShadow
import com.slowatcoding.finio.ui.theme.FinioShapeScale
import com.slowatcoding.finio.ui.theme.FinioTypeScale
import com.slowatcoding.finio.ui.theme.ThemePalette
import com.slowatcoding.finio.ui.theme.VisualTheme
import com.slowatcoding.finio.ui.theme.rgba

/**
 * Dabba — the steel tiffin and the codes Mumbai's dabbawalas paint on its lid
 * (web/src/themes/dabba.css). Brushed pale steel in the light, dark gunmetal in the dark; sections
 * stack like tiers with a rim between them, and accounts and categories carry short enamel-painted
 * codes. Archivo — expanded for the figure and titles, normal width for rows; Saira Stencil One
 * only inside the painted codes.
 */
object DabbaKit : ThemeKit {
    override val visual = VisualTheme.Dabba
    override fun palette(dark: Boolean): ThemePalette = if (dark) Dark else Light

    private val Light by lazy { LightTones.toPalette(VisualTheme.Dabba, dark = false) }
    private val Dark by lazy { DarkTones.toPalette(VisualTheme.Dabba, dark = true) }
    override val type: FinioTypeScale get() = Scale
    override val shapes: FinioShapeScale get() = Shapes
    override fun coinInk(dark: Boolean) = hex(if (dark) 0xFF6A5C else 0xC62A22)

    // ── the add button: a round steel lid knob with a painted red plus ──
    @Composable
    override fun coinDecoration(shape: Shape): Modifier {
        val dark = FinioTheme.colors.isDark
        val rim = if (dark) hex(0x0A0C0D) else hex(0x8E979E)
        val shine = Color.White.copy(alpha = if (dark) 0.18f else 0.7f)
        return Modifier.drawBehind {
            val r = size.minDimension / 2f
            // The lid's turned ring, then a highlight across its upper half.
            drawCircle(rim, r - 0.75.dp.toPx(), style = Stroke(1.5.dp.toPx()))
            drawCircle(rim.copy(alpha = 0.45f), r - 6.dp.toPx(), style = Stroke(1.dp.toPx()))
            drawArc(shine, 200f, 140f, false, Offset(5.dp.toPx(), 5.dp.toPx()),
                Size(size.width - 10.dp.toPx(), size.height - 10.dp.toPx()), style = Stroke(1.5.dp.toPx(), cap = StrokeCap.Round))
        }
    }

    // ── progress: an enamel stripe painted into a groove ──
    override val progressTrackHeight: Dp get() = 8.dp

    // ── the hero: a steel tier with a ridged rim along its foot ──
    @Composable
    override fun heroContainer(shape: Shape): Modifier {
        val colors = FinioTheme.colors
        val dark = colors.isDark
        val top = if (dark) hex(0x1E2327) else hex(0xF7F8F9)
        val bottom = if (dark) hex(0x171B1E) else hex(0xE9ECEE)
        val grain = if (dark) Color.White.copy(alpha = 0.025f) else Color.Black.copy(alpha = 0.025f)
        val rimDark = if (dark) hex(0x0A0C0D) else hex(0xB9C0C5)
        val rimLight = if (dark) hex(0x2B3135) else Color.White
        return Modifier
            .clip(shape)
            .background(Brush.verticalGradient(listOf(top, bottom)))
            .drawWithContent {
                // Brushed grain: fine horizontal strokes, the subject's own material.
                val step = 3.dp.toPx()
                var y = step
                while (y < size.height) {
                    drawLine(grain, Offset(0f, y), Offset(size.width, y), 1f)
                    y += step
                }
                drawContent()
                // The rim: a dark groove and its lit edge, 7dp up from the foot.
                val rimY = size.height - 7.dp.toPx()
                drawLine(rimDark, Offset(0f, rimY), Offset(size.width, rimY), 1.5.dp.toPx())
                drawLine(rimLight, Offset(0f, rimY + 1.5.dp.toPx()), Offset(size.width, rimY + 1.5.dp.toPx()), 1.dp.toPx())
                val w = 1.dp.toPx()
                drawRoundRect(colors.border, Offset(w / 2, w / 2), Size(size.width - w, size.height - w),
                    CornerRadius(14.dp.toPx()), style = Stroke(w))
            }
    }

    override fun heroPadding(wide: Boolean) =
        if (wide) PaddingValues(30.dp, 24.dp, 30.dp, 32.dp) else PaddingValues(18.dp, 16.dp, 18.dp, 24.dp)

    override val heroFigureScale: Float get() = 1.04f

    /** The lid's route code (the period's month, e.g. DEC26) beside "Day n of N". */
    @Composable
    override fun HeroScene(elapsed: Float, spentPercent: Float, isOver: Boolean) {
        val colors = FinioTheme.colors
        val period = LocalHeroPeriod.current
        val code = remember { routeCode(Calendar.getInstance()) }
        val day = period?.let { "Day ${it.dayOfPeriod} of ${it.totalDays}" }
        Row(
            Modifier.fillMaxWidth().padding(bottom = 2.dp).clearAndSetSemantics { },
            horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.End),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (day != null) Text(day, style = TextStyle(fontFamily = DabbaFonts.Archivo, fontSize = 12.sp), color = colors.mutedForeground)
            CodeChip(code, ink = colors.foreground, fill = colors.card, outlined = true)
        }
    }

    /** The overall budget as an enamel stripe painted along the rim, with a painted tick for today. */
    @Composable
    override fun HeroFooter(elapsed: Float, spentPercent: Float, isOver: Boolean, daysLeft: Int) {
        val colors = FinioTheme.colors
        val dark = colors.isDark
        val reduced = rememberReducedMotion()
        val brush = remember { Animatable(if (reduced) 1f else 0f) }
        LaunchedEffect(Unit) { if (!reduced) brush.animateTo(1f, tween(900, delayMillis = 150, easing = BrushEase)) }
        val enamel = when {
            isOver || spentPercent > 100f -> colors.destructive
            spentPercent > 85f -> colors.warning
            else -> if (dark) hex(0x3FB874) else hex(0x1F9A5A)
        }
        val groove = if (dark) hex(0x0A0C0D) else hex(0xD2D7DB)
        val tick = if (dark) hex(0xFF6A5C) else hex(0xC62A22)
        val underPace = spentPercent / 100f <= elapsed
        Column(Modifier.fillMaxWidth().padding(top = 12.dp)) {
            Canvas(
                Modifier
                    .fillMaxWidth()
                    .height(18.dp)
                    .semantics { contentDescription = "${spentPercent.toInt()}% of the budget spent" },
            ) {
                val h = 8.dp.toPx()
                val top = (size.height - h) / 2f
                val r = CornerRadius(h / 2f)
                drawRoundRect(groove, Offset(0f, top), Size(size.width, h), r)
                val fill = size.width * (spentPercent / 100f).coerceIn(0f, 1f) * brush.value
                if (fill > 0f) drawRoundRect(enamel, Offset(0f, top), Size(fill.coerceAtLeast(h), h), r)
                // Painted, so a little uneven: a thinner lighter stroke along the enamel's top.
                if (fill > h) drawLine(Color.White.copy(alpha = 0.22f), Offset(h / 2, top + 2.dp.toPx()), Offset(fill - h / 2, top + 2.dp.toPx()), 1.dp.toPx(), StrokeCap.Round)
                val x = size.width * elapsed.coerceIn(0f, 1f)
                drawLine(tick, Offset(x, 0f), Offset(x + 1.5.dp.toPx(), size.height), 3.dp.toPx(), StrokeCap.Round)
            }
            Text(
                if (underPace) "Under pace" else "Ahead of pace",
                Modifier.align(Alignment.End).padding(top = 2.dp).clearAndSetSemantics { },
                style = TextStyle(fontFamily = DabbaFonts.Archivo, fontSize = 12.sp, fontWeight = FontWeight(600)),
                color = if (underPace) colors.positive else colors.warning,
            )
        }
    }

    override val replacesHeroBar: Boolean get() = true

    // ── chrome: a steel shelf with a rim along its top; the active tab gets a painted red dash ──
    @Composable
    override fun TabBar(active: FinioTab?, onSelect: (FinioTab) -> Unit, modifier: Modifier) {
        val colors = FinioTheme.colors
        val dark = colors.isDark
        val shelf = if (dark) hex(0x161A1D) else hex(0xEEF0F1)
        val rimDark = if (dark) hex(0x0A0C0D) else hex(0xC3C9CE)
        val rimLight = if (dark) hex(0x2B3135) else Color.White
        val paint = if (dark) hex(0xFF6A5C) else hex(0xC62A22)
        Row(
            modifier
                .fillMaxWidth()
                .background(shelf)
                .drawBehind {
                    drawLine(rimDark, Offset(0f, 0.75.dp.toPx()), Offset(size.width, 0.75.dp.toPx()), 1.5.dp.toPx())
                    drawLine(rimLight, Offset(0f, 2.dp.toPx()), Offset(size.width, 2.dp.toPx()), 1.dp.toPx())
                }
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(start = 6.dp, end = 6.dp, top = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FinioTab.entries.forEach { tab ->
                val selected = tab == active
                val tint = if (selected) colors.foreground else colors.mutedForeground
                val icon = remember(tab, selected) { tab.icon(if (selected) 2.4f else 1.9f) }
                Column(
                    Modifier
                        .weight(1f)
                        .tabClickable(selected) { onSelect(tab) }
                        .padding(top = 6.dp, bottom = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    Icon(icon, contentDescription = null, modifier = Modifier.size(21.dp), tint = if (selected) paint else tint)
                    Text(tab.label, style = TabStyle, color = tint, fontWeight = FontWeight(if (selected) 700 else 500), maxLines = 1)
                    Box(
                        Modifier
                            .width(14.dp)
                            .height(3.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(if (selected) paint else Color.Transparent),
                    )
                }
            }
        }
    }
}

internal object DabbaFonts {
    /** Archivo at wdth 122 — the figure and titles. */
    val Expanded = FontFamily(
        listOf(500, 600, 700, 800).map { w ->
            Font(
                resId = R.font.dabba_archivo, weight = FontWeight(w),
                variationSettings = FontVariation.Settings(FontVariation.weight(w), FontVariation.width(122f)),
            )
        },
    )
    val Archivo = variableFamily(R.font.dabba_archivo, 400, 500, 600, 700)
    /** The painted lid codes only. */
    val Stencil = staticFamily(R.font.dabba_saira_stencil)
}

private val BrushEase = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)
private val TabStyle = TextStyle(fontFamily = DabbaFonts.Archivo, fontSize = 10.5.sp)

/** The lid's route code for a period: three-letter month + two-digit year, e.g. DEC26. */
internal fun routeCode(cal: Calendar): String {
    val m = cal.getDisplayName(Calendar.MONTH, Calendar.SHORT, Locale.ENGLISH)?.take(3)?.uppercase(Locale.ENGLISH) ?: ""
    return m + "%02d".format(cal.get(Calendar.YEAR) % 100)
}

/** A short code painted in stencil on a lid: an enamel chip, or ink outline on steel. */
@Composable
internal fun CodeChip(code: String, ink: Color, fill: Color, outlined: Boolean = false) {
    Box(
        Modifier
            .clip(RoundedCornerShape(5.dp))
            .background(fill)
            .then(if (outlined) Modifier.border(1.5.dp, ink, RoundedCornerShape(5.dp)) else Modifier)
            .padding(horizontal = 7.dp, vertical = 2.dp),
    ) {
        Text(code, style = TextStyle(fontFamily = DabbaFonts.Stencil, fontSize = 14.sp, letterSpacing = 0.04.sp), color = ink)
    }
}

private val Scale = FinioTypeScale(
    DabbaFonts.Expanded, DabbaFonts.Expanded, DabbaFonts.Archivo,
    displayWeight = 800, displayTracking = -0.02f, pageTitleWeight = 700, screenTitleWeight = 700,
    headlineWeight = 700, moneyWeight = 700, dialogTitleWeight = 700, titleWeight = 600,
)
private val Shapes = FinioShapeScale(base = 14.dp)

private val LightTones = KitTones(
    background = 0xE6E8E9, foreground = 0x15191C, card = 0xF3F4F5, popover = 0xF8F9FA,
    primary = 0x1D64B3, primaryForeground = 0xFFFFFF, muted = 0xDDE0E2, mutedForeground = 0x59626A,
    destructive = 0xC62A22, destructiveForeground = 0xFFFFFF, positive = 0x137A46, warning = 0x9A6400,
    border = hex(0xD7DBDE), input = hex(0xB3BAC0),
    charts = listOf(0xC62A22, 0xE9A21B, 0x1F9A5A, 0x1D64B3, 0x59626A),
    warningBand = 0xF6DEDB, warningBandForeground = 0x5A110C, warningBandAccent = 0xC62A22,
    gradPrimary = solidBrush(0x15191C), coin = linear(160f, 0xF7F8F9, 0xB9BFC4),
    register = linear(90f, 0x1F9A5A, 0x137A46),
    shadowTint = Color(30, 40, 50), scrim = rgba(21, 25, 28, 0.4f),
    cardShadow = listOf(CssShadow(y = 10.dp, blur = 22.dp, spread = (-16).dp, color = rgba(30, 40, 50, 0.45f))),
    floatShadow = listOf(CssShadow(y = 20.dp, blur = 40.dp, spread = (-18).dp, color = rgba(30, 40, 50, 0.5f))),
    coinShadow = listOf(CssShadow(y = 8.dp, blur = 16.dp, spread = (-8).dp, color = rgba(30, 40, 50, 0.55f))),
    notes = flatNotes(
        0x15191C,
        Denomination.Rs100 to 0xDDE7F3, Denomination.Rs500 to 0xDCEDE2, Denomination.Rs2000 to 0xF5DEDC,
        Denomination.Rs200 to 0xF6EACB, Denomination.Rs10 to 0xECE5DC, Denomination.Rs50 to 0xDCEBEF,
        Denomination.Rs20 to 0xE6EED8,
    ),
)

private val DarkTones = KitTones(
    background = 0x111416, foreground = 0xEEF0F1, card = 0x1A1E21, popover = 0x1F2427,
    primary = 0x7CB4F2, primaryForeground = 0x111416, muted = 0x23282C, mutedForeground = 0xA3ACB3,
    destructive = 0xFF7A6C, destructiveForeground = 0x111416, positive = 0x5FD08F, warning = 0xF2B63C,
    border = hex(0x2A3035), input = hex(0x454D53),
    charts = listOf(0xFF6A5C, 0xF2B63C, 0x5FD08F, 0x6AA8EE, 0xA3ACB3),
    warningBand = 0x2E1816, warningBandForeground = 0xFFE1DD, warningBandAccent = 0xFF6A5C,
    gradPrimary = solidBrush(0x1D64B3), coin = linear(160f, 0x8A949C, 0x353C42),
    register = linear(90f, 0x3FB874, 0x5FD08F),
    shadowTint = Color(0, 0, 0), scrim = rgba(0, 0, 0, 0.6f),
    cardShadow = listOf(CssShadow(y = 12.dp, blur = 24.dp, spread = (-16).dp, color = rgba(0, 0, 0, 0.7f))),
    floatShadow = listOf(CssShadow(y = 20.dp, blur = 40.dp, spread = (-18).dp, color = rgba(0, 0, 0, 0.8f))),
    coinShadow = listOf(CssShadow(y = 8.dp, blur = 16.dp, spread = (-8).dp, color = rgba(0, 0, 0, 0.7f))),
    notes = flatNotes(
        0xEEF0F1,
        Denomination.Rs100 to 0x18222E, Denomination.Rs500 to 0x16241C, Denomination.Rs2000 to 0x2A1817,
        Denomination.Rs200 to 0x2A2414, Denomination.Rs10 to 0x231F1A, Denomination.Rs50 to 0x152328,
        Denomination.Rs20 to 0x1F2516,
    ),
)

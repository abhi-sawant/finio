package com.slowatcoding.finio.ui.theme.kits

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.slowatcoding.finio.R
import com.slowatcoding.finio.ui.mudra.Denomination
import com.slowatcoding.finio.ui.navigation.FinioTab
import com.slowatcoding.finio.ui.shell.tabClickable
import com.slowatcoding.finio.ui.theme.CssShadow
import com.slowatcoding.finio.ui.theme.FinioShapeScale
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioTypeScale
import com.slowatcoding.finio.ui.theme.ThemePalette
import com.slowatcoding.finio.ui.theme.VisualTheme
import com.slowatcoding.finio.ui.theme.rememberReducedMotion
import com.slowatcoding.finio.ui.theme.rgba
import kotlin.math.roundToInt

/**
 * Bidri — Bidar's blackened metalware inlaid with silver wire (web/src/themes/bidri.css,
 * design-prototypes/themes/src/bidri.mjs). Dark is the true piece: near-black oxidised metal lit only
 * by silver hairlines. Light is the reversed casting: pewter ground, oxidised-black ink, gunmetal
 * lines. Marcellus (engraved, flared) sets the hero figure and page titles; Albert Sans everything
 * read, money included. Surfaces are outlined, never shadowed.
 *
 * The signature is the inlay wire ([HeroFooter]): the budget as a polished silver wire laid into a
 * black engraved groove, day-of-period notches cut beneath and today an inlaid diamond. The hero
 * carries an inlaid double frame with a vine and rosette engraved in its corner ([heroContainer]).
 *
 * Marcellus has no rupee sign, so [HeroFigure] sets just that glyph in Albert Sans.
 */
object BidriKit : ThemeKit {
    override val visual = VisualTheme.Bidri
    override fun palette(dark: Boolean): ThemePalette = if (dark) Dark else Light

    private val Light by lazy { LightTones.toPalette(VisualTheme.Bidri, dark = false) }
    private val Dark by lazy { DarkTones.toPalette(VisualTheme.Bidri, dark = true) }
    override val type: FinioTypeScale get() = Scale
    override val shapes: FinioShapeScale get() = Shapes

    // ── the add button: an oxidised (or, in dark, polished silver) coin with an inlaid ring ──
    override fun coinInk(dark: Boolean) = hex(if (dark) 0x0A0A09 else 0xECEBE7)
    override val coinShape: Shape get() = CircleShape

    @Composable
    override fun coinDecoration(shape: Shape): Modifier {
        val dark = FinioTheme.colors.isDark
        val ring = coinInk(dark)
        return Modifier.drawWithContent {
            drawContent()
            val r = size.minDimension / 2f
            drawCircle(ring, radius = r - 3.5.dp.toPx(), style = Stroke(1.dp.toPx()))
        }
    }

    // ── progress: a fine engraved groove ──
    override val progressTrackHeight: Dp get() = 7.dp

    @Composable
    override fun progressDecoration(): Modifier {
        val t = tones(FinioTheme.colors.isDark)
        return Modifier.drawBehind { drawGroove(t, Offset.Zero, size) }
    }

    // ── the hero: an inlaid double frame with the vine and rosette in its corner ──
    @Composable
    override fun heroContainer(shape: Shape): Modifier {
        val colors = FinioTheme.colors
        val t = tones(colors.isDark)
        val card = colors.card
        return Modifier.drawBehind {
            val r = 14.dp.toPx()
            val hair = 1.dp.toPx()
            drawRoundRect(card, cornerRadius = CornerRadius(r))
            // Outer frame (--in2), then 4dp of field, then the inner hairline (--in).
            drawRoundRect(
                t.in2, Offset(hair / 2f, hair / 2f), Size(size.width - hair, size.height - hair),
                CornerRadius(r - hair / 2f), style = Stroke(hair),
            )
            val inset = 4.5.dp.toPx()
            drawRoundRect(
                t.in1, Offset(inset, inset), Size(size.width - 2 * inset, size.height - 2 * inset),
                CornerRadius((r - inset).coerceAtLeast(2f)), style = Stroke(hair),
            )
            // Prototype: 128px motif box at top -2, right -4, in a 120-unit viewBox.
            val box = 128.dp.toPx()
            translate(size.width - box + 4.dp.toPx(), -2.dp.toPx()) {
                scale(box / 120f, Offset.Zero) { drawVine(t.in2.copy(alpha = 0.95f), hair * 120f / box) }
            }
        }
    }

    override fun heroPadding(wide: Boolean): PaddingValues =
        if (wide) PaddingValues(32.dp, 26.dp, 32.dp, 22.dp) else PaddingValues(20.dp, 18.dp, 20.dp, 16.dp)

    override val replacesHeroBar: Boolean get() = true

    /** Marcellus at ~58px, the rupee sign in Albert Sans (Marcellus has none). */
    @Composable
    override fun HeroFigure(text: String, style: TextStyle, color: Color, whole: Boolean, modifier: Modifier): Boolean {
        val base = style.fontSize
        val size = if (base.isSp && base.value in 1f..80f) (base.value * 1.12f).coerceIn(40f, 62f).sp else 58.sp
        val figure = buildAnnotatedString {
            for (ch in text) {
                if (ch == '₹') withStyle(SpanStyle(fontFamily = BidriFonts.Albert, fontWeight = FontWeight.W400, fontSize = size * 0.72f)) { append(ch) }
                else append(ch)
            }
        }
        Text(
            figure,
            modifier,
            style = style.copy(
                fontFamily = BidriFonts.Marcellus,
                fontWeight = FontWeight.W400,
                fontSize = size,
                lineHeight = size * 1.06f,
                letterSpacing = 0.005.em,
            ),
            color = color,
            maxLines = 1,
            softWrap = false,
        )
        return true
    }

    /** The inlay wire: groove, silver wire laid in from the left once, day notches, today diamond. */
    @Composable
    override fun HeroFooter(elapsed: Float, spentPercent: Float, isOver: Boolean, daysLeft: Int) {
        val colors = FinioTheme.colors
        val t = tones(colors.isDark)
        val reduced = rememberReducedMotion()
        val lay = remember { Animatable(if (reduced) 1f else 0f) }
        LaunchedEffect(Unit) { if (!reduced) lay.animateTo(1f, tween(1300, delayMillis = 150, easing = ExpoOut)) }
        val spent = spentPercent.coerceAtLeast(0f)
        val today = elapsed.coerceIn(0f, 1f)
        val period = LocalHeroPeriod.current
        val (total, day) = remember(elapsed, daysLeft, period) {
            if (period != null) {
                val n = period.totalDays.coerceAtLeast(1)
                n to period.dayOfPeriod.coerceIn(1, n)
            } else {
                val n = (daysLeft / (1f - today).coerceAtLeast(0.03f)).roundToInt().coerceIn(daysLeft.coerceAtLeast(1), 366)
                n to (n - daysLeft + 1).coerceIn(1, n)
            }
        }
        val wire: Brush = when {
            isOver -> Brush.verticalGradient(listOf(colors.destructive, colors.destructive))
            spent >= 85f -> Brush.verticalGradient(listOf(colors.warning, colors.warning))
            else -> Brush.verticalGradient(0f to t.wireHi, 0.55f to t.wire, 1f to t.wire)
        }
        val underPace = spent <= today * 100f
        Column(
            Modifier
                .padding(top = 10.dp)
                .widthIn(max = 512.dp)
                .semantics { contentDescription = "${spent.roundToInt()}% of the budget spent, day $day of $total" },
        ) {
            Canvas(Modifier.fillMaxWidth().height(36.dp).clearAndSetSemantics { }) {
                val grooveTop = 18.dp.toPx()
                val grooveH = 7.dp.toPx()
                drawGroove(t, Offset(0f, grooveTop), Size(size.width, grooveH))
                // the wire
                val f = (spent / 100f).coerceIn(0f, 1f) * lay.value
                if (f > 0f) {
                    val inX = 1.dp.toPx()
                    val inY = 1.5.dp.toPx()
                    val w = (size.width - 2 * inX) * f
                    drawRoundRect(
                        wire, Offset(inX, grooveTop + inY), Size(w, grooveH - 2 * inY),
                        CornerRadius(3.dp.toPx()),
                    )
                }
                // day notches beneath: long at day 1, every fifth and the last
                val ny = grooveTop + grooveH + 5.dp.toPx()
                val n = total.coerceAtLeast(2)
                val span = size.width - 2.dp.toPx()
                for (i in 1..n) {
                    val x = 1.dp.toPx() + span * (i - 1) / (n - 1)
                    val long = i == 1 || i % 5 == 0 || i == n
                    val h = (if (long) 6 else 3).dp.toPx()
                    drawLine(t.in2, Offset(x, ny), Offset(x, ny + h), 1.dp.toPx())
                }
                // today: an inlaid diamond over the groove's top edge
                val mx = (size.width * today).coerceIn(5.dp.toPx(), size.width - 5.dp.toPx())
                val d = 8.dp.toPx()
                val cy = 17.dp.toPx()
                rotate(45f, Offset(mx, cy)) {
                    drawRect(colors.card, Offset(mx - d / 2f, cy - d / 2f), Size(d, d))
                    drawRect(t.wire, Offset(mx - d / 2f, cy - d / 2f), Size(d, d), style = Stroke(1.5.dp.toPx()))
                }
            }
            Row(
                Modifier.fillMaxWidth().padding(top = 4.dp).clearAndSetSemantics { },
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Day $day of $total", style = CaptionStyle, color = colors.mutedForeground)
                val paceColor = if (isOver || !underPace) colors.warning else colors.positive
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Canvas(Modifier.size(10.dp)) {
                        val s = 5.dp.toPx()
                        rotate(45f) { drawRect(paceColor, Offset(center.x - s / 2f, center.y - s / 2f), Size(s, s)) }
                    }
                    Text(
                        if (isOver) "Over budget" else if (underPace) "Under pace" else "Ahead of pace",
                        Modifier.padding(start = 4.dp),
                        style = CaptionStyle,
                        color = paceColor,
                    )
                }
            }
        }
    }

    // ── chrome: an engraved hairline along the top; the current page carries an inlaid diamond ──
    @Composable
    override fun TabBar(active: FinioTab?, onSelect: (FinioTab) -> Unit, modifier: Modifier) {
        val colors = FinioTheme.colors
        val t = tones(colors.isDark)
        Row(
            modifier
                .fillMaxWidth()
                .background(colors.background)
                .drawBehind { drawLine(t.in1, Offset(0f, 0.5.dp.toPx()), Offset(size.width, 0.5.dp.toPx()), 1.dp.toPx()) }
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(start = 6.dp, end = 6.dp, top = 12.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FinioTab.entries.forEach { tab ->
                val selected = tab == active
                val tint = if (selected) colors.foreground else colors.mutedForeground
                val icon = remember(tab) { tab.icon(1.5f) }
                Column(
                    Modifier
                        .weight(1f)
                        .tabClickable(selected) { onSelect(tab) }
                        .drawBehind {
                            if (selected) {
                                val d = 7.dp.toPx()
                                val cx = size.width / 2f
                                val cy = -6.dp.toPx()
                                withTransform({ rotate(45f, Offset(cx, cy)) }) {
                                    drawRect(t.wire, Offset(cx - d / 2f, cy - d / 2f), Size(d, d))
                                }
                            }
                        }
                        .padding(horizontal = 2.dp, vertical = 4.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Icon(icon, contentDescription = null, modifier = Modifier.size(21.dp), tint = tint)
                    Text(
                        tab.label,
                        style = if (selected) TabStyle.copy(fontWeight = FontWeight.W600) else TabStyle,
                        color = tint,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

// ───────────────────────────── drawing ─────────────────────────────

/** The prototype's metal tokens for one mode (`--in`, `--in2`, `--wire`, `--wire-hi`, `--gv`). */
private class BidriTones(val in1: Color, val in2: Color, val wire: Color, val wireHi: Color, val groove: Color, val dark: Boolean)

private val LightMetal = BidriTones(hex(0xA3A49F), hex(0x77786F), hex(0x2A2C2E), hex(0x5B5E61), hex(0xD9D8D2), dark = false)
private val DarkMetal = BidriTones(hex(0x33332F), hex(0x5C5D59), hex(0xD9DBDD), hex(0xFFFFFF), hex(0x030303), dark = true)
private fun tones(dark: Boolean) = if (dark) DarkMetal else LightMetal

/** An engraved channel: the cut, a shade along its top inner edge and (dark) a lit lower lip. */
private fun DrawScope.drawGroove(t: BidriTones, at: Offset, sz: Size) {
    val r = CornerRadius((sz.height / 2f).coerceAtMost(4.dp.toPx()))
    drawRoundRect(t.groove, at, sz, r)
    val shade = if (t.dark) rgba(0, 0, 0, 0.9f) else rgba(0, 0, 0, 0.22f)
    drawRoundRect(shade, at, Size(sz.width, 1.5.dp.toPx().coerceAtMost(sz.height)), r)
    if (t.dark) drawLine(rgba(255, 255, 255, 0.06f), Offset(at.x + r.x, at.y + sz.height + 0.5.dp.toPx()), Offset(at.x + sz.width - r.x, at.y + sz.height + 0.5.dp.toPx()), 1.dp.toPx())
}

/** The engraved vine and eight-petal rosette, in the prototype's 120×120 viewBox units. */
private fun DrawScope.drawVine(color: Color, stroke: Float) {
    val s = Stroke(stroke)
    val c = Offset(92f, 28f)
    drawCircle(color, 18f, c, style = s)
    drawCircle(color, 11f, c, style = s)
    drawCircle(color, 3f, c, style = s)
    val petal = Path().apply {
        moveTo(92f, 10f); quadraticTo(97f, 19f, 92f, 28f); quadraticTo(87f, 19f, 92f, 10f); close()
    }
    for (a in 0 until 8) rotate(a * 45f, c) { drawPath(petal, color, style = s) }
    drawPath(Path().apply { moveTo(74f, 28f); cubicTo(60f, 28f, 56f, 40f, 56f, 52f); cubicTo(56f, 66f, 44f, 72f, 32f, 72f); cubicTo(20f, 72f, 12f, 82f, 12f, 96f) }, color, style = s)
    drawPath(Path().apply { moveTo(56f, 52f); quadraticTo(46f, 44f, 48f, 34f); quadraticTo(58f, 40f, 56f, 52f); close() }, color, style = s)
    drawPath(Path().apply { moveTo(42f, 70f); quadraticTo(40f, 58f, 30f, 56f); quadraticTo(30f, 68f, 42f, 70f); close() }, color, style = s)
    drawPath(Path().apply { moveTo(14f, 88f); quadraticTo(4f, 82f, 6f, 72f); quadraticTo(16f, 78f, 14f, 88f); close() }, color, style = s)
    drawCircle(color, 2f, Offset(56f, 52f), style = s)
    drawCircle(color, 2f, Offset(32f, 72f), style = s)
}

private val ExpoOut = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)

// ───────────────────────────── type & shape ─────────────────────────────

internal object BidriFonts {
    val Marcellus = staticFamily(R.font.bidri_marcellus)
    val Albert = variableFamily(R.font.bidri_albert_sans, 400, 500, 600, 700)
}

// Marcellus is single-weight, so every role it sets is 400. Money is Albert Sans (it has the ₹);
// the hero figure alone is Marcellus, through [BidriKit.HeroFigure].
private val Scale = FinioTypeScale(
    BidriFonts.Marcellus, BidriFonts.Albert, BidriFonts.Albert,
    displayWeight = 400, displayTracking = 0.005f, pageTitleWeight = 400, screenTitleWeight = 400,
    headlineWeight = 400, moneyWeight = 600, dialogTitleWeight = 400, titleWeight = 600,
)
private val Shapes = FinioShapeScale(base = 14.dp)

private val TabStyle = TextStyle(fontFamily = BidriFonts.Albert, fontWeight = FontWeight.W400, fontSize = 11.5.sp)
private val CaptionStyle = TextStyle(fontFamily = BidriFonts.Albert, fontWeight = FontWeight.W400, fontSize = 13.sp, fontFeatureSettings = "tnum")

// ───────────────────────────── palettes ─────────────────────────────

private val LightTones = KitTones(
    background = 0xECEBE7, foreground = 0x161615, card = 0xF6F5F2, popover = 0xFAF9F6,
    primary = 0x2A2C2E, primaryForeground = 0xFFFFFF, muted = 0xE2E1DC, mutedForeground = 0x5D5C57,
    destructive = 0x9A4128, destructiveForeground = 0xFFFFFF, positive = 0x2C6A53, warning = 0x86600D,
    border = hex(0xC9C8C2), input = hex(0xA3A49F),
    charts = listOf(0x2A2C2E, 0x2C6A53, 0x9A4128, 0x86600D, 0x77786F),
    warningBand = 0xF1E9DA, warningBandForeground = 0x4A3405, warningBandAccent = 0x86600D,
    gradPrimary = solidBrush(0x1F2123), coin = linear(160f, 0x3A3D40, 0x1A1B1D),
    register = Brush.verticalGradient(0f to hex(0x5B5E61), 0.55f to hex(0x2A2C2E), 1f to hex(0x2A2C2E)),
    glassBorder = hex(0xA3A49F),
    shadowTint = Color(22, 22, 21), scrim = rgba(22, 22, 21, 0.4f),
    floatShadow = listOf(CssShadow(y = 16.dp, blur = 36.dp, spread = (-18).dp, color = rgba(22, 22, 21, 0.35f))),
    coinShadow = listOf(CssShadow(y = 10.dp, blur = 22.dp, spread = (-10).dp, color = rgba(0, 0, 0, 0.55f))),
    notes = flatNotes(
        0x161615,
        Denomination.Rs100 to 0xE4E5E6, Denomination.Rs500 to 0xE3E7E2, Denomination.Rs2000 to 0xEFE3DE,
        Denomination.Rs200 to 0xEEE8DA, Denomination.Rs10 to 0xEAE4DC, Denomination.Rs50 to 0xE0E8E9,
        Denomination.Rs20 to 0xE6EADC,
    ),
)

private val DarkTones = KitTones(
    background = 0x0A0A09, foreground = 0xE6E5E0, card = 0x121211, popover = 0x171716,
    primary = 0xD9DBDD, primaryForeground = 0x0A0A09, muted = 0x1B1B19, mutedForeground = 0x9C9B95,
    destructive = 0xD68B70, destructiveForeground = 0x0A0A09, positive = 0x8FB8A4, warning = 0xD1AD66,
    border = hex(0x2A2A27), input = hex(0x5C5D59),
    charts = listOf(0xD9DBDD, 0x8FB8A4, 0xD68B70, 0xD1AD66, 0x77786F),
    warningBand = 0x1C1710, warningBandForeground = 0xF2E3C2, warningBandAccent = 0xD1AD66,
    gradPrimary = solidBrush(0x3A3D40), coin = linear(160f, 0xF2F3F4, 0x9FA3A7),
    register = Brush.verticalGradient(0f to hex(0xFFFFFF), 0.55f to hex(0xD9DBDD), 1f to hex(0xD9DBDD)),
    glassBorder = hex(0x33332F),
    shadowTint = Color(0, 0, 0), scrim = rgba(0, 0, 0, 0.65f),
    floatShadow = listOf(CssShadow(y = 16.dp, blur = 36.dp, spread = (-18).dp, color = rgba(0, 0, 0, 0.85f))),
    coinShadow = listOf(CssShadow(y = 10.dp, blur = 22.dp, spread = (-10).dp, color = rgba(0, 0, 0, 0.8f))),
    notes = flatNotes(
        0xE6E5E0,
        Denomination.Rs100 to 0x16171A, Denomination.Rs500 to 0x141815, Denomination.Rs2000 to 0x1C1512,
        Denomination.Rs200 to 0x1B1810, Denomination.Rs10 to 0x191512, Denomination.Rs50 to 0x121819,
        Denomination.Rs20 to 0x161911,
    ),
)

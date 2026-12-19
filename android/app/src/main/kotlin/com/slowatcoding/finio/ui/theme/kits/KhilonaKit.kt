package com.slowatcoding.finio.ui.theme.kits

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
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
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.slowatcoding.finio.R
import com.slowatcoding.finio.ui.mudra.Denomination
import com.slowatcoding.finio.ui.navigation.FinioTab
import com.slowatcoding.finio.ui.shell.tabClickable
import com.slowatcoding.finio.ui.theme.CssShadow
import com.slowatcoding.finio.ui.theme.EaseOutExpo
import com.slowatcoding.finio.ui.theme.FinioShapeScale
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioTypeScale
import com.slowatcoding.finio.ui.theme.ThemePalette
import com.slowatcoding.finio.ui.theme.VisualTheme
import com.slowatcoding.finio.ui.theme.cssShadow
import com.slowatcoding.finio.ui.theme.rememberReducedMotion
import com.slowatcoding.finio.ui.theme.rgba

/**
 * Khilona — Channapatna lacquered wooden toys (web/src/themes/khilona.css). Pale turned maple in
 * the light, lacquered walnut in the dark; glossy lac colours — vermilion, turmeric, leaf green,
 * indigo — on bead and capsule shapes. Baloo Bhai 2 sets the figure and titles, Hanken Grotesk the
 * rows. Account tints are lac colours by type: bank indigo, savings leaf, card vermilion.
 *
 * Signature: the month's budget as ten turned beads on a spindle (lacquered = spent, bare maple =
 * left, a peg for today), and the add button as a lacquered spinning top that spins once.
 *
 * Hanken Grotesk has no rupee sign; in body text that glyph falls to the system font.
 */
object KhilonaKit : ThemeKit {
    override val visual = VisualTheme.Khilona
    override fun palette(dark: Boolean): ThemePalette = if (dark) Dark else Light

    private val Light by lazy { LightTones.toPalette(VisualTheme.Khilona, dark = false) }
    private val Dark by lazy { DarkTones.toPalette(VisualTheme.Khilona, dark = true) }
    override val type: FinioTypeScale get() = Scale
    override val shapes: FinioShapeScale get() = Shapes
    override fun coinInk(dark: Boolean) = Color.White

    // ── the add button: a lacquered top, turmeric ring, one slow spin per app start ──
    @Composable
    override fun coinDecoration(shape: Shape): Modifier {
        val dark = FinioTheme.colors.isDark
        val ring = Lac.tur(dark)
        val reduced = rememberReducedMotion()
        val spin = remember { Animatable(if (reduced || topSpun) 0f else -540f) }
        LaunchedEffect(Unit) {
            if (!reduced && !topSpun) {
                topSpun = true
                spin.animateTo(0f, tween(1600, delayMillis = 200, easing = EaseOutExpo))
            }
        }
        return Modifier
            .drawWithContent {
                val r = size.minDimension / 2f
                val c = Offset(size.width / 2f, size.height / 2f)
                // Inset gloss: a bright cap at the top, a dark lip at the bottom.
                drawCircle(
                    Brush.verticalGradient(
                        0f to Color.White.copy(alpha = if (dark) 0.32f else 0.45f), 0.18f to Color.Transparent,
                        0.78f to Color.Transparent, 1f to Color(0x59500A00),
                    ),
                    r, c,
                )
                drawCircle(ring, r - 10.5.dp.toPx(), c, style = Stroke(3.dp.toPx()))
                rotate(spin.value, c) { this@drawWithContent.drawContent() }
            }
    }

    override val progressTrackHeight: Dp get() = 10.dp

    /** A turned groove: a soft gloss along the top of the track and a shaded lip below. */
    @Composable
    override fun progressDecoration(): Modifier {
        val dark = FinioTheme.colors.isDark
        return Modifier.drawWithContent {
            drawContent()
            drawRect(
                Brush.verticalGradient(
                    0f to Color.White.copy(alpha = if (dark) 0.18f else 0.45f), 0.35f to Color.Transparent,
                    0.7f to Color.Transparent, 1f to Color.Black.copy(alpha = if (dark) 0.3f else 0.12f),
                ),
            )
        }
    }

    // ── the hero: a 16dp maple panel with a soft lacquer shadow ──
    @Composable
    override fun heroContainer(shape: Shape): Modifier {
        val colors = FinioTheme.colors
        return Modifier
            .cssShadow(shape, FinioTheme.shadows.card)
            .clip(shape)
            .background(colors.card)
    }

    override fun heroPadding(wide: Boolean) =
        if (wide) PaddingValues(28.dp, 24.dp, 28.dp, 22.dp) else PaddingValues(16.dp, 14.dp, 16.dp, 14.dp)

    override val replacesHeroBar: Boolean get() = true

    @Composable
    override fun HeroFooter(elapsed: Float, spentPercent: Float, isOver: Boolean, daysLeft: Int) {
        val period = LocalHeroPeriod.current
        val today = remember(elapsed, period) {
            if (period != null && period.totalDays > 1) {
                ((period.dayOfPeriod - 1).toFloat() / (period.totalDays - 1)).coerceIn(0f, 1f)
            } else {
                elapsed.coerceIn(0f, 1f)
            }
        }
        // aria-hidden on the web: the caption above already says what was spent.
        Spindle(
            percent = spentPercent,
            hot = isOver || spentPercent > 85f,
            today = today,
            modifier = Modifier.padding(top = 14.dp).clearAndSetSemantics { },
        )
    }

    // ── chrome: a maple sheet with rounded top corners; the current tab sits in a turmeric bead ──
    @Composable
    override fun TabBar(active: FinioTab?, onSelect: (FinioTab) -> Unit, modifier: Modifier) {
        val colors = FinioTheme.colors
        val dark = colors.isDark
        val sheet = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp)
        Row(
            modifier
                .fillMaxWidth()
                .cssShadow(
                    sheet,
                    listOf(CssShadow(y = (-10).dp, blur = 24.dp, spread = (-18).dp, color = if (dark) rgba(0, 0, 0, 0.7f) else rgba(80, 40, 10, 0.45f))),
                )
                .clip(sheet)
                .background(colors.card)
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(start = 4.dp, end = 4.dp, top = 10.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FinioTab.entries.forEach { tab ->
                val selected = tab == active
                val icon = remember(tab, selected) { tab.icon(if (selected) 2f else 1.6f) }
                val tint = if (selected) colors.foreground else colors.mutedForeground
                Column(
                    Modifier.weight(1f).tabClickable(selected) { onSelect(tab) },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Box(
                        Modifier
                            .width(52.dp)
                            .height(27.dp)
                            .then(if (selected) Modifier.lacquer(Lac.tur(dark), RoundedCornerShape(50)) else Modifier),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(icon, contentDescription = null, modifier = Modifier.size(21.dp), tint = if (selected) Color(0xFF2B1D3A) else tint)
                    }
                    Text(
                        tab.label,
                        style = TabLabel.copy(fontWeight = FontWeight(if (selected) 700 else 500)),
                        color = tint,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

/** Set once the add top has spun, so it spins on the first Home only, not on every screen. */
private var topSpun = false

private val TabLabel = TextStyle(fontFamily = KhilonaFonts.Hanken, fontSize = 11.5.sp, lineHeight = 14.sp)

/** The four lac colours, per mode (web `--ver`, `--tur`, `--leaf`, `--ind`). */
private object Lac {
    fun ver(dark: Boolean) = hex(if (dark) 0xFF6A45 else 0xD8401F)
    fun tur(dark: Boolean) = hex(if (dark) 0xF4BD3A else 0xE9A91A)
    fun leaf(dark: Boolean) = hex(if (dark) 0x5EC27A else 0x2F8A4A)
    fun ind(dark: Boolean) = hex(if (dark) 0x8495FF else 0x33459C)
    fun all(dark: Boolean) = listOf(ver(dark), tur(dark), leaf(dark), ind(dark))
    fun wood(dark: Boolean) = hex(if (dark) 0x3F281B else 0xEAD9BD)
    fun wood2(dark: Boolean) = hex(if (dark) 0x4C3021 else 0xDCC29B)
}

/** A lacquered fill: the colour, a gloss cap and a shaded lip (web `--gloss`). */
private fun Modifier.lacquer(color: Color, shape: Shape): Modifier = this
    .clip(shape)
    .background(color, shape)
    .drawWithContent {
        drawRect(
            Brush.verticalGradient(
                0f to Color.White.copy(alpha = 0.5f), 0.12f to Color.Transparent,
                0.75f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.18f),
            ),
        )
        drawContent()
    }

/**
 * The stacking spindle (web `KhilonaExtra` / prototype `.sp`): a rod with indigo end caps and ten
 * turned beads. The first `round(percent / 10)` are lacquered in turn (vermilion, turmeric, leaf,
 * indigo — all vermilion when [hot]) and slide on once; the rest are bare maple. A peg marks [today].
 */
@Composable
private fun Spindle(percent: Float, hot: Boolean, today: Float, modifier: Modifier = Modifier) {
    val colors = FinioTheme.colors
    val dark = colors.isDark
    val filled = (percent.coerceIn(0f, 100f) / 100f * BEADS).let { kotlin.math.round(it).toInt() }
    val reduced = rememberReducedMotion()
    val slide = remember(filled) { List(BEADS) { Animatable(if (reduced) 1f else 0f) } }
    slide.forEachIndexed { i, a ->
        LaunchedEffect(filled, i) {
            if (!reduced && i < filled) a.animateTo(1f, tween(700, delayMillis = 120 + i * 70, easing = EaseOutExpo))
        }
    }
    val lac = Lac.all(dark)
    val ind = Lac.ind(dark)
    val wood = Lac.wood(dark)
    val rod = Lac.wood2(dark)
    val ink = colors.foreground
    val shadow = if (dark) Color.Black.copy(alpha = 0.45f) else Color(0x80501E00)
    Column(modifier.fillMaxWidth()) {
        Box(Modifier.fillMaxWidth().height(16.dp)) {
            // "Today" sits above the peg; clamp so it never runs off either edge.
            androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth()) {
                val track = maxWidth - 28.dp
                val x = (14.dp + track * today).coerceAtMost(maxWidth - 44.dp)
                Text(
                    "Today",
                    Modifier.padding(start = x + 6.dp),
                    style = TextStyle(fontFamily = KhilonaFonts.Hanken, fontSize = 11.5.sp, lineHeight = 14.sp, fontWeight = FontWeight(600)),
                    color = ink,
                    maxLines = 1,
                )
            }
        }
        Canvas(Modifier.fillMaxWidth().height(50.dp)) {
            val pad = 14.dp.toPx()
            val gap = 3.dp.toPx()
            val cy = size.height / 2f
            // rod and end caps
            drawRoundRect(rod, Offset(4.dp.toPx(), cy - 3.dp.toPx()), Size(size.width - 8.dp.toPx(), 6.dp.toPx()), CornerRadius(3.dp.toPx()))
            val capW = 12.dp.toPx(); val capH = 22.dp.toPx()
            for (left in listOf(0f, size.width - capW)) {
                glossyPill(ind, Offset(left, cy - capH / 2f), Size(capW, capH))
            }
            val bw = (size.width - 2 * pad - gap * (BEADS - 1)) / BEADS
            val bh = 38.dp.toPx()
            for (i in 0 until BEADS) {
                val on = i < filled
                val t = slide[i].value
                val dx = if (on) (1f - t) * -60.dp.toPx() else 0f
                val alpha = if (on) t else 1f
                val tl = Offset(pad + i * (bw + gap) + dx, cy - bh / 2f)
                val c = if (on) (if (hot) lac[0] else lac[i % 4]) else wood
                if (on) {
                    drawOval(shadow.copy(alpha = shadow.alpha * alpha), Offset(tl.x + 1.dp.toPx(), tl.y + 5.dp.toPx()), Size(bw - 2.dp.toPx(), bh - 4.dp.toPx()))
                }
                bead(c, tl, Size(bw, bh), alpha, if (on) 0.55f else 0.35f, dark)
            }
            // the peg for today
            val px = pad + (size.width - 2 * pad) * today
            drawLine(ink, Offset(px, -2.dp.toPx()), Offset(px, size.height + 2.dp.toPx()), 2.dp.toPx())
            drawCircle(ink, 5.dp.toPx(), Offset(px, 0f))
        }
    }
}

private const val BEADS = 10

private fun DrawScope.bead(color: Color, tl: Offset, size: Size, alpha: Float, shine: Float, dark: Boolean) {
    drawOval(color, tl, size, alpha = alpha)
    drawOval(
        Brush.verticalGradient(
            0f to Color.White.copy(alpha = if (dark) 0.3f else 0.38f), 0.15f to Color.Transparent,
            0.7f to Color.Transparent, 1f to Color(0x2E783C14),
            startY = tl.y, endY = tl.y + size.height,
        ),
        tl, size, alpha = alpha,
    )
    // the highlight
    drawOval(
        Color.White.copy(alpha = shine),
        Offset(tl.x + size.width * 0.22f, tl.y + size.height * 0.12f),
        Size(size.width * 0.3f, size.height * 0.22f),
        alpha = alpha,
    )
}

private fun DrawScope.glossyPill(color: Color, tl: Offset, size: Size) {
    val r = CornerRadius(size.width / 2f)
    drawRoundRect(color, tl, size, r)
    drawRoundRect(
        Brush.verticalGradient(
            0f to Color.White.copy(alpha = 0.45f), 0.2f to Color.Transparent, 1f to Color.Black.copy(alpha = 0.2f),
            startY = tl.y, endY = tl.y + size.height,
        ),
        tl, size, r,
    )
}

internal object KhilonaFonts {
    val Baloo = variableFamily(R.font.khilona_baloo_bhai, 500, 600, 700, 800)
    val Hanken = variableFamily(R.font.khilona_hanken_grotesk, 400, 500, 600, 700)
}

private val Scale = FinioTypeScale(
    KhilonaFonts.Baloo, KhilonaFonts.Baloo, KhilonaFonts.Hanken,
    displayWeight = 800, displayTracking = -0.02f, pageTitleWeight = 800, screenTitleWeight = 700,
    headlineWeight = 700, moneyWeight = 700, dialogTitleWeight = 700, titleWeight = 600,
)
private val Shapes = FinioShapeScale(base = 16.dp)

private val LightTones = KitTones(
    background = 0xF6EFE2, foreground = 0x2B1D3A, card = 0xFFFAF1, popover = 0xFFFCF6,
    primary = 0x33459C, primaryForeground = 0xFFFFFF, muted = 0xEFE3CF, mutedForeground = 0x6E5B52,
    accent = 0xEAD9BD, destructive = 0xB9321A, destructiveForeground = 0xFFFFFF, positive = 0x1F7A3E, warning = 0x8A5A00,
    border = hex(0xE6D7BF), input = hex(0xCDB894),
    charts = listOf(0xD8401F, 0xE9A91A, 0x2F8A4A, 0x33459C, 0x8A5A3A),
    warningBand = 0xFBE4D6, warningBandForeground = 0x5A1E0C, warningBandAccent = 0xD8401F,
    gradPrimary = linear(160f, 0x3F52B0, 0x2B3A88), coin = linear(160f, 0xF0603A, 0xC8361A),
    register = linear(90f, 0xD8401F, 0xE9A91A),
    shadowTint = Color(110, 60, 20), scrim = rgba(43, 29, 58, 0.4f),
    cardShadow = listOf(CssShadow(y = 14.dp, blur = 26.dp, spread = (-18).dp, color = rgba(110, 60, 20, 0.45f))),
    floatShadow = listOf(CssShadow(y = 22.dp, blur = 40.dp, spread = (-18).dp, color = rgba(110, 60, 20, 0.5f))),
    coinShadow = listOf(CssShadow(y = 10.dp, blur = 18.dp, spread = (-8).dp, color = rgba(200, 54, 26, 0.55f))),
    notes = flatNotes(
        0x2B1D3A,
        Denomination.Rs100 to 0xE3E6F6, Denomination.Rs500 to 0xE2F0E2, Denomination.Rs2000 to 0xFBE2D8,
        Denomination.Rs200 to 0xFBEDC8, Denomination.Rs10 to 0xF1E2CC, Denomination.Rs50 to 0xE0EEF2,
        Denomination.Rs20 to 0xEDF2D2,
    ),
    borderWidth = 0.dp,
)

private val DarkTones = KitTones(
    background = 0x170D09, foreground = 0xF5E9D8, card = 0x22140E, popover = 0x2A1911,
    primary = 0x9AA8FF, primaryForeground = 0x170D09, muted = 0x2E1C14, mutedForeground = 0xBFA38D,
    accent = 0x3F281B, destructive = 0xFF8A6B, destructiveForeground = 0x170D09, positive = 0x7FD697, warning = 0xF6C65A,
    border = hex(0x36231A), input = hex(0x5A3D2C),
    charts = listOf(0xFF6A45, 0xF4BD3A, 0x5EC27A, 0x8495FF, 0xC9A07A),
    warningBand = 0x3A1C12, warningBandForeground = 0xFFE3D6, warningBandAccent = 0xFF6A45,
    gradPrimary = linear(160f, 0x5466DA, 0x3F4FC0), coin = linear(160f, 0xFF7A55, 0xE04A28),
    register = linear(90f, 0xFF6A45, 0xF4BD3A),
    shadowTint = Color(0, 0, 0), scrim = rgba(0, 0, 0, 0.6f),
    cardShadow = listOf(CssShadow(y = 16.dp, blur = 28.dp, spread = (-16).dp, color = rgba(0, 0, 0, 0.6f))),
    floatShadow = listOf(CssShadow(y = 22.dp, blur = 40.dp, spread = (-18).dp, color = rgba(0, 0, 0, 0.75f))),
    coinShadow = listOf(CssShadow(y = 10.dp, blur = 18.dp, spread = (-8).dp, color = rgba(0, 0, 0, 0.6f))),
    notes = flatNotes(
        0xF5E9D8,
        Denomination.Rs100 to 0x23223A, Denomination.Rs500 to 0x1D2A1C, Denomination.Rs2000 to 0x3A1A12,
        Denomination.Rs200 to 0x382A12, Denomination.Rs10 to 0x2E1D14, Denomination.Rs50 to 0x1A2A2E,
        Denomination.Rs20 to 0x2A2E16,
    ),
    borderWidth = 0.dp,
)

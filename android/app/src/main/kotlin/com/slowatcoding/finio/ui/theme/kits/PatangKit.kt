package com.slowatcoding.finio.ui.theme.kits

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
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
 * Patang — kite day over Ahmedabad rooftops (web/src/themes/patang.css). A clear winter sky in the
 * light, a night-indigo sky in the dark; translucent tissue colours (magenta, saffron, parrot
 * green, sky cyan, violet). Yatra One sets the figure and titles, Onest the rows. Account marks are
 * kite colours by type: bank cyan, savings green, card magenta.
 *
 * Onest has no rupee sign; in body text that glyph falls to the system font.
 *
 * Signature pieces live in PatangPieces.kt: the tissue kite drawn into the hero surface
 * ([patangHero]), the firki and manja under the budget copy ([PatangManja], standing in for the
 * shared bar), the diamond add button ([PatangDiamond]) and the tab bar ([PatangTabBar]).
 */
object PatangKit : ThemeKit {
    override val visual = VisualTheme.Patang
    override fun palette(dark: Boolean): ThemePalette = if (dark) Dark else Light

    private val Light by lazy { LightTones.toPalette(VisualTheme.Patang, dark = false) }
    private val Dark by lazy { DarkTones.toPalette(VisualTheme.Patang, dark = true) }
    override val type: FinioTypeScale get() = Scale
    override val shapes: FinioShapeScale get() = Shapes
    override fun coinInk(dark: Boolean) = if (dark) hex(0x0B0E24) else Color.White

    // ── the add button: a magenta tissue diamond ──
    override val coinShape: Shape get() = PatangDiamond

    // ── the hero: a tinted tissue panel, the kite in its corner, the firki and manja below ──
    @Composable
    override fun heroContainer(shape: Shape): Modifier = Modifier.patangHero(shape)
    override fun heroPadding(wide: Boolean) =
        if (wide) PaddingValues(32.dp, 28.dp, 32.dp, 24.dp) else PaddingValues(18.dp, 18.dp, 18.dp, 14.dp)
    override val replacesHeroBar: Boolean get() = true

    @Composable
    override fun HeroFooter(elapsed: Float, spentPercent: Float, isOver: Boolean, daysLeft: Int) =
        PatangManja(spentPercent, isOver, elapsed, daysLeft)

    @Composable
    override fun TabBar(active: FinioTab?, onSelect: (FinioTab) -> Unit, modifier: Modifier) =
        PatangTabBar(active, onSelect, modifier)
}

internal object PatangFonts {
    val Yatra = staticFamily(R.font.patang_yatra_one)
    val Onest = variableFamily(R.font.patang_onest, 400, 500, 600, 700)
}

private val Scale = FinioTypeScale(
    PatangFonts.Yatra, PatangFonts.Yatra, PatangFonts.Onest,
    displayWeight = 400, displayTracking = -0.01f, pageTitleWeight = 400, screenTitleWeight = 400,
    headlineWeight = 400, moneyWeight = 400, dialogTitleWeight = 400, titleWeight = 600,
)
private val Shapes = FinioShapeScale(base = 14.dp)

private val LightTones = KitTones(
    background = 0xEEF5FA, foreground = 0x14204A, card = 0xFBFDFF, popover = 0xFFFFFF,
    primary = 0xB8185C, primaryForeground = 0xFFFFFF, muted = 0xE3ECF4, mutedForeground = 0x4F5A85,
    destructive = 0xC01A61, destructiveForeground = 0xFFFFFF, positive = 0x1D7612, warning = 0x975500,
    border = hex(0xDBE5EF), input = hex(0xB5C3D6),
    charts = listOf(0xE0287A, 0x19A7D9, 0x3FAE2A, 0xF59E0B, 0x7B4FD6),
    warningBand = 0xFCEBD2, warningBandForeground = 0x4D2C00, warningBandAccent = 0xF59E0B,
    gradPrimary = solidBrush(0xC81E6A), coin = linear(160f, 0xF0388A, 0xC81E6A),
    register = linear(90f, 0xE0287A, 0xF59E0B),
    shadowTint = Color(20, 32, 74), scrim = rgba(20, 32, 74, 0.4f),
    cardShadow = listOf(CssShadow(y = 14.dp, blur = 30.dp, spread = (-22).dp, color = rgba(20, 32, 74, 0.45f))),
    floatShadow = listOf(CssShadow(y = 20.dp, blur = 40.dp, spread = (-20).dp, color = rgba(20, 32, 74, 0.5f))),
    coinShadow = listOf(CssShadow(y = 10.dp, blur = 18.dp, spread = (-8).dp, color = rgba(200, 30, 106, 0.5f))),
    notes = flatNotes(
        0x14204A,
        Denomination.Rs100 to 0xDDF1FA, Denomination.Rs500 to 0xE2F4DC, Denomination.Rs2000 to 0xFBE0EC,
        Denomination.Rs200 to 0xFDEFD5, Denomination.Rs10 to 0xF2E8DC, Denomination.Rs50 to 0xDDF3F6,
        Denomination.Rs20 to 0xEAF5D6,
    ),
    borderWidth = 0.dp,
)

private val DarkTones = KitTones(
    background = 0x0B0E24, foreground = 0xF1F3FF, card = 0x161B40, popover = 0x1A2048,
    primary = 0xFF86BB, primaryForeground = 0x0B0E24, muted = 0x1C2250, mutedForeground = 0xAAB1D8,
    destructive = 0xFF86BB, destructiveForeground = 0x0B0E24, positive = 0x8BE36B, warning = 0xFFC35A,
    border = hex(0x262C5A), input = hex(0x3B4378),
    charts = listOf(0xFF5EA8, 0x4CC9F0, 0x7DDC5A, 0xFFB938, 0xA98BFF),
    warningBand = 0x2A2220, warningBandForeground = 0xFFE9C7, warningBandAccent = 0xFFB938,
    gradPrimary = solidBrush(0xD61F70), coin = linear(160f, 0xFF7AB8, 0xFF4E9E),
    register = linear(90f, 0xFF5EA8, 0xFFB938),
    shadowTint = Color(6, 8, 30), scrim = rgba(3, 4, 16, 0.65f),
    cardShadow = listOf(CssShadow(y = 16.dp, blur = 32.dp, spread = (-22).dp, color = rgba(3, 4, 16, 0.8f))),
    floatShadow = listOf(CssShadow(y = 20.dp, blur = 40.dp, spread = (-20).dp, color = rgba(3, 4, 16, 0.85f))),
    coinShadow = listOf(CssShadow(y = 10.dp, blur = 18.dp, spread = (-8).dp, color = rgba(255, 78, 158, 0.35f))),
    notes = flatNotes(
        0xF1F3FF,
        Denomination.Rs100 to 0x13284A, Denomination.Rs500 to 0x16302A, Denomination.Rs2000 to 0x34183E,
        Denomination.Rs200 to 0x322A2A, Denomination.Rs10 to 0x2A2238, Denomination.Rs50 to 0x123040,
        Denomination.Rs20 to 0x22301E,
    ),
    borderWidth = 0.dp,
)

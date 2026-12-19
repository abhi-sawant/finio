package com.slowatcoding.finio.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.ui.mudra.Denomination
import com.slowatcoding.finio.ui.mudra.NoteStyle

/**
 * Per-theme values that are not colours, brushes or shadows: metrics components read, plus the
 * denomination tints. [visual] is the one thing a component may branch on for a signature piece.
 */
@Immutable
data class FinioSpec(
    val visual: VisualTheme = VisualTheme.Mudra,
    /** The hairline (or outline) around cards, tiles and outlined buttons. */
    val borderWidth: Dp = 1.dp,
    /** Account note tints for this theme; null means Mudra's own denomination colours. */
    val notes: Map<Denomination, NoteStyle>? = null,
)

val LocalFinioSpec = staticCompositionLocalOf { FinioSpec() }

/** Everything [FinioTheme] provides for one (theme, mode). */
@Immutable
class ThemePalette(val colors: FinioColors, val brushes: FinioBrushes, val shadows: FinioShadows, val spec: FinioSpec)

fun finioPalette(visual: VisualTheme, dark: Boolean, amoled: Boolean): ThemePalette {
    val black = dark && amoled
    com.slowatcoding.finio.ui.theme.kits.kitFor(visual)?.let { kit ->
        val p = kit.palette(dark)
        return if (black) p.amoled() else p
    }
    return when (visual) {
        VisualTheme.Mudra -> ThemePalette(
            colors = if (black) AmoledFinioColors else if (dark) DarkFinioColors else LightFinioColors,
            brushes = if (black) AmoledFinioBrushes else if (dark) DarkFinioBrushes else LightFinioBrushes,
            shadows = if (black) AmoledFinioShadows else if (dark) DarkFinioShadows else LightFinioShadows,
            spec = FinioSpec(),
        )
        else -> {
            val p = if (dark) ShunyaDark else ShunyaLight
            if (black) p.amoled() else p
        }
    }
}

/** `html.dark.amoled[data-visual-theme]`: a true-black field on any theme. */
private fun ThemePalette.amoled() = ThemePalette(
    colors.copy(isAmoled = true, background = Color.Black),
    brushes.copy(paper = SolidColor(Color.Transparent)),
    shadows,
    spec,
)

// ───────────────────────────── helpers ─────────────────────────────

private fun c(rgb: Long) = Color(0xFF000000 or rgb)
private fun solid(rgb: Long): Brush = SolidColor(c(rgb))

private fun colorsOf(
    dark: Boolean,
    background: Long, foreground: Long, card: Long, popover: Long,
    primary: Long, primaryFg: Long, secondary: Long, muted: Long, mutedFg: Long,
    accent: Long, accentFg: Long, destructive: Long, destructiveFg: Long,
    positive: Long, warning: Long, border: Color, input: Color,
    charts: List<Long>,
    warningBand: Long, warningBandFg: Long, warningBandAccent: Long,
    glass: Color, glassStrong: Color, glassBorder: Color, shadowTint: Color, scrim: Color,
) = FinioColors(
    isDark = dark,
    background = c(background), foreground = c(foreground),
    card = c(card), cardForeground = c(foreground),
    popover = c(popover), popoverForeground = c(foreground),
    primary = c(primary), primaryForeground = c(primaryFg),
    secondary = c(secondary), secondaryForeground = c(foreground),
    muted = c(muted), mutedForeground = c(mutedFg),
    accent = c(accent), accentForeground = c(accentFg),
    destructive = c(destructive), destructiveForeground = c(destructiveFg),
    positive = c(positive), warning = c(warning),
    border = border, input = input, ring = c(primary),
    chart1 = c(charts[0]), chart2 = c(charts[1]), chart3 = c(charts[2]), chart4 = c(charts[3]), chart5 = c(charts[4]),
    sidebar = c(card), sidebarForeground = c(foreground),
    sidebarPrimary = c(primary), sidebarPrimaryForeground = c(primaryFg),
    sidebarAccent = c(accent), sidebarAccentForeground = c(accentFg),
    sidebarBorder = border, sidebarRing = c(primary),
    warningBand = c(warningBand), warningBandForeground = c(warningBandFg), warningBandAccent = c(warningBandAccent),
    engraving = Color.Transparent,
    glass = glass, glassStrong = glassStrong, glassBorder = glassBorder, glassHighlight = Color.Transparent,
    shadowTint = shadowTint, scrim = scrim,
)

private fun shadowsOf(
    card: List<CssShadow>, float: List<CssShadow>, glow: List<CssShadow>, coin: List<CssShadow>,
    tile: List<CssShadow>, tabBar: List<CssShadow>, tint: Color,
) = stock(tint).let { s ->
    FinioShadows(
        card = card, float = float, glowPrimary = glow, glowSuccess = glow, glowDanger = glow,
        coin = coin, tile = tile, tabBar = tabBar, noteChip = emptyList(),
        xs = s[0], sm = s[1], md = s[2], lg = s[3], xl = s[4],
    )
}

private fun brushesOf(
    primary: Brush, primarySoft: Brush, success: Brush, successSoft: Brush, danger: Brush, dangerSoft: Brush,
    info: Brush, warning: Brush, surface: Brush, coin: Brush, register: (Float) -> Brush, thread: Brush,
) = FinioBrushes(
    gradPrimary = primary, gradPrimarySoft = primarySoft, gradSuccess = success, gradSuccessSoft = successSoft,
    gradDanger = danger, gradDangerSoft = dangerSoft, gradInfo = info, gradWarning = warning,
    gradSurface = surface, paper = SolidColor(Color.Transparent), coin = coin, register = register, thread = thread,
)

private fun notes(vararg tints: Triple<Denomination, Pair<Long, Long>, Long>) =
    tints.associate { (d, bg, ink) -> d to NoteStyle(c(bg.first), c(bg.second), c(ink)) }

// ───────────────────────────── Shunya ─────────────────────────────

private fun shunyaNotes(ink: Long, a: Long, b: Long, cc: Long, d: Long, e: Long, f: Long, g: Long) = notes(
    Triple(Denomination.Rs100, a to a, ink), Triple(Denomination.Rs500, b to b, ink),
    Triple(Denomination.Rs2000, cc to cc, ink), Triple(Denomination.Rs200, d to d, ink),
    Triple(Denomination.Rs10, e to e, ink), Triple(Denomination.Rs50, f to f, ink), Triple(Denomination.Rs20, g to g, ink),
)

private val ShunyaLight = ThemePalette(
    colors = colorsOf(
        false, 0xFCFCFA, 0x0F0F10, 0xFCFCFA, 0xFFFFFF, 0x2740FF, 0xFFFFFF, 0xF1F1ED, 0xF1F1ED, 0x6D6D68,
        0xF1F1ED, 0x0F0F10, 0xC7361F, 0xFFFFFF, 0x12805A, 0x9A6200,
        border = c(0xE9E9E3), input = c(0xCFCFC8),
        charts = listOf(0x0F0F10, 0x2740FF, 0x12805A, 0xC7361F, 0x9A6200),
        warningBand = 0xF7ECE9, warningBandFg = 0x5A1A10, warningBandAccent = 0xC7361F,
        glass = Color.Transparent, glassStrong = c(0xFCFCFA), glassBorder = c(0xE9E9E3),
        shadowTint = Color(15, 15, 16), scrim = rgba(15, 15, 16, 0.3f),
    ),
    brushes = brushesOf(
        solid(0x0F0F10), solid(0xF1F1ED), solid(0x12805A), solid(0xE4F3EC), solid(0xC7361F), solid(0xF9E6E2),
        solid(0x2740FF), solid(0x9A6200), solid(0xFCFCFA), solid(0x0F0F10), { _ -> solid(0x0F0F10) }, solid(0x0F0F10),
    ),
    shadows = shadowsOf(
        card = emptyList(), float = listOf(CssShadow(y = 16.dp, blur = 40.dp, spread = (-20).dp, color = rgba(15, 15, 16, 0.35f))),
        glow = emptyList(), coin = emptyList(), tile = emptyList(), tabBar = emptyList(), tint = Color(15, 15, 16),
    ),
    spec = FinioSpec(
        VisualTheme.Shunya, 1.dp,
        shunyaNotes(0x0F0F10, 0xF2F3FB, 0xF1F5EE, 0xFBF0ED, 0xFAF5E5, 0xF6F0E8, 0xEEF6F8, 0xF4F8E8),
    ),
)

private val ShunyaDark = ThemePalette(
    colors = colorsOf(
        true, 0x0A0A0B, 0xF3F3EF, 0x0A0A0B, 0x141416, 0x8F9DFF, 0x0A0A0B, 0x18181A, 0x18181A, 0x9A9A94,
        0x1C1C1F, 0xF3F3EF, 0xFF8A76, 0x1A0A07, 0x5FD3A0, 0xF0BD5A,
        border = c(0x232325), input = c(0x3A3A3D),
        charts = listOf(0xF3F3EF, 0x8F9DFF, 0x5FD3A0, 0xFF8A76, 0xF0BD5A),
        warningBand = 0x25120F, warningBandFg = 0xFFE3DD, warningBandAccent = 0xFF8A76,
        glass = Color.Transparent, glassStrong = c(0x0A0A0B), glassBorder = c(0x232325),
        shadowTint = Color(0, 0, 0), scrim = rgba(0, 0, 0, 0.6f),
    ),
    brushes = brushesOf(
        solid(0x3346E0), solid(0x18181A), solid(0x12805A), solid(0x10261D), solid(0xC7361F), solid(0x2A1410),
        solid(0x2740FF), solid(0x9A6200), solid(0x0A0A0B), solid(0xF3F3EF), { _ -> solid(0xF3F3EF) }, solid(0xF3F3EF),
    ),
    shadows = shadowsOf(
        card = emptyList(), float = listOf(CssShadow(y = 16.dp, blur = 40.dp, spread = (-20).dp, color = rgba(0, 0, 0, 0.8f))),
        glow = emptyList(), coin = emptyList(), tile = emptyList(), tabBar = emptyList(), tint = Color(0, 0, 0),
    ),
    spec = FinioSpec(
        VisualTheme.Shunya, 1.dp,
        shunyaNotes(0xF3F3EF, 0x15161F, 0x141A14, 0x1F1413, 0x1E1A10, 0x1C1712, 0x111A1C, 0x171B0F),
    ),
)

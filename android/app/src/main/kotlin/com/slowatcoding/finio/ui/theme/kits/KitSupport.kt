package com.slowatcoding.finio.ui.theme.kits

import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.slowatcoding.finio.ui.mudra.Denomination
import com.slowatcoding.finio.ui.mudra.NoteStyle
import com.slowatcoding.finio.ui.theme.CssLinearGradient
import com.slowatcoding.finio.ui.theme.CssShadow
import com.slowatcoding.finio.ui.theme.FinioBrushes
import com.slowatcoding.finio.ui.theme.FinioColors
import com.slowatcoding.finio.ui.theme.FinioShadows
import com.slowatcoding.finio.ui.theme.FinioSpec
import com.slowatcoding.finio.ui.theme.Stop
import com.slowatcoding.finio.ui.theme.ThemePalette
import com.slowatcoding.finio.ui.theme.VisualTheme
import com.slowatcoding.finio.ui.theme.stock

/*
 * Shared building blocks for the kit themes (Bidri, Khilona, Dabba, Patang), so each kit file is
 * its world and nothing else. A kit describes one mode as a [KitTones] and turns it into a
 * [ThemePalette] with [KitTones.toPalette].
 */

/** `#rrggbb` as an opaque colour. */
internal fun hex(rgb: Long) = Color(0xFF000000 or rgb)

internal fun solidBrush(rgb: Long): Brush = SolidColor(hex(rgb))

/** CSS `linear-gradient(<angle>deg, a, b)`. */
internal fun linear(angle: Float, a: Long, b: Long): Brush =
    CssLinearGradient(angle, listOf(Stop(0f, hex(a)), Stop(1f, hex(b))))

/** One variable font at several weights; the wght axis is driven per weight, other axes stay default. */
internal fun variableFamily(res: Int, vararg weights: Int) = FontFamily(
    weights.map { w ->
        Font(resId = res, weight = FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))
    },
)

/** A static (single-weight) face, registered at [weight]. */
internal fun staticFamily(res: Int, weight: Int = 400) = FontFamily(Font(resId = res, weight = FontWeight(weight)))

/**
 * Account note tints by denomination (= account type: ₹100 bank, ₹500 savings, ₹2000 card,
 * ₹10 cash, ₹20 investment, ₹50 wallet, ₹200 deposits): a flat fill and its ink.
 */
internal fun flatNotes(ink: Long, vararg tints: Pair<Denomination, Long>): Map<Denomination, NoteStyle> {
    val given = tints.toMap()
    return Denomination.entries.associateWith { d ->
        val bg = given[d] ?: given.values.first()
        NoteStyle(hex(bg), hex(bg), hex(ink))
    }
}

/** Everything one mode of a kit theme decides. Names follow the web tokens (`--background` …). */
internal class KitTones(
    val background: Long,
    val foreground: Long,
    val card: Long,
    val popover: Long = card,
    val primary: Long,
    val primaryForeground: Long,
    val muted: Long,
    val mutedForeground: Long,
    val accent: Long = muted,
    val accentForeground: Long = foreground,
    val destructive: Long,
    val destructiveForeground: Long,
    val positive: Long,
    val warning: Long,
    val border: Color,
    val input: Color,
    val charts: List<Long>,
    val warningBand: Long,
    val warningBandForeground: Long,
    val warningBandAccent: Long,
    /** Filled primary actions; call sites put white text on it, so keep it deep. */
    val gradPrimary: Brush,
    /** Text and icons on [gradPrimary]; only a theme whose fill turns light in dark mode changes it. */
    val onPrimaryFill: Color = Color.White,
    val gradPrimarySoft: Brush = solidBrush(muted),
    val gradSuccess: Brush = solidBrush(positive),
    val gradSuccessSoft: Brush = solidBrush(muted),
    val gradDanger: Brush = solidBrush(destructive),
    val gradDangerSoft: Brush = solidBrush(warningBand),
    val gradInfo: Brush = gradPrimary,
    val gradWarning: Brush = solidBrush(warning),
    val gradSurface: Brush = solidBrush(card),
    val coin: Brush,
    /** The overall budget's fill (`--register`). */
    val register: Brush,
    /** The goal thread. */
    val thread: Brush = register,
    val glass: Color = Color.Transparent,
    val glassStrong: Color = hex(card),
    val glassBorder: Color = border,
    val shadowTint: Color,
    val scrim: Color,
    val cardShadow: List<CssShadow> = emptyList(),
    val floatShadow: List<CssShadow> = emptyList(),
    val glowShadow: List<CssShadow> = emptyList(),
    val coinShadow: List<CssShadow> = emptyList(),
    val tileShadow: List<CssShadow> = cardShadow,
    val tabBarShadow: List<CssShadow> = emptyList(),
    val notes: Map<Denomination, NoteStyle>? = null,
    val borderWidth: Dp = 1.dp,
) {
    fun toPalette(visual: VisualTheme, dark: Boolean): ThemePalette {
        val colors = FinioColors(
            isDark = dark,
            background = hex(background), foreground = hex(foreground),
            card = hex(card), cardForeground = hex(foreground),
            popover = hex(popover), popoverForeground = hex(foreground),
            primary = hex(primary), primaryForeground = hex(primaryForeground),
            secondary = hex(muted), secondaryForeground = hex(foreground),
            muted = hex(muted), mutedForeground = hex(mutedForeground),
            accent = hex(accent), accentForeground = hex(accentForeground),
            destructive = hex(destructive), destructiveForeground = hex(destructiveForeground),
            positive = hex(positive), warning = hex(warning),
            border = border, input = input, ring = hex(primary),
            chart1 = hex(charts[0]), chart2 = hex(charts[1]), chart3 = hex(charts[2]),
            chart4 = hex(charts[3]), chart5 = hex(charts[4]),
            sidebar = hex(card), sidebarForeground = hex(foreground),
            sidebarPrimary = hex(primary), sidebarPrimaryForeground = hex(primaryForeground),
            sidebarAccent = hex(accent), sidebarAccentForeground = hex(accentForeground),
            sidebarBorder = border, sidebarRing = hex(primary),
            warningBand = hex(warningBand), warningBandForeground = hex(warningBandForeground),
            warningBandAccent = hex(warningBandAccent),
            engraving = Color.Transparent,
            glass = glass, glassStrong = glassStrong, glassBorder = glassBorder, glassHighlight = Color.Transparent,
            shadowTint = shadowTint, scrim = scrim,
            onPrimaryFill = onPrimaryFill,
        )
        val brushes = FinioBrushes(
            gradPrimary = gradPrimary, gradPrimarySoft = gradPrimarySoft,
            gradSuccess = gradSuccess, gradSuccessSoft = gradSuccessSoft,
            gradDanger = gradDanger, gradDangerSoft = gradDangerSoft,
            gradInfo = gradInfo, gradWarning = gradWarning, gradSurface = gradSurface,
            paper = SolidColor(Color.Transparent), coin = coin, register = { _ -> register }, thread = thread,
        )
        val s = stock(shadowTint)
        val shadows = FinioShadows(
            card = cardShadow, float = floatShadow,
            glowPrimary = glowShadow, glowSuccess = glowShadow, glowDanger = glowShadow,
            coin = coinShadow, tile = tileShadow, tabBar = tabBarShadow, noteChip = emptyList(),
            xs = s[0], sm = s[1], md = s[2], lg = s[3], xl = s[4],
        )
        return ThemePalette(colors, brushes, shadows, FinioSpec(visual, borderWidth, notes))
    }
}

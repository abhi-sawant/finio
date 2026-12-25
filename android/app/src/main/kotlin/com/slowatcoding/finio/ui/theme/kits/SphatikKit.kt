package com.slowatcoding.finio.ui.theme.kits

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.slowatcoding.finio.R
import com.slowatcoding.finio.ui.components.bottomEdge
import com.slowatcoding.finio.ui.components.glassSurface
import com.slowatcoding.finio.ui.mudra.Denomination
import com.slowatcoding.finio.ui.navigation.FinioTab
import com.slowatcoding.finio.ui.shell.tabClickable
import com.slowatcoding.finio.ui.theme.CssShadow
import com.slowatcoding.finio.ui.theme.FinioShapeScale
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.FinioTypeScale
import com.slowatcoding.finio.ui.theme.ThemePalette
import com.slowatcoding.finio.ui.theme.VisualTheme
import com.slowatcoding.finio.ui.theme.rgba

/**
 * Sphatik (rock crystal) — ink on paper with frosted panels (web/src/themes/sphatik.css). No colour in
 * the chrome: filled controls are ink on paper, paper on ink in dark, so their text comes from
 * `onPrimaryFill`. The header and tab bar float as pills. Android cannot blur what is behind a view, so
 * the glass is more opaque than on the web.
 *
 * Grenze Gotisch is only the hero figure (its capital L reads as £); everything else is Bricolage
 * Grotesque, whose default optical size is the display cut, so each family sets `opsz`.
 */
object SphatikKit : ThemeKit {
    override val visual = VisualTheme.Sphatik
    override fun palette(dark: Boolean): ThemePalette = if (dark) Dark else Light

    private val Light by lazy { LightTones.toPalette(VisualTheme.Sphatik, dark = false) }
    private val Dark by lazy { DarkTones.toPalette(VisualTheme.Sphatik, dark = true) }
    override val type: FinioTypeScale get() = Scale
    override val shapes: FinioShapeScale get() = Shapes
    override fun coinInk(dark: Boolean) = if (dark) hex(0x0E0D12) else hex(0xEDECF2)
    override val fabBottom get() = 92.dp
    override val floatingHeader: Boolean get() = true

    @Composable
    override fun heroContainer(shape: androidx.compose.ui.graphics.Shape): Modifier =
        Modifier.glassSurface(shape, FinioTheme.colors.glass, FinioTheme.shadows.card)

    override fun heroPadding(wide: Boolean) =
        if (wide) PaddingValues(32.dp, 26.dp, 32.dp, 28.dp) else PaddingValues(20.dp, 18.dp, 20.dp, 20.dp)

    @Composable
    override fun HeroFigure(text: String, style: TextStyle, color: Color, whole: Boolean, modifier: Modifier): Boolean {
        Text(
            text,
            modifier,
            style = style.copy(
                fontFamily = SphatikFonts.Grenze,
                fontWeight = FontWeight(600),
                fontSize = style.fontSize * 1.35f,
                lineHeight = style.lineHeight * 1.35f,
                letterSpacing = 0.sp,
            ),
            color = color,
            maxLines = 1,
            softWrap = false,
        )
        return true
    }

    @Composable
    override fun TabBar(active: FinioTab?, onSelect: (FinioTab) -> Unit, modifier: Modifier) =
        SphatikTabBar(active, onSelect, modifier)
}

internal object SphatikFonts {
    val Grenze = variableFamily(R.font.sphatik_grenze, 600)
    val Title = bricolage(32f)
    val Text = bricolage(14f)

    private fun bricolage(opticalSize: Float) = FontFamily(
        listOf(400, 500, 600, 700, 800).map { w ->
            Font(
                resId = R.font.sphatik_bricolage,
                weight = FontWeight(w),
                variationSettings = FontVariation.Settings(
                    FontVariation.weight(w),
                    FontVariation.Setting("opsz", opticalSize),
                ),
            )
        },
    )
}

private val Scale = FinioTypeScale(
    SphatikFonts.Title, SphatikFonts.Title, SphatikFonts.Text,
    displayWeight = 700, displayTracking = -0.01f, pageTitleWeight = 700, screenTitleWeight = 700,
    headlineWeight = 700, moneyWeight = 700, dialogTitleWeight = 700, titleWeight = 700,
)
private val Shapes = FinioShapeScale(base = 22.dp)

@Composable
private fun SphatikTabBar(active: FinioTab?, onSelect: (FinioTab) -> Unit, modifier: Modifier) {
    val colors = FinioTheme.colors
    Row(
        modifier
            .fillMaxWidth()
            // Fades the page out under the system navigation buttons, which the pill does not cover.
            .background(Brush.verticalGradient(0.55f to Color.Transparent, 0.75f to colors.background))
            .windowInsetsPadding(bottomEdge())
            .padding(start = 12.dp, end = 12.dp, bottom = 10.dp)
            .glassSurface(CircleShape, colors.glassStrong, FinioTheme.shadows.float)
            .padding(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        FinioTab.entries.forEach { tab ->
            val selected = tab == active
            val icon = remember(tab, selected) { tab.icon(if (selected) 2.4f else 2f) }
            val ink = if (selected) colors.background else colors.mutedForeground
            Column(
                Modifier
                    .weight(1f)
                    .clip(CircleShape)
                    .background(if (selected) colors.foreground else Color.Transparent)
                    .tabClickable(selected) { onSelect(tab) }
                    .padding(vertical = 7.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp), tint = ink)
                Text(
                    tab.label,
                    style = TextStyle(
                        fontFamily = SphatikFonts.Text,
                        fontSize = 12.sp,
                        fontWeight = FontWeight(if (selected) 700 else 500),
                    ),
                    color = ink,
                    maxLines = 1,
                )
            }
        }
    }
}

/** Accounts are told apart by name and icon, not by a tint. */
private fun inkNotes(ink: Long, tint: Long) = flatNotes(ink, *Denomination.entries.map { it to tint }.toTypedArray())

private val LightTones = KitTones(
    background = 0xEDECF2, foreground = 0x16151A, card = 0xF8F8FB, popover = 0xFBFBFD,
    primary = 0x16151A, primaryForeground = 0xFFFFFF, muted = 0xE2E1E9, mutedForeground = 0x45424F,
    destructive = 0xA81650, destructiveForeground = 0xFFFFFF, positive = 0x126A41, warning = 0x8A5000,
    border = rgba(22, 21, 26, 0.13f), input = rgba(22, 21, 26, 0.22f),
    charts = listOf(0x16151A, 0x126A41, 0xA81650, 0x8A5000, 0x6B6877),
    warningBand = 0xF8F8FB, warningBandForeground = 0x16151A, warningBandAccent = 0x8A5000,
    gradPrimary = solidBrush(0x16151A), gradSuccess = solidBrush(0x126A41), gradDanger = solidBrush(0xA81650),
    gradInfo = solidBrush(0x45424F), gradWarning = solidBrush(0x8A5000),
    coin = solidBrush(0x16151A), register = solidBrush(0x16151A),
    glass = rgba(255, 255, 255, 0.66f), glassStrong = rgba(255, 255, 255, 0.92f),
    glassBorder = rgba(255, 255, 255, 0.95f),
    shadowTint = Color(40, 32, 70), scrim = rgba(22, 21, 26, 0.3f),
    cardShadow = listOf(CssShadow(y = 18.dp, blur = 38.dp, spread = (-24).dp, color = rgba(40, 32, 70, 0.34f))),
    floatShadow = listOf(CssShadow(y = 16.dp, blur = 36.dp, spread = (-18).dp, color = rgba(40, 32, 70, 0.45f))),
    coinShadow = listOf(CssShadow(y = 12.dp, blur = 24.dp, spread = (-10).dp, color = rgba(40, 32, 70, 0.55f))),
    notes = inkNotes(0x16151A, 0xE2E1E9),
)

private val DarkTones = KitTones(
    background = 0x0E0D12, foreground = 0xEDECF2, card = 0x1B1A23, popover = 0x1F1D28,
    primary = 0xEDECF2, primaryForeground = 0x0E0D12, muted = 0x2A2835, mutedForeground = 0xC0BDCB,
    destructive = 0xFF8DB4, destructiveForeground = 0x0E0D12, positive = 0x72D8A5, warning = 0xF4BC62,
    border = rgba(237, 236, 242, 0.15f), input = rgba(237, 236, 242, 0.24f),
    charts = listOf(0xEDECF2, 0x72D8A5, 0xFF8DB4, 0xF4BC62, 0x9B98A8),
    warningBand = 0x22202C, warningBandForeground = 0xEDECF2, warningBandAccent = 0xF4BC62,
    // Filled controls turn to paper, so their text turns to ink.
    gradPrimary = solidBrush(0xEDECF2), onPrimaryFill = hex(0x0E0D12),
    gradSuccess = solidBrush(0x126A41), gradDanger = solidBrush(0xA81650),
    gradInfo = solidBrush(0x45424F), gradWarning = solidBrush(0x8A5000),
    coin = solidBrush(0xEDECF2), register = solidBrush(0xEDECF2),
    glass = rgba(34, 32, 44, 0.8f), glassStrong = rgba(34, 32, 44, 0.94f),
    glassBorder = rgba(255, 255, 255, 0.19f),
    shadowTint = Color.Black, scrim = rgba(0, 0, 0, 0.6f),
    cardShadow = listOf(CssShadow(y = 18.dp, blur = 38.dp, spread = (-24).dp, color = rgba(0, 0, 0, 0.75f))),
    floatShadow = listOf(CssShadow(y = 16.dp, blur = 36.dp, spread = (-18).dp, color = rgba(0, 0, 0, 0.8f))),
    coinShadow = listOf(CssShadow(y = 12.dp, blur = 24.dp, spread = (-10).dp, color = rgba(0, 0, 0, 0.7f))),
    notes = inkNotes(0xEDECF2, 0x2A2835),
)

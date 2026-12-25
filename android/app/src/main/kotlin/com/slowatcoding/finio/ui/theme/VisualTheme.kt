package com.slowatcoding.finio.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * Which visual world the app is printed in. Mudra is the original and the default; the others
 * mirror the web theme stylesheets (web/src/themes/<id>.css). The id is the string stored on disk and
 * is the same one the web keeps under `finio-visual-theme`.
 *
 * A look is a per-device preference, so it lives in its own store (see `VisualThemeStore`), not in
 * `Settings` — settings travel in every backup and would change the backup contract.
 */
enum class VisualTheme(
    val id: String,
    val label: String,
    val tagline: String,
    /** Paper, ink, accent, signal — the picker's preview strips, light then dark. */
    val swatch: List<Color>,
    val swatchDark: List<Color>,
) {
    Mudra(
        "mudra", "Mudra", "Banknote printing. Frosted glass, guilloche engraving, one lavender accent.",
        listOf(Color(0xFFF1EEFB), Color(0xFF1D1747), Color(0xFF4B36C7), Color(0xFF0B7A55)),
        listOf(Color(0xFF161236), Color(0xFFEEEAFF), Color(0xFFB9ADFF), Color(0xFF5FE0AE)),
    ),
    Shunya(
        "shunya", "Shunya", "Zero. No cards, no fills — light numerals, hairlines and a month line that shows pace.",
        listOf(Color(0xFFFCFCFA), Color(0xFF0F0F10), Color(0xFF2740FF), Color(0xFF12805A)),
        listOf(Color(0xFF0A0A0B), Color(0xFFF3F3EF), Color(0xFF8F9DFF), Color(0xFF5FD3A0)),
    ),

    // Each is one ThemeKit in ui/theme/kits/.
    Bidri(
        "bidri", "Bidri", "Bidar metalware. Near-black oxidised metal inlaid with silver wire; progress is a wire laid into a groove.",
        listOf(Color(0xFFECEBE7), Color(0xFF161615), Color(0xFF2A2C2E), Color(0xFF2F6B55)),
        listOf(Color(0xFF0A0A09), Color(0xFF171716), Color(0xFFDFE1E3), Color(0xFF8FB5A2)),
    ),
    Khilona(
        "khilona", "Khilona", "Channapatna lacquer toys. Turned maple, glossy lac colour; the budget stacks up as beads on a spindle.",
        listOf(Color(0xFFF6EFE2), Color(0xFF2B1D3A), Color(0xFFD8401F), Color(0xFFE9A91A)),
        listOf(Color(0xFF170D09), Color(0xFFF5E9D8), Color(0xFFFF6A45), Color(0xFFF4BD3A)),
    ),
    Dabba(
        "dabba", "Dabba", "The steel tiffin. Sections stack like tiers; accounts and categories carry painted dabbawala codes.",
        listOf(Color(0xFFE6E8E9), Color(0xFF15191C), Color(0xFFD8322A), Color(0xFFE9A21B)),
        listOf(Color(0xFF111416), Color(0xFFEEF0F1), Color(0xFFFF6A5C), Color(0xFFF2B63C)),
    ),
    Patang(
        "patang", "Patang", "Kite day. Translucent tissue colour on a winter sky; the budget pays out as string from a firki.",
        listOf(Color(0xFFEEF5FA), Color(0xFF14204A), Color(0xFFE0287A), Color(0xFF19A7D9)),
        listOf(Color(0xFF0B0E24), Color(0xFFF1F3FF), Color(0xFFFF5EA8), Color(0xFF4CC9F0)),
    ),
    Sphatik(
        "sphatik", "Sphatik", "Rock crystal. Frosted panels in ink and paper; colour only where money needs it.",
        listOf(Color(0xFFEDECF2), Color(0xFF16151A), Color(0xFFFFFFFF), Color(0xFF126A41)),
        listOf(Color(0xFF0E0D12), Color(0xFFEDECF2), Color(0xFF22202C), Color(0xFF72D8A5)),
    );

    companion object {
        val Default = Mudra
        fun fromId(id: String?): VisualTheme = entries.firstOrNull { it.id == id } ?: Default
    }
}

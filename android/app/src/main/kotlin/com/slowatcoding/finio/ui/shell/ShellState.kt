package com.slowatcoding.finio.ui.shell

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource

/**
 * Chrome state a screen may need to influence. Today: hiding the coin FAB while the Transactions
 * screen is in bulk-selection mode (the web's `<body data-tx-selecting>` + `in-data-[tx-selecting]:hidden`).
 */
@Stable
class ShellState {
    /** A counter rather than a flag, so two suppressors can never un-hide each other. */
    private var fabSuppressors by mutableIntStateOf(0)

    val isFabSuppressed: Boolean get() = fabSuppressors > 0

    /**
     * Set by a form holding something unsaved (`rememberUnsavedGuard`): the side rail stays on
     * screen beside it, so leaving that way has to ask first as well.
     */
    internal var leaveGuard: ((leave: () -> Unit) -> Unit)? = null

    /** Go somewhere from the rail, past any unsaved form. */
    fun leaveTo(go: () -> Unit) = leaveGuard?.invoke(go) ?: go()

    internal fun suppressFab() {
        fabSuppressors++
    }

    internal fun releaseFab() {
        fabSuppressors = (fabSuppressors - 1).coerceAtLeast(0)
    }
}

/**
 * True while the page is being scrolled down, so the coin can get out of the way of the figures
 * (web useScrollingDown); false again as soon as it moves back up. Listens to whatever list or
 * page scrolls beneath [connection].
 */
@Stable
class ScrollDirection(private val thresholdPx: Float) {
    var isDown by mutableStateOf(false)
        private set
    private var travelled = 0f

    val connection = object : NestedScrollConnection {
        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            // `available` counts too: pulling down on a page that no longer scrolls brings it back.
            val dy = if (consumed.y != 0f) consumed.y else available.y.coerceAtLeast(0f)
            if (dy == 0f) return Offset.Zero
            if ((dy > 0) != (travelled > 0)) travelled = 0f
            travelled += dy
            if (travelled <= -thresholdPx) isDown = true
            if (travelled >= thresholdPx) isDown = false
            return Offset.Zero
        }
    }

    fun reset() {
        travelled = 0f
        isDown = false
    }
}

val LocalShellState = staticCompositionLocalOf<ShellState> { error("LocalShellState used outside the app shell") }

/**
 * Hide the coin FAB while [active] (and automatically when the caller leaves composition):
 *
 *   SuppressFab(active = selectionMode)
 */
@Composable
fun SuppressFab(active: Boolean) {
    val shell = LocalShellState.current
    DisposableEffect(active) {
        if (active) shell.suppressFab()
        onDispose { if (active) shell.releaseFab() }
    }
}

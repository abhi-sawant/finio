package com.slowatcoding.finio.ui.components

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.runtime.Composable

/*
 * In landscape the navigation buttons and the camera cutout sit at the sides of the screen, so
 * everything drawn edge to edge has to keep clear of them there as well as at the top and bottom.
 */

@Composable
private fun screenEdges(sides: WindowInsetsSides): WindowInsets =
    WindowInsets.systemBars.union(WindowInsets.displayCutout).only(sides)

/** For something pinned to the top: a page header. */
@Composable
fun topEdge(): WindowInsets = screenEdges(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)

/** For something pinned to the bottom: the tab bar, a submit bar, the coin. */
@Composable
fun bottomEdge(): WindowInsets = screenEdges(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)

/** For the side rail: everything but the far edge. */
@Composable
fun railEdge(): WindowInsets = screenEdges(WindowInsetsSides.Vertical + WindowInsetsSides.Start)

/** What the rail already keeps clear of, so the page beside it doesn't pad for it again. */
@Composable
fun startEdge(): WindowInsets = screenEdges(WindowInsetsSides.Start)

/** For scrolling content, which runs under the bars above and below it. */
@Composable
fun sideEdges(): WindowInsets = screenEdges(WindowInsetsSides.Horizontal)

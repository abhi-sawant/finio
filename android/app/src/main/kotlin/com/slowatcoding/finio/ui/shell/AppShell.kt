package com.slowatcoding.finio.ui.shell

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.currentBackStackEntryAsState
import com.slowatcoding.finio.di.appContainer
import com.slowatcoding.finio.ui.components.bottomEdge
import com.slowatcoding.finio.ui.components.isWideLayout
import com.slowatcoding.finio.ui.components.startEdge
import com.slowatcoding.finio.ui.navigation.FinioNavigator
import com.slowatcoding.finio.ui.navigation.Routes
import com.slowatcoding.finio.ui.navigation.activeTab
import com.slowatcoding.finio.ui.navigation.hidesFab
import com.slowatcoding.finio.ui.navigation.hidesRail
import com.slowatcoding.finio.ui.navigation.isLayoutRoute
import com.slowatcoding.finio.ui.navigation.isSettings
import com.slowatcoding.finio.ui.navigation.railTab
import com.slowatcoding.finio.ui.navigation.routeForLaunch
import androidx.navigation.NavDestination.Companion.hasRoute
import com.slowatcoding.finio.ui.theme.FinioTheme
import com.slowatcoding.finio.ui.theme.kits.kitFor

private val instantExit: ExitTransition = fadeOut(animationSpec = snap())

/**
 * The app once every gate has lifted — `<Routes>` plus Layout.tsx's chrome. One NavHost holds
 * every route; on layout routes (the tabs, Settings, Settings category) the glass tab bar floats
 * over the bottom, and on those that don't hide it the coin FAB floats above the bar.
 * Full-screen routes get neither. Screens pad their own bottoms (FinioMain's 160dp), so content
 * scrolls under the bar as on the web.
 *
 * From 700dp (tablets, foldables, a phone on its side) the bar becomes a [SideRail] that stays on
 * every page, and only the coin floats. The coin leaves while the page is scrolled down.
 *
 * The bar and the coin also step aside while the keyboard is up (an Android nicety — on the web
 * the browser keyboard simply covers them).
 *
 * Also consumes a parked [LaunchTarget] (share sheet, shortcut, notification) — this composable
 * only exists once the gates have lifted, which is exactly when the web's URL would start to
 * render.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AppShell(navController: NavHostController, graph: NavGraph, navigator: FinioNavigator) {
    val container = appContainer()
    val shell = LocalShellState.current
    val entry by navController.currentBackStackEntryAsState()
    val destination = entry?.destination
    val imeVisible = WindowInsets.isImeVisible

    val rail = isWideLayout() && destination?.hidesRail() != true
    val threshold = with(LocalDensity.current) { 12.dp.toPx() }
    val scroll = remember(threshold) { ScrollDirection(threshold) }
    // A new page never starts with the answer of the last one.
    LaunchedEffect(entry?.id) { scroll.reset() }

    Row(Modifier.fillMaxSize()) {
        if (rail) {
            SideRail(
                active = destination?.railTab(),
                settingsActive = destination?.isSettings() == true,
                onSelect = { tab -> shell.leaveTo { navigator.openTab(tab) } },
                onSettings = { shell.leaveTo { navigator.navigate(Routes.Settings) } },
            )
        }
        Box(
            Modifier
                .weight(1f)
                .fillMaxHeight()
                .then(if (rail) Modifier.consumeWindowInsets(startEdge()) else Modifier)
                .nestedScroll(scroll.connection),
        ) {
            NavHost(
                navController = navController,
                graph = graph,
                modifier = Modifier.fillMaxSize(),
                // The web swaps pages instantly; so do we. The outgoing screen is kept for one frame
                // while the transition settles, so it must vanish at once or it shows through the
                // incoming (transparent) page as a double exposure.
                enterTransition = { EnterTransition.None },
                exitTransition = { instantExit },
                popEnterTransition = { EnterTransition.None },
                popExitTransition = { instantExit },
            )

            if (destination != null && destination.isLayoutRoute() && !imeVisible) {
                if (!destination.hidesFab() && !shell.isFabSuppressed) {
                    androidx.compose.animation.AnimatedVisibility(
                        visible = !scroll.isDown,
                        modifier = Modifier.align(Alignment.BottomEnd),
                        enter = fadeIn(tween(150)) + slideInVertically(tween(150)) { it / 4 },
                        exit = fadeOut(tween(150)) + slideOutVertically(tween(150)) { it / 4 },
                    ) {
                        TemplatesFab(
                            onAdd = { navigator.navigate(Routes.AddTransaction()) },
                            onManage = { navigator.navigate(Routes.Templates) },
                            // Padding inside the animated layer, so the coin's glow isn't cut off as it fades.
                            modifier = Modifier
                                .windowInsetsPadding(bottomEdge())
                                .padding(
                                    start = 16.dp,
                                    top = 16.dp,
                                    end = if (rail) 24.dp else 16.dp,
                                    bottom = if (rail) 24.dp else kitFor(FinioTheme.visual)?.fabBottom ?: 88.dp,
                                ),
                        )
                    }
                }
                if (!rail) {
                    FinioTabBar(
                        active = destination.activeTab(),
                        onSelect = navigator::openTab,
                        modifier = Modifier.align(Alignment.BottomCenter),
                    )
                }
            }
        }
    }

    // Deep links wait here until the gates are down, then go exactly where they pointed.
    val pending by container.pendingLaunch.collectAsStateWithLifecycle()
    LaunchedEffect(pending, entry) {
        val target = pending ?: return@LaunchedEffect
        if (entry == null) return@LaunchedEffect // the graph isn't attached yet
        val route = routeForLaunch(target)
        navigator.navigate(route)
        // Only let go of the target once it is actually on screen: if the navigation didn't take
        // (the graph was still settling on a cold start), the next back-stack change retries it
        // instead of silently leaving the user on Home.
        if (navController.currentBackStackEntry?.destination?.hasRoute(route::class) == true) {
            container.consumeLaunch(target)
        }
    }
}

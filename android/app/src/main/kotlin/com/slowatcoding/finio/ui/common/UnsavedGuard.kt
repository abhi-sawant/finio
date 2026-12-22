package com.slowatcoding.finio.ui.common

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalFocusManager
import com.slowatcoding.finio.ui.components.LocalConfirm
import com.slowatcoding.finio.ui.shell.LocalShellState
import kotlinx.coroutines.launch

/**
 * Port of web `useUnsavedGuard`: ask before leaving a form that has something typed in it. Handles
 * the system back itself; give the returned function to the header's back button. After a save or a
 * delete call [leave] directly. The side rail asks too, through the shell.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun rememberUnsavedGuard(dirty: Boolean, leave: () -> Unit): () -> Unit {
    val confirm = LocalConfirm.current
    val scope = rememberCoroutineScope()
    val focusManager = LocalFocusManager.current
    val imeVisible = WindowInsets.isImeVisible
    val askThen: (() -> Unit) -> Unit = { go ->
        if (!dirty) {
            go()
        } else {
            scope.launch {
                val discard = confirm.confirm(
                    "Discard what you entered?",
                    "It has not been saved.",
                    confirmLabel = "Discard",
                    cancelLabel = "Keep editing",
                )
                if (discard) go()
            }
        }
    }
    val requestLeave: () -> Unit = { askThen(leave) }
    val shell = LocalShellState.current
    val currentAsk by rememberUpdatedState(askThen)
    DisposableEffect(shell) {
        val guard: (() -> Unit) -> Unit = { currentAsk(it) }
        shell.leaveGuard = guard
        onDispose { if (shell.leaveGuard === guard) shell.leaveGuard = null }
    }
    BackHandler(enabled = dirty) {
        // This callback is newer than the keyboard's own, so back would skip closing it.
        if (imeVisible) focusManager.clearFocus(force = true) else requestLeave()
    }
    return requestLeave
}

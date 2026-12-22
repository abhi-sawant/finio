package com.slowatcoding.finio.platform.lock

import android.app.Activity
import android.os.Build
import android.view.WindowManager
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.platform.LocalContext
import android.content.Context
import android.content.ContextWrapper

/**
 * FLAG_SECURE: blanks the recents thumbnail and blocks screenshots/screen recording. Android's
 * answer to the web flipping the lock "immediately" on hide so the task-switcher snapshot catches
 * the lock screen — here the snapshot is simply never taken. Tie it to "app lock enabled".
 */
fun Activity.setSecureWindow(enabled: Boolean) {
    if (enabled) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
}

/** Can the recents picture be hidden without also blocking screenshots? */
val hidesRecentsAlone: Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU

/**
 * Compose: keep the hosting activity's privacy in sync. [locked] (the app lock is on) blocks the
 * recents picture and screenshots; [hideInRecents] only wants the first, and gets just that from
 * Android 13. Older versions have a single switch for both.
 */
@Composable
fun SecureWindowEffect(locked: Boolean, hideInRecents: Boolean) {
    val activity = LocalContext.current.findActivity() ?: return
    DisposableEffect(activity, locked, hideInRecents) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) activity.setRecentsScreenshotEnabled(!hideInRecents)
        activity.setSecureWindow(locked || (hideInRecents && !hidesRecentsAlone))
        onDispose { }
    }
}

internal tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

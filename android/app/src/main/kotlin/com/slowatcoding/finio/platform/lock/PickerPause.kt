package com.slowatcoding.finio.platform.lock

import android.os.SystemClock
import androidx.activity.result.ActivityResultLauncher

/** How long a file picker may keep the app unlocked. */
const val PICKER_PAUSE_MS = 5 * 60_000L

/**
 * Finio's own file and folder pickers are separate apps, so opening one looks like leaving Finio.
 * With "Lock immediately" the app then locked half-way through an import or export. This remembers
 * that a picker is open so the lock can wait for it — for [PICKER_PAUSE_MS] at most, and only until
 * the screen goes off.
 */
class PickerPause(private val clock: () -> Long) {
    @Volatile
    private var openedAt: Long? = null

    val isActive: Boolean get() = openedAt?.let { clock() - it in 0 until PICKER_PAUSE_MS } == true

    fun begin() {
        openedAt = clock()
    }

    fun end() {
        openedAt = null
    }

    companion object {
        /** The process's one pause, on a clock the user can't turn back. */
        val shared = PickerPause(SystemClock::elapsedRealtime)
    }
}

/** Open a system picker without the app lock cutting it short. End it in the result callback. */
fun <I> ActivityResultLauncher<I>.launchPicker(input: I) {
    PickerPause.shared.begin()
    try {
        launch(input)
    } catch (e: RuntimeException) {
        PickerPause.shared.end() // No app on this phone can show it.
        throw e
    }
}

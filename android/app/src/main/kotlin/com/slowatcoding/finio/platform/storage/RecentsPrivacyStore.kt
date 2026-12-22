package com.slowatcoding.finio.platform.storage

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * "Hide in recent apps", for people who don't use the app lock (which always hides it). Kept in its
 * own SharedPreferences file and **not** in `Settings`, which travel in every backup: like the lock,
 * it is about this phone.
 */
class RecentsPrivacyStore(context: Context) {
    private val prefs = context.getSharedPreferences("finio-recents-privacy", Context.MODE_PRIVATE)
    private val _hidden = MutableStateFlow(prefs.getBoolean(KEY, false))

    val hidden: StateFlow<Boolean> = _hidden.asStateFlow()

    fun set(hidden: Boolean) {
        prefs.edit().putBoolean(KEY, hidden).apply()
        _hidden.value = hidden
    }

    private companion object {
        const val KEY = "hideInRecents"
    }
}

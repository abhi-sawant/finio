package com.slowatcoding.finio.platform.sync

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.os.Handler
import android.os.Looper

/** Tells when the default network goes and comes back, on the main thread. */
class NetworkWatcher(context: Context, private val onOnline: (Boolean) -> Unit) {
    private val manager = context.getSystemService(ConnectivityManager::class.java)
    private var registered = false

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = onOnline(true)
        override fun onLost(network: Network) = onOnline(false)
    }

    fun watch(on: Boolean) {
        if (on == registered || manager == null) return
        // A system service refusing (too many callbacks) must not take the app down.
        runCatching {
            if (on) {
                // Registering reports only networks that exist, so "none" has to be read here.
                if (manager.activeNetwork == null) onOnline(false)
                manager.registerDefaultNetworkCallback(callback, Handler(Looper.getMainLooper()))
            } else {
                manager.unregisterNetworkCallback(callback)
                onOnline(true)
            }
            registered = on
        }
    }
}

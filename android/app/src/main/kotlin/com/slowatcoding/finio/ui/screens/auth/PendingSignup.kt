package com.slowatcoding.finio.ui.screens.auth

/**
 * The password just used to sign up, held only until the email code is entered (web
 * `pendingSignup.ts`). The server checks the two together, so a code can never activate a password
 * someone else chose. In memory rather than a route argument, which would be written to disk.
 */
internal object PendingSignup {
    private var pending: Pair<String, String>? = null

    fun set(email: String, password: String) {
        pending = email to password
    }

    fun password(email: String): String = pending?.takeIf { it.first == email }?.second.orEmpty()

    fun clear() {
        pending = null
    }
}

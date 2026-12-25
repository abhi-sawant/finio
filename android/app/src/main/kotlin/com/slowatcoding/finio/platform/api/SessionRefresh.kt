package com.slowatcoding.finio.platform.api

import com.slowatcoding.finio.core.store.AuthState
import com.slowatcoding.finio.core.util.shouldRefreshSession
import kotlinx.coroutines.CancellationException
import java.util.concurrent.atomic.AtomicBoolean
import com.slowatcoding.finio.core.store.AuthUser as StoreAuthUser

// Port of web/src/services/session.ts.

private val inFlight = AtomicBoolean(false)

/**
 * Swaps a token that is more than a day old for a new one, so a session in use never runs out.
 * Never throws and nothing waits for it: the old token stays good until its own expiry.
 */
suspend fun refreshSessionIfDue(
    auth: AuthState,
    now: Long = System.currentTimeMillis(),
    refresh: suspend (String) -> LoginResult,
) {
    val token = auth.current.token ?: return
    if (!shouldRefreshSession(token, auth.current.sessionExpired, now)) return
    if (!inFlight.compareAndSet(false, true)) return
    try {
        val result = refresh(token)
        if (result.token.isEmpty()) return
        auth.renewToken(token, result.token, result.user.let { StoreAuthUser(it.id.toInt(), it.name, it.email) })
    } catch (e: CancellationException) {
        throw e
    } catch (e: ApiException) {
        // An older server (404) or a server error: the next return tries again.
        if (e.status == 401) auth.markSessionExpired(token)
    } catch (_: Exception) {
        // Offline.
    } finally {
        inFlight.set(false)
    }
}

/** A password change, during which the old token's 401s say nothing. */
suspend fun changePassword(auth: AuthState, token: String, change: suspend (String) -> LoginResult) {
    try {
        auth.duringPasswordChange {
            val result = change(token)
            val user = result.user.let { StoreAuthUser(it.id.toInt(), it.name, it.email) }
            auth.applyProfileUpdate(token, result.token, user, newPassword = true)
        }
    } catch (e: ApiException) {
        // The change itself found the session gone, which was ignored while it ran.
        if (e.status == 401) auth.markSessionExpired(token)
        throw e
    }
}

/**
 * Deletes the cloud account, then signs out of it. A sign-out or another sign-in that happened while
 * the server was answering is left alone.
 */
suspend fun deleteCloudAccount(
    auth: AuthState,
    userId: Int,
    delete: suspend () -> Unit,
    stopSync: suspend () -> Unit,
) {
    delete()
    if (!auth.isSignedInAs(userId)) return
    stopSync()
    if (auth.isSignedInAs(userId)) auth.clearAuth()
}

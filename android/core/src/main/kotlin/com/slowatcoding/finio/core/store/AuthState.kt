package com.slowatcoding.finio.core.store

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import java.util.concurrent.atomic.AtomicInteger

// Port of web/src/store/useAuthStore.ts (`finio-auth`): the cloud account's JWT, profile and the
// last successful cloud backup. Optional — the app works signed out. Never part of a backup.

/** `AuthUser` in web/src/services/api.ts. */
@Serializable
data class AuthUser(val id: Int, val name: String, val email: String)

@Serializable
data class PersistedAuth(
    val token: String? = null,
    val user: AuthUser? = null,
    val lastBackupAt: String? = null,
    /**
     * This device has uploaded to, restored from or merged with the account's cloud backup. Until
     * then an upload could replace a backup the user has not seen, so it asks first.
     */
    val cloudLinked: Boolean = false,
    /** The server rejected the token (401): cloud backups can't run until the user signs in again. */
    val sessionExpired: Boolean = false,
)

data class AuthUiState(
    val token: String? = null,
    val user: AuthUser? = null,
    val lastBackupAt: String? = null,
    val cloudLinked: Boolean = false,
    val sessionExpired: Boolean = false,
    /** True once storage has been read (the web's `loadAuth` on rehydrate). */
    val isLoaded: Boolean = false,
) {
    val isSignedIn: Boolean get() = !token.isNullOrEmpty()
    fun persisted() = PersistedAuth(token, user, lastBackupAt, cloudLinked, sessionExpired)
}

class AuthState(private val persist: (PersistedAuth) -> Unit = {}) {
    private val lock = Any()
    private val _state = MutableStateFlow(AuthUiState())
    val state: StateFlow<AuthUiState> = _state.asStateFlow()
    val current: AuthUiState get() = _state.value

    private fun update(f: (AuthUiState) -> AuthUiState) = synchronized(lock) {
        val before = _state.value
        val after = f(before)
        _state.value = after
        if (after.persisted() != before.persisted()) persist(after.persisted())
    }

    /** Load what was persisted, then mark loaded. */
    fun hydrate(persisted: PersistedAuth?) {
        synchronized(lock) {
            val p = persisted ?: PersistedAuth()
            _state.value = AuthUiState(p.token, p.user, p.lastBackupAt, p.cloudLinked, p.sessionExpired)
        }
        loadAuth()
    }

    fun loadAuth() = update { it.copy(isLoaded = true) }

    fun setAuth(token: String, user: AuthUser) = update {
        // An expired session can be followed by signing in as someone else.
        val switched = it.user != null && it.user.id != user.id
        it.copy(
            token = token,
            user = user,
            sessionExpired = false,
            lastBackupAt = if (switched) null else it.lastBackupAt,
            cloudLinked = !switched && it.cloudLinked,
        )
    }

    fun clearAuth() = update { it.copy(token = null, user = null, lastBackupAt = null, cloudLinked = false, sessionExpired = false) }

    private val passwordChanges = AtomicInteger()

    /** Runs [change] with 401s ignored: the other requests are about to get new tokens. */
    suspend fun <T> duringPasswordChange(change: suspend () -> T): T {
        passwordChanges.incrementAndGet()
        try {
            return change()
        } finally {
            passwordChanges.decrementAndGet()
        }
    }

    fun markSessionExpired() = update { if (passwordChanges.get() > 0) it else it.copy(sessionExpired = true) }

    /** The server rejected [used]: says nothing about a token that has replaced it since. */
    fun markSessionExpired(used: String) = update {
        if (it.token == used && passwordChanges.get() == 0) it.copy(sessionExpired = true) else it
    }

    /**
     * Stores the token renewed from [sent]. Ignored once that is no longer the session: signed out,
     * expired, another account or a newer token.
     */
    fun renewToken(sent: String, token: String, user: AuthUser) = update {
        if (it.token != sent || it.sessionExpired || it.user?.id != user.id) it else it.copy(token = token, user = user)
    }

    /**
     * Stores the answer to a name or password change sent with [sent]. Ignored once signed out or
     * signed in to another account. A password change's token replaces any other; a name change's
     * only the one it was sent with.
     */
    fun applyProfileUpdate(sent: String, token: String, user: AuthUser, newPassword: Boolean) = update {
        when {
            !it.isSignedIn || it.user?.id != user.id -> it
            newPassword -> it.copy(token = token, user = user, sessionExpired = false)
            it.sessionExpired -> it
            else -> it.copy(token = if (it.token == sent) token else it.token, user = user)
        }
    }

    /** True while [userId] is the signed-in account. */
    fun isSignedInAs(userId: Int?): Boolean = current.isSignedInAs(userId)

    private fun AuthUiState.isSignedInAs(userId: Int?) = isSignedIn && user?.id == userId

    // Both take the account the work was for, and do nothing once another or none is signed in.

    fun setLastBackupAt(userId: Int?, date: String) =
        update { if (it.isSignedInAs(userId)) it.copy(lastBackupAt = date, cloudLinked = true) else it }

    fun markCloudLinked(userId: Int?) = update { if (it.isSignedInAs(userId)) it.copy(cloudLinked = true) else it }
}

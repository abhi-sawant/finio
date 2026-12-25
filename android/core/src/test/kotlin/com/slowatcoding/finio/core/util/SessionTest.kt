package com.slowatcoding.finio.core.util

import com.slowatcoding.finio.core.store.AuthState
import com.slowatcoding.finio.core.store.AuthUiState
import com.slowatcoding.finio.core.store.AuthUser
import com.slowatcoding.finio.core.store.PersistedAuth
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

private const val DAY = 24L * 60 * 60 * 1000
private const val NOW = 1_798_156_800_000L

class SessionTest {
    private fun jwt(claims: String) = "h.${Base64.getUrlEncoder().withoutPadding().encodeToString(claims.toByteArray())}.s"
    private fun issued(msAgo: Long, tv: Int = 0, name: String = "T") =
        jwt("""{"iat":${(NOW - msAgo) / 1000},"tv":$tv,"name":"$name"}""")

    private val user = AuthUser(1, "T", "t@example.test")
    private val other = AuthUser(2, "U", "u@example.test")
    private val old = issued(2 * DAY)
    private val fresh = issued(0)

    @Test
    fun renewsATokenMoreThanADayOldOrFromTheFuture() {
        assertTrue(shouldRefreshSession(issued(DAY + 1000), false, NOW))
        assertTrue(shouldRefreshSession(issued(200 * DAY), false, NOW))
        assertTrue(shouldRefreshSession(issued(-1000), false, NOW))
        assertFalse(shouldRefreshSession(issued(0), false, NOW))
        assertFalse(shouldRefreshSession(issued(DAY), false, NOW))
        for (name in listOf("a", "ab", "abc", "abcd", "~?>ÿ")) assertTrue(shouldRefreshSession(issued(2 * DAY, name = name), false, NOW))
    }

    @Test
    fun asksNothingWhenSignedOutExpiredOrUnreadable() {
        assertFalse(shouldRefreshSession(null, false, NOW))
        assertFalse(shouldRefreshSession("", false, NOW))
        assertFalse(shouldRefreshSession(old, true, NOW))
        for (bad in listOf("jwt", "a.%%%.c", jwt("{nope"), jwt("[1]"), jwt("""{"tv":0}"""), jwt("""{"iat":"1"}"""))) {
            assertFalse(bad, shouldRefreshSession(bad, false, NOW))
        }
    }

    @Test
    fun aRenewedTokenIsTheSameSession() {
        fun state(token: String?, of: AuthUser = user, expired: Boolean = false) =
            AuthUiState(token = token, user = of, sessionExpired = expired)
        assertTrue(isRenewedToken(state(old), state(fresh)))
        assertFalse(isRenewedToken(state(old), state(old)))
        assertFalse(isRenewedToken(state(null), state(fresh)))
        assertFalse(isRenewedToken(state(old), state(null)))
        assertFalse(isRenewedToken(state(old, expired = true), state(fresh)))
        assertFalse(isRenewedToken(state(old), state(fresh, of = other)))
        assertFalse(isRenewedToken(state(old), state(issued(0, tv = 1))))
        assertFalse(isRenewedToken(state("one"), state("two")))
    }

    @Test
    fun renewTokenKeepsTheRestAndIgnoresALateReply() {
        val saved = mutableListOf<PersistedAuth>()
        val auth = AuthState { saved += it }
        auth.setAuth(old, user)
        auth.setLastBackupAt(1, "2026-12-01T00:00:00.000Z")
        auth.renewToken(old, fresh, user)
        assertEquals(PersistedAuth(fresh, user, "2026-12-01T00:00:00.000Z", cloudLinked = true), saved.last())

        // A newer token, another account, an expired session and signed out are all left alone.
        val writes = saved.size
        auth.renewToken(old, issued(1), user)
        auth.renewToken(fresh, issued(1), other)
        assertEquals(writes, saved.size)
        auth.markSessionExpired(old)
        assertFalse(auth.current.sessionExpired)
        auth.markSessionExpired(fresh)
        assertTrue(auth.current.sessionExpired)
        auth.renewToken(fresh, issued(1), user)
        assertEquals(fresh, auth.current.token)
        auth.clearAuth()
        auth.renewToken(fresh, issued(1), user)
        assertNull(auth.current.token)
    }

    @Test
    fun workForAnAccountNoLongerSignedInLinksNothing() {
        val auth = AuthState()
        auth.setAuth(old, user)
        auth.clearAuth()
        auth.setLastBackupAt(1, "2026-12-01T00:00:00.000Z")
        auth.markCloudLinked(1)
        assertFalse(auth.current.cloudLinked)
        assertNull(auth.current.lastBackupAt)

        auth.setAuth("theirs", other)
        auth.setLastBackupAt(1, "2026-12-01T00:00:00.000Z")
        auth.markCloudLinked(1)
        auth.markCloudLinked(null)
        assertFalse(auth.current.cloudLinked)
        assertNull(auth.current.lastBackupAt)
        auth.markCloudLinked(2)
        assertTrue(auth.current.cloudLinked)
    }

    @Test
    fun aLateProfileAnswerNeverSignsASignedOutAccountBackIn() {
        for (newPassword in listOf(false, true)) {
            val auth = AuthState()
            auth.setAuth(old, user)
            auth.clearAuth()
            auth.applyProfileUpdate(old, fresh, user, newPassword)
            assertNull(auth.current.token)

            auth.setAuth("theirs", other)
            auth.applyProfileUpdate(old, fresh, user, newPassword)
            assertEquals("theirs", auth.current.token)
        }
    }

    @Test
    fun aNameAnswerKeepsANewerTokenAndAPasswordAnswerReplacesIt() {
        val auth = AuthState()
        auth.setAuth(old, user)
        auth.applyProfileUpdate(old, "named", user, newPassword = false)
        assertEquals("named", auth.current.token)
        auth.applyProfileUpdate(old, "stale", user, newPassword = false)
        assertEquals("named", auth.current.token)
        auth.markSessionExpired()
        auth.applyProfileUpdate("named", "stale", user, newPassword = false)
        assertEquals("named", auth.current.token)
        auth.applyProfileUpdate(old, "changed", user, newPassword = true)
        assertEquals("changed", auth.current.token)
        assertFalse(auth.current.sessionExpired)
    }
}

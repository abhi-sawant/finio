package com.slowatcoding.finio.platform

import com.slowatcoding.finio.core.store.AuthState
import com.slowatcoding.finio.platform.api.ApiException
import com.slowatcoding.finio.platform.api.AuthUser
import com.slowatcoding.finio.platform.api.LoginResult
import com.slowatcoding.finio.platform.api.changePassword
import com.slowatcoding.finio.platform.api.deleteCloudAccount
import com.slowatcoding.finio.platform.api.refreshSessionIfDue
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.util.Base64
import com.slowatcoding.finio.core.store.AuthUser as StoreAuthUser

class SessionRefreshTest {
    private fun jwt(daysAgo: Long, tv: Int = 0): String {
        val claims = """{"iat":${System.currentTimeMillis() / 1000 - daysAgo * 86_400},"tv":$tv}"""
        return "h.${Base64.getUrlEncoder().withoutPadding().encodeToString(claims.toByteArray())}.s"
    }

    private val old = jwt(2)
    private val renewed = jwt(0)
    private val reply = LoginResult(renewed, AuthUser(1, "T", "t@example.test"))
    private val auth = AuthState().apply { setAuth(old, StoreAuthUser(1, "T", "t@example.test")) }

    @Test
    fun swapsAnOldTokenAndSendsTheOldOne() = runBlocking {
        val sent = mutableListOf<String>()
        refreshSessionIfDue(auth) { sent += it; reply }
        assertEquals(listOf(old), sent)
        assertEquals(renewed, auth.current.token)
        // The new one is not due.
        refreshSessionIfDue(auth) { sent += it; reply }
        assertEquals(1, sent.size)
    }

    @Test
    fun keepsTheSessionWhenTheServerCannotAnswer() = runBlocking {
        for (failure in listOf(ApiException("gone", 404), ApiException("busy", 429), ApiException("down", 500), IOException("offline"))) {
            refreshSessionIfDue(auth) { throw failure }
            assertEquals(old, auth.current.token)
            assertFalse(auth.current.sessionExpired)
        }
        refreshSessionIfDue(auth) { throw ApiException("Session expired", 401) }
        assertTrue(auth.current.sessionExpired)
    }

    @Test
    fun deletingAnAccountSignsOutOfThatOneOnly() = runBlocking {
        var stopped = 0
        deleteCloudAccount(auth, 1, delete = { auth.setAuth("theirs", StoreAuthUser(2, "U", "u@example.test")) }, stopSync = { stopped++ })
        assertEquals("theirs", auth.current.token)
        assertEquals(0, stopped)

        auth.setAuth(old, StoreAuthUser(1, "T", "t@example.test"))
        deleteCloudAccount(auth, 1, delete = {}, stopSync = { stopped++ })
        assertNull(auth.current.token)
        assertEquals(1, stopped)
    }

    @Test
    fun aLateReplyNeverRestoresOrOverwrites() = runBlocking {
        refreshSessionIfDue(auth) { auth.clearAuth(); reply }
        assertNull(auth.current.token)

        auth.setAuth(old, StoreAuthUser(1, "T", "t@example.test"))
        val changed = jwt(0, tv = 1)
        refreshSessionIfDue(auth) {
            auth.setAuth(changed, StoreAuthUser(1, "T", "t@example.test"))
            throw ApiException("Session expired", 401)
        }
        assertEquals(changed, auth.current.token)
        assertFalse(auth.current.sessionExpired)
    }

    @Test
    fun aPasswordChangeDoesNotFlashExpired() = runBlocking {
        val changed = jwt(0, tv = 1)
        changePassword(auth, old) {
            auth.markSessionExpired(old)
            auth.markSessionExpired()
            assertFalse(auth.current.sessionExpired)
            LoginResult(changed, AuthUser(1, "T", "t@example.test"))
        }
        assertEquals(changed, auth.current.token)
        auth.markSessionExpired(changed)
        assertTrue(auth.current.sessionExpired)
    }

    @Test
    fun aPasswordChangeThatFindsTheSessionGoneStillMarksIt() = runBlocking {
        for (status in listOf(403, 401)) {
            val failure = runCatching { changePassword(auth, old) { throw ApiException("no", status) } }
            assertTrue(failure.isFailure)
            assertEquals(status == 401, auth.current.sessionExpired)
        }
    }
}

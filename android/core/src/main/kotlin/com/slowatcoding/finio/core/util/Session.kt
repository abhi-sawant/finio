package com.slowatcoding.finio.core.util

import com.slowatcoding.finio.core.store.AuthUiState
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.util.Base64

// Port of web/src/utils/session.ts: keeping a cloud session alive. A token lasts
// `session_idle_days` on the server (185), and one in use is swapped for a new one.

/** A token older than this is renewed when the app is next opened or returned to. */
const val SESSION_REFRESH_AFTER_MS = 24L * 60 * 60 * 1000

/** The claims of a JWT, unverified: only the server can check the signature. */
private fun tokenClaims(token: String): JsonObject? = try {
    token.split('.').getOrNull(1)?.let { Json.parseToJsonElement(Base64.getUrlDecoder().decode(it).decodeToString()) as? JsonObject }
} catch (_: IllegalArgumentException) {
    null // Not base64, or not JSON (kotlinx's error is one of these too).
}

private fun claim(token: String, name: String): Long? =
    (tokenClaims(token)?.get(name) as? JsonPrimitive)?.takeUnless { it.isString }?.longOrNull

/** Also true for a token issued "in the future": the device's clock is then no guide to its age. */
fun shouldRefreshSession(token: String?, sessionExpired: Boolean, now: Long): Boolean {
    if (token.isNullOrEmpty() || sessionExpired) return false
    val iat = claim(token, "iat") ?: return false
    val age = now - iat * 1000
    return age > SESSION_REFRESH_AFTER_MS || age < 0
}

/**
 * True when the token changed but the session did not: not a sign-in, and not a password change
 * (that moves the token's `tv`). Nothing should start over because of it.
 */
fun isRenewedToken(before: AuthUiState, after: AuthUiState): Boolean {
    val old = before.token?.takeIf { it.isNotEmpty() } ?: return false
    val new = after.token?.takeIf { it.isNotEmpty() } ?: return false
    if (old == new || before.sessionExpired || after.sessionExpired || before.user?.id != after.user?.id) return false
    val version = claim(old, "tv") ?: return false
    return version == claim(new, "tv")
}

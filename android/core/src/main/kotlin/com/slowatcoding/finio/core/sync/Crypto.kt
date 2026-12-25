package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.crypto.deriveEncryptionKey
import com.slowatcoding.finio.core.crypto.fromBase64Url
import com.slowatcoding.finio.core.crypto.jsonStringify
import com.slowatcoding.finio.core.crypto.toBase64Url
import com.slowatcoding.finio.core.crypto.utf8
import com.slowatcoding.finio.core.model.FinioJson
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

// Port of web/src/sync/crypto.ts — sync keys and row encryption (spec/sync.md section 6). The IVs
// are parameters so the golden fixtures can pin them.

class SyncKeys(val encKey: SecretKey, val macKey: SecretKey)

/** The plaintext of one row. */
data class SyncPlainRow(val s: Int, val c: String, val id: String, val d: JsonElement? = null, val with: String? = null)

/** One row as the server holds it. */
@Serializable
data class SealedRow(val rowKey: String, val iv: String, val ciphertext: String, val deleted: Boolean)

private val secureRandom = SecureRandom()

private fun randomBytes(n: Int) = ByteArray(n).also { secureRandom.nextBytes(it) }

/** The key that wraps the sync key: the same PBKDF2 as backups. Blocking. */
fun deriveUserKey(passphrase: String, saltB64: String, iterations: Int): SecretKey =
    deriveEncryptionKey(passphrase, saltB64, iterations)

data class NewSyncKey(val syncKey: ByteArray, val keyId: String)

fun generateSyncKey(): NewSyncKey = NewSyncKey(randomBytes(32), toBase64Url(randomBytes(16)))

private fun cipher(mode: Int, key: SecretKey, iv: ByteArray, aad: String): Cipher =
    Cipher.getInstance("AES/GCM/NoPadding").apply {
        init(mode, key, GCMParameterSpec(128, iv))
        updateAAD(utf8(aad))
    }

private fun wrapAad(userId: Int, keyId: String) = "finio-sync-key:v1:$userId:$keyId"

fun wrapSyncKey(userKey: SecretKey, syncKey: ByteArray, userId: Int, keyId: String, iv: ByteArray = randomBytes(12)): String {
    val sealed = cipher(Cipher.ENCRYPT_MODE, userKey, iv, wrapAad(userId, keyId)).doFinal(syncKey)
    return "${toBase64Url(iv)}.${toBase64Url(sealed)}"
}

/** Throws for a wrong passphrase, another user or another `keyId`. */
fun unwrapSyncKey(userKey: SecretKey, wrappedKey: String, userId: Int, keyId: String): ByteArray {
    val parts = wrappedKey.split('.')
    require(parts.size >= 2) { "Malformed wrapped key" }
    return cipher(Cipher.DECRYPT_MODE, userKey, fromBase64Url(parts[0]), wrapAad(userId, keyId)).doFinal(fromBase64Url(parts[1]))
}

private fun hmac(key: ByteArray, data: ByteArray): ByteArray =
    Mac.getInstance("HmacSHA256").run {
        init(SecretKeySpec(key, "HmacSHA256"))
        doFinal(data)
    }

/** HKDF-SHA256 with a zero salt. 32 bytes is one block, so expand is a single HMAC. */
fun deriveKeyBytes(syncKey: ByteArray, info: String): ByteArray =
    hmac(hmac(ByteArray(32), syncKey), utf8(info) + byteArrayOf(1))

fun deriveSyncKeys(syncKey: ByteArray): SyncKeys = SyncKeys(
    encKey = SecretKeySpec(deriveKeyBytes(syncKey, "finio-sync-enc-v1"), "AES"),
    macKey = SecretKeySpec(deriveKeyBytes(syncKey, "finio-sync-mac-v1"), "HmacSHA256"),
)

fun syncRowKey(macKey: SecretKey, c: String, id: String): String =
    toBase64Url(hmac(macKey.encoded, utf8("$c:$id")))

private fun rowAad(userId: Int, rowKey: String, deleted: Boolean) =
    "finio-sync-row:v1:$userId:$rowKey:${if (deleted) 1 else 0}"

fun sealRow(keys: SyncKeys, userId: Int, row: SyncPlainRow, deleted: Boolean, iv: ByteArray = randomBytes(12)): SealedRow {
    val rowKey = syncRowKey(keys.macKey, row.c, row.id)
    val plain = linkedMapOf<String, JsonElement>(
        "s" to JsonPrimitive(row.s),
        "c" to JsonPrimitive(row.c),
        "id" to JsonPrimitive(row.id),
        "d" to (row.d ?: JsonNull),
    )
    if (!row.with.isNullOrEmpty()) plain["with"] = JsonPrimitive(row.with)
    val sealed = cipher(Cipher.ENCRYPT_MODE, keys.encKey, iv, rowAad(userId, rowKey, deleted))
        .doFinal(utf8(jsonStringify(JsonObject(plain))))
    return SealedRow(rowKey, toBase64Url(iv), toBase64Url(sealed), deleted)
}

/** Throws when the row was tampered with, moved to another key, or isn't this user's. */
fun openRow(keys: SyncKeys, userId: Int, row: SealedRow): SyncPlainRow {
    val plain = cipher(Cipher.DECRYPT_MODE, keys.encKey, fromBase64Url(row.iv), rowAad(userId, row.rowKey, row.deleted))
        .doFinal(fromBase64Url(row.ciphertext))
    val o = FinioJson.parseToJsonElement(plain.decodeToString()) as JsonObject
    val parsed = SyncPlainRow(
        // A schema this version cannot read is held, not an error.
        s = (o["s"] as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toIntOrNull() ?: 0,
        c = o["c"].stringOrNull() ?: "",
        id = o["id"].stringOrNull() ?: "",
        d = o["d"]?.takeIf { it !is JsonNull },
        with = o["with"].stringOrNull(),
    )
    require(syncRowKey(keys.macKey, parsed.c, parsed.id) == row.rowKey) { "Sync row is filed under the wrong key" }
    return parsed
}

package com.slowatcoding.finio.core.id

import com.slowatcoding.finio.core.crypto.utf8
import java.security.MessageDigest
import java.time.Instant
import java.time.ZoneOffset
import java.util.UUID

// Port of web/src/utils/sharedId.ts — ids for rows the app creates by itself (spec/sync.md section 2):
// two devices that post the same occurrence must give it the same id. UUIDv5.

const val SHARED_ID_NAMESPACE = "8f6e2c1a-4b7d-4e0a-9c35-2d1f6a8b9e47"

fun sha1(bytes: ByteArray): ByteArray = MessageDigest.getInstance("SHA-1").digest(bytes)

fun sharedId(name: String): String {
    val namespace = SHARED_ID_NAMESPACE.replace("-", "").chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    val bytes = sha1(namespace + utf8(name)).copyOf(16)
    bytes[6] = ((bytes[6].toInt() and 0x0f) or 0x50).toByte()
    bytes[8] = ((bytes[8].toInt() and 0x3f) or 0x80).toByte()
    val buffer = java.nio.ByteBuffer.wrap(bytes)
    return UUID(buffer.long, buffer.long).toString()
}

private val SHARED_ID = Regex("[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}", RegexOption.IGNORE_CASE)

/** Whether an id was made by [sharedId] (ids made by hand are version 4). */
fun isSharedId(id: String): Boolean = SHARED_ID.matches(id)

/** The day in India (UTC+05:30) as `yyyy-MM-dd`, whatever the device's time zone. */
fun indiaDate(date: Instant): String = date.atOffset(ZoneOffset.ofHoursMinutes(5, 30)).toLocalDate().toString()

package com.slowatcoding.finio.platform

import com.slowatcoding.finio.platform.api.ApiException
import com.slowatcoding.finio.platform.api.FinioApi
import com.slowatcoding.finio.platform.backup.AutoBackup
import com.slowatcoding.finio.platform.backup.BackupDataSource
import com.slowatcoding.finio.platform.backup.CloudBackupSession
import com.slowatcoding.finio.platform.backup.CloudConflict
import com.slowatcoding.finio.platform.backup.CloudConflictError
import com.slowatcoding.finio.platform.backup.CloudConflictKind
import com.slowatcoding.finio.platform.backup.CloudEncryption
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** The upload guard cases of web/src/services/backup.test.ts. */
class CloudUploadGuardTest {
    /** What the server answers for the latest backup; null is a 404 like the real one. */
    private var stored: String? = null
    private var status = 200
    private var uploads = 0

    private val api = FinioApi(
        "http://server.test",
        OkHttpClient.Builder().addInterceptor { chain ->
            val upload = chain.request().url.encodedPath == "/backup/upload"
            if (upload) uploads++
            account = accountAfterReply
            val code = if (upload) 200 else if (status != 200) status else if (stored == null) 404 else 200
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("")
                .body((if (upload) "{}" else stored ?: "{}").toResponseBody("application/json".toMediaType())).build()
        }.build(),
    )

    private var hasData = true
    private val source = object : BackupDataSource {
        override suspend fun hasBackupWorthyData() = hasData
        override suspend fun payload() = JsonObject(emptyMap())
        override suspend fun autoLocalBackupEnabled() = false
        override suspend fun lastLocalBackupAt(): String? = null
        override suspend fun setLastLocalBackupAt(dayKey: String) = Unit
    }

    private var lastBackup: String? = null
    private var linked = false
    private var overSalt: String? = null
    private var conflict: CloudConflict? = null
    private var expired = false
    private var account: Int? = 1
    /** Who is signed in once the server has answered. */
    private var accountAfterReply: Int? = 1
    private val session = object : CloudBackupSession {
        override suspend fun token() = "jwt"
        override suspend fun userId() = account
        override suspend fun lastBackupAt() = lastBackup
        override suspend fun setLastBackupAt(userId: Int?, iso: String) {
            if (userId == account) { lastBackup = iso; linked = true }
        }
        override suspend fun isCloudLinked() = linked
        override suspend fun plaintextOverSalt() = overSalt
        override suspend fun onCloudConflict(conflict: CloudConflict) { this@CloudUploadGuardTest.conflict = conflict }
        override suspend fun isSessionExpired() = expired
        override suspend fun markSessionExpired(token: String) { expired = true }
        override suspend fun encryption(): CloudEncryption = CloudEncryption.Off
    }

    private val envelope = """{"v":1,"enc":true,"kdf":"PBKDF2-SHA256","iterations":1000,"salt":"c2FsdA","iv":"aXY","ciphertext":"Y3Q"}"""

    private fun auto() = runBlocking { AutoBackup.autoBackupIfNeeded(source, session, api) }
    private fun upload(replaceCloud: Boolean = false) =
        runBlocking { AutoBackup.uploadBackup(source, session, api, replaceCloud = replaceCloud) }

    @Test fun uploadsWhenTheAccountHasNoBackup() {
        assertTrue(auto())
        assertEquals(1, uploads)
        assertTrue(linked)
    }

    @Test fun asksInsteadOfReplacingAnExistingBackup() {
        stored = """{"accounts":[]}"""
        assertThrows(CloudConflictError::class.java) { auto() }
        assertEquals(CloudConflict(CloudConflictKind.Exists, false), conflict)
        assertEquals(0, uploads)
        upload(replaceCloud = true)
        assertEquals(1, uploads)
    }

    @Test fun offersTheBackupToAnEmptyDevice() {
        hasData = false
        assertFalse(auto())
        assertNull(conflict)
        stored = "{}"
        assertThrows(CloudConflictError::class.java) { auto() }
        assertEquals(0, uploads)
    }

    @Test fun existingInstallsKeepBackingUp() {
        stored = "{}"
        lastBackup = "2026-01-01T00:00:00.000Z"
        assertTrue(auto())
    }

    @Test fun neverUploadsReadableDataOverEncryptedBackupsUnasked() {
        linked = true
        stored = envelope
        assertThrows(CloudConflictError::class.java) { upload() }
        assertEquals(CloudConflictKind.Encrypted, conflict?.kind)
        assertEquals(0, uploads)
        overSalt = "c2FsdA"
        upload()
        assertEquals(1, uploads)
    }

    @Test fun sendsAndAsksNothingWhenTheAccountChangesDuringTheCheck() {
        accountAfterReply = 2
        for (latest in listOf(null, """{}""")) {
            account = 1
            stored = latest
            assertThrows(IllegalStateException::class.java) { upload() }
        }
        assertEquals(0, uploads)
        assertNull(conflict)
        assertFalse(linked)
    }

    @Test fun anUploadFinishingAfterSignOutLinksNothing() {
        linked = true
        lastBackup = "2026-01-01T00:00:00.000Z"
        overSalt = null
        stored = null
        // Encryption is off, so the check runs first; sign out only once the upload is answered.
        var replies = 0
        accountAfterReply = 1
        val session = session
        val late = FinioApi(
            "http://server.test",
            OkHttpClient.Builder().addInterceptor { chain ->
                val upload = chain.request().url.encodedPath == "/backup/upload"
                if (upload) account = null
                replies++
                Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(if (upload) 200 else 404)
                    .message("").body("{}".toResponseBody("application/json".toMediaType())).build()
            }.build(),
        )
        runBlocking { AutoBackup.uploadBackup(source, session, late) }
        assertEquals(2, replies)
        assertEquals("2026-01-01T00:00:00.000Z", lastBackup)
    }

    @Test fun doesNotUploadWhenItCannotCheck() {
        status = 500
        assertThrows(ApiException::class.java) { upload() }
        status = 401
        assertThrows(ApiException::class.java) { upload() }
        assertTrue(expired)
        assertEquals(0, uploads)
    }
}

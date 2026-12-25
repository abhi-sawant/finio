package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.sync.StoredKeys
import com.slowatcoding.finio.core.sync.SyncFile
import com.slowatcoding.finio.core.sync.SyncStorage
import com.slowatcoding.finio.platform.storage.PlatformJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.Base64

/** Encrypts the sync key at rest. The app's one is [KeystoreKeyCipher]; tests use their own. */
interface KeyCipher {
    fun seal(plain: ByteArray, context: ByteArray): SealedKey

    /** Throws when the key that sealed it is gone or was replaced, or the bytes were changed. */
    fun open(sealed: SealedKey, context: ByteArray): ByteArray
}

class SealedKey(val iv: ByteArray, val data: ByteArray)

/** The sync state could not be written: usually a full disk. */
class SyncStorageException(cause: Throwable) : Exception("Couldn't save on this device", cause)

@Serializable
private data class KeyFile(val userId: Int, val keyId: String, val iv: String, val data: String)

/**
 * `finio-sync.json` (the sync state) and `finio-sync-key.json` (the sync key, sealed by [cipher]).
 *
 * Not a [com.slowatcoding.finio.platform.storage.JsonFileStore]: that one falls back to the previous
 * version when the file is unreadable, and an old base with an old outbox would undo newer changes.
 * Here there is one version, replaced atomically. An unreadable one counts as none, so the device
 * joins again, which deletes nothing.
 */
class FileSyncStorage(private val dir: File, private val cipher: KeyCipher) : SyncStorage {
    private val stateFile = File(dir, STATE)
    private val keyFile = File(dir, KEY)

    override suspend fun load(): SyncFile? = withContext(Dispatchers.IO) {
        val text = read(stateFile) ?: return@withContext null
        try {
            PlatformJson.decodeFromString(SyncFile.serializer(), text)
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    override suspend fun save(file: SyncFile) = withContext(Dispatchers.IO) {
        val text = PlatformJson.encodeToString(SyncFile.serializer(), file)
        // An idle run saves what is already there several times over; reading it is far cheaper.
        if (runCatching { read(stateFile) }.getOrNull() != text) write(stateFile, text)
    }

    /** Null also when the key can no longer be opened: the engine then asks for the passphrase. */
    override suspend fun loadKeys(): StoredKeys? = withContext(Dispatchers.IO) {
        val text = read(keyFile) ?: return@withContext null
        try {
            val stored = PlatformJson.decodeFromString(KeyFile.serializer(), text)
            val sealed = SealedKey(Base64.getDecoder().decode(stored.iv), Base64.getDecoder().decode(stored.data))
            StoredKeys(stored.userId, stored.keyId, cipher.open(sealed, context(stored.userId, stored.keyId)))
        } catch (_: Exception) {
            null
        }
    }

    override suspend fun saveKeys(keys: StoredKeys) = withContext(Dispatchers.IO) {
        val sealed = cipher.seal(keys.syncKey, context(keys.userId, keys.keyId))
        val stored = KeyFile(
            keys.userId,
            keys.keyId,
            Base64.getEncoder().encodeToString(sealed.iv),
            Base64.getEncoder().encodeToString(sealed.data),
        )
        write(keyFile, PlatformJson.encodeToString(KeyFile.serializer(), stored))
    }

    override suspend fun remove() = withContext(Dispatchers.IO) {
        // The key first: a state file without its key only asks for the passphrase.
        for (file in listOf(keyFile, temp(keyFile), stateFile, temp(stateFile))) {
            if (!file.delete() && file.exists()) {
                throw SyncStorageException(IOException("Couldn't delete ${file.name}"))
            }
        }
    }

    /** Binds a sealed key to the account and server copy it was stored for. */
    private fun context(userId: Int, keyId: String) = "finio-sync:$userId:$keyId".toByteArray(Charsets.UTF_8)

    private fun temp(file: File) = File(dir, "${file.name}.tmp")

    /** Null when there is no file. A file that is there and cannot be read throws. */
    private fun read(file: File): String? = try {
        if (file.isFile) file.readText(Charsets.UTF_8) else null
    } catch (e: IOException) {
        // Not an IOException: that would read as "offline".
        throw SyncStorageException(e)
    }

    private fun write(file: File, text: String) = try {
        dir.mkdirs()
        val temp = temp(file)
        FileOutputStream(temp).use { out ->
            out.write(text.toByteArray(Charsets.UTF_8))
            out.flush()
            out.fd.sync()
        }
        Files.move(temp.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        Unit
    } catch (e: IOException) {
        // Not an IOException any more: that would read as "offline".
        throw SyncStorageException(e)
    }

    companion object {
        const val STATE = "finio-sync.json"
        const val KEY = "finio-sync-key.json"
    }
}

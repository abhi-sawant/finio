package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.sync.BaseEntry
import com.slowatcoding.finio.core.sync.StoredKeys
import com.slowatcoding.finio.core.sync.SyncFile
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** The Keystore cipher's twin with a key held in memory. */
class MemoryKeyCipher(private var key: SecretKey = newKey()) : KeyCipher {
    override fun seal(plain: ByteArray, context: ByteArray): SealedKey {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(context)
        val data = cipher.doFinal(plain)
        return SealedKey(cipher.iv, data)
    }

    override fun open(sealed: SealedKey, context: ByteArray): ByteArray {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed.iv))
        cipher.updateAAD(context)
        return cipher.doFinal(sealed.data)
    }

    /** As after a Keystore entry was invalidated. */
    fun replaceKey() {
        key = newKey()
    }

    private companion object {
        fun newKey(): SecretKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
    }
}

class SyncFilesTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val cipher = MemoryKeyCipher()
    private val storage by lazy { FileSyncStorage(folder.root, cipher) }
    private fun file(name: String) = File(folder.root, name)

    private fun syncFile(seq: Long) = SyncFile(userId = 7, keyId = "k", keyVersion = 1, linkId = "l", lastSeq = seq, app = "1.0.0")
        .also { it.base["accounts:a"] = BaseEntry("accounts", "a", seq, false, local = "x") }

    @Test
    fun savesAndLoadsTheState() = runBlocking {
        assertNull(storage.load())
        storage.save(syncFile(3))
        storage.save(syncFile(4))
        assertEquals(syncFile(4), storage.load())
        assertFalse(file("${FileSyncStorage.STATE}.tmp").exists())
    }

    @Test
    fun savingWhatIsAlreadyThereWritesNothing() = runBlocking {
        storage.save(syncFile(3))
        file(FileSyncStorage.STATE).setLastModified(1_000_000)
        storage.save(syncFile(3))
        assertEquals(1_000_000L, file(FileSyncStorage.STATE).lastModified())
        storage.save(syncFile(4))
        assertEquals(syncFile(4), storage.load())
    }

    @Test
    fun aCorruptStateNeverFallsBackToAnOlderOne() = runBlocking {
        storage.save(syncFile(3))
        storage.save(syncFile(4))
        file(FileSyncStorage.STATE).writeText("{\"userId\":7,")
        // Whatever an older build or a crash left behind must not be read.
        file("${FileSyncStorage.STATE}.bak").writeText("{}")
        file("${FileSyncStorage.STATE}.tmp").writeText("{}")
        assertNull(storage.load())
    }

    @Test
    fun keepsTheKeySealed() = runBlocking {
        val key = ByteArray(32) { it.toByte() }
        storage.saveKeys(StoredKeys(7, "k", key))
        val stored = file(FileSyncStorage.KEY).readText()
        assertFalse(stored.contains(java.util.Base64.getEncoder().encodeToString(key)))
        val loaded = storage.loadKeys()!!
        assertEquals(7, loaded.userId)
        assertEquals("k", loaded.keyId)
        assertArrayEquals(key, loaded.syncKey)
    }

    @Test
    fun aLostKeystoreKeyOrAnEditedFileReadsAsNoKey() = runBlocking {
        storage.saveKeys(StoredKeys(7, "k", ByteArray(32)))
        // Another account's id on the same ciphertext.
        val edited = file(FileSyncStorage.KEY).readText().replace("\"userId\":7", "\"userId\":8")
        file(FileSyncStorage.KEY).writeText(edited)
        assertNull(storage.loadKeys())

        storage.saveKeys(StoredKeys(7, "k", ByteArray(32)))
        cipher.replaceKey()
        assertNull(storage.loadKeys())
    }

    @Test
    fun removeTakesBoth() = runBlocking {
        storage.save(syncFile(1))
        storage.saveKeys(StoredKeys(7, "k", ByteArray(32)))
        storage.remove()
        assertNull(storage.load())
        assertNull(storage.loadKeys())
        assertEquals(emptyList<String>(), folder.root.list()!!.toList())
    }

    @Test(expected = SyncStorageException::class)
    fun aWriteThatFailsSaysSo() = runBlocking {
        // A directory where the file should go.
        File(file(FileSyncStorage.STATE), "in-the-way").mkdirs()
        storage.save(syncFile(1))
    }
}

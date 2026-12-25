package com.slowatcoding.finio.platform.sync

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * AES-256-GCM with a key that never leaves the Android Keystore. It asks for no user authentication:
 * sync runs in the background. A key the system dropped or invalidated makes [open] throw, which the
 * app shows as "enter your passphrase".
 */
class KeystoreKeyCipher(private val alias: String = "finio-sync-key") : KeyCipher {

    override fun seal(plain: ByteArray, context: ByteArray): SealedKey = try {
        encrypt(existing() ?: generate(), plain, context)
    } catch (_: Exception) {
        // An invalidated key stays under its alias and fails for ever: replace it, once.
        keyStore().deleteEntry(alias)
        encrypt(generate(), plain, context)
    }

    override fun open(sealed: SealedKey, context: ByteArray): ByteArray {
        val key = existing() ?: error("The sync key's Keystore entry is gone")
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed.iv))
        cipher.updateAAD(context)
        return cipher.doFinal(sealed.data)
    }

    private fun encrypt(key: SecretKey, plain: ByteArray, context: ByteArray): SealedKey {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        cipher.updateAAD(context)
        val data = cipher.doFinal(plain)
        return SealedKey(cipher.iv, data)
    }

    private fun keyStore(): KeyStore = KeyStore.getInstance(PROVIDER).apply { load(null) }

    private fun existing(): SecretKey? = keyStore().getKey(alias, null) as? SecretKey

    private fun generate(): SecretKey {
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER)
        generator.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private companion object {
        const val PROVIDER = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}

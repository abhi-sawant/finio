package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.store.takesOnBackupKey
import com.slowatcoding.finio.core.util.greetingName
import com.slowatcoding.finio.core.util.isEditOfDeleted
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Small choices the screens make around sync (web validation.test.ts and passphrases.test.ts). */
class DeviceChoicesTest {
    @Test fun greetsByTheTypedNameThenTheAccountsThenThere() {
        assertEquals("Asha", greetingName(" Asha ", "Account Name"))
        assertEquals("Account Name", greetingName("", " Account Name "))
        assertEquals("there", greetingName("  ", null))
    }

    @Test fun knowsAnEditWhoseRowHasGoneFromANewEntry() {
        assertTrue(isEditOfDeleted("a1", null))
        assertFalse(isEditOfDeleted("a1", "row"))
        assertFalse(isEditOfDeleted(null, null))
    }

    private fun takes(
        cached: Boolean = false,
        adopt: Boolean = false,
        configSalt: String? = "now",
        envelopeSalt: String = "old",
        syncLinked: Boolean = false,
        passphraseChanged: Boolean = false,
    ) = takesOnBackupKey(cached, adopt, configSalt, envelopeSalt, syncLinked, passphraseChanged)

    @Test fun keepsTheBackupPassphraseWhenAnOlderBackupIsRestoredWithSyncOn() {
        assertFalse(takes(syncLinked = true))
        assertFalse(takes(syncLinked = true, configSalt = null))
        assertFalse(takes(passphraseChanged = true))
        assertTrue(takes(syncLinked = true, envelopeSalt = "now"))
        assertTrue(takes(syncLinked = true, adopt = true))
        assertTrue(takes())
        assertFalse(takes(cached = true, adopt = true))
    }
}

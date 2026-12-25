package com.slowatcoding.finio.platform

import com.slowatcoding.finio.platform.backup.foregroundPassDue
import com.slowatcoding.finio.platform.backup.screenReadiness
import com.slowatcoding.finio.platform.backup.screenReady
import com.slowatcoding.finio.platform.sync.keepBackupChoice
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ForegroundPassTest {
    @Test
    fun onlyADeviceWithSyncOnWaitsForAScreen() {
        // A worker's process: nobody is looking.
        assertTrue(screenReady(onScreen = false, syncOn = false))
        assertFalse(screenReady(onScreen = false, syncOn = true))
        assertTrue(screenReady(onScreen = true, syncOn = true))
        assertFalse(foregroundPassDue(hydrated = true, unlocked = false, onboarded = true, screenReady = true, pending = true))
        assertFalse(foregroundPassDue(hydrated = true, unlocked = true, onboarded = true, screenReady = true, pending = false))
    }

    @Test
    fun theScreenSaysNothingNewWithSyncOff() = runBlocking {
        val screen = flowOf(false, true, false)
        assertEquals(listOf(true), screenReadiness(screen, flowOf(false)).toList())
        assertEquals(listOf(false, true, false), screenReadiness(screen, flowOf(true)).toList())
    }

    @Test
    fun theTickedEncryptChoiceHoldsWhenSetUpDidNotFinish() = runBlocking {
        val done = mutableListOf<String>()
        assertTrue(keepBackupChoice(true, { done += "set" }, { done += "move" }))
        assertTrue(keepBackupChoice(false, { done += "set" }, { done += "move" }))
        assertEquals(listOf("set", "move"), done)
        assertFalse(keepBackupChoice(true, { error("disk full") }, {}))
    }
}

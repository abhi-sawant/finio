package com.slowatcoding.finio.platform

import com.slowatcoding.finio.platform.lock.PICKER_PAUSE_MS
import com.slowatcoding.finio.platform.lock.PickerPause
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PickerPauseTest {
    private var now = 1_000L
    private val pause = PickerPause { now }

    @Test
    fun lastsUntilThePickerCloses() {
        assertFalse(pause.isActive)
        pause.begin()
        assertTrue(pause.isActive)
        pause.end()
        assertFalse(pause.isActive)
    }

    @Test
    fun runsOutSoAnAbandonedPickerStillLocks() {
        pause.begin()
        now += PICKER_PAUSE_MS - 1
        assertTrue(pause.isActive)
        now += 1
        assertFalse(pause.isActive)
    }
}

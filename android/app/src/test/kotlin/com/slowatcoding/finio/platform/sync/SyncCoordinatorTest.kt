package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.sync.SyncEngine
import com.slowatcoding.finio.core.sync.SyncHttpException
import com.slowatcoding.finio.core.sync.SyncResult
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

private val OK = SyncResult.Ok(changed = false, tooLarge = emptyList())

private class FakeRunner : SyncRunner {
    var runs = 0
    var on = true
    var pending = 0
    var next: suspend () -> SyncResult = { OK }
    var turnedOff = 0
    var beforeTurnOff: suspend () -> Unit = {}

    override suspend fun sync(): SyncResult {
        runs += 1
        return next()
    }

    override suspend fun status() = SyncEngine.Status(on, pending, emptyList(), null)

    override suspend fun turnOff() {
        beforeTurnOff()
        turnedOff += 1
        on = false
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class SyncCoordinatorTest {
    private val runner = FakeRunner()
    private var user: Int? = 1
    private var expired = false
    private var serverHasSync: Boolean? = true
    private var keyChanged = 0
    private var onboarded = true
    private var changes = 0
    private val linked = mutableListOf<Boolean>()

    private fun TestScope.coordinator() = SyncCoordinator(
        runner = runner,
        scope = backgroundScope,
        now = { currentTime },
        userId = { user },
        sessionExpired = { expired },
        serverHasSync = { serverHasSync },
        onKeyChanged = { keyChanged += 1 },
        onChanged = { changes += 1 },
        onLinkedChanged = { linked += it },
        ready = { onboarded },
    )

    /** Time passes, and what was due then has run. */
    private fun TestScope.pass(ms: Long) {
        advanceTimeBy(ms)
        runCurrent()
    }

    private fun TestScope.started(visible: Boolean = true): SyncCoordinator {
        val c = coordinator()
        if (visible) c.onVisible()
        c.start()
        runCurrent()
        return c
    }

    @Test
    fun runsAtStartThenEvery45sWhileVisible() = runTest {
        val c = started()
        assertEquals(1, runner.runs)
        assertEquals(listOf(true), linked)
        pass(44_999)
        assertEquals(1, runner.runs)
        pass(1)
        assertEquals(2, runner.runs)
        c.onHidden()
        pass(600_000)
        assertEquals(2, runner.runs)
        c.onVisible()
        runCurrent()
        assertEquals(3, runner.runs)
    }

    @Test
    fun openingAProcessAWorkerStartedSyncsAtOnce() = runTest {
        val c = started(visible = false)
        assertEquals(1, runner.runs)
        pass(600_000)
        c.onVisible()
        runCurrent()
        assertEquals(2, runner.runs)
    }

    @Test
    fun aDeviceThatNeverTurnedSyncOnRunsOnceAndNeverAgain() = runTest {
        runner.on = false
        runner.next = { SyncResult.Off }
        val c = started()
        c.onLedgerChanged()
        c.onHidden()
        c.onVisible()
        c.onOnline(false)
        c.onOnline(true)
        c.workerRun()
        pass(600_000)
        assertEquals(1, runner.runs)
        assertEquals(listOf(false), linked)
    }

    @Test
    fun nothingRunsByItselfBeforeOnboardingIsDone() = runTest {
        onboarded = false
        val c = started()
        c.onHidden()
        c.onVisible()
        c.workerRun()
        pass(600_000)
        assertEquals(0, runner.runs)
        // The onboarding step's own call still goes through.
        c.perform { OK }
        onboarded = true
        c.request(SyncTrigger.AppStart)
        runCurrent()
        assertEquals(1, runner.runs)
    }

    @Test
    fun turningOffFinishesEvenWhenTheScreenThatAskedCloses() = runTest {
        val c = started()
        val gate = CompletableDeferred<Unit>()
        runner.beforeTurnOff = { gate.await() }
        val screen = backgroundScope.launch { c.turnOff() }
        runCurrent()
        screen.cancel()
        runCurrent()
        gate.complete(Unit)
        runCurrent()
        assertEquals(1, runner.turnedOff)
        assertEquals(SyncResult.Off, c.state.value.result)
        assertEquals(false, linked.last())
    }

    @Test
    fun signedOutRunsNothing() = runTest {
        user = null
        val c = started()
        c.request(SyncTrigger.Manual)
        pass(600_000)
        assertEquals(0, runner.runs)
    }

    @Test
    fun aChangeRunsTwoSecondsAfterTheLastOne() = runTest {
        val c = started()
        runner.pending = 1
        c.onLedgerChanged()
        pass(1_500)
        c.onLedgerChanged()
        pass(1_999)
        assertEquals(1, runner.runs)
        pass(1)
        assertEquals(2, runner.runs)
    }

    @Test
    fun aChangeWithNothingToSendDoesNotRun() = runTest {
        val c = started()
        c.onLedgerChanged()
        pass(2_000)
        assertEquals(1, runner.runs)
    }

    @Test
    fun triggersDuringARunQueueOneMore() = runTest {
        val c = started()
        val gate = CompletableDeferred<SyncResult>()
        runner.next = { gate.await() }
        c.request(SyncTrigger.Manual)
        runCurrent()
        repeat(5) { c.request(SyncTrigger.Manual) }
        runner.next = { OK }
        gate.complete(OK)
        runCurrent()
        assertEquals(3, runner.runs)
    }

    @Test
    fun backsOffOnFailureAndReconnectSkipsTheWait() = runTest {
        runner.next = { throw IOException("down") }
        val c = started()
        assertEquals(SyncFailure.Offline, c.state.value.failure)
        pass(4_999)
        assertEquals(1, runner.runs)
        pass(1)
        assertEquals(2, runner.runs)
        // 10 s now: a change does not jump the wait.
        runner.pending = 1
        c.onLedgerChanged()
        pass(3_000)
        assertEquals(2, runner.runs)
        pass(7_000)
        assertEquals(3, runner.runs)
        runner.next = { OK }
        c.onOnline(false)
        c.onOnline(true)
        runCurrent()
        assertEquals(4, runner.runs)
        assertNull(c.state.value.failure)
    }

    @Test
    fun after429OnlySyncNowSkipsTheWait() = runTest {
        runner.next = { throw SyncHttpException(429) }
        val c = started()
        assertEquals(SyncFailure.Busy, c.state.value.failure)
        c.onHidden()
        c.onVisible()
        c.onOnline(false)
        c.onOnline(true)
        pass(59_999)
        assertEquals(1, runner.runs)
        runner.next = { OK }
        c.request(SyncTrigger.Manual)
        runCurrent()
        assertEquals(2, runner.runs)
    }

    @Test
    fun aStateThatNeedsTheUserStopsTheTimers() = runTest {
        for (result in listOf(SyncResult.Locked, SyncResult.KeyChanged, SyncResult.Removed, SyncResult.Update)) {
            runner.runs = 0
            runner.next = { result }
            val c = started()
            runner.pending = 1
            c.onLedgerChanged()
            c.workerRun()
            pass(600_000)
            assertEquals("$result", 1, runner.runs)
            assertTrue(c.state.value.on)
            // Returning to the app looks again.
            c.onHidden()
            c.onVisible()
            runCurrent()
            assertEquals("$result", 2, runner.runs)
            c.onHidden()
        }
        assertEquals(2, keyChanged)
    }

    @Test
    fun aQuestionSurvivesALaterFailure() = runTest {
        runner.next = { SyncResult.ConfirmDeletions(listOf("transactions"), 30) }
        val c = started()
        runner.next = { throw IOException("down") }
        pass(45_000)
        assertTrue(c.state.value.result is SyncResult.ConfirmDeletions)
        assertEquals(SyncFailure.Offline, c.state.value.failure)
    }

    @Test
    fun removedOnAServerWithoutSyncSaysSo() = runTest {
        runner.next = { SyncResult.Removed }
        serverHasSync = false
        val c = started()
        assertTrue(c.state.value.noServer)
        assertNull(c.state.value.attention(false))
    }

    @Test
    fun anExpiredSessionRunsNothingButStillShowsSyncIsOn() = runTest {
        expired = true
        val c = started()
        c.request(SyncTrigger.Manual)
        pass(600_000)
        assertEquals(0, runner.runs)
        assertTrue(c.state.value.on)
        assertEquals(SyncAttention.Expired, c.state.value.attention(true))
        expired = false
        c.onAccountChanged(sameUser = true)
        runCurrent()
        assertEquals(1, runner.runs)
    }

    @Test
    fun toastsAnAttentionStateOncePerStart() = runTest {
        runner.next = { SyncResult.Locked }
        val c = started()
        assertEquals(SyncAttention.Locked, c.attentionToast.value)
        c.attentionShown()
        c.request(SyncTrigger.Manual)
        runCurrent()
        assertNull(c.attentionToast.value)
    }

    @Test
    fun anOpenDialogHoldsAutomaticRuns() = runTest {
        val c = started()
        c.hold(true)
        runner.pending = 1
        c.onLedgerChanged()
        pass(600_000)
        assertEquals(1, runner.runs)
        c.hold(false)
        runCurrent()
        assertEquals(2, runner.runs)
    }

    @Test
    fun turnOffForgetsTheRunThatWasGoing() = runTest {
        val c = started()
        val gate = CompletableDeferred<Unit>()
        runner.next = {
            gate.await()
            throw IOException("down")
        }
        c.request(SyncTrigger.Manual)
        runCurrent()
        backgroundScope.launch { c.turnOff() }
        runCurrent()
        gate.complete(Unit)
        runCurrent()
        assertEquals(1, runner.turnedOff)
        assertNull(c.state.value.failure)
        assertEquals(false, c.state.value.on)
        assertEquals(false, linked.last())
        pass(600_000)
        assertEquals(2, runner.runs)
    }

    @Test
    fun saysWhenARunBroughtChanges() = runTest {
        runner.next = { SyncResult.Ok(changed = true, tooLarge = emptyList()) }
        started()
        assertEquals(1, changes)
    }

    @Test
    fun anOperationThatFailsOnALinkedDeviceIsAFailedRun() = runTest {
        val c = started()
        val job = backgroundScope.launch {
            runCatching { c.perform<Unit> { throw IOException("down") } }
        }
        runCurrent()
        assertTrue(job.isCompleted)
        assertEquals(SyncFailure.Offline, c.state.value.failure)
        pass(5_000)
        assertEquals(2, runner.runs)
    }

    @Test
    fun aStorageResultBacksOff() = runTest {
        runner.next = { SyncResult.Storage }
        val c = started()
        assertEquals(SyncAttention.Storage, c.state.value.attention(false))
        pass(5_000)
        assertEquals(2, runner.runs)
    }
}

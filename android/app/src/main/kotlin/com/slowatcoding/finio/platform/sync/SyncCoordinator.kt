package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.sync.Conflict
import com.slowatcoding.finio.core.sync.RecordRef
import com.slowatcoding.finio.core.sync.SyncEngine
import com.slowatcoding.finio.core.sync.SyncHttpException
import com.slowatcoding.finio.core.sync.SyncResult
import com.slowatcoding.finio.core.sync.WrongPassphraseError
import com.slowatcoding.finio.core.sync.retryDelay
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.IOException

// When sync runs, how it backs off and what it last found (spec/sync.md section 5, spec/sync-ui.md
// sections 3 and 4). No Android here: it takes the engine, the clock and the account as ports.

private const val CHANGE_DELAY_MS = 2_000L
private const val TIMER_MS = 45_000L

/** What the coordinator asks of the engine by itself. Dialogs call the engine through [SyncCoordinator.perform]. */
interface SyncRunner {
    suspend fun sync(): SyncResult
    suspend fun status(): SyncEngine.Status
    suspend fun turnOff()
}

/** In rising strength: of two queued triggers the later one here is kept. */
enum class SyncTrigger { Change, Timer, Worker, Return, Reconnect, AppStart, Manual }

/** How the last run failed, when it did. */
enum class SyncFailure { Offline, Busy, Full, Unauthorized, Other }

/** The states that toast once per app start, and mark the Cloud account row. */
enum class SyncAttention { Expired, Join, ConfirmDeletions, Locked, KeyChanged, Removed, Update, Storage, Full }

data class SyncState(
    /** The sync file has been read at least once. */
    val loaded: Boolean = false,
    /** A sync file or keys are stored (`status().linked`). */
    val fileOn: Boolean = false,
    val pending: Int = 0,
    val conflicts: List<Conflict> = emptyList(),
    val syncedAt: String? = null,
    val running: Boolean = false,
    /** The last answer that still says something. */
    val result: SyncResult? = null,
    val failure: SyncFailure? = null,
    /** The server answered that it has no sync routes. */
    val noServer: Boolean = false,
    val online: Boolean = true,
    val tooLarge: List<RecordRef> = emptyList(),
) {
    /** "Sync on": the file says so, or an answer only a linked device gets. */
    val on: Boolean
        get() = fileOn || result is SyncResult.ConfirmDeletions || result == SyncResult.Locked ||
            result == SyncResult.KeyChanged || result == SyncResult.Removed || result == SyncResult.Update

    /** Waiting for the user: no change or timer runs. */
    val stopped: Boolean
        get() = noServer || result is SyncResult.Join || result == SyncResult.Locked || result == SyncResult.KeyChanged ||
            result == SyncResult.Removed || result == SyncResult.Update
}

/** First match wins, as in the status table. */
fun SyncState.attention(sessionExpired: Boolean): SyncAttention? = when {
    !on && result !is SyncResult.Join -> null
    noServer -> null
    sessionExpired -> SyncAttention.Expired
    result is SyncResult.Join -> SyncAttention.Join
    result is SyncResult.ConfirmDeletions -> SyncAttention.ConfirmDeletions
    result == SyncResult.Locked -> SyncAttention.Locked
    result == SyncResult.KeyChanged -> SyncAttention.KeyChanged
    result == SyncResult.Removed -> SyncAttention.Removed
    result == SyncResult.Update -> SyncAttention.Update
    result == SyncResult.Storage -> SyncAttention.Storage
    failure == SyncFailure.Full -> SyncAttention.Full
    else -> null
}

/**
 * Confined to [scope]'s dispatcher (the main one in the app): call every method from there.
 *
 * One run at a time, with at most one more queued.
 */
class SyncCoordinator(
    private val runner: SyncRunner,
    private val scope: CoroutineScope,
    /** A clock that only goes forward, in milliseconds. */
    private val now: () -> Long,
    private val userId: () -> Int?,
    private val sessionExpired: () -> Boolean,
    /** Asks `/capabilities` again: false when the server has no sync. */
    private val serverHasSync: suspend () -> Boolean?,
    private val onKeyChanged: () -> Unit,
    /** A run brought changes into the ledger: something may be due now. */
    private val onChanged: () -> Unit,
    /** Sync went on or off on this device. */
    private val onLinkedChanged: (Boolean) -> Unit,
    /** Automatic runs may start: false during onboarding (web `ready()`). Dialogs are not held by it. */
    private val ready: () -> Boolean = { true },
) {
    private val _state = MutableStateFlow(SyncState())
    val state: StateFlow<SyncState> = _state.asStateFlow()

    private val _toast = MutableStateFlow<SyncAttention?>(null)

    /** An attention state an automatic run just entered, until [attentionShown]. */
    val attentionToast: StateFlow<SyncAttention?> = _toast.asStateFlow()
    private val toasted = HashSet<SyncAttention>()

    private var started = false
    private var visible = false
    /** True from the start: a worker's process has had no screen, so its first one is a return too. */
    private var wasHidden = true
    private var held = false
    private var heldTrigger: SyncTrigger? = null
    private var failures = 0
    private var waitUntil = 0L
    private var busy = false
    private var loop: Job? = null
    private var queued: SyncTrigger? = null
    private var timer: Job? = null
    private var change: Job? = null
    private var active = 0
    private var reportedOn: Boolean? = null

    /** Goes up on turn-off and account change: what was already running no longer counts. */
    private var epoch = 0

    /** Call once the finance store is hydrated. */
    fun start() {
        if (started) return
        started = true
        // An expired session runs nothing, but still has to show whether sync is on.
        if (request(SyncTrigger.AppStart) == null && userId() != null) scope.launch { refresh() }
    }

    fun attentionShown() {
        _toast.value = null
    }

    // ---- Triggers ----------------------------------------------------------------------------

    /** The job that will have run it, or null when this trigger does not run now. */
    fun request(trigger: SyncTrigger): Job? {
        if (!allowed(trigger)) return null
        loop?.let {
            queued = maxOf(queued ?: trigger, trigger)
            return it
        }
        val job = scope.launch(start = CoroutineStart.LAZY) {
            var next: SyncTrigger? = trigger
            while (next != null && allowed(next)) {
                runOnce()
                next = queued
                queued = null
            }
            loop = null
            queued = null
            schedule()
        }
        loop = job
        job.start()
        return job
    }

    private fun allowed(trigger: SyncTrigger): Boolean {
        if (!started || !ready() || userId() == null || sessionExpired()) return false
        if (held && trigger != SyncTrigger.Manual) {
            heldTrigger = maxOf(heldTrigger ?: trigger, trigger)
            return false
        }
        val s = _state.value
        if (trigger == SyncTrigger.AppStart || trigger == SyncTrigger.Manual) return true
        if (!s.on && s.result !is SyncResult.Join) return false
        val waiting = now() < waitUntil
        return when (trigger) {
            SyncTrigger.Change, SyncTrigger.Timer, SyncTrigger.Worker -> !s.stopped && !waiting
            else -> !(busy && waiting)
        }
    }

    /** The ledger changed. Runs 2 s after the last change, when there is something to send. */
    fun onLedgerChanged() {
        if (!_state.value.on) return
        change?.cancel()
        change = scope.launch {
            delay(CHANGE_DELAY_MS)
            refresh()
            if (_state.value.pending > 0) request(SyncTrigger.Change)
        }
    }

    fun onVisible() {
        visible = true
        if (wasHidden) {
            wasHidden = false
            request(SyncTrigger.Return)
        }
        if (loop == null) schedule()
    }

    fun onHidden() {
        visible = false
        wasHidden = true
        timer?.cancel()
    }

    fun onOnline(online: Boolean) {
        val before = _state.value.online
        _state.update { it.copy(online = online) }
        if (online && !before) {
            failures = 0
            if (!busy) waitUntil = 0
            request(SyncTrigger.Reconnect)
        }
    }

    /** No automatic run while a sync dialog is open: it would change what the user is answering. */
    fun hold(value: Boolean) {
        if (held == value) return
        held = value
        if (value) return
        val trigger = heldTrigger
        heldTrigger = null
        if (trigger != null) request(trigger) else if (loop == null) schedule()
    }

    /** The periodic worker: returns when its run is over. */
    suspend fun workerRun() {
        loop?.join()
        request(SyncTrigger.Worker)?.join()
    }

    /** Signed in, signed in again, or another account. */
    fun onAccountChanged(sameUser: Boolean) {
        if (!sameUser) reset()
        failures = 0
        waitUntil = 0
        busy = false
        _state.update { it.copy(failure = null) }
        request(SyncTrigger.AppStart)
    }

    /** The server rejected the token: nothing runs until someone signs in again. */
    fun onSessionExpired() {
        timer?.cancel()
        offerToast()
    }

    // ---- Operations ----------------------------------------------------------------------------

    /**
     * Runs an engine call the user asked for, on [scope] so that leaving the screen cannot stop it, and
     * records its answer. Errors reach the caller.
     */
    suspend fun <T> perform(operation: suspend () -> T): T = detached {
        val started = epoch
        begin()
        try {
            val value = operation()
            if (value is SyncResult && started == epoch) accept(value)
            value
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            // The device may be linked by now (setUp and join can fail late): then it is a failed run.
            // A wrong passphrase, or another device changing it first, says nothing about sync.
            val says = error !is WrongPassphraseError && (error as? SyncHttpException)?.status != 409
            if (started == epoch && says && isLinked()) failed(error)
            throw error
        } finally {
            end()
            if (loop == null) schedule()
        }
    }

    /** On [scope], handing back what [block] returned or threw without it counting against the scope. */
    private suspend fun <T> detached(block: suspend () -> T): T = scope.async { runCatching { block() } }.await().getOrThrow()

    private suspend fun isLinked(): Boolean = try {
        runner.status().linked
    } catch (error: CancellationException) {
        throw error
    } catch (_: Exception) {
        false
    }

    /** Turn off on this device, "Not now", sign-out and account deletion. */
    suspend fun turnOff() {
        reset()
        // All of it on [scope]: a screen closing half-way must not leave the worker scheduled.
        detached {
            try {
                runner.turnOff()
            } finally {
                refresh()
            }
            _state.update { it.copy(result = SyncResult.Off) }
        }
    }

    private fun reset() {
        epoch += 1
        timer?.cancel()
        change?.cancel()
        queued = null
        heldTrigger = null
        failures = 0
        waitUntil = 0
        busy = false
        _toast.value = null
        _state.update { SyncState(running = it.running, online = it.online) }
    }

    /** Re-reads the status line's numbers. */
    suspend fun refresh() {
        val started = epoch
        val status = try {
            runner.status()
        } catch (error: CancellationException) {
            throw error
        } catch (_: Exception) {
            return
        }
        if (started != epoch) return
        _state.update {
            it.copy(loaded = true, fileOn = status.linked, pending = status.pending, conflicts = status.conflicts, syncedAt = status.syncedAt)
        }
        val on = _state.value.on
        if (reportedOn != on) {
            reportedOn = on
            onLinkedChanged(on)
        }
    }

    // ---- A run --------------------------------------------------------------------------------

    private fun begin() {
        active += 1
        _state.update { it.copy(running = true) }
    }

    private suspend fun end() {
        refresh()
        active -= 1
        _state.update { it.copy(running = active > 0) }
    }

    private suspend fun runOnce() {
        val started = epoch
        timer?.cancel()
        // The triggers of a linked device must know it is one before the first run ends.
        if (!_state.value.loaded) refresh()
        begin()
        try {
            val result = runner.sync()
            val noServer = result == SyncResult.Removed && serverHasSync() == false
            if (started == epoch) {
                accept(result)
                if (noServer) _state.update { it.copy(noServer = true) }
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            if (started == epoch) failed(error)
        } finally {
            end()
        }
        if (started == epoch) offerToast()
    }

    private fun accept(result: SyncResult) {
        when (result) {
            SyncResult.Aborted, SyncResult.Exists -> return
            SyncResult.Retry, SyncResult.Storage -> backOff(null)
            else -> {
                failures = 0
                waitUntil = 0
                busy = false
            }
        }
        if (result == SyncResult.KeyChanged) onKeyChanged()
        if (result is SyncResult.Ok && result.changed) onChanged()
        _state.update {
            it.copy(
                result = result,
                failure = if (result == SyncResult.Retry) SyncFailure.Other else null,
                noServer = false,
                tooLarge = when (result) {
                    is SyncResult.Ok -> result.tooLarge
                    SyncResult.Off, SyncResult.SignedOut -> emptyList()
                    else -> it.tooLarge
                },
            )
        }
    }

    private fun failed(error: Exception) {
        if (error is SyncStorageException) return accept(SyncResult.Storage)
        val status = (error as? SyncHttpException)?.status
        val failure = when {
            status == 401 -> SyncFailure.Unauthorized
            status == 429 -> SyncFailure.Busy
            status == 413 -> SyncFailure.Full
            status == null && error is IOException -> SyncFailure.Offline
            else -> SyncFailure.Other
        }
        if (failure != SyncFailure.Unauthorized) backOff(status)
        _state.update {
            // A question to the user still stands when a later run could not get through.
            val asking = it.stopped || it.result is SyncResult.ConfirmDeletions
            it.copy(failure = failure, result = if (asking) it.result else null)
        }
    }

    private fun backOff(status: Int?) {
        failures += 1
        busy = status == 429
        waitUntil = now() + retryDelay(failures, status)
    }

    /** The next timer run: after the wait when the last run failed, else in 45 s. Only while visible. */
    private fun schedule() {
        timer?.cancel()
        val s = _state.value
        if (!visible || !started || !ready() || userId() == null || sessionExpired() || held) return
        if (s.stopped || !s.on) return
        val wait = waitUntil - now()
        timer = scope.launch {
            delay(if (wait > 0) wait else TIMER_MS)
            timer = null
            if (request(SyncTrigger.Timer) == null) schedule()
        }
    }

    private fun offerToast() {
        val attention = _state.value.attention(sessionExpired()) ?: return
        if (toasted.add(attention)) _toast.value = attention
    }
}

package com.slowatcoding.finio.di

import android.app.Application
import android.os.SystemClock
import com.slowatcoding.finio.BuildConfig
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.sync.PullPage
import com.slowatcoding.finio.core.sync.SyncEngine
import com.slowatcoding.finio.core.sync.SyncLedger
import com.slowatcoding.finio.core.sync.SyncPorts
import com.slowatcoding.finio.core.sync.SyncResult
import com.slowatcoding.finio.core.sync.SyncTransport
import com.slowatcoding.finio.core.util.isRenewedToken
import com.slowatcoding.finio.platform.share.LaunchTarget
import com.slowatcoding.finio.platform.storage.JsonFileStore
import com.slowatcoding.finio.platform.sync.FileSyncStorage
import com.slowatcoding.finio.platform.sync.HttpSyncTransport
import com.slowatcoding.finio.platform.sync.KeystoreKeyCipher
import com.slowatcoding.finio.platform.sync.NetworkWatcher
import com.slowatcoding.finio.platform.sync.SyncAvailability
import com.slowatcoding.finio.platform.sync.SyncCoordinator
import com.slowatcoding.finio.platform.sync.SyncRunner
import com.slowatcoding.finio.platform.sync.SyncTrigger
import com.slowatcoding.finio.platform.sync.SyncWorker
import com.slowatcoding.finio.ui.components.ToastAction
import com.slowatcoding.finio.ui.components.toast
import com.slowatcoding.finio.ui.screens.sync.SyncFlows
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val SYNC_SERVER_FILE = "finio-sync-server.json"

/**
 * Sync between one person's devices (spec/sync.md): the one engine of this process (the app and the
 * worker share it, and so its lock), what triggers it, and the dialogs' state.
 */
class AppSync(private val app: Application, private val container: AppContainer, ledger: SyncLedger) {
    private val scope = container.scope

    private val http = HttpSyncTransport(
        BuildConfig.API_URL,
        token = { container.auth.current.token },
        // Only when that is still the token in use: a newer sign-in must not be marked expired.
        onUnauthorized = { used -> container.auth.markSessionExpired(used) },
    )

    private val _pulling = MutableStateFlow(false)

    /** Rows are being downloaded: a passphrase dialog reads "Syncing…" rather than "Checking…". */
    val pulling: StateFlow<Boolean> = _pulling.asStateFlow()

    val transport: SyncTransport = object : SyncTransport by http {
        override suspend fun pull(since: Long, from: Long, limit: Int): PullPage {
            _pulling.value = true
            return http.pull(since, from, limit)
        }
    }

    fun resetPulling() {
        _pulling.value = false
    }

    private fun userId(): Int? = container.auth.current.takeIf { it.isSignedIn }?.user?.id

    private val storage = FileSyncStorage(app.filesDir, KeystoreKeyCipher())

    /** The key id of the server copy this device syncs with. */
    suspend fun linkedKeyId(): String? = runCatching { storage.load()?.keyId }.getOrNull()

    val engine = SyncEngine(
        SyncPorts(
            transport = transport,
            storage = storage,
            ledger = ledger,
            userId = ::userId,
            now = ::nowInstant,
            appVersion = BuildConfig.VERSION_NAME,
            passphraseChanged = { container.backupCrypto.markPassphraseChanged() },
        ),
    )

    val availability = SyncAvailability(JsonFileStore(app.filesDir, SYNC_SERVER_FILE), BuildConfig.API_URL) { http.capabilities() }

    private val network = NetworkWatcher(app) { online -> coordinator.onOnline(online) }

    val coordinator: SyncCoordinator = SyncCoordinator(
        runner = object : SyncRunner {
            override suspend fun sync(): SyncResult = engine.sync()
            override suspend fun status() = withContext(Dispatchers.Default) { engine.status() }
            override suspend fun turnOff() {
                http.cancelAll()
                engine.turnOff()
            }
        },
        scope = scope,
        now = SystemClock::elapsedRealtime,
        userId = ::userId,
        sessionExpired = { container.auth.current.sessionExpired },
        serverHasSync = { availability.refresh() },
        onKeyChanged = { container.backupCrypto.markPassphraseChanged() },
        onChanged = container::runDueWorkIfOnScreen,
        onLinkedChanged = { on ->
            network.watch(on)
            SyncWorker.schedule(app, on)
        },
        ready = { container.financeStore.current.settings.onboardedAt != null },
    )

    val flows = SyncFlows(container, this)

    /** True while the Cloud account page is on screen: it says what the attention toast would. */
    @Volatile
    var cloudPageOpen = false

    fun start() {
        availability.hydrate()
        watchLedger()
        watchOnboarding()
        watchAccount()
        watchAttention()
    }

    private fun watchLedger() {
        scope.launch {
            container.awaitHydrated()
            coordinator.start()
            container.financeStore.state
                .distinctUntilChanged { a, b ->
                    a.accounts === b.accounts && a.transactions === b.transactions && a.categories === b.categories &&
                        a.labels === b.labels && a.budgets === b.budgets && a.recurring === b.recurring &&
                        a.templates === b.templates && a.goals === b.goals && a.goalContributions === b.goalContributions &&
                        a.people === b.people && a.debtEntries === b.debtEntries && a.netWorthSnapshots === b.netWorthSnapshots &&
                        a.loans === b.loans && a.loanPrepayments === b.loanPrepayments && a.settings == b.settings
                }
                .drop(1)
                .collect { coordinator.onLedgerChanged() }
        }
    }

    /** Nothing runs by itself before onboarding is finished, so its end is an app start. */
    private fun watchOnboarding() {
        scope.launch {
            container.awaitHydrated()
            container.financeStore.state
                .map { it.settings.onboardedAt != null }
                .distinctUntilChanged()
                .drop(1)
                .collect { onboarded -> if (onboarded) coordinator.request(SyncTrigger.AppStart) }
        }
    }

    private fun watchAccount() {
        scope.launch {
            var before = container.auth.current
            container.auth.state.collect { auth ->
                val previous = before
                before = auth
                val sameUser = previous.user?.id == auth.user?.id && previous.isSignedIn == auth.isSignedIn
                when {
                    !sameUser -> {
                        flows.close()
                        // A question about the other account's backup.
                        if (previous.user != null) container.dismissCloudConflict()
                        coordinator.onAccountChanged(sameUser = false)
                    }
                    // The same session with a renewed token is not a sign-in.
                    auth.token != previous.token && !isRenewedToken(previous, auth) -> coordinator.onAccountChanged(sameUser = true)
                    auth.sessionExpired && !previous.sessionExpired -> coordinator.onSessionExpired()
                }
            }
        }
    }

    /**
     * Toasts wait for the app lock and onboarding (spec/sync-ui.md section 3), and for the app to be on
     * screen: one raised by the background worker would be gone before anybody saw it.
     */
    private fun watchAttention() {
        scope.launch {
            combine(
                coordinator.attentionToast,
                combine(container.appLock.state, container.onScreen) { lock, onScreen ->
                    onScreen && lock.isReady && !lock.isLocked
                }.distinctUntilChanged(),
                container.financeStore.state.map { it.settings.onboardedAt != null }.distinctUntilChanged(),
            ) { attention, unlocked, onboarded -> attention.takeIf { unlocked && onboarded } }
                .collect { attention ->
                    if (attention == null) return@collect
                    coordinator.attentionShown()
                    if (cloudPageOpen) return@collect
                    toast.warning(
                        "Sync needs your attention",
                        action = ToastAction("Open") { container.offerLaunch(LaunchTarget.Route("/settings/account")) },
                    )
                }
        }
    }

    /** The periodic worker's run. */
    suspend fun backgroundRun() {
        container.awaitHydrated()
        withContext(Dispatchers.Main.immediate) {
            coordinator.start()
            coordinator.workerRun()
        }
    }
}

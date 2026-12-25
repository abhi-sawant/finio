package com.slowatcoding.finio.di

import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.ImportPayload
import com.slowatcoding.finio.core.model.ImportMode
import com.slowatcoding.finio.core.backup.hasBackupData
import android.app.Application
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import com.slowatcoding.finio.core.backup.collectBackupPayload
import com.slowatcoding.finio.core.format.formatCurrency
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.FinanceState
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.notify.NotificationPrefs
import com.slowatcoding.finio.core.notify.NotificationScheduleInput
import com.slowatcoding.finio.core.notify.buildNotificationSchedule
import com.slowatcoding.finio.core.period.normalizeMonthStartDay
import com.slowatcoding.finio.core.period.normalizeWeekStartsOn
import com.slowatcoding.finio.core.store.AppLockState
import com.slowatcoding.finio.core.store.AuthState
import com.slowatcoding.finio.core.store.BackupCryptoState
import com.slowatcoding.finio.core.store.FinanceStore
import com.slowatcoding.finio.core.store.PersistedAppLock
import com.slowatcoding.finio.core.store.PersistedAuth
import com.slowatcoding.finio.core.store.PersistedUnhidePin
import com.slowatcoding.finio.core.store.UnhidePinState
import com.slowatcoding.finio.core.sync.storeLedger
import com.slowatcoding.finio.core.store.isUnhideProtected
import com.slowatcoding.finio.core.store.PersistedBackupCrypto
import com.slowatcoding.finio.core.store.decodePersisted
import com.slowatcoding.finio.core.update.ReleaseInfo
import com.slowatcoding.finio.core.update.shouldPromptUpdate
import com.slowatcoding.finio.core.store.encodePersisted
import com.slowatcoding.finio.platform.api.FinioApi
import com.slowatcoding.finio.core.format.todayKey
import com.slowatcoding.finio.core.util.getErrorMessage
import com.slowatcoding.finio.platform.api.ApiException
import com.slowatcoding.finio.platform.backup.AutoBackup
import com.slowatcoding.finio.platform.api.refreshSessionIfDue
import com.slowatcoding.finio.platform.backup.foregroundPassDue
import com.slowatcoding.finio.platform.backup.screenReadiness
import com.slowatcoding.finio.platform.backup.screenReady
import com.slowatcoding.finio.platform.backup.shouldPromptForBackupUnlock
import com.slowatcoding.finio.platform.backup.AutoBackupScheduler
import com.slowatcoding.finio.platform.backup.BackupDataSource
import com.slowatcoding.finio.platform.backup.CloudBackupSession
import com.slowatcoding.finio.platform.backup.CloudConflict
import com.slowatcoding.finio.platform.backup.CloudConflictError
import com.slowatcoding.finio.platform.backup.CloudEncryption
import com.slowatcoding.finio.platform.lock.AppLifecycleWatcher
import com.slowatcoding.finio.platform.lock.BackgroundedAtStore
import com.slowatcoding.finio.platform.lock.PickerPause
import com.slowatcoding.finio.platform.notify.NotificationPermission
import com.slowatcoding.finio.platform.notify.NotificationScheduler
import com.slowatcoding.finio.platform.notify.NotificationStore
import com.slowatcoding.finio.platform.share.LaunchTarget
import com.slowatcoding.finio.platform.update.SkippedUpdateStore
import com.slowatcoding.finio.platform.update.UpdateChecker
import com.slowatcoding.finio.platform.storage.DebouncedJsonWriter
import com.slowatcoding.finio.platform.storage.JsonFileStore
import com.slowatcoding.finio.platform.storage.PlatformJson
import com.slowatcoding.finio.platform.storage.StoreFiles
import com.slowatcoding.finio.BuildConfig
import com.slowatcoding.finio.platform.widget.SafeToSpendWidget
import com.slowatcoding.finio.platform.widget.WidgetContent
import com.slowatcoding.finio.platform.widget.widgetContent
import com.slowatcoding.finio.ui.components.ToastAction
import com.slowatcoding.finio.ui.components.toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import com.slowatcoding.finio.core.js.finioZone
import java.time.LocalDate
import androidx.core.content.ContextCompat
import android.content.IntentFilter
import android.content.Intent
import android.content.Context
import android.content.BroadcastReceiver

/** The copy behind "Undo last import" could not be written, so nothing was replaced. */
class SafetyCopyException(message: String) : Exception(message)

/** How long edits must pause before the reminders are rebuilt. */
private const val REMINDER_SYNC_DELAY_MS = 1_000L

private const val WIDGET_SYNC_DELAY_MS = 500L

/**
 * Manual DI: the one object that owns every store and platform service for the process. Built
 * once by [com.slowatcoding.finio.FinioApp] and reached from Compose through [LocalAppContainer]
 * / [appContainer] — never construct one anywhere else.
 *
 * It also owns the process-level behaviour the web spreads across `App.tsx`, `Layout.tsx` and
 * `useAutoLock`:
 *
 *  - **Hydration.** The lock, auth and backup-crypto files are tiny and read synchronously in
 *    [start] so the lock decision lands before the first frame (web `onRehydrateStorage`). The
 *    finance store is decoded on IO; [FinanceStore.isHydrated] flips when it lands, and the
 *    hydration gate shows the page loader until then.
 *  - **Persistence.** Every store change is written through a [DebouncedJsonWriter] (finance:
 *    300ms; the lock: immediately, so a failed-attempt count can't be reset by killing the app),
 *    and every writer is flushed synchronously when the app goes to the background.
 *  - **Auto-lock** ([onBackground]/[onForeground]) — the port of `useAutoLock`.
 *  - **The foreground pass** — `Layout.tsx`'s hydration effects, in the same order:
 *    processRecurring (Undo toast) → processMaturities (toast) → captureNetWorthSnapshots →
 *    reminder schedule → auto backups (cloud + local). It runs on cold start AND on every return
 *    from the background, but only once the gates have lifted (hydrated, unlocked, onboarded) —
 *    on the web it lives in `Layout`, which only mounts behind those gates, and running it under
 *    the lock screen would put an amount-bearing toast over it.
 *    It also runs when the day changes while the app is open. A process a worker started runs it too,
 *    except with sync on: there it waits for the screen ([screenReady]).
 *  - **Reminders** are rebuilt shortly after every change to the data they are made from, so one
 *    never announces something already done.
 *  - **Launch targets** — a share, shortcut or notification click is parked in
 *    [pendingLaunch] until the app shell (rendered only once the gates lift) consumes it.
 */
class AppContainer(private val app: Application) {

    /** Main-thread scope for the container's own work; lives as long as the process. */
    val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    private val dir = app.filesDir
    private val mainHandler = Handler(Looper.getMainLooper())

    // ---- Files + writers --------------------------------------------------------------------

    private val financeFile = JsonFileStore(dir, StoreFiles.FINANCE)
    private val lockFile = JsonFileStore(dir, StoreFiles.LOCK)
    private val unhideFile = JsonFileStore(dir, StoreFiles.UNHIDE_PIN)
    private val authFile = JsonFileStore(dir, StoreFiles.AUTH)
    private val backupCryptoFile = JsonFileStore(dir, StoreFiles.BACKUP_CRYPTO)

    private val financeWriter = DebouncedJsonWriter(financeFile, scope)
    private val lockWriter = DebouncedJsonWriter(lockFile, scope, delayMs = 0)
    private val unhideWriter = DebouncedJsonWriter(unhideFile, scope, delayMs = 0)
    private val authWriter = DebouncedJsonWriter(authFile, scope, delayMs = 0)
    private val backupCryptoWriter = DebouncedJsonWriter(backupCryptoFile, scope, delayMs = 0)
    private val writers = listOf(financeWriter, lockWriter, unhideWriter, authWriter, backupCryptoWriter)

    /** `finio-lock-bg` — when the app was last backgrounded (see [onBackground]). */
    val backgroundedAt = BackgroundedAtStore(dir)

    // ---- Stores -----------------------------------------------------------------------------

    /** All finance data and actions (web `useFinanceStore`). */
    val financeStore = FinanceStore()

    /** The app lock (web `useAppLockStore`) — never part of a backup. */
    val appLock = AppLockState(
        persist = { p -> lockWriter.schedule { PlatformJson.encodeToString(PersistedAppLock.serializer(), p) } },
        onLock = {
            // Toasts render above the lock gate; an "Added ₹250" fired just before backgrounding
            // must not sit on the lock screen. And no stale grace window may survive a lock.
            runOnMain { toast.dismissAll() }
            backgroundedAt.clear()
        },
    )

    /**
     * The PIN that guards revealing amounts (web `useUnhidePinStore`) — never part of a backup.
     * Its `hideAmounts` companion lives in `Settings`, so a restore is told to keep amounts hidden
     * while this is active.
     */
    val unhidePin = UnhidePinState(
        persist = { p -> unhideWriter.schedule { PlatformJson.encodeToString(PersistedUnhidePin.serializer(), p) } },
    )

    /** Which unhide prompt is open, if any; hosted once in `FinioRoot` (web `useUnhidePinStore.dialog`). */
    val unhideDialog = MutableStateFlow<UnhideDialogRequest?>(null)

    /** True when revealing amounts needs a PIN right now. */
    fun isUnhideProtected(): Boolean = isUnhideProtected(unhidePin.current.config, appLock.current.config)

    /** Flips `hideAmounts` with no PIN check — only for hiding, and for after a PIN. */
    fun setAmountsHidden(hidden: Boolean) {
        financeStore.updateSettings { it.copy(hideAmounts = hidden) }
    }

    /**
     * The eye button's single entry point (web `requestToggleHideAmounts`). Hiding is free once a
     * PIN exists; revealing needs it; with no usable PIN either direction opens setup first.
     */
    fun requestToggleHideAmounts() {
        val hidden = financeStore.current.settings.hideAmounts
        when {
            !isUnhideProtected() -> unhideDialog.value = UnhideDialogRequest(UnhideDialogKind.Setup, UnhideIntent.Toggle)
            hidden -> unhideDialog.value = UnhideDialogRequest(UnhideDialogKind.Verify, UnhideIntent.Toggle)
            else -> setAmountsHidden(true)
        }
    }

    /** Cloud account session (web `useAuthStore`). */
    val auth = AuthState(
        persist = { p -> authWriter.schedule { PlatformJson.encodeToString(PersistedAuth.serializer(), p) } },
    )

    /** Backup passphrase config + in-memory session key (web `useBackupCryptoStore`). */
    val backupCrypto = BackupCryptoState(
        persist = { p -> backupCryptoWriter.schedule { PlatformJson.encodeToString(PersistedBackupCrypto.serializer(), p) } },
    )

    /** The optional PHP backend. */
    val api = FinioApi(onUnauthorized = { auth.markSessionExpired(it) })

    // ---- Sync between devices ---------------------------------------------------------------

    /** Lazy: it needs the safety-copy file declared below. */
    val sync: AppSync by lazy { AppSync(app, this, storeLedger(financeStore, ::keepSafetyCopy, ::saveLedgerNow)) }

    private suspend fun keepSafetyCopy() = withContext(Dispatchers.IO) {
        try {
            safetyCopyFile.writeText(encodePersisted(financeStore.current))
        } catch (_: java.io.IOException) {
            throw SafetyCopyException("Couldn't save a copy of your current data, so nothing was changed")
        }
    }

    /** Nothing is written when the ledger is already on disk: sync asks on every run, mostly for nothing. */
    private suspend fun saveLedgerNow(): Boolean = financeWriter.writeCurrent({ financeStore.current }, ::encodePersisted)

    // ---- Launch targets ---------------------------------------------------------------------

    private val _pendingLaunch = MutableStateFlow<LaunchTarget?>(null)

    /** A share / shortcut / notification target waiting for the gates to lift. */
    val pendingLaunch: StateFlow<LaunchTarget?> = _pendingLaunch.asStateFlow()

    /** Park [target] (MainActivity: onCreate with no saved state, and onNewIntent). */
    fun offerLaunch(target: LaunchTarget) {
        _pendingLaunch.value = target
    }

    /** Take the parked target, if it is still [target] (the shell, once it has navigated). */
    fun consumeLaunch(target: LaunchTarget) {
        _pendingLaunch.compareAndSet(target, null)
    }

    // ---- Startup ----------------------------------------------------------------------------

    private var started = false

    /** Hydrate every store and install the lifecycle hooks. Main thread, from `Application.onCreate`. */
    fun start() {
        if (started) return
        started = true

        // Small files, read synchronously: the lock decision must be made before the first frame.
        auth.hydrate(authFile.read(PersistedAuth.serializer()))
        backupCrypto.hydrate(backupCryptoFile.read(PersistedBackupCrypto.serializer()))
        unhidePin.hydrate(unhideFile.read(PersistedUnhidePin.serializer()))
        financeStore.keepAmountsHidden = ::isUnhideProtected
        appLock.hydrate(
            persisted = lockFile.read(PersistedAppLock.serializer()),
            backgroundedAt = backgroundedAt.read(),
            now = System.currentTimeMillis(),
        )

        // The first 4.0.0 build kept payments it found in notifications here. That feature is gone, so its data goes too.
        scope.launch(Dispatchers.IO) { JsonFileStore(dir, StoreFiles.RETIRED_PAYMENT_ALERTS).delete() }

        scope.launch {
            val text = withContext(Dispatchers.IO) { financeFile.readText() }
            val state = if (text != null) withContext(Dispatchers.Default) { decodePersisted(text) } else null
            if (state != null) financeStore.replaceState(state)
            // A killed process never got to say it was backgrounded, so "hide on exit" is also
            // applied on a cold start — before `setHydrated`, so no frame shows the amounts.
            if (unhidePin.current.config?.autoHideOnExit == true) setAmountsHidden(true)
            financeStore.setHydrated(true)
            // Persist every change from here on (the hydrated value itself is skipped).
            financeStore.state.drop(1).collect {
                financeWriter.schedule { encodePersisted(financeStore.current) }
            }
        }

        // Only broadcast while the process runs, which is all this needs.
        ContextCompat.registerReceiver(app, screenOffReceiver, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)
        watchForReminderChanges()
        watchForWidgetChanges()
        AppLifecycleWatcher(onBackground = ::onBackground, onForeground = ::onForeground).install()
        watchGatesForForegroundPass()
        sync.start()
    }

    /** Suspend until the finance store has hydrated (workers may start before it has). */
    suspend fun awaitHydrated() {
        financeStore.isHydrated.first { it }
    }

    // ---- The current day (web useToday) -----------------------------------------------------

    private val _today = MutableStateFlow(LocalDate.now(finioZone))

    /** Today's date. Changes at midnight while the app is open, and on return if the day moved on. */
    val today: StateFlow<LocalDate> = _today.asStateFlow()

    /** Fires every minute, and when the clock or time zone is changed by hand. */
    private val clockReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (updateToday()) foregroundPassPending.value = true
        }
    }
    private var clockRegistered = false

    private fun updateToday(): Boolean {
        val now = LocalDate.now(finioZone)
        if (now == _today.value) return false
        _today.value = now
        return true
    }

    private fun watchClock(on: Boolean) {
        if (on == clockRegistered) return
        clockRegistered = on
        if (!on) return app.unregisterReceiver(clockReceiver)
        val filter = IntentFilter(Intent.ACTION_TIME_TICK).apply {
            addAction(Intent.ACTION_TIME_CHANGED)
            addAction(Intent.ACTION_TIMEZONE_CHANGED)
        }
        ContextCompat.registerReceiver(app, clockReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    // ---- Lifecycle (web useAutoLock + Layout's visibility listener) -------------------------

    private fun onBackground() {
        _onScreen.value = false
        sync.coordinator.onHidden()
        if (unhidePin.current.config?.autoHideOnExit == true) setAmountsHidden(true)
        val lockState = appLock.current
        val config = lockState.config
        if (config?.enabled != true) {
            backgroundedAt.clear()
        } else if (lockState.isLocked) {
            // A locked app stays locked across a restart: never hand it a fresh grace window.
            backgroundedAt.clear()
        } else {
            backgroundedAt.write(System.currentTimeMillis())
            // Our own file picker is in front: locking now would throw the import or export away.
            if (config.autoLockMinutes <= 0 && !PickerPause.shared.isActive) appLock.lock()
        }
        writers.forEach { it.flushBlocking() }
        watchClock(false)
        // Don't leave the last edit's reminders to the delay in [watchForReminderChanges].
        if (financeStore.isHydrated.value) scope.launch { refreshReminders() }
    }

    /** The phone was put away with a file picker still open: do the locking that was held back. */
    private val screenOffReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (!PickerPause.shared.isActive) return
            PickerPause.shared.end()
            val lockState = appLock.current
            if (lockState.config?.enabled == true && lockState.config?.autoLockMinutes == 0 && !lockState.isLocked) {
                appLock.lock()
                lockWriter.flushBlocking()
            }
        }
    }

    private fun onForeground() {
        // Opening the app is use, locked or not, so it renews the cloud session. Nothing waits for it,
        // and the workers never do it: a phone nobody opens should still be signed out in time.
        scope.launch { refreshSessionIfDue(auth) { api.refreshSession(it) } }
        updateToday()
        watchClock(true)
        val lockState = appLock.current
        val config = lockState.config
        if (config?.enabled == true && !lockState.isLocked && !PickerPause.shared.isActive &&
            com.slowatcoding.finio.core.applock.shouldLockOnResume(
                backgroundedAt.read(),
                config.autoLockMinutes,
                System.currentTimeMillis(),
            )
        ) {
            appLock.lock()
        }
        foregroundPassPending.value = true
        _onScreen.value = true
        sync.coordinator.onVisible()
    }

    // ---- The foreground pass (web Layout.tsx effects) ---------------------------------------

    private val _onScreen = MutableStateFlow(false)

    /** True while the app is in the foreground. */
    val onScreen: StateFlow<Boolean> = _onScreen.asStateFlow()

    /** True from process start and after every return to the foreground, until the pass runs. */
    private val foregroundPassPending = MutableStateFlow(true)

    private fun watchGatesForForegroundPass() {
        scope.launch {
            combine(
                financeStore.isHydrated,
                appLock.state.map { it.isReady && !it.isLocked }.distinctUntilChanged(),
                financeStore.state.map { it.settings.onboardedAt != null }.distinctUntilChanged(),
                screenReadiness(onScreen, financeStore.state.map { it.syncLink != null }.distinctUntilChanged()),
                foregroundPassPending,
                ::foregroundPassDue,
            )
                // Asked again of the values as they are: the ledger's link can reach the flow after `hydrated` does.
                .filter { it && screenReady(onScreen.value, financeStore.current.syncLink != null) }
                .collect {
                    foregroundPassPending.value = false
                    runForegroundPass()
                }
        }
    }

    private fun runForegroundPass() {
        runDueWork()

        checkForUpdate()

        AutoBackupScheduler.ensureScheduled(app)
        autoCloudBackup()
        scope.launch { runCatching { autoLocalBackup() } }
        maybePromptBackupUnlock()
    }

    /**
     * Sync brought something in, which may make something due (web `afterChange`). Only with the app on
     * screen and open: it posts and says so. Otherwise the next foreground pass does it.
     */
    fun runDueWorkIfOnScreen() {
        val lock = appLock.current
        if (onScreen.value && lock.isReady && !lock.isLocked && financeStore.current.settings.onboardedAt != null) runDueWork()
    }

    /** Everything that falls due with time (web `runDueWork`). Safe to repeat. */
    private fun runDueWork() {
        // Recurring rules post silently; the Undo toast doubles as the "recurring inbox".
        val generated = financeStore.processRecurring()
        if (generated.isNotEmpty()) {
            val ids = generated.map { it.id }
            val n = generated.size
            toast.success(
                "Added $n recurring transaction${if (n == 1) "" else "s"}",
                action = ToastAction("Undo") { financeStore.bulkDeleteTransactions(ids) },
            )
        }

        // Deposits that reached maturity. After recurring (an RD's last installment first) and
        // before snapshots (the month counts the money where it landed). No Undo: it's a fact.
        val posted = financeStore.processMaturities()
        if (posted.isNotEmpty()) {
            val s = financeStore.current
            for (tx in posted) {
                if (tx.type != TransactionType.Transfer) continue
                val deposit = s.accounts.find { it.id == tx.accountId }
                val target = s.accounts.find { it.id == tx.toAccountId }
                val kind = if (deposit?.type == AccountType.Rd) "RD" else "FD"
                toast.success(
                    "$kind \"${deposit?.name ?: ""}\" matured — " +
                        "${formatCurrency(tx.amount, compact = false, hidden = s.settings.hideAmounts)} credited to " +
                        (target?.name ?: "its account"),
                )
            }
        }

        // Freeze any financial month that closed since the last visit. Silent.
        financeStore.captureNetWorthSnapshots()

        scope.launch { refreshReminders() }
    }

    /** The daily file backup, if it is due. Also run as soon as a folder is chosen. */
    suspend fun autoLocalBackup(): AutoBackup.LocalOutcome =
        withContext(Dispatchers.IO) { AutoBackup.autoLocalBackupIfNeeded(app, backupDataSource) }

    /** The silent cloud upload, best effort. Also run right after signing in, so a new device is
     *  offered the account's existing backup at once. */
    fun autoCloudBackup() {
        scope.launch(Dispatchers.IO) {
            runCatching { AutoBackup.autoBackupIfNeeded(backupDataSource, cloudBackupSession, api) }
        }
    }

    private val _cloudConflict = MutableStateFlow<CloudConflict?>(null)

    /** The question a stopped upload is waiting on, if any (web `useCloudConflictStore`). */
    val cloudConflict: StateFlow<CloudConflict?> = _cloudConflict.asStateFlow()

    fun dismissCloudConflict() {
        _cloudConflict.value = null
    }

    // ---- Import, with a way back (web `applyImport` / `undoLastImport`) -----------------------

    /** The account the last fetched cloud backup belongs to. */
    var cloudBackupOwner: Int? = null

    private val safetyCopyFile = JsonFileStore(dir, StoreFiles.SAFETY_COPY)

    /** When the copy behind "Undo last import" was made, or null when there is nothing to undo. */
    suspend fun safetyCopySavedAt(): String? = withContext(Dispatchers.IO) {
        safetyCopyFile.file.takeIf { it.isFile }?.let { java.time.Instant.ofEpochMilli(it.lastModified()).toIso() }
    }

    /**
     * Applies a previewed backup, keeping a copy of the current data first so it can be undone. If
     * that copy cannot be saved, nothing is imported.
     */
    suspend fun applyImport(data: ImportPayload, mode: ImportMode, fromCloud: Boolean = false) {
        val before = financeStore.current
        if (before.hasBackupData()) {
            withContext(Dispatchers.IO) {
                try {
                    safetyCopyFile.writeText(encodePersisted(before))
                } catch (_: java.io.IOException) {
                    throw SafetyCopyException("Couldn't save a copy of your current data, so nothing was changed")
                }
            }
        }
        financeStore.importData(data, mode)
        if (fromCloud) auth.markCloudLinked(cloudBackupOwner)
        // The pending reminder schedule points at the budgets and rules that were just replaced.
        refreshReminders()
    }

    /** Puts back the data from before the last import. Itself undoable: the two copies swap. */
    suspend fun undoLastImport() {
        val text = withContext(Dispatchers.IO) { safetyCopyFile.readText() }
            ?: throw IllegalStateException("There is nothing to undo")
        val s = withContext(Dispatchers.Default) { decodePersisted(text) }
        applyImport(
            ImportPayload(
                accounts = s.accounts,
                transactions = s.transactions,
                categories = s.categories,
                labels = s.labels,
                budgets = s.budgets,
                recurring = s.recurring,
                templates = s.templates,
                goals = s.goals,
                goalContributions = s.goalContributions,
                people = s.people,
                debtEntries = s.debtEntries,
                netWorthSnapshots = s.netWorthSnapshots,
                loans = s.loans,
                loanPrepayments = s.loanPrepayments,
                settings = s.settings,
            ),
            ImportMode.Replace,
        )
    }

    suspend fun clearSafetyCopy() = withContext(Dispatchers.IO) { safetyCopyFile.delete() }

    // ---- Daily "unlock cloud backup" prompt (web BackupUnlockPrompt) ------------------------

    private val _backupUnlockPrompt = MutableStateFlow(false)

    /** True while the daily passphrase prompt should be on screen (hosted in FinioRoot's shell branch). */
    val backupUnlockPrompt: StateFlow<Boolean> = _backupUnlockPrompt.asStateFlow()

    fun dismissBackupUnlockPrompt() {
        _backupUnlockPrompt.value = false
    }

    /**
     * The session key is memory-only, so every process start is locked and the silent upload above
     * skips. Ask once per local day instead — only after the gates lift (this runs from the
     * foreground pass), so it can never appear over the lock screen or onboarding.
     */
    private fun maybePromptBackupUnlock() {
        scope.launch {
            // Never over a sync dialog.
            if (sync.flows.dialog.value != null) return@launch
            val crypto = backupCrypto.current
            val config = crypto.config
            val login = auth.current
            val show = shouldPromptForBackupUnlock(
                hasToken = !login.token.isNullOrEmpty(),
                sessionExpired = login.sessionExpired,
                cryptoEnabled = config?.enabled == true,
                hasSessionKey = config != null && backupCrypto.cachedKey(config.salt) != null,
                hasData = backupDataSource.hasBackupWorthyData(),
                lastBackupAt = login.lastBackupAt,
                lastPromptDate = crypto.lastUnlockPromptDate,
                now = java.time.Instant.now(),
            )
            if (!show) return@launch
            // Stamped when shown, not when answered: dismissing must not bring it back until tomorrow.
            backupCrypto.setLastUnlockPromptDate(todayKey())
            // Changed on another device: the old passphrase is not what to ask for.
            if (backupCrypto.current.passphraseChanged) sync.flows.enterNewPassphrase(thenBackUp = true)
            else _backupUnlockPrompt.value = true
        }
    }

    /**
     * Called by the prompt dialog once the passphrase checked out and the key is cached: back up
     * right now, toasting the outcome. Runs on the container's scope so closing the dialog (or
     * leaving the screen) doesn't cancel the upload.
     */
    fun backupAfterUnlock() {
        scope.launch {
            toast.info("Backing up to the cloud…")
            try {
                val ran = withContext(Dispatchers.IO) {
                    AutoBackup.backupAfterUnlock(backupDataSource, cloudBackupSession, api)
                }
                if (ran) toast.success("Cloud backup complete")
            } catch (_: CloudConflictError) {
                // `CloudConflictDialog` has taken over.
            } catch (e: Exception) {
                if ((e as? ApiException)?.status == 401) {
                    toast.error(
                        "Cloud backup stopped — your session expired",
                        description = "Sign in again to resume automatic backups.",
                    )
                } else {
                    toast.error(getErrorMessage(e, "Cloud backup failed"))
                }
            }
        }
    }

    // ---- App updates ------------------------------------------------------------------------

    private val updateChecker = UpdateChecker()
    private val skippedUpdate = SkippedUpdateStore(app)
    private var updateChecked = false

    /** The visual theme (device-local, outside the backup contract). */
    val visualTheme = com.slowatcoding.finio.platform.storage.VisualThemeStore(app)

    /** "Hide in recent apps" (device-local too). */
    val recentsPrivacy = com.slowatcoding.finio.platform.storage.RecentsPrivacyStore(app)

    private val _availableUpdate = MutableStateFlow<ReleaseInfo?>(null)

    /** A newer, not-skipped release to offer; the dialog shows while this is non-null. */
    val availableUpdate: StateFlow<ReleaseInfo?> = _availableUpdate.asStateFlow()

    /** Once per process (every app open), after the gates lift — never over the lock screen. */
    private fun checkForUpdate() {
        if (updateChecked) return
        updateChecked = true
        scope.launch {
            val release = updateChecker.fetchLatest() ?: return@launch
            if (shouldPromptUpdate(release, BuildConfig.VERSION_NAME, skippedUpdate.get())) {
                _availableUpdate.value = release
            }
        }
    }

    /** "Not now": hide the dialog; the next app open asks again. */
    fun dismissUpdate() {
        _availableUpdate.value = null
    }

    /** "Skip this version": hide it and stay quiet until a newer release is published. */
    fun skipUpdate(release: ReleaseInfo) {
        skippedUpdate.set(release.version)
        _availableUpdate.value = null
    }

    // ---- Reminders (web services/notifications.ts) ------------------------------------------

    /**
     * Rebuild the reminder schedule from the current data and show anything already due —
     * `refreshNotificationSchedule()`. Call it after a reminder preference changes too. Without
     * permission (or with reminders off) it writes an empty schedule, keeping the fired ledger,
     * exactly like the web; use [disableReminders] when the user turns reminders off.
     */
    suspend fun refreshReminders(): Boolean = remindersMutex.withLock {
        runCatching {
            val state = financeStore.current
            if (!NotificationPermission.canNotify(app, state.settings.notificationsEnabled)) {
                withContext(Dispatchers.IO) {
                    NotificationStore.forContext(app).writeSchedule(emptyList())
                    NotificationScheduler.scheduleNext(app)
                }
                return@runCatching
            }
            val schedule = withContext(Dispatchers.Default) {
                buildNotificationSchedule(reminderInput(state), nowInstant())
            }
            NotificationScheduler.publish(app, schedule)
            Unit
        }.isSuccess
    }

    /** One rebuild at a time, so an older one can't finish last and overwrite a newer schedule. */
    private val remindersMutex = Mutex()

    /** Rebuild once edits settle (web `useReminderSync`). */
    private fun watchForReminderChanges() {
        scope.launch {
            awaitHydrated()
            financeStore.state
                .distinctUntilChanged { a, b ->
                    a.recurring === b.recurring && a.budgets === b.budgets && a.transactions === b.transactions &&
                        a.accounts === b.accounts && a.categories === b.categories && a.labels === b.labels &&
                        a.debtEntries === b.debtEntries && a.settings == b.settings
                }
                .drop(1)
                .collectLatest {
                    delay(REMINDER_SYNC_DELAY_MS)
                    refreshReminders()
                }
        }
    }

    // ---- Home-screen widget -----------------------------------------------------------------

    /** Redraws the widgets once edits settle, and when the lock or the day changes. */
    @OptIn(kotlinx.coroutines.FlowPreview::class)
    private fun watchForWidgetChanges() {
        scope.launch {
            awaitHydrated()
            combine(financeStore.state, appLock.state.map { it.config?.enabled }.distinctUntilChanged(), today) { _, _, _ -> }
                .debounce(WIDGET_SYNC_DELAY_MS)
                .collect { SafeToSpendWidget.refreshAll(app) }
        }
    }

    /** What the widget shows. Waits for hydration, since a widget can start the process. */
    suspend fun widgetContent(): WidgetContent {
        awaitHydrated()
        val state = financeStore.current
        return withContext(Dispatchers.Default) {
            // Anyone holding the phone can see a home screen, so the app lock covers this too.
            widgetContent(state, hidden = state.settings.hideAmounts || appLock.current.config?.enabled == true)
        }
    }

    /** Reminders turned off: wipe the schedule + ledger and cancel the workers (`teardownNotifications`). */
    suspend fun disableReminders() {
        runCatching { NotificationScheduler.disable(app) }
    }

    private fun reminderInput(state: FinanceState) = NotificationScheduleInput(
        recurring = state.recurring,
        budgets = state.budgets,
        transactions = state.transactions,
        accounts = state.accounts,
        categories = state.categories,
        labels = state.labels,
        monthStartDay = normalizeMonthStartDay(state.settings.monthStartDay),
        weekStartsOn = normalizeWeekStartsOn(state.settings.weekStartsOn),
        prefs = NotificationPrefs(
            notificationsEnabled = state.settings.notificationsEnabled,
            notifyBills = state.settings.notifyBills,
            notifyBudgets = state.settings.notifyBudgets,
            notifyCreditDue = state.settings.notifyCreditDue,
            notifyLeadDays = state.settings.notifyLeadDays,
            notifyDailyLog = state.settings.notifyDailyLog,
            hideAmounts = state.settings.hideAmounts,
        ),
        debtEntries = state.debtEntries,
        trackerMode = state.settings.trackingMode == com.slowatcoding.finio.core.model.TrackingMode.Transactions,
    )

    // ---- Backup seams (workers + "Back up now") ---------------------------------------------

    /** The finance store, as the backup code reads it. Waits for hydration. */
    val backupDataSource: BackupDataSource = object : BackupDataSource {
        override suspend fun hasBackupWorthyData(): Boolean {
            awaitHydrated()
            return financeStore.current.hasBackupData()
        }

        override suspend fun payload() = awaitHydrated().let { collectBackupPayload(financeStore.current) }

        override suspend fun autoLocalBackupEnabled(): Boolean {
            awaitHydrated()
            return financeStore.current.settings.autoLocalBackup
        }

        override suspend fun lastLocalBackupAt(): String? {
            awaitHydrated()
            return financeStore.current.lastLocalBackupAt
        }

        override suspend fun setLastLocalBackupAt(dayKey: String) {
            awaitHydrated()
            financeStore.setLastLocalBackupAt(dayKey)
        }
    }

    /** The auth + backup-crypto slice the cloud upload reads. */
    val cloudBackupSession: CloudBackupSession = object : CloudBackupSession {
        override suspend fun token(): String? = auth.current.token?.takeIf { it.isNotEmpty() }

        override suspend fun lastBackupAt(): String? = auth.current.lastBackupAt

        override suspend fun userId(): Int? = auth.current.takeIf { it.isSignedIn }?.user?.id

        override suspend fun setLastBackupAt(userId: Int?, iso: String) = auth.setLastBackupAt(userId, iso)

        override suspend fun isCloudLinked(): Boolean = auth.current.cloudLinked

        override suspend fun plaintextOverSalt(): String? = backupCrypto.current.plaintextOverSalt

        override suspend fun onCloudConflict(conflict: CloudConflict) {
            _cloudConflict.value = conflict
        }

        override suspend fun isSessionExpired(): Boolean = auth.current.sessionExpired

        override suspend fun markSessionExpired(token: String) = auth.markSessionExpired(token)

        override suspend fun encryption(): CloudEncryption {
            val config = backupCrypto.current.config
            if (config == null || !config.enabled) return CloudEncryption.Off
            val key = backupCrypto.cachedKey(config.salt) ?: return CloudEncryption.Locked
            return CloudEncryption.Ready(key, config.salt, config.iterations)
        }
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else mainHandler.post(block)
    }
}

/** The process's [AppContainer]. Provided once, at the root of the composition. */
val LocalAppContainer = staticCompositionLocalOf<AppContainer> {
    error("LocalAppContainer used outside FinioRoot")
}

/** Shorthand for `LocalAppContainer.current`. */
@Composable
@ReadOnlyComposable
fun appContainer(): AppContainer = LocalAppContainer.current

# Finio Android — CLAUDE.md

Native Android client: Kotlin + Jetpack Compose, a **1:1 port of the PWA in `web/`**. The web app
is the reference implementation — read the matching web file before building or changing a screen.
Product rules, parity rules and every domain gotcha live in the [root CLAUDE.md](../CLAUDE.md) and
[web/CLAUDE.md](../web/CLAUDE.md); they all apply here. The visual system is [design.md](../design.md)
("Mudra"). This file covers only what is Android-specific.

**Keep this file true:** update it in the same change that makes any of it wrong (see "Keep these docs
current" in the root file).

---

## Build, test, install

JDK = Android Studio's JBR. Run from `android/`:

```bash
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"   # macOS
export JAVA_HOME="/c/Program Files/Android/Android Studio/jbr"                    # Windows, Git Bash

./gradlew :core:test                        # pure domain logic + golden fixtures (spec/fixtures)
./gradlew :core:test :app:testDebugUnitTest # + app-layer JVM tests (platform seams, routes)
./gradlew :app:assembleDebug                # debug APK
./gradlew :app:installDebug                 # install on the connected device
./gradlew :app:installFast                  # same app without the debuggable flag: use it to judge speed
adb shell am start -n com.slowatcoding.finio/.MainActivity

# Deep links (notification clicks / shortcuts use the same scheme)
adb shell am start -a android.intent.action.VIEW -d "finio://open?path=%2Fbudgets" com.slowatcoding.finio
```

`debug` and `fast` talk to the local backend (root CLAUDE.md, "Local backend"), so after connecting a device
run `adb reverse tcp:8080 tcp:80`. Plain HTTP is allowed to `localhost` only, by
`src/debug/res/xml/network_security_config.xml`; `release` has no such file and uses the live API.
`-PfinioApiUrl=https://api.example.com` overrides the backend in any build (web: `VITE_API_URL`). Tests run in
`Asia/Kolkata`, like vitest. `core` tests read `../spec/fixtures` — regenerate with
`cd web && npm run gen:fixtures` when the TS logic changes, then make the Kotlin port pass.

A debuggable app runs about four times slower on a phone (Add transaction: 1.1 s in `debug`, 0.3 s in
`fast`, 0.25 s in `release`), so never judge speed on `debug`. `fast` has the same app id and key as
`debug`, so either installs over the other and the data stays. It can't be attached to with a debugger.

Debug and fast builds only: long-press the **Tools** page title to open the Mudra component gallery
(`Routes.DebugGallery`, `src/debug/.../gallery/GalleryScreen.kt`). `src/release` defines
`debugGallery = null`, so it never ships.

---

## Module map

```
android/
├── core/  (pure Kotlin/JVM — no Android imports; every money rule, unit-tested against golden fixtures)
│   └── com.slowatcoding.finio.core
│       ├── model/      Model.kt (every domain type, wire names), FinioJson
│       ├── store/      FinanceStore (all actions, atomic), Persistence (encode/decodePersisted, v1→v19
│       │               migrations), Balance, Recurring, AppLockState, UnhidePinState, AuthState, BackupCryptoState, Undo
│       ├── calc/       Calculations, Analytics, Forecast, Insights, Merchants, NetWorth,
│       │               EntryDefaults, TransactionFilters, AccountHistory, BillCalendar, Investment,
│       │               Refunds, StatementMatch, Ledger, AccountDeletion
│       ├── period/     Period (financial months, monthStartDay, weekStartsOn), DateExtras
│       ├── statement/  StatementFile (CSV, .xls, .xlsx reader), StatementImport
│       ├── loan/ deposit/ rules/ (JsRegex) importing/ (ImportValidation)
│       ├── sync/       Device sync (spec/sync.md): Records, Merge, Crypto, Engine (ports), StoreLedger
│       ├── notify/     Notifications (selection), NotificationSchedule (pure builder)
│       ├── backup/     BackupPayload (collectBackupPayload), BackupMeta
│       ├── crypto/     PinCrypto, BackupCrypto (AES-GCM envelope), JsJson
│       ├── applock/    AppLock (shouldLockOnResume, penalty ladder, countdown)
│       ├── share/      ShareTarget (parseSharePayload), WhatwgUrl
│       ├── update/     AppUpdate (is a newer release out)
│       ├── format/     Formatters (formatCurrency, formatShortDate…)
│       ├── data/       DefaultData, ColorPalette, SampleData (deterministic onboarding dataset)
│       └── js/ money/ id/ util/   JS-faithful dates/numbers, roundMoney, ids, Validation, Session, Errors, ChartTable
└── app/
    └── com.slowatcoding.finio
        ├── FinioApp.kt          Application: builds the AppContainer, implements AutoBackupHost and SyncHost
        ├── MainActivity.kt      FragmentActivity: parses intents → LaunchTarget, setContent { FinioRoot }
        ├── di/AppContainer.kt   Manual DI + hydration, persistence, auto-lock, the foreground pass
        ├── di/AppSync.kt        The one sync engine and what feeds it (triggers, worker, toast)
        ├── platform/            Android I/O behind small seams (all written before the UI)
        │   ├── storage/   JsonFileStore (atomic JSON files = web localStorage keys), DebouncedJsonWriter,
        │   │              VisualThemeStore, RecentsPrivacyStore
        │   ├── update/    UpdateChecker (GitHub releases)
        │   ├── sync/      HttpSyncTransport, FileSyncStorage + KeystoreKeyCipher, SyncCoordinator (when to
        │   │              run, backoff; no Android imports), status and record text, SyncWorker,
        │   │              NetworkWatcher, SyncAvailability
        │   ├── api/       FinioApi (OkHttp, typed endpoints, reports every 401), SessionRefresh
        │   ├── backup/    AutoBackup (+ policy, workers, scheduler, host contracts)
        │   ├── files/     BackupFolder (SAF), Documents, ShareExport, BackupRotation
        │   ├── lock/      BiometricUnlock, AppLifecycleWatcher, PickerPause, BackgroundedAtStore, SecureWindowEffect
        │   ├── notify/    NotificationScheduler/Runner/Store, permission requester
        │   ├── widget/    SafeToSpendWidget (RemoteViews), its content, AddTransactionTile
        │   └── share/     LaunchTarget, DeepLinks, IncomingIntent
        └── ui/
            ├── theme/ mudra/ components/ icons/ charts/   The Mudra design system (see below)
            ├── shell/       FinioRoot (gates), AppShell (NavHost + chrome), FinioTabBar, SideRail, TemplatesFab, ShellState
            ├── navigation/  Routes, FinioNavigator, FinioNavGraph, NavItems (tabs + Tools list)
            ├── common/      Screen helpers (store access, money, header parts, guards, loaders, menus)
            └── screens/<feature>/<Name>Screen.kt   One file per web page
```

---

## Device sync

Contract: [spec/sync.md](../spec/sync.md) and [spec/sync-ui.md](../spec/sync-ui.md) (strings verbatim).
`core/sync` holds the engine; `:app` supplies its ports.

- **Screens call `container.sync.flows` or `.coordinator`, never the engine**, so the status follows.
  An engine call made from a screen goes through `coordinator.perform`. When one throws, the device may
  already be linked: read `coordinator.state.on` again.
- **One `SyncEngine` per process**, shared by the app and `SyncWorker` (unique `finio-sync`, 15 min,
  needs a network, scheduled only while linked), so its mutex covers both. The worker waits for hydration.
- **Files**: `finio-sync.json` and `finio-sync-key.json` are written atomically and have **no `.bak`**:
  an older sync base would be worse than none. The key is sealed with a Keystore key (`finio-sync-key`);
  one that can't be opened reads as no key, and sync asks for the passphrase. `finio-sync-server.json`
  remembers whether the server has sync. None of it is in `Settings` or a backup.
- **The ledger is saved at once** (`DebouncedJsonWriter.writeCurrent`), which reports failure; the engine
  must not record as synced what isn't on disk. It also saves before every push: a row the server has
  and the ledger lost would read as a deletion. The engine asks on every run, so `writeCurrent` writes
  nothing when that same state is already on disk, and `FileSyncStorage` skips an unchanged sync file.
- **`NetworkWatcher` needs `ACCESS_NETWORK_STATE`** (declared in the manifest) to sync when the network
  returns.
- **A process a worker started has had no screen.** `SyncCoordinator` counts its first `onVisible` as a
  return, so opening the app syncs at once.
- **No automatic run before onboarding is done** (web `ready()`). Turning sync off cancels the requests
  in the air first, so it never waits out a hung network.
- **Dialogs** live in `SyncFlows` (so they survive a lock) and are drawn by `SyncDialogs()` in FinioRoot,
  in the shell and onboarding branches. While one is open no automatic run starts.
- **Anything that replaces the ledger** (reset, replace import, undo import) goes through
  `flows.whereToApply { }`.
- **Restoring an old cloud backup keeps the backup passphrase** while sync is on
  (`takesOnBackupKey`); only `adoptCloudEncryption` switches it regardless.
- **`PersistedBackupCrypto.passphraseChanged`** (changed on another device) hides the cached backup key
  until the new passphrase is entered.
- A run with no sync file or key makes no request. With sync never turned on, the app asks only
  `/capabilities` by itself (the Cloud account page and the onboarding name step); `GET /sync` follows only
  when the user asks for something that needs it (turning sync on, getting synced data, deleting the account).
- `LocalBackendSyncTest` runs two devices against the local backend:
  `FINIO_LIVE_SYNC=1 ./gradlew :app:testDebugUnitTest --tests '*LocalBackendSyncTest' --rerun`.

---

## The app shell

- **`FinioApp` → `AppContainer.start()`** hydrates every store before any activity or worker runs.
  Lock, auth and backup-crypto files are tiny and read synchronously (the lock decision must land
  before the first frame — the web's `onRehydrateStorage`). The finance store decodes on IO;
  `FinanceStore.isHydrated` flips when it lands.
- **Persistence**: every store change goes through a `DebouncedJsonWriter` (finance 300ms; lock,
  unhide PIN, auth and backup-crypto immediately — a failed-PIN count must survive the app being killed), and
  all writers are `flushBlocking()`ed when the process goes to the background.
- **Gates** (`ui/shell/FinioRoot.kt`), each rendered *instead of* the app and none ever navigating,
  in App.tsx's order: hydration → lock → onboarding → `AppShell`. The NavController, its graph and
  a `SaveableStateHolder` live above the gates, so lock → unlock returns to the same screen with
  its state; the NavHost itself leaves composition while locked (which also dismisses any dialog a
  screen had open — dialogs are separate windows and would otherwise draw over the lock screen).
- **Auto-lock** (`AppContainer.onBackground/onForeground`, the port of `useAutoLock`): background →
  stamp `BackgroundedAtStore` (clear it when locked or the lock is off), lock immediately when
  `autoLockMinutes == 0`; foreground → `shouldLockOnResume`. `AppLockState.lock()` dismisses all
  toasts and clears the stamp. `FLAG_SECURE` is on whenever the lock is enabled. Without a
  lock, "Hide in recent apps" (`RecentsPrivacyStore`, a per-device preference, never in `Settings`)
  blanks only the recents card on Android 13+ and uses `FLAG_SECURE` below that. A system file or
  folder picker is another app in front, so open one with `launcher.launchPicker(…)` and call
  `PickerPause.shared.end()` in its callback: the lock then waits for it, for five minutes at most and
  only until the screen goes off. Without that, "Lock immediately" interrupts imports and exports.
- **Rotation recreates the activity.** Anything the user has typed or picked must be in
  `rememberSaveable`; plain `remember` silently puts a default back, which once changed a rule's start
  date on save. `LocalDate`/`LocalDateTime` need no saver. For a model object, save its id and look it
  up again (`DebtsScreen.entryPerson`). Passwords, PINs and passphrases stay in plain `remember`.
- **Screen edges**: in landscape the navigation buttons and camera cutout are at the sides. Pad with
  `topEdge()`, `bottomEdge()` or `sideEdges()` (`ui/components/ScreenInsets.kt`), never with a bare
  `WindowInsets.statusBars`/`navigationBars`.
- **Stopped backups** show a band on Home: the pure `backupWarning()` (`AutoBackupPolicy.kt`) covers an
  expired login, a missing backup folder and seven days without a finished backup. It only speaks up
  for kinds of backup the user turned on.
- **Session renewal** (web `useSessionRefresh`): `onForeground` calls `refreshSessionIfDue`, locked or
  not. Workers never do, so a phone nobody opens is signed out in time.
- **The foreground pass** (web `Layout.tsx` effects, same order): `processRecurring` (Undo toast) →
  `processMaturities` (toast) → `captureNetWorthSnapshots` → `refreshReminders()` → update check →
  cloud + local auto backups → the daily unlock prompt. Runs on cold start **and** on every return to the foreground, but only once the
  gates are down (hydrated, unlocked, onboarded) — on the web it lives in `Layout`, which only
  mounts behind them. A worker starts the process too, and the pass runs there as well, **except with sync
  on** (`screenReady`, `AutoBackupPolicy.kt`): then it waits for the screen, so nothing is posted before the
  other devices have been heard from. It also runs when the day changes while the app is open (`AppContainer.today`,
  driven by a clock receiver registered only in the foreground).
- **Daily unlock prompt** (web `BackupUnlockPrompt`): the backup key is memory-only, so every process
  start is locked and the silent upload skips. `AppContainer.maybePromptBackupUnlock()` runs at the end
  of the foreground pass and, via the pure `shouldPromptForBackupUnlock` (`AutoBackupPolicy.kt`), raises
  `backupUnlockPrompt` at most once per local day (`BackupCryptoState.lastUnlockPromptDate`, persisted
  beside the config, never in `Settings`). `BackupUnlockDialog` (hosted in `FinioRoot`'s unlocked branch)
  verifies the passphrase, caches the key and calls `AppContainer.backupAfterUnlock()` — the upload
  happens straight away, sharing `AutoBackup`'s in-progress guard with the workers.
- **Launch targets**: `MainActivity` parses `ACTION_SEND` / `finio://open?path=…` in `onCreate`
  (fresh launches only) and `onNewIntent`, and parks the `LaunchTarget` on the container. `AppShell`
  — which only exists once the gates have lifted — navigates to it and consumes it. Deep links are
  pushed on top of the Dashboard, so back always lands in the app.
- **Chrome** (`AppShell`): on layout routes (Dashboard, Accounts, Transactions, Analytics, Tools,
  Settings, SettingsCategory) the glass `FinioTabBar` floats at the bottom; the `TemplatesFab` coin
  floats 88dp above the nav-bar inset except on Accounts, Tools and Settings*, and while a screen
  calls `SuppressFab(true)`. The coin also hides while the page scrolls down (`ScrollDirection`). Both
  step aside while the keyboard is up. Full-screen routes get neither. From 700dp wide
  (`isWideLayout()`) the 80dp `SideRail` replaces the tab bar on every route but the sign-in ones; it
  leaves through `leaveTo`, so a form with unsaved input still asks first. Page transitions are instant, like the web.

### Reminders

`AppContainer.refreshReminders()` = web `refreshNotificationSchedule()`: rebuilds the schedule with
core `buildNotificationSchedule` and `NotificationScheduler.publish`es it; without permission (or
with reminders off) it writes an empty schedule but keeps the fired ledger. It runs by itself one
second after any change to the data it reads, on going to the background, and in the worker before
it shows anything, so a reminder is never about something already done. `AppContainer.disableReminders()` = `teardownNotifications()` (wipes
schedule + ledger, cancels workers) — for the Settings "off" switch.

### Widget and tile (Android only)

- **`SafeToSpendWidget`** uses the same `computeDashboardData()` as Home. Its figures are hidden with
  "hide amounts" and whenever the app lock is on. It redraws half a second after a data, lock or day
  change, and hourly. It must fit one row (about 80dp), so all three lines stay on one line each.
- **Floating chrome needs `Modifier.stopTouches()`** (header, tab bar, sticky footers), or a tap on it
  reaches whatever has scrolled beneath.

---

## Screen conventions (read before writing a screen)

**Signature.** Every screen is `@Composable fun <Name>Screen(nav: FinioNavigator, …args)` in
`ui/screens/<feature>/`. The NavHost (`ui/navigation/FinioNavGraph.kt`) calls it; keep the
signature. Route args arrive already decoded (ids, `SharedTransactionDraft?`).

**Data.** No ViewModels. Read and act on the store directly:

```kotlin
val store = financeStore()                 // actions: store.addBudget(…), store.deleteTransaction(id)…
val state by collectFinanceState()         // FinanceState, lifecycle-aware
val accounts = remember(state.accounts) { activeAccounts(state.accounts) }       // cheap: remember
val statuses = rememberDerived(state.budgets, state.transactions, monthStartDay) { // heavy: off-main
    computeBudgetStatuses(…)
}                                            // null until the first result → SectionLoader()
```

**Figures come from `rememberLedger()`, not `state.transactions` / `state.accounts`** (web
`useLedger`): balances as of today, and what counts as income or spending. The raw lists are for
editing and for listing rows. `rememberDerived` always recomputes when the day changes; a plain
`remember` whose result depends on today needs `rememberToday()` as a key.

Store actions are synchronous, atomic and safe on the main thread. Never re-implement domain
logic in a screen — call the `core` function the web page calls (same names). Other stores:
`appContainer().appLock`, `.auth`, `.backupCrypto`, `.api`, `.backgroundedAt`.

**Money.** `val money = rememberMoneyFormatter()` then `money(amount)` / `money(x, compact = true)`
— `formatCurrency` with `hidden` bound to `settings.hideAmounts`. Never format money any other way.
Headline figures use `FinioType.money`/`displayMoney` (Familjen Grotesk); row amounts stay Instrument Sans.

**Header.** `FinioScreen(header = { … }) { body }` (`ui/components/PageShell.kt`).
Tab pages: `PageTitle("Accounts")` + trailing actions. Sub-pages: `BackButton(nav)`,
`ScreenTitle("Budgets")`, then a trailing action or `HeaderIconSpacer()` to keep the title centred.
Data-bearing pages put `HideAmountsToggle()` in the header; it calls `AppContainer.requestToggleHideAmounts()` (hiding free, revealing needs the unhide PIN — `UnhidePinState`, `finio-unhide-pin.json`, dialogs hosted once in `FinioRoot`; `FinanceStore.keepAmountsHidden` stops an import from revealing). Header buttons are `HeaderIconButton`.
`FinioMain` already pads 160dp at the bottom so content clears the tab bar and coin (96dp beside the rail).
Forms and planning pages pass `maxWidth = FormMaxWidth`, reading pages `ReadingMaxWidth`; Home and Analytics
go to two columns at `isTwoColumnLayout()` (768dp).
`FinioScreen` ends its scroller at the keyboard (imePadding) and treats the floating header as
off-screen when bringing a focused field into view; a screen that floats its own sticky footer
passes its height as `bottomObscured`. Field triggers (select/date/time) clear text focus before
opening, so the keyboard never pops back when their popup closes.

**Navigation.** Only through `FinioNavigator`: `nav.navigate(Routes.Budgets)`, `nav.back()`,
`nav.openTab(FinioTab.Accounts)`, `nav.replace(Routes.Settings)` (web `<Navigate replace>`),
`nav.navigateToPath("/budgets")` (insight `action.to`, notification URLs). Always qualify routes
(`Routes.Settings` — names collide with core types). The web's `location.state` payloads are route
args (`Routes.VerifyOtp(email)`). Edit routes are already
wrapped in `EditGuard` by the NavHost (a stale id replaces itself with the list, checked once at
entry) — a screen that deletes its own entity just calls `nav.back()`. A sync can delete the row under
an open edit form, so a form decides edit or add from the route id, never from whether the row is found,
and on save checks `isEditOfDeleted()` (core `util/Validation.kt`) so the deleted row isn't made again.

**Toasts.** `toast.success("Saved")`, `toast.error(getErrorMessage(e, "Something went wrong"))` (global, Sonner-like, from
`ui/components/FinioToast.kt`). Every destructive or automatic change offers Undo:
`undoToast("Transaction deleted") { store.restoreTransaction(removed) }`.

**Confirm.** `val confirm = LocalConfirm.current; scope.launch { if (confirm.confirm("Delete budget?", "…", confirmLabel = "Delete")) … }`
— never a hand-rolled AlertDialog. Long-press row menus: `Modifier.longPressable(onClick, onLongClick)`
+ `ActionMenu(onDismissRequest, listOf(MenuAction(…)))` from `ui/common/LongPress.kt`.
A card's actions sit behind one `CardMenu(label, actions)` (44dp) from the same file.

**Spoken labels.** `FormField` hands its label to the control inside it (`LocalFieldLabel`). A text field,
select or date picker without a `FormField` needs its own `label`.

A form with something to lose uses `rememberUnsavedGuard(dirty, leave)` (`ui/common/UnsavedGuard.kt`):
it catches the system back, and its result goes to `BackButton(nav, onBack = …)`.

**Pickers.** `CategoryPicker` (`ui/components`) and `LabelPicker` (`ui/screens/labels`) show the most
used first with the rest behind "More"; pass them core `frequentCategoryIds` / `frequentLabelIds`.

**Chrome hooks.** Transactions' bulk-selection mode: `SuppressFab(active = selecting)` (ui/shell).

**Loading / empty.** `PageLoader()`, `SectionLoader()`, `Spinner()` (ui/common/Loading.kt);
`EmptyState(title, description, icon, action)` (ui/components).

---

## Platform mapping (PWA → Android)

| PWA                                              | Android                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| localStorage keys (`finio-storage`, `finio-lock`…) | One atomic JSON file each in `filesDir` (`JsonFileStore`, `StoreFiles`), `.bak` fallback       |
| Zustand `persist` + `migrate`                    | `encodePersisted`/`decodePersisted` (same `{state, version}` envelope, v19) + debounced writer |
| `useAutoLock` (visibilitychange/pagehide)        | `AppLifecycleWatcher` (ProcessLifecycleOwner) → `AppContainer.onBackground/onForeground`     |
| Task-switcher snapshot of the lock screen        | `FLAG_SECURE` while the lock is enabled, or "Hide in recent apps" (`SecureWindowEffect`)      |
| WebAuthn platform authenticator                  | `BiometricPrompt` BIOMETRIC_STRONG (`BiometricUnlock`); flag stored in `webauthnCredentialId` |
| Web Share Target `/share-target`                 | `ACTION_SEND text/plain` → `LaunchTarget.AddTransaction` → `Routes.AddTransaction(draft)`    |
| Manifest shortcuts                               | `res/xml/shortcuts.xml` → `finio://open?path=/add-transaction%3Ftype%3Dexpense` etc.         |
| Service worker + IndexedDB reminders             | WorkManager (12h periodic + one-shot at next `fireAt`) + JSON schedule/ledger files          |
| Periodic Background Sync                         | `NotificationWorker` periodic                                                                |
| Notification click → `client.navigate(url)`      | `finio://open?path=<url>` PendingIntent → `onNewIntent` → LaunchTarget                       |
| `autoBackupIfNeeded` / local download backups     | `AutoBackup` + `CloudAutoBackupWorker` / `LocalAutoBackupWorker` into a SAF folder            |
| `CloudConflictDialog`, `safetyCopy.ts`, `applyImport` | `AppContainer.cloudConflict` + `CloudConflictDialog`; `applyImport`/`undoLastImport` on `AppContainer`, copy in `finio-before-import.json` |
| `financeStorage.ts` (two windows, full storage)  | Not needed: one process, one file                                                            |
| `syncDb.ts`, `syncTransport.ts`, `sync/controller.ts` | `FileSyncStorage`, `HttpSyncTransport`, `SyncCoordinator`                               |
| File System Access API folder                    | Storage Access Framework tree URI (`BackupFolder`)                                           |
| `<input type=file>` / downloads                  | `Documents` (SAF open/create) / `ShareExport` (FileProvider share sheet)                     |
| Sonner `<Toaster>`                               | `toast` + `FinioToastHost` (root of FinioRoot)                                               |
| `useConfirm()`                                   | `LocalConfirm.current.confirm(…)` (`ConfirmHost` at the root)                                |
| React Router + `<Navigate>`                      | Navigation-Compose type-safe routes + `FinioNavigator`                                       |
| `ErrorBoundary`                                  | none — Compose has no render-error boundary; a crash is a crash (see compromises)           |
| `prefers-color-scheme` / `.dark`                 | `FinioTheme(settings.theme)` + `isSystemInDarkTheme()`; bar icons follow via `enableEdgeToEdge` |

---

## Visual themes

Seven worlds — Mudra (default), Shunya, Bidri, Khilona, Dabba, Patang, Sphatik —
ported from `web/src/themes/*.css`
(see [web/CLAUDE.md](../web/CLAUDE.md) for what each one is). Picker: Settings → Profile & preferences
→ Style (`VisualThemePicker`); Light/dark/system is the separate **Mode** row.

- **Where it lives.** `VisualTheme` (enum, ids shared with the web) and `finioPalette(visual, dark,
  amoled)` in `ui/theme/` return one `ThemePalette` = `FinioColors` + `FinioBrushes` + `FinioShadows`
  + `FinioSpec` (outline width, denomination tints). `FinioTheme(…, visual = …)` provides them plus the
  theme's `FinioTypeScale` and `FinioShapeScale`. The choice is stored in
  `platform/storage/VisualThemeStore` (SharedPreferences `finio-visual-theme`, read synchronously) and
  exposed as `AppContainer.visualTheme` — **never** in `Settings`, which would change the backup contract.
- **`FinioType.*` and `FinioShapes.*` are composable getters now**, reading the active theme's scale.
  Read them during composition (default arguments and `remember {}` are fine); a top-level `val` or a
  plain callback can't — make it a `@Composable @ReadOnlyComposable get()` like `PadDigitStyle`.
- **Branching on the theme** (`FinioTheme.visual`) is for signature pieces only (tab bar, coin, hero,
  tiles). Everything else must come from the palette/spec/scales so a new theme is data, not `if`s.
  In `mudra/ThemeExtras.kt`, `MonthLine` (Shunya's) draws nothing in the other themes and `HeroFigure`
  hands over to the theme's kit, so call sites place both unconditionally.
- **Bidri, Khilona, Dabba, Patang and Sphatik are kits.** Each lives in `ui/theme/kits/<Name>Kit.kt` implementing
  `ThemeKit` (palette, type and shape scales, coin, FAB lift, progress track, hero surface/figure/scene/footer,
  tab bar, and `floatingHeader` for a pill-shaped page header); `kits/KitSupport.kt` holds their shared helpers (`KitTones` → `ThemePalette`, font-family and
  brush builders). The shared files ask `kitFor(visual)` in their `else` branch, so a new theme is a new kit
  plus an enum entry — no new `when` arms. Prefer this pattern for any future theme; only Shunya still uses
  the `when`s. A kit whose `HeroFooter` stands in for the bar sets `replacesHeroBar`; the Dashboard then
  leaves the "Spent … of …" caption readable to TalkBack, since the bar that carried the value is gone.
- **Retired themes fall back to Mudra.** `VisualTheme.fromId` returns Mudra for any id it doesn't know, and
  `VisualThemeStore.load()` also rewrites a stale stored id, so a user who was wearing a removed theme
  (Khata, Parchi, Mahal, Ganak, Akhbaar, Khel, Tareekh, Safar, Ajrakh, Kolam, Maidan, Sector, Daak, Sargam,
  Takhti; Gulal, Bagh, Naksha in 3.5) opens on Mudra. Mirrors the web store's v3 `migrate`.
- **Day counters read `LocalHeroPeriod`.** The kit hero hooks only receive `elapsed` and `daysLeft`, which
  cannot tell a 28-day month from a 31-day one near its end. `DashboardScreen.Hero` therefore provides
  `LocalHeroPeriod` (`kits/HeroPeriod.kt`: `totalDays`, `dayOfPeriod`, from `DashboardData.periodTotalDays` /
  `periodDay`) around the hero card; a kit that draws "Day n of N" or a mark per day reads it, with the
  elapsed/daysLeft estimate only as the fallback when it is null.
- **Outlines** go through `Modifier.themeBorder(shape)` (`FinioSpec.borderWidth`, 1dp unless a kit sets otherwise) — not a hand-written `border(1.dp, glassBorder)`.
- **Text on a filled primary control is `colors.onPrimaryFill`,** never `Color.White`. It is white in every
  theme but Sphatik's dark mode, whose fill is paper (`KitTones.onPrimaryFill`). Elsewhere keep
  `gradPrimary` deep enough for white.
- **Fonts** are TTFs in `res/font/` (Familjen Grotesk, Instrument Sans, Geist, plus each kit's own, prefixed with
  its id: `bidri_marcellus`/`bidri_albert_sans`, `khilona_baloo_bhai`/`khilona_hanken_grotesk`, `dabba_archivo`/
  `dabba_saira_stencil`, `patang_yatra_one`/`patang_onest`, `sphatik_grenze`/`sphatik_bricolage`); the weight axis is driven by `FontVariation`
  (Dabba also sets Archivo's width, Sphatik Bricolage's optical size). A `FontFamily` cannot fall back per glyph, so where a face has no ₹
  (Marcellus, Hanken Grotesk, Onest, Instrument Sans) the rupee sign resolves through the system font — Bidri's
  `HeroFigure` sets the ₹ in Albert Sans instead; the web falls back to Albert Sans. A subsetted font would
  shrink the APK.
- **Compromises.** `FinioRadius` follows the theme but a few picker cells still use it for their own corner
  shapes. The kits only reach the hero, coin, tab bar and progress tracks: Dabba's painted codes on rows,
  Khilona's ring medallions and Patang's kite-string budget rows (all in the prototypes) need hooks in the
  shared row components that don't exist yet.
- Checked on a phone (portrait, light and dark) for every theme in 3.5. The rail and two-column layouts were checked in Patang only.

---

## Visual compromises (Mudra on Android)

- **No backdrop blur.** Android can't blur what is behind an arbitrary view, so `card-elevated`,
  `glass-chrome` (header once scrolled, tab bar) and toasts are translucency only. To keep the
  scrolled header legible without the blur, floating chrome (header, tab bar, Add Transaction's
  submit bar) uses `chromeGlass` — `--glass-strong` raised to 92% opacity. Dialogs do get a
  4dp blur-behind on API 31+.
- **Selects are bottom sheets**, not anchored popups (thumb reach; 44dp rows instead of 28dp).
- **Time picking** uses the Material time dial in a Mudra dialog (the web uses the browser's
  native time input). Calendar cells are 36dp rather than 28px, for touch.
- **The NoteCard tilts under a finger** (the web only tilts for a mouse pointer); reduced motion
  removes it.
- **Toasts render beneath an open dialog** (the host draws in the activity window).
- **Tab bar and coin hide while the keyboard is up** (on the web the keyboard just covers them).
- **No error boundary** — the web's "Something went wrong / Go home" fallback has no Compose
  equivalent.
- Biometric unlock is never auto-prompted on the lock screen — same as the web (tap the
  fingerprint key).

---

## Gotchas

- **The update prompt reads the GitHub *release*, not CHANGELOG.md.** `AppContainer.checkForUpdate()`
  (once per process, from the first foreground pass) hits `releases/latest` of `abhi-sawant/finio`;
  the release body is the changelog shown, so publish each release with its CHANGELOG section as the
  notes (already the release step). Drafts, prereleases and non-SemVer tags are ignored. The skipped
  version lives in its own SharedPreferences file, never in `FinanceState` (it must not enter a
  backup). Logic: `core/.../update/AppUpdate.kt`. Web has no equivalent — the PWA self-updates.
- **File-level patterns use `lazyJsRegex`,** never `JsRegex.compile` in a plain top-level `val`: those all
  compile together, on the main thread, when a screen first touches the file.
- **`MainActivity` must extend `FragmentActivity`.** androidx `BiometricPrompt` hosts itself in a
  fragment; a plain `ComponentActivity` crashes the biometric unlock.
- **Hold the `LaunchTarget` until the gates lift.** Never navigate from `MainActivity`, the lock
  screen or onboarding; `AppShell` consumes `pendingLaunch`. Parse intents only when
  `savedInstanceState == null` (and in `onNewIntent`) or a rotation replays the share.
- **Onboarding has a small NavHost of its own** (`OnboardingScreen.kt`): "I have a backup" may need the
  sign-in screens before `AppShell` exists. The wizard sits at `Routes.Dashboard` there, so the auth
  screens' "go Home" returns to it, and a signed-in wizard opens on its restore step.
- **The NavGraph is built once** (`remember(navController)` in FinioRoot). Rebuilding it inside the gated
  branch would hand `NavController.setGraph` a fresh graph on every unlock, which can reset the
  back stack; building it above the gates is what makes lock → unlock land on the same screen.
- **CSS shadow modifier order:** `cssShadow(shape, …)` goes **before** `background`/`clip`
  (outer layers paint behind the element), `cssInsetShadow(shape, …)` goes **after** the
  background. Wrong order = invisible or self-showing shadows.
- **Mudra classes are Kotlin APIs**, not resources: `FinioCard` (card-elevated), `glassSurface`,
  `FinioTheme.brushes.gradPrimary` (bg-grad-primary, always deep indigo — white text in both
  modes), `FinioTheme.shadows.*`, `FinioType.*`. Never use raw hex or stock Material colours.
  Income is `colors.positive`, never `primary`.
- **Dialogs and popovers are separate windows**: anything a screen shows in one must come from that
  screen's composition (so it disappears when the NavHost leaves on lock) — never from the
  container or a global.
- **`FinanceStore` actions are synchronous and atomic** — don't wrap them in coroutines. PBKDF2
  (`AppLockState.checkPin/setPin`, backup passphrase derivation) is slow: run it on
  `Dispatchers.Default`.
- **Workers can start the process with no UI.** `AppContainer.backupDataSource` waits for
  hydration internally; never read `financeStore.current` from a worker without
  `awaitHydrated()`.
- **Lint/compile**: `FinioRoute` must stay a `@Serializable sealed interface`; every new route
  is a `@Serializable` object/data class inside `Routes`, plus a `composable<…>` line in
  `FinioNavGraph.kt` and, if it is reachable by URL, a branch in `routeForPath`.

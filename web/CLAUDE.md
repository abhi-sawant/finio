# Finio Web (PWA) — web/CLAUDE.md

The React PWA. Run every command below from `web/`. Repo-wide context — the domain model, the
cross-app gotchas, the backend and the backup contract both apps share — is in the
[root CLAUDE.md](../CLAUDE.md); read it first. Visual system: [design.md](../design.md).

**Keep this file true:** update it in the same change that makes any of it wrong (see "Keep these docs
current" in the root file).

## Key Commands

```bash
# Development
npm run dev          # Start Vite dev server (default port 5173)

# Production
npm run build        # tsc -b && vite build → dist/
npm run preview      # Serve the dist/ build locally

# Code Quality
npm run lint         # ESLint — 1 known pre-existing error (CategoryIcon.tsx:114, react-refresh)
npm run format       # Prettier (with tailwindcss plugin)
npm run format:check # Prettier, check only

# Tests
npm test             # Vitest (unit suite, run once)
npm run test:watch   # Vitest watch mode
npm run test:sync-e2e # Sync engine + HTTP transport against the local backend (e2e/, Apache + MySQL running)
npm run gen:fixtures # Regenerate ../spec/fixtures (Windows: UPDATE_FIXTURES=1 npx vitest run src/spec, in Git Bash)
```

Tests live next to their subject as `*.test.ts` — 892 of them across 51 files — and cover the
pure money logic (among others `src/store/balance.ts`, `src/store/recurring.ts`, `src/utils/calculations.ts`,
`src/utils/period.ts`, `src/utils/importValidation.ts`,
`src/utils/analytics.ts`, `src/utils/forecast.ts`,
`src/utils/netWorth.ts`, `src/utils/insights.ts`, `src/utils/loan.ts`, `src/utils/deposit.ts`, `src/utils/merchants.ts`,
`src/utils/notifications.ts`, `src/utils/notificationSchedule.ts`, `src/utils/shareTarget.ts`,
`src/utils/pinCrypto.ts`, `src/utils/appLock.ts`, `src/utils/backupCrypto.ts`,
`src/utils/chartTable.ts`, `src/utils/formatters.ts`, `src/utils/errors.ts`) plus the finance,
app-lock and backup-crypto stores, device sync (engine, merge, crypto, triggers, status line, HTTP
transport, the scope and passphrase dialog choices), and the deterministic onboarding sample dataset
(`src/data/sampleData.ts`). Config is in `vitest.config.ts` — separate from `vite.config.ts` and
running in the `node` environment, so no browser plugins are loaded.

`npm run test:sync-e2e` (`vitest.e2e.config.ts`, not part of `npm test` or `tsc -b`) drives several
simulated devices through the real engine and transport against the local backend. It registers a
throwaway account, reads the code from the local mail log, deletes the account after, and refuses any
server that isn't this machine. Ledgers and sync files are in memory, so IndexedDB, the Web Lock and
the screens are not covered.

That `node` environment is a real constraint: `include` matches **`.test.ts` only**, there is no
jsdom and no setup file, so `window`, `Notification` and IndexedDB do not exist. Anything
platform-facing has to be split into a pure module that is tested and a thin I/O wrapper that
isn't (`notificationDb`/`notificationRunner`, `appLockBiometric`, `LockScreen`). Node _does_
expose `crypto.subtle`, which is why `pinCrypto.ts` is fully testable.

---


## Environment Variables

Copy `.env.example` to `.env` and set:

```
VITE_API_URL=https://api.yourdomain.com
```

`npm run dev` reads the committed `.env.development`, which points at the local backend (root CLAUDE.md,
"Local backend") and wins over `.env`; override it in `.env.development.local`. Don't test against the
live API.

If `VITE_API_URL` is not set, the API client defaults to `https://api.finio.slowatcoding.com`. All `VITE_*` variables are inlined at build time by Vite.

---


## Architecture

### Frontend (src/)

**Offline-first.** The app stores all finance data in localStorage. Cloud backup and device sync are optional features, not requirements for the app to function.

```
src/
├── main.tsx                  # Landing page or app (landing/mode.ts); the app is a separate chunk
├── index.css                 # Every design token and Mudra utility
├── App.tsx                   # Data router (createBrowserRouter), gates (lock → onboarding), lazy routes, Sonner
├── landing/                  # Marketing page at `/`, prerendered at build time (entry-server.tsx)
├── themes/                   # base.css + one CSS file per visual theme
├── spec/                     # Golden-fixture generators and the test that keeps them fresh
├── sync/                     # Device sync (../spec/sync.md): records.ts merge.ts crypto.ts status.ts describe.ts errors.ts changes.ts (pure), engine.ts and controller.ts (ports), storeLedger.ts
├── pages/                    # Route-level components (all lazy-loaded)
│   ├── legal/                # PrivacyPolicy, TermsOfService — static, linked from Settings' footer
│   └── auth/                 # Login, Register, VerifyOtp, ForgotPassword, ResetPassword
├── components/
│   ├── ui/                   # shadcn/ui primitives + confirm(), switch, number-pad, Header/Main page shell
│   ├── charts/                # Recharts wrappers + ChartDataTable (a11y fallback)
│   ├── analytics/             # Analytics-page cards (forecast, net worth, heatmap, insights, top merchants)
│   ├── applock/               # LockScreen + PinPad (rendered instead of the app while locked)
│   ├── onboarding/             # First-run wizard (name → account → opening balance → sample data)
│   ├── accounts/ budgets/ categories/ goals/ labels/ loans/ people/ transactions/   # Per-domain cards & icons
│   │   └── accounts/ReconcileAccountDialog.tsx  # Per-account statement reconciliation (see gotchas)
│   ├── layout/                # Layout.tsx (bottom tabs + FAB), DesktopShell.tsx, Sidebar.tsx (rail/full), navItems.ts
│   ├── sync/                  # Every sync dialog (../spec/sync-ui.md), mounted once by SyncDialogs.tsx
│   ├── settings/              # Settings-page sections: Profile, Notifications, AppLock, UnhidePin, CloudAccount, Sync + Backup (one page), SettingsGroup (heading + one line), ImportPreviewDialog, VisualThemePicker, SwitchToFullDialog
│   ├── ErrorBoundary.tsx      # Top-level crash boundary, above RouterProvider
│   ├── BackupUnlockPrompt.tsx CloudConflictDialog.tsx StorageFullDialog.tsx UnhidePinDialogs.tsx  # Mounted once in App.tsx
│   ├── HideAmountsToggle.tsx  # Eye/eye-off button in every data-bearing page header
│   └── ThemeProvider.tsx      # dark/light/system theme context
├── sw/sw.ts                  # Hand-written service worker (own TS project — see PWA below)
├── hooks/
│   ├── useIsMounted.ts       # Lets Login and Verify OTP drop a reply that arrives after they are left
│   ├── useToday.ts           # The current day; changes at midnight and on return to the app
│   ├── useLedger.ts          # What screens show figures from: current balances, posted / reportable / upcoming
│   ├── useReminderSync.ts    # Rebuilds the reminder schedule after every relevant change
│   ├── useStoreSync.ts       # Reloads when another window saves
│   ├── useSync.ts            # Feeds the sync controller its triggers (mounted in App())
│   ├── useSyncStatus.ts      # The sync status line, refreshed each minute
│   ├── useSessionRefresh.ts  # Renews the cloud session on open, return and reconnect (mounted in App())
│   ├── useUpdatePrompt.ts    # Offers Reload when a new version takes over
│   ├── useTrackerMode.ts     # True in transactions-only mode
│   ├── useUnsavedGuard.ts    # Asks before leaving a form with something typed in it
│   ├── useAutoLock.ts        # visibilitychange/pagehide → re-lock after the grace window
│   ├── useAutoHide.ts        # hide amounts on page hide / cold start when the unhide PIN opts in
│   ├── useScrollingDown.ts   # Hides the FAB while the page scrolls down
│   ├── useShortcuts.ts       # N = new transaction, / = search (off while typing or in a dialog)
│   ├── useMediaQuery.ts      # A media query as state
│   └── useLongPress.ts       # Pointer-based long-press (transaction rows, template FAB)
├── store/
│   ├── useFinanceStore.ts    # All finance data + actions (Zustand + localStorage)
│   ├── balance.ts            # Pure balance math: deltas, opening-balance backfill, recompute
│   ├── financeStorage.ts     # Its storage: merges with other windows, reports a full disk (useStorageStatus)
│   ├── undo.ts withUndo.ts   # planUndo/applyUndo (UNDO_KEYS) and the wrapper actions use
│   ├── recurring.ts          # Pure recurring planner (planRecurring, nextDueDate, previewBackfill)
│   ├── useAuthStore.ts       # Token, user profile, lastBackupAt (Zustand + localStorage)
│   ├── useAppLockStore.ts    # PIN hash, auto-lock delay, isLocked (key `finio-lock`)
│   ├── useUnhidePinStore.ts  # PIN guarding "show amounts" + auto-hide-on-exit (key `finio-unhide-pin`)
│   ├── useVisualThemeStore.ts # The chosen look (key `finio-visual-theme`)
│   ├── useCloudConflictStore.ts # What CloudConflictDialog is asking about (memory only)
│   ├── useSyncStore.ts       # What the sync screens show and which dialog is open (memory only)
│   └── useBackupCryptoStore.ts # Backup passphrase config + in-memory session key
├── services/
│   ├── api.ts                # Typed fetch wrapper, Bearer token injection
│   ├── session.ts            # refreshSessionIfDue()
│   ├── backup.ts             # Cloud upload/download (E2EE) + local JSON export/import
│   ├── backupPassphrase.ts   # Sets the backup passphrase (shared with sync: one passphrase)
│   ├── sync.ts               # The tab's sync engine + controller, and the actions screens call
│   ├── syncTransport.ts      # The sync routes and /capabilities over HTTP (30 s, answers validated)
│   ├── syncDb.ts             # IndexedDB `finio-sync`: the sync file and non-extractable keys
│   ├── syncScope.ts          # "This device only or every device?" before reset, replace, undo
│   ├── passphraseEntry.ts    # What opens after the passphrase was changed elsewhere
│   ├── dueWork.ts            # Recurring, maturities, snapshots, reminders (Layout and sync)
│   ├── backupFolder.ts       # File System Access API folder handle for local auto-backups
│   ├── pickBackupFile.ts     # File picker → validateBackup, shared by Settings and onboarding
│   ├── safetyCopy.ts         # The one copy behind "Undo last import" (own IndexedDB database)
│   ├── hideAmounts.ts        # requestToggleHideAmounts() — hiding is free, revealing may need the PIN
│   ├── chunkReload.ts        # Reloads once when an update removed a page chunk
│   ├── download.ts           # downloadBlob() — object-URL file download, shared by backup/CSV export
│   ├── notifications.ts      # DOM-side: permission, schedule refresh, periodic sync
│   ├── notificationDb.ts     # IndexedDB schedule + fired ledger (shared with the SW)
│   ├── notificationRunner.ts # Shows what's due — called by the app *and* the worker
│   ├── appLockSession.ts     # backgroundedAt timestamp (localStorage, survives a page kill)
│   └── appLockBiometric.ts   # WebAuthn platform authenticator (convenience unlock)
├── types/index.ts            # All domain interfaces (Account, Transaction, Budget, Loan, etc.)
├── utils/
│   ├── calculations.ts       # Financial aggregations, budget status/history, CSV export
│   ├── ledger.ts             # What counts today: posted, reportable and upcoming (behind useLedger)
│   ├── accountDeletion.ts    # describeAccountDeletion() — what deleting an account takes with it
│   ├── entryDefaults.ts      # Last-used accounts, frequent categories/labels, shortList, duplicateOf
│   ├── transactionFilters.ts # Sorting, amount range, quick date ranges, the period's label
│   ├── accountHistory.ts     # One account's rows with the balance after each
│   ├── period.ts             # Weekly/monthly/yearly period math (honours monthStartDay, weekStartsOn)
│   ├── importValidation.ts   # Backup shape validation + dry-run report
│   ├── analytics.ts          # Period-over-period comparison, spending calendar grid, Year in Review
│   ├── forecast.ts           # Liquid cash-flow projection (recurring + category averages)
│   ├── netWorth.ts           # Net worth series, reconstruction, and monthly snapshots
│   ├── insights.ts           # Insights feed + subscription detection + normalizeNote() (shared with merchants.ts)
│   ├── loan.ts                # Pure EMI amortization schedule + prepayment "what if" calculator
│   ├── deposit.ts             # Pure FD/RD valuation, maturity planner, delete-blocker check
│   ├── billCalendar.ts       # One month of dated bills, EMIs, card dues and maturities
│   ├── investment.ts         # Value and gain of investment accounts, from their valuations
│   ├── refunds.ts            # applyRefunds (used by ledger.ts), what is left to refund, candidates
│   ├── statementFile.ts      # CSV / .xls / .xlsx bytes → rows of text cells (no library)
│   ├── statementImport.ts    # Rows → columns → transactions, duplicates, party name
│   ├── statementMatch.ts     # Ticked rows against the bank's closing balance
│   ├── merchants.ts           # Groups transactions by merchant, else note, into summaries (heuristic, not an entity)
│   ├── notifications.ts      # Reminder types + due-selection (leaf — imported by the SW)
│   ├── notificationSchedule.ts # Pure builder: bills, budget breaches, card dues, daily-log nudge → schedule
│   ├── shareTarget.ts        # Share Target / shortcut param parsing (SMS amount extraction)
│   ├── pinCrypto.ts          # PBKDF2 PIN hashing, salt, base64url
│   ├── appLock.ts            # shouldLockOnResume + failed-attempt backoff ladder
│   ├── unhidePin.ts          # isUnhideProtected and the rules of the unhide PIN
│   ├── backupPrompt.ts       # shouldPromptForBackupUnlock
│   ├── backupCrypto.ts       # AES-GCM envelope + PBKDF2 key derivation for cloud backups
│   ├── chartTable.ts         # sampleForTable() — thins a long series for the data table
│   ├── validation.ts         # Input caps (MAX_NAME/NOTE/PATTERN_LENGTH), cleanText, isValidEmail, date-range/scope helpers
│   ├── backupMeta.ts         # BACKUP_SCHEMA_VERSION + withBackupMeta() — version/exportedAt on file exports only
│   ├── errors.ts             # getErrorMessage() — narrows a catch block's `unknown` to a message
│   ├── session.ts            # shouldRefreshSession, isRenewedToken
│   ├── sharedId.ts           # UUIDv5 ids for rows the app posts itself, so two devices agree
│   └── formatters.ts         # Currency (INR), date, number formatting
├── lib/utils.ts              # shadcn cn() helper
└── data/
    ├── defaultData.ts        # Default categories (22), labels (14), and settings
    ├── colorPalette.ts       # COLOR_PALETTE — the single 18-swatch list every color picker offers
    └── sampleData.ts         # Deterministic demo dataset offered in onboarding (also a QA fixture)
```

Outside `src/`:

```
scripts/gen-dummydata.mjs     # Regenerates dummydata.json (seeded PRNG — reruns are reproducible)
scripts/gen-android-icons.mjs # Writes Android's icons, page rosette and launcher mark; rerun after using a new lucide icon
vite-plugins/landingPrerender.ts # Prerenders the landing page into index.html at build time
scripts/gen-icons.mjs         # Renders the Mudra favicon/PWA/maskable/apple icons into public/ from one vector source
dummydata.json                # ~1000-transaction import fixture for load/QA testing; not used by the app
public/.htaccess              # SPA rewrite to index.html for Apache/cPanel
public/guilloche.svg          # Procedural rosette, masked behind every screen (body::before); generated, not hand-drawn
```

### State Management

Six Zustand stores persisted to localStorage:

- **`useFinanceStore`** (`finio-storage`) — accounts, transactions, categories, labels, budgets, recurring rules, templates, goals + contributions, people + debt entries, net-worth snapshots, loans + prepayments, settings. Exposes granular selector hooks (`useAccounts()`, `useTransactions()`, etc.) to avoid re-renders. Includes `processRecurring()` for generating due recurring transactions, `importData(payload, { mode })` for merge/replace restore, `captureNetWorthSnapshots()` for the monthly net-worth ledger, `recomputeBalances()` to reconcile drift globally, and the loan lifecycle (`addLoan`/`updateLoan`/`setLoanClosed`/`deleteLoan`/`addLoanPrepayment`) which keeps a linked `RecurringTransaction` in sync with the recalculated EMI. `applySync()` merges pulled records in one step; `syncLink` (persisted, never in a backup) ties the ledger to its sync base. Has migration support (currently v19).
- **`useAuthStore`** (`finio-auth`) — JWT token, user object, `lastBackupAt`. Use `loadAuth()` on app start to hydrate from storage. `renewToken()` and `applyProfileUpdate()` store what a late reply brought only while it still fits the session; see the session gotcha in the root file. `rereadStoredSession()` (same file) takes up another window's sign-in; `apiFetch` calls it before a 401 marks the session expired.
- **`useAppLockStore`** (`finio-lock`) — PIN hash + salt, auto-lock delay, WebAuthn credential id, failed-attempt count, and the transient `isLocked`/`isReady` flags. **Separate from the finance store on purpose** — see the app-lock gotcha in the root file. Uses `partialize` so the transient flags are never written, and decides the cold-start lock in `onRehydrateStorage` rather than an effect.
- **`useBackupCryptoStore`** (`finio-backup-crypto`) — `BackupCryptoConfig` (salt, iterations, passphrase verifier) plus the derived `CryptoKey`, which is **in-memory only** and never persisted. Separate from `Settings` for the same reason as the lock store — see the encrypted-backup gotcha in the root file.
- **`useUnhidePinStore`** (`finio-unhide-pin`) — the PIN that guards showing amounts, and auto-hide. Also kept out of `Settings`.
- **`useVisualThemeStore`** (`finio-visual-theme`) — the chosen look; a per-device preference, so not in `Settings` either.

Three more are in memory only: `useCloudConflictStore`, `useSyncStore` and `useStorageStatus` (in `financeStorage.ts`).

### Routing

React Router v7 (the `react-router` package — `react-router-dom` is not a dependency). All pages
are lazy-loaded (dynamic `import()`). **There is no auth guard on any route:** the app is
offline-first and works signed-out, so the old `ProtectedRoute` was deleted. What _does_ gate the
app is rendered above the routes in `App.tsx` — hydration → app lock → onboarding. The `/login` family stays reachable
before onboarding, because "I have a backup" may need a sign-in first.

- `/` — Dashboard (index)
- `/accounts`, `/transactions`, `/analytics`, `/tools`, `/settings`, `/settings/:category`, `/budgets`, `/recurring`
- `/add-transaction`, `/edit-transaction/:id`, `/add-account`, `/edit-account/:id`
- `/account/:id` — one account's history with a running balance; tapping an account anywhere lands here, and its pencil opens `/edit-account/:id`
- `/manage-categories`, `/manage-labels`
- `/goals`, `/debts`
- `/loans`, `/add-loan`, `/edit-loan/:id`, `/loan-schedule/:id`
- `/templates`, `/add-template`, `/edit-template/:id` — saved templates; the forms are `AddTransaction` with `asTemplate`. `/add-transaction?template=<id>` starts a transaction from one, `/add-template?from=<transaction id>` a template from a transaction
- `/transactions` keeps its search and filters in the address (`q`, `type`, `account`, `category`, `label`, `from`, `to`, `min`, `max`, `sort`), always written with `replace`, so Back from a transaction finds them again
- `/merchants` — grouped view of who transactions went to/came from
- `/year-in-review` — annual look-back, year-offset navigable, January–December or April–March (`YearStart`)
- `/bills` — bill calendar
- `/import-statement` (`?account=`) — bank statement import; `/account/:id/statement` — tick rows off against a statement
- `/add-transaction?refundOf=<id>` starts a refund of that expense
- `/share-target` — Web Share Target; renders `AddTransaction`. **Must stay an explicit route**, or the `*` catch-all would redirect to `/` and drop the shared payload's query params.
- `/login`, `/register`, `/verify-otp`, `/forgot-password`, `/reset-password` — cloud-account routes
- `/privacy`, `/terms` — static legal pages, linked from Settings' footer
- `*` → redirects to `/`

Routes under the `<Layout>` element (Dashboard, Accounts, Transactions, Analytics, Tools, Settings and its categories) get
the bottom tab bar + FAB below 700px and the `Sidebar` above it: a slim 80px rail from the custom
`rail:` breakpoint (700px, `index.css`), the full 240px one from `lg`. Everything else is a full-screen
page.


## UI & Styling

- **"Mudra" visual system** (adopted 2026-10-04, replacing the "Focus" ledger look) — the app is
  printed like a rupee note: lavender→mint→peach "note paper" in light mode, an indigo field "under a
  UV lamp" in dark, frosted-glass cards, faint guilloche engraving, microprint and a windowed
  colour-shift thread. One accent, the ₹100 lavender (`--primary: #4b36c7`, `#b9adff` in dark). The
  full spec is [design.md](../design.md); every token lives in [`src/index.css`](src/index.css), each
  with a hand-tuned dark pair. Rules that are easy to break:
  - Components use semantic tokens (`bg-card`, `text-muted-foreground`, `bg-warning-band`…), never
    raw hex or ad-hoc Tailwind palette colours (`bg-amber-100`). Income and other "good" figures are
    `text-positive` (green), never `text-primary`; caution is `text-warning`.
  - `bg-grad-*` are real ₹100-note gradients now: `bg-grad-primary` (+ `shadow-glow-primary`,
    `text-white`) is the filled-action vocabulary and the default `Button` variant. The gradient
    stays deep indigo in **both** modes because call sites hardcode white text.
  - A card is `card-elevated rounded-md` (frosted glass: translucent fill, white hairline,
    `backdrop-filter`); a homogeneous list is **one** `card-elevated divide-y` container of plain
    rows. Sticky chrome (header once scrolled, tab bar, sidebar) is `glass-chrome`.
  - The hero figure on a page is a [`NoteCard`](src/components/ui/note-card.tsx) (Dashboard "safe to
    spend", Accounts "total balance"): guilloche, pointer-driven thread hue shift, microprint privacy
    band, UV fibres in dark. Don't nest cards inside it.
  - An account's tint is its **type's** rupee denomination ([`note.ts`](src/components/accounts/note.ts):
    savings ₹500 stone, card ₹2000 magenta, FD/RD ₹200 yellow, cash ₹10 chocolate, investment ₹50 blue), never its
    user colour — `noteStyle(type)` for tiles, `.note-chip` for list rows.
  - No uppercase tracked micro-labels or eyebrows above headings; labels are sentence-case
    `text-xs font-medium` muted.
  - The Mudra classes (`card-elevated`, `glass-chrome`, `bg-grad-*`, `shadow-glow-*`, `bg-coin`,
    `font-money`, `thread-fill`) are Tailwind `@utility`s, so variants work
    (`data-[selected=true]:bg-grad-primary`). Don't move them into `@layer utilities` — Tailwind v4
    silently drops variants on layer classes. Stock `shadow-*` utilities are re-tinted lavender.
  - Never give `#root` (or any wrapper around the `<Toaster>`) a z-index/stacking context — toasts
    must render above portalled dialogs. The background rosette is `body::before` at `z-index: -1`.
  - Full-screen routes (forms, Tools pages) sit inside `DesktopShell` in `App.tsx`, which keeps the
    fixed Sidebar; a `fixed left-0 w-full` bar on those pages needs `rail:left-20 lg:left-60`.
  - Every page is `<Header>` + `<Main>` from `src/components/ui/` (shared `max-w-5xl` width, and
    `Main`'s large mobile bottom padding keeps content clear of the tab bar/FAB). `Header` is
    transparent at rest and frosts on scroll; the desktop `Sidebar` is `fixed`, and the content
    column carries `rail:pl-20 lg:pl-60`.
  - Nothing people read is below 12px (`text-xs`), chart axes included, and a tap target is 44px.
  - A card's edit, delete and similar actions sit behind one [`CardMenu`](src/components/ui/card-menu.tsx),
    not a row of small icons. An account's are in the menu on its own page; account rows only open it.
  - Toasts show at the bottom, above the tab bar (`--toast-bottom` in `index.css`), so they never cover
    a title or the back button.
  - The amount field is a plain ₹ input on a desktop with a mouse and the number pad elsewhere
    (`number-pad.tsx` decides; pages just use it).
  - Every colour picker offers `COLOR_PALETTE` from [`src/data/colorPalette.ts`](src/data/colorPalette.ts).
    Changing it only changes what pickers offer, never colours already saved on entities.
  - Fonts: Instrument Sans for everything people read or type; **Familjen Grotesk** (the banknote
    numeral) for `h1` page titles, dialog titles (`font-heading`) and headline money (`.font-money`).
    Row amounts stay Instrument Sans.
- **Visual themes** (Mudra default + Shunya, Bidri, Khilona, Dabba, Patang, Sphatik) — chosen in Settings → Profile &
  preferences → Style. The choice lives in [`useVisualThemeStore`](src/store/useVisualThemeStore.ts)
  (`finio-visual-theme`), **not** in `Settings`: settings travel in every backup, so a field there
  would change the backup contract, and a look is a per-device preference anyway. `ThemeProvider`
  sets `<html data-visual-theme="…">` (none = Mudra) and `index.html` does the same before first paint.
  Each theme is a file in [`src/themes/`](src/themes) that (1) overrides the colour/type/radius tokens
  for `html[data-visual-theme='x']` and `html.dark[data-visual-theme='x']`, (2) restyles the shared
  Mudra utilities (`card-elevated`, `glass-chrome`, `bg-coin`, `note-card`, `note-tile` …), and (3)
  restyles the layout chrome through `data-slot` hooks (`tab-bar`, `tab`, `fab`, `sidebar`,
  `nav-item`, `add-button`, `page-header`). Rules that are easy to break:
  - Theme CSS is **unlayered** so it beats Tailwind's utilities layer; selectors must carry the
    attribute (and `.dark` for dark values, or `.dark` in index.css wins). Fonts go through
    `--ff-heading/--ff-money/--ff-sans` because `@theme inline` bakes a font name into the utility
    and would ignore an override.
  - Keep `--grad-primary` deep enough for white text in **every** theme and mode — call sites
    hardcode `text-white` on `bg-grad-primary`. Sphatik is the one exception: its dark fill is paper, so
    `sphatik.css` turns that text to ink (`.bg-grad-primary`, selected calendar days, `.heat-deep`). A new
    white-on-primary spot needs one of those hooks.
  - Theme-only pieces (Shunya's `MonthLine` in
    [`ui/theme-extras.tsx`](src/components/ui/theme-extras.tsx)) are always in the DOM and hidden by
    `.only-<theme>`; add a new one there rather than checking the theme in a page. The hero figure
    carries `hero-fig` (+ `data-whole` when it is whole rupees) and the budget bar `hero-bar` so a
    theme can restyle or replace them. Bidri, Khilona, Dabba and Patang keep their pieces in
    [`ui/extras/<theme>.tsx`](src/components/ui/extras) (`<Theme>Extra`, all rendered through
    `HeroThemeExtras` in `theme-extras.tsx`).
  - Their hero pieces follow a slot contract: each `<Theme>Extra` renders in the Dashboard hero's
    three slots — `scene` (backdrop, before the label), `figure` (right after `.hero-fig`) and
    `footer` (after the bar and its caption, only once something is spent). It gets a `HeroInfo`
    (`ui/extras/hero-info.ts`: elapsed, spent %, days left, total days, day of period, period start
    and the pre-formatted money strings, so hide-amounts is honoured) and returns null for the slots
    it doesn't use. Pieces draw from `info` only — no store reads. A footer piece that stands in for
    the budget bar hides `.hero-bar` visually but leaves it in the DOM: it carries the spent value
    for screen readers.
  - A face without a ₹ glyph (Marcellus, Hanken Grotesk, Onest — and Instrument Sans itself) must be
    followed in its `--ff-*` stack by one that has it (Albert Sans), or the rupee sign falls to an
    arbitrary system font.
  - `design-prototypes/themes/src/app-shot.mjs <theme> [port] [routes…]` captures the real app in
    a theme (light and dark, four phones over desktop Home, on the sample data) into
    `.impeccable/review/app/`; it needs the dev server running. It uses Edge/Chrome on Windows
    (`CHROME_BIN` overrides); in Git Bash prefix `MSYS_NO_PATHCONV=1` when passing routes.
    `node design-prototypes/themes/src/shot.mjs <slug>` captures a static prototype the same way.
  - AMOLED is not Mudra-only: `html.dark.amoled[data-visual-theme]` forces a true-black field on any
    theme. Adding a theme means: a `src/themes/<name>.css`, an entry in `VISUAL_THEMES` /
    `THEME_COLORS`, the id in the `index.html` pre-paint script (a regex), its `.only-<name>` pair in
    `themes/base.css`, and its font in `index.css`.
  - **Retired themes** (Khata, Parchi, Mahal, Ganak, Akhbaar, Khel, Tareekh, Safar, Ajrakh, Kolam,
    Maidan, Sector, Daak, Sargam, Takhti in 3.4; Gulal, Bagh, Naksha in 3.5) were removed:
    `useVisualThemeStore` is at v3 and its
    `migrate`/`merge` move anyone still wearing one to Mudra. Never reuse a retired id for a
    different look without a further version bump.
  - The Android app mirrors every theme (`android/.../ui/theme/ThemePalettes.kt`); change both together.
- **Tailwind CSS v4** — configured via `@tailwindcss/vite` plugin (no `tailwind.config.js`; directives in `index.css`).
- **shadcn/ui** with `base-nova` style, using `@base-ui/react` under the hood. Add new components with `npx shadcn@latest add <component>`.
- **Lucide React** for icons.
- **Sonner** for toast notifications (mounted in `App.tsx`).
- **Recharts** for all charts in the Analytics page. Every chart whose data lived only in the SVG is paired with [`ChartDataTable`](src/components/charts/ChartDataTable.tsx) — a real `<table>` behind a "View data table" disclosure.
- **@tanstack/react-virtual** for the virtualized transactions list.
- Confirmations go through `useConfirm()` ([`src/components/ui/confirm.tsx`](src/components/ui/confirm.tsx)), never native `confirm()`. Toggles use `Switch`/`SwitchField` ([`src/components/ui/switch.tsx`](src/components/ui/switch.tsx)), never a hand-rolled `<span role="switch">`.

---


## PWA

Configured in [vite.config.ts](vite.config.ts) via `vite-plugin-pwa`, using **`strategies:
'injectManifest'`** with a hand-written worker at [`src/sw/sw.ts`](src/sw/sw.ts).

- App name: "Finio - Finance Tracker", manifest theme color `#4b36c7`; `index.html` sets a light/dark `theme-color` pair matching the note paper
- Manifest icons: 64px, 96px, 192px, 512px, maskable 512px (in `public/`)
- `shortcuts`: Add Expense, Add Income, Transactions, Budgets (96px icon each — capped at four,
  since Android surfaces 3–4 and silently drops the rest)
- `share_target`: `GET /share-target?title=&text=&url=` — GET is forced, not preferred:
  `public/.htaccess` rewrites to a static `index.html` and cannot take a POST body, and a POST
  target also needs the SW to already be controlling, which it isn't on a cold-start share
- Notification schedule and fired-reminder ledger live in IndexedDB (`finio-notifications`), the
  only storage the page and the worker can both reach
- `src/types/periodic-sync.d.ts` and `src/types/file-system-access.d.ts` are hand-written ambient
  typings for browser APIs TypeScript's DOM lib doesn't (yet) ship — Periodic Background Sync and
  the File System Access API (used by `backupFolder.ts` for local auto-backups)

**The worker is hand-written, so nothing is free.** `workbox.runtimeCaching`, `navigateFallback`,
`cleanupOutdatedCaches` and `clientsClaim` are all `generateSW`-only options that `injectManifest`
**ignores silently, with no error**. `sw.ts` writes each of them out; the one that matters most is
the `NavigationRoute` SPA fallback, without which offline deep-links to `/settings` or `/budgets` 404. `registerType: 'autoUpdate'` additionally requires `self.skipWaiting()` and `clientsClaim()`
literally present in the worker source or updates stall behind a waiting worker.

The worker needs the **WebWorker** lib while the app needs **DOM**, so it is its own TS project:
[`tsconfig.sw.json`](tsconfig.sw.json) is in the root `references` _and_ `src/sw` is excluded from
`tsconfig.app.json`. Missing either half breaks `npm run build`. The `workbox-*` runtime packages
are explicit devDependencies — they previously resolved only through npm hoisting `workbox-build`.

`virtual:pwa-register` is deliberately never imported: `tsconfig.app.json` declares only
`["vite/client"]` and there is no `vite-env.d.ts`, so it is a hard `tsc -b` break.
`navigator.serviceWorker.ready` covers every need.

Because the new worker takes over at once, a tab that is still open can ask for a page chunk the
update removed. `useUpdatePrompt` offers **Reload** when the worker changes, and
[`chunkReload.ts`](src/services/chunkReload.ts) reloads once (30 s guard) when a chunk fails to load.

**The PWA is not built under `vite dev`** — use
`npm run build && npm run preview` (there is a `finio-preview` launch config).

---


## Code Splitting

Vite manual chunks defined in [vite.config.ts](vite.config.ts):

- `vendor-react` — react, react-dom, react-router
- `vendor-charts` — recharts + d3-\*
- `vendor-dates` — date-fns
- `vendor-icons` — lucide-react

All page components are lazy-loaded. This keeps the initial bundle small.

---


## Adding a New Feature — Checklist

1. **New type?** → add interface to `src/types/index.ts`
2. **New state?** → extend `useFinanceStore` (add state + actions + localStorage key); bump migration version if changing the persisted schema
3. **New page?** → create in `src/pages/`, add a lazy `import()` in `App.tsx`, wire up the route
4. **New API call?** → add a typed function to `src/services/api.ts`; if it's a new endpoint on the backend, register it in `backend/public/index.php` **with a rate-limit bucket**, or it ships unprotected
5. **New UI primitive?** → prefer `npx shadcn@latest add` over hand-rolling
6. **New calculation?** → add to `src/utils/calculations.ts` and export a named function
7. **New money logic?** → keep it pure and add a `*.test.ts` beside it. Anything touching `window`,
   `Notification` or IndexedDB has to be split into a tested pure module and an untested I/O
   wrapper — the suite runs in `node` (see Key Commands)
8. **New entity?** → also wire it into `services/backup.ts` (export + upload) and
   `utils/importValidation.ts`, or it silently drops out of every backup
9. **Changed persisted data or money logic?** → update `../spec/backup-format.md`, run
   `npm run gen:fixtures`, and port the change to `../android/` (see the root CLAUDE.md parity rules)
10. **Always** → update this file and the others listed under "Keep these docs current" in the root CLAUDE.md

---


## Web-only gotchas

- **Sync state stays out of `Settings` and backups.** The file and keys are in IndexedDB `finio-sync`,
  the screens' state in memory, the "server has sync" answer in `localStorage` (`finio-sync-server`). Only
  `syncLink` sits in the finance store, and it is never exported.
- **A device that never turns sync on must behave as before.** The sync section and the onboarding button
  appear only when `/capabilities` said yes; with no stored file or keys a run makes no request; scope,
  sign-out and profile wording change only while sync is on (`isSyncOn()`).
- **One engine and one controller per tab** ([`services/sync.ts`](src/services/sync.ts)). Screens call its
  actions, never the engine, so the status line follows. Runs take the `finio-sync` Web Lock and re-read
  `finio-auth` and the ledger under it. Automatic runs never open a dialog.
- **One passphrase for sync and backups.** `useBackupCryptoStore.passphraseStale` (changed on another
  device) stops every upload until the new one is entered. With sync on, restoring an old backup does not
  switch this device's backup key to that backup's passphrase.
- **Anything new that replaces the ledger** must go through `withSyncScope()`.
- **An edit screen's row can vanish under it** (a sync, another window). Decide edit or add from the route
  id (`isEditOfDeleted()`), never from whether the row is found, or saving brings the deleted row back.
- **Sync posts nothing back.** `mergeSync` also takes out what this device's generators did before they heard
  from the others (../spec/sync.md 4.1). A new generator needs its case there.

- **Tailwind v4:** There is no `tailwind.config.js`. All customizations go in CSS files using `@theme`, `@layer`, etc.
- **The service worker cannot read localStorage,** where all the finance data lives — see the root
  CLAUDE.md "Common Gotchas" for the reminder rules both apps share.

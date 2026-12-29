# Changelog

Finio follows [Semantic Versioning](https://semver.org). The repo-root `VERSION` file is the single
source of truth for both clients; see "Releasing" in [CLAUDE.md](CLAUDE.md).

## 5.0.2 — 2026-12-29

Sync and backup are now in one place, with clearer wording. How they work has not changed. The backup
format is unchanged ([spec/backup-format.md](spec/backup-format.md)), and there is nothing to update on
your own server.

### Changed

- **Sync has moved to Settings, Backup & sync** (it was under Cloud account, and the page was called
  Backup & data). The page has three parts, each saying what it is for: Sync keeps your devices the same
  within seconds, Cloud backup saves a full copy about once a day so you can go back to an earlier day,
  and On this device holds backup files and data tools.
- The time under **Back up now** (previously "Back up to cloud") now reads "Last backup", so it is not
  mistaken for the last sync. It says so when this device has not made a backup yet.
- The Backup & sync row in Settings shows whether sync is on, when the last backup was made, and when sync
  needs your attention.

## 5.0.1 — 2026-12-25

A new look, Sphatik. The backup format is unchanged ([spec/backup-format.md](spec/backup-format.md)),
and there is nothing to update on your own server.

### Added

- **Sphatik, a new style.** Frosted panels in ink and paper, with a floating header and tab bar; colour
  appears only where money needs it. Light and dark, on the web and Android. Pick it under Settings,
  Profile & preferences, Style.

## 5.0.0 — 2026-12-25

Sync between your own devices, and sign-ins that last while you use Finio. The backup format is
unchanged ([spec/backup-format.md](spec/backup-format.md)), so backups move between 4.0.0 and 5.0.0.

**Running your own server?** Sync needs two new database tables: create them first (see the upgrade
note in `backend/SETUP_GUIDE.txt`), then upload `src/helpers.php`,
`src/controllers/AuthController.php`, `src/controllers/UserController.php`,
`src/middleware/AuthMiddleware.php`, `src/controllers/SyncController.php` and `public/index.php`.
`access_expiry` in `config.php` is no longer read.

### Added

- **Sync between your devices.** Keep your phone and computer up to date. It is optional, needs a cloud
  account, and everything is encrypted on your device, with a key protected by your passphrase, before it
  is sent. Turn it on under Settings, Cloud account. Daily cloud backups carry on as before.
- **"I use Finio on another device"** during setup, to download your synced data onto a new device.

### Changed

- You stay signed in to your cloud account while you use Finio. You are signed out only after about
  six months without opening it. Changing or resetting your password still signs out other devices at
  once. If your sign-in runs out before the app can renew it, sign in once more.
- With sync on, your month start day, week start day and tracking mode are the same on every device, and
  encrypted backups use the same passphrase as sync.
- With sync on, resetting, replacing your data from a backup or undoing an import asks whether it applies
  to this device only or every device.
- The privacy policy and terms cover sync.

### Fixed

- The Add transaction screen on the web no longer crashes in newer versions of Chrome.
- Saving an edit to something that had been deleted in the meantime no longer brings it back.
- Signing out or switching accounts while something is still being sent or downloaded no longer signs you
  back in, signs the next account out, or lets its backup be replaced without asking.
- Leaving the sign-in screen before the answer arrives no longer signs you in.
- Changing your password no longer flashes "session expired", and the Android app now notices an ended
  sign-in from any screen.

## 4.0.0 — 2026-12-22

The biggest update so far: investments, a bill calendar, bank statement import, and steadier figures
throughout.

**Update every device before moving data between them.** Finio 3.5.0 and earlier can open a backup from
this version, but leaves out investment accounts. **Running your own server?** See the note at the end
first.

### Added

- **Investments and property.** Track mutual funds, stocks, PPF, EPF, NPS, gold or property: the money
  you put in, and a value you update whenever you like. Finio shows the gain, and net worth uses the
  value.
- **Bill calendar.** Card dues, loan EMIs, recurring bills and income, and deposit maturities, each on
  the day it falls, with what is still to pay and still to come in.
- **Bank statement import.** Open a CSV or Excel file from your bank. It is read on your device, leaves
  out what you already recorded, and shows every row before anything is added.
- **Match statement.** Tick transactions off against the bank's statement to find out why a balance
  drifted.
- **Refunds.** Link money you got back to the original expense, and it comes off that spending instead
  of counting as income.
- **On Android:** a home-screen widget showing what is safe to spend, a Quick Settings tile for adding a
  transaction, and "Hide in recent apps".
- **A page for every account,** with everything that moved it and the balance after each transaction.
- **Faster entry.** Each type remembers its last account, your most used categories and labels come
  first, and "Save and add another" keeps the account and date. Finio warns you before you leave a
  half-filled form.
- **Templates page** under Tools, to edit and delete saved templates.
- **More ways to find a transaction:** filter by amount, quick dates such as "Last month", and closed
  accounts, and sort by date or amount.
- **Recurring rules every N days, weeks, months or years,** including quarterly and half-yearly, with
  labels.
- **Loans that match your bank.** Enter the bank's own EMI, add dated rate changes for a floating rate,
  or add a loan you are already part-way through.
- **"Week starts on" setting,** used by calendars, weekly budgets and comparisons.
- **Undo last import,** and Undo for deleting an account, budget, rule or template and for bulk edits.
- **Restore a backup during setup,** with "I have a backup" on the first step.
- **April–March view** in Year in review, dated and editable goal contributions, and a labels column in
  the CSV export.
- **Keyboard shortcuts on the web:** N adds a transaction, / jumps to search.

### Changed

- **Upcoming transactions wait for their day.** One dated in the future no longer changes today's
  balance or totals.
- **Settled debts are not income or spending,** and no longer count towards budgets.
- **Net worth subtracts what you still owe on loans.**
- **A card's due comes from its last statement,** less what you paid since. Later purchases belong to
  the next bill.
- **"Safe to spend" holds back every known bill** due before the budget period ends, and the forecast
  includes regular income it recognises.
- **Merging a backup only adds what is missing.** Rows and settings already on the device stay as they
  are, and every restore is previewed first.
- **Finio asks before replacing a cloud backup** when a device uploads to an account for the first time,
  or would upload readable data over encrypted backups.
- **Better on tablets and wide screens,** with a side menu and two-column Home and Analytics. Menus and
  wording are more consistent everywhere.

### Fixed

- **Recurring rules on the 29th, 30th or 31st no longer drift** to an earlier day after a short month,
  and resuming a paused rule asks before posting what it missed.
- **EMIs stop when prepayments finish a loan,** and the loan closes itself.
- **Linked entries stay together.** Editing, deleting or undoing a settled debt, a prepayment or a goal
  contribution posted by a rule now updates both sides.
- **Reminders say the right day** and follow your latest changes.
- **Two open windows on the web no longer overwrite each other,** and Finio tells you when the browser's
  storage is full instead of losing the change.
- **On Android,** forms survive turning the phone, the app lock no longer interrupts choosing a file,
  shared bank messages fill in more details correctly, and Home warns you when backups stop.

### For self-hosted servers

- **Run this SQL before uploading the new PHP files,** or sign-up and password reset will fail:

  ```sql
  ALTER TABLE users
    ADD COLUMN otp_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER otp_expires,
    ADD COLUMN reset_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER reset_token_expires;
  ```

- Emailed codes now allow five wrong tries, and a sign-up code only works with the password it was
  requested with.
- The newest 10 backups are always kept, however old they are (`backup_min_keep`).

The backup format is now version 2 ([spec/backup-format.md](spec/backup-format.md)). Backups from
earlier versions import as before.

## 3.5.0 — 2026-12-19

### Added

- **Four new looks in Settings → Profile & preferences → Style**, on web and Android:
  - **Bidri** — Bidar's blackened metalware inlaid with silver. Dark mode is near-black, lit only
    by silver hairlines; light mode is the reverse, pewter with oxidised ink. Your budget is a
    silver wire laid into an engraved groove, with a notch for every day of the month.
  - **Khilona** — Channapatna lacquered toys: turned maple, glossy lac colours and bead-shaped
    buttons. The month's budget stacks up as beads on a spindle, and the add button is a spinning
    top.
  - **Dabba** — the steel tiffin and the dabbawala's painted lid codes. Sections stack like tiers,
    the hero carries the month's code, and budget progress is an enamel stripe painted along the
    rim.
  - **Patang** — kite day over winter rooftops: see-through tissue colour against a clear sky
    (a night-indigo sky in dark mode). The budget left is string on a spool, paying out to a kite
    that flies higher the more days are left.

### Removed

- **The Gulal, Bagh and Naksha looks.** If you were using one, Finio switches you to Mudra the
  next time it opens; nothing else about your data changes. Mudra and Shunya stay.

### Fixed

- **Screen readers on Android read the month's spending in Shunya and the new looks.** Where a
  look draws its own budget piece instead of the bar, the "Spent … of …" line is now read out.

The look is a per-device preference, so the backup format is unchanged
([spec/backup-format.md](spec/backup-format.md)).

## 3.4.1 — 2026-12-03

### Added

- **Encrypted cloud backups now ask for your passphrase once a day.** Your backup passphrase is
  never stored on the device, so after every launch encrypted backups stayed locked and quietly
  stopped unless you happened to open Settings. Finio now greets the first open of each day with a
  prompt for the passphrase and backs up to the cloud the moment you enter it, with no extra tap.
  It asks at most once a day, only when you are signed in, encryption is on and today has no backup
  yet, and "Not now" dismisses it until tomorrow. On web and Android.

### Fixed

- **Signing up and signing in on the web reached the wrong server in some builds.** When the
  build had no API address configured, requests went to the web host itself instead of the Finio
  backend, so registration looked successful but never completed. It now falls back to the default
  backend.

The backup format is unchanged ([spec/backup-format.md](spec/backup-format.md)).

## 3.4.0 — 2026-11-24

### Changed

- **Releases are now built and published automatically.** The web bundle and the signed Android
  APK are produced by GitHub Actions whenever a new version lands on `main`, and the release notes
  come from this changelog. Nothing changes in the app itself, and the backup format is unchanged
  ([spec/backup-format.md](spec/backup-format.md)).

## 3.3.2 — 2026-11-23

### Fixed

- **Merchant and Note suggestions are visible while you type on a phone.** Focusing either field
  only scrolls it to just above the keyboard, so the list of earlier entries opened below it,
  behind the keyboard. The list now opens *above* the field, over the fields already on screen,
  and nothing on the page moves while you type. On the web it replaces the browser's built-in
  suggestion dropdown, so it looks and behaves the same as on Android: up to five earlier
  entries containing what you've typed, tap one to use it, Escape to close.
- **Picking a suggestion on Android puts the cursor at the end.** It used to stay where it was,
  so choosing "Swati" after typing "Sw" left the cursor at "Sw|ati".

## 3.3.1 — 2026-11-17

### Removed

- **Fifteen visual themes.** Finio now ships five: **Mudra** (default), **Gulal**, **Shunya**,
  **Bagh** and **Naksha**. Khata, Parchi, Mahal, Ganak, Akhbaar, Khel, Tareekh, Safar, Ajrakh,
  Kolam, Maidan, Sector, Daak, Sargam and Takhti are gone from both the PWA and the Android app.
  Anyone who was wearing one is moved to **Mudra** automatically on the next launch; nothing else
  about their data or settings changes (the theme was never part of a backup). The unused font
  files went with them, so the web bundle and the APK are noticeably smaller.

## 3.3.0 — 2026-11-17

### Added

- **Ten more visual themes, twenty in all.** **Tareekh** is the household wall calendar (ruled
  modules, calendar red and postal blue, the month drawn as a real grid with today ringed);
  **Safar** the railway departures board (split-flap figures, a yellow platform sign by day);
  **Naksha** a blueprint drawing sheet (budgets drawn to scale with dimension lines);
  **Ajrakh** block-printed cloth (madder red or indigo vat, progress as a row of stamped blocks);
  **Kolam** the threshold line drawing (the month as a kolam looped around the days gone);
  **Maidan** the cricket ground (number plates and a par chart); **Sector** Chandigarh
  modernism (flush enamel blocks, the month as a row of fins); **Daak** India Post stationery
  (perforated stamps and a date postmark); **Sargam** the cassette and its J-card (a tape window
  and level-meter budgets); **Takhti** the writing board (your sum worked out in chalk). Each has
  hand-tuned light and dark palettes and works with AMOLED. The theme is still a per-device
  preference, so the backup format has not changed. (web + Android)

## 3.2.1 — 2026-11-16

### Fixed

- **Cloud backups no longer stop silently when your login expires.** If the server rejects your
  session, Finio now says so instead of quietly skipping every backup: a toast on web, a
  "Session expired — backups paused" row in Settings (both clients), a note under your name on the
  Android dashboard, and an Android notification when the background backup hits it. Sign in again
  to resume. (web + Android)

### Changed

- **You stay signed in for a year instead of 30 days.** Changing or resetting your password still
  signs out every other device straight away. Self-hosters: set `access_expiry` in `config.php`
  (the example now defaults to one year); tokens already issued keep their old expiry.

The backup format has not changed.

## 3.2.0 — 2026-11-05

### Added

- **Hidden amounts now need a PIN to show again.** Hiding is still one tap; revealing asks for a
  PIN. The first time you tap the eye you set one (enter + confirm), or reuse your app lock PIN, and
  choose whether amounts hide automatically when you leave the app (on by default; also in
  Settings → Security). Wrong guesses get the same cooldown as the app lock, and restoring a backup
  can no longer un-hide amounts while a PIN is set. The PIN is device-local and never in a backup.
  Biometrics go first: tapping the eye opens the fingerprint/face prompt straight away, and
  "Use PIN" (or a cancelled prompt) opens the keypad. Opt in from the setup dialog or Settings →
  Security. (web + Android)

- **Five more visual themes, ten in all.** **Parchi** is a kirana billing receipt (torn paper,
  monospaced line items, a double-height total and a barcode under the hero); **Mahal** is Bombay Art
  Deco (peacock teal and gold, stepped frames, a sunburst over your figure that shows spending
  against the month); **Ganak** is a pocket calculator (putty plastic, rubber keys, the hero figure
  in seven-segment LCD digits, budgets as segment bar graphs); **Akhbaar** is the morning paper
  (newsprint, headline figures, halftone pace charts, one masthead red); **Khel** is an 8-bit
  handheld (pixel type, health-bar budgets, a coin to add). Each has hand-tuned light and dark
  palettes and works with AMOLED. The Style picker now lays the themes out two to a row on wider
  screens. Android has the same ten themes.

### Changed

- **Slightly larger install** again: the new themes bring their own fonts (each loaded only once its
  theme is used on the web).

## 3.1.0 — 2026-11-04

### Added

- **Four more visual themes, chosen in Settings → Profile & preferences → Style.** Mudra stays the
  default. **Khata** is a ruled accountant's ledger (ink on celadon paper, a paise column, tally-mark
  budgets); **Gulal** is sticker-bright pop (thick outlines, hard shadows, a burst badge on the
  hero); **Shunya** removes everything but the figures (hairlines, light numerals, a month line that
  shows spending pace); **Bagh** is a soft garden (leaf corners, a sun on an arc across the month,
  goals drawn as plants). Each has a hand-tuned light and dark palette and its own type, shape,
  density and motion, not just colours. Light/dark/system is now the separate "Mode" row.
- The chosen theme is a per-device preference stored on its own (web: `finio-visual-theme`; Android:
  its own `finio-visual-theme` SharedPreferences file); it is not in backups and does not change the
  backup format. The Android app has the same five themes and the same picker.

### Changed

- **Slightly larger install.** The web build and the Android APK now carry the fonts of the new
  themes (about 2.6 MB more on Android); a font is only loaded once its theme is used.

## 3.0.4 — 2026-10-30

### Changed

- **Categories and Labels moved to Tools.** They now sit at the top of the Tools list instead of a
  Settings section, and each row on their management pages shows how many transactions use it
  (a split counts once per category).
- **Leaner default categories for new installs.** Education, Rent, Lending, Investments, Groceries,
  Pets, Childcare and Home Maintenance (expense) and Gifts, Rent, Dividends and Lending (income) are
  no longer pre-created, and Freelance and Business are merged into "Side income". Existing
  installs keep every category they have.

### Removed

- **Investment, Current and Wallet account types.** Accounts are now Savings, Cash, Credit card,
  Fixed deposit or Recurring deposit. The onboarding sample uses two savings accounts.
- **Categorization rules.** The rules screen, the auto-filing banner on Add Transaction, the
  "Create a rule" shortcut on Merchants and the `rules` backup collection are gone. Older backups
  that still carry `rules` import fine; the key is ignored. Persisted store version is now 19. See
  [spec/backup-format.md](spec/backup-format.md).
- **Import bank CSV.** CSV export of transactions is unchanged.
- **Cash-flow calendar** card on Analytics. The cash-flow forecast stays.

Backups holding accounts of a removed type have those accounts rejected by the import preview.

## 3.0.3 — 2026-10-21

### Added

- **Transactions mode.** If you only want to log what you earn and spend, pick "Transactions" in
  onboarding or Settings. Finio then records transactions without keeping account balances: totals,
  card dues, the forecast and net worth are hidden, and onboarding skips the opening-balance step.
  Switching back to full tracking asks what each account holds today and sets the books to match,
  without posting any adjustment. Fixed and recurring deposits still post their transactions. The new
  `trackingMode` setting is part of the backup format; see [spec/backup-format.md](spec/backup-format.md).
  Older backups import unchanged.

### Fixed

- **Fixed and recurring deposits no longer appear in the Add Transaction account picker.** They are
  funded and paid out by the deposit flow, so they can't be picked, or be the default, by hand. A
  transaction already on one keeps it.

## 3.0.2 — 2026-10-19

### Added

- **Five new starter labels:** Reimbursable, Business, One-time, Planned and Family. They appear on
  new installs and after a reset to defaults; labels you already have are left alone.

### Changed

- **The "For" field is gone from Add Transaction.** The "For Self" and "For Others" labels cover the
  same need. A "For" value in an older backup is ignored on import. The backup format otherwise is
  unchanged; see [spec/backup-format.md](spec/backup-format.md).

## 3.0.1 — 2026-10-16

### Changed

- **Back to Finio.** The 3.0.0 rename to Monilock is undone: the name, logo, install icon,
  notifications, legal pages and home page all say Finio again. Your data, backups, settings and
  installed copy carry over untouched, and the Android update installs over 3.0.0. The first-time
  home page and the Privacy Policy / Terms access from 3.0.0 stay. The backup format is unchanged.

## 3.0.0 — 2026-10-16

### Changed

- **Privacy Policy and Terms (web)** can now be read before you have set the app up.

### Added

- **A home page for first-time visitors (web).** Opening the site in a browser before you have set
  the app up now shows a Finio home page that explains what the app is, with real screenshots,
  instead of dropping straight into setup. If you have already set the app up, or you open the
  installed app, nothing changes: you go straight to your data. The page is readable by search
  engines without JavaScript.

### Self-hosters

- The home page, `robots.txt`, `sitemap.xml` and the page's structured data in `web/index.html` name
  `https://finio.slowatcoding.com/`. If you host the web app on your own domain, update those URLs.

### Backup format

- Unchanged. See [spec/backup-format.md](spec/backup-format.md).

## 2.0.4 — 2026-10-08

### Fixed

- **Smoother screen changes (Android).** Switching between screens no longer flashes a loading
  spinner in the top half of the screen or makes the page jump. Pages now open with their content
  already positioned below the header, screens you have just visited show their data immediately,
  and the outgoing screen no longer shows through the incoming one for a frame.

## 2.0.3 — 2026-10-08

### Added

- **Merchant and For on transactions (both clients).** Add Transaction has two new optional fields:
  **Merchant** (who the money went to or came from) and **For** (who it was for, e.g. "Mom"), both
  with suggestions drawn from your history. A transaction with no note shows its merchant as the
  row title, search matches both fields, and duplicating a transaction carries them over.
- **In-app update prompt (Android).** On every app open Finio checks GitHub for the latest release
  and, if it is newer than the installed version, shows its changelog with **Update** (opens the
  release page to download the APK), **Not now** (asks again next open) and **Skip this version**
  (stays quiet until a newer release is published). The PWA already updates itself, so it has no prompt.

### Fixed

- The selected category tile's ring and shadow are no longer clipped by the category grid's scroll
  area on either client.

### Backup format

- `merchant` and `forWhom` are new optional transaction fields, omitted when blank. Backups without
  them import unchanged, and older apps ignore them. See [spec/backup-format.md](spec/backup-format.md).

## 2.0.2 — 2026-10-07

### Changed

- **New typefaces on both clients.** Titles and headline amounts now use Familjen Grotesk, and body
  text uses Instrument Sans, replacing Unbounded and Geist. Colours, layout and data are unchanged.
  No backup-format changes.

## 2.0.1 — 2026-10-07

### Added

- **AMOLED dark mode** on both clients. Turn on "Use AMOLED colors in dark mode" in Settings →
  Profile & preferences for a true-black background that switches pixels off on OLED screens.
  Surfaces stay readable through a lavender hairline and a faint wash instead of shadows; hues and
  semantic colours are unchanged. It only applies while the theme resolves to dark.
- `amoledDark` is a new optional setting in the backup format (default `false`), so the choice
  travels in backups between the web and Android apps. See [spec/backup-format.md](spec/backup-format.md).

## 2.0.0 — 2026-10-07

The first versioned release: Finio is now one product on two clients, the PWA and a native Android
app, maintained in one monorepo.

### Added

- **Native Android app** (`android/`, Kotlin + Jetpack Compose, Android 8.0+). It's a screen-for-screen
  port of the PWA with the same features, the same "Mudra" look in light and dark, and the same data
  model:
  - Dashboard, accounts (including FD/RD deposits and statement reconciliation), transactions
    (search, filters, bulk actions, splits, CSV export), analytics with every chart, Year in Review,
    merchants, budgets, recurring rules, goals, debts with settle-up, loans with an amortization
    schedule and a prepayment calculator, categories, labels, auto-categorization rules, and CSV
    import.
  - App lock with a PIN and optional fingerprint/face unlock.
  - Reminders that fire while the app is closed (via WorkManager).
  - Daily auto-backup to a folder you choose.
  - Opt-in cloud backup, with the same end-to-end encryption as the web app.
  - Share an SMS or text into Finio to pre-fill a transaction.
  - Launcher shortcuts for Add Expense, Add Income, Transactions and Budgets.
- **Cross-client backups.** A backup exported by either app restores in the other, and both use the
  same cloud backups, encrypted or not. The format is specified in
  [spec/backup-format.md](spec/backup-format.md).
- **Version shown in Settings** on both clients.

### Changed

- **Monorepo layout:** the PWA moved to `web/`, the backend stays in `backend/`, the Android app is
  in `android/`, and the shared contract is in `spec/`. Self-hosters should build from `web/` and
  deploy `web/dist/`.
- On Android, recurring transactions, deposit maturities, net-worth snapshots and reminders are
  processed every time the app returns to the foreground, not only at launch.

### Quality

- **The money logic matches across clients exactly.** About 10,700 golden test cases are generated
  by running the web's TypeScript logic, and the Android port must reproduce every one. They cover:
  balances, periods, budgets with rollover, recurring rules, loans, deposits, forecasts, insights,
  CSV parsing, backup validation, reminder ids, and PIN and backup crypto (byte-for-byte).

### Fixed

- `npm run build` failed on a type error in a test fixture file.

## 1.x

These releases were unversioned: the PWA only, before the monorepo.

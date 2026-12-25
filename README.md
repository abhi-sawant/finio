# Finio — Personal Finance Tracker

**Your money, on your device.** Finio is a privacy-first personal finance app that runs entirely
in your browser. Every rupee you record stays in local storage on your phone or laptop — there is
no account to create, no server watching, and no analytics of any kind. Cloud backup and sync between
your own devices are opt-in. Sync is always end-to-end encrypted, and backup can be, so even the server
can't read them.

**Try it now: [finio.slowatcoding.com](https://finio.slowatcoding.com)** — nothing to install, no
sign-up, works offline the moment it loads.

This README has two halves:

- **[Part 1 — For Everyone](#part-1--for-everyone)** — what Finio does and how to use it.
- **[Part 2 — For Developers](#part-2--for-developers)** — running it locally and self-hosting the
  optional backend.

---

# Part 1 — For Everyone

## Why Finio

Most finance apps ask you to hand over your bank login and then monetize what they learn. Finio
takes the opposite approach: it is a plain web app that keeps a ledger for you, and that's it.

|                               | What it means                                                                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Offline-first**             | All data lives in your browser's local storage. Turn off the internet and the app still works completely.                        |
| **No account required**       | You can use every feature — accounts, budgets, goals, loans, analytics, reminders — without ever signing up.                     |
| **Zero tracking**             | No analytics, no telemetry, no third-party scripts.                                                                              |
| **Installable**               | Add it to your home screen on Android or iOS, or install it on desktop. It opens like a native app, no browser bars.             |
| **Optional sync and backup**  | Keep your own devices up to date with sync (always encrypted), and keep daily cloud backups, which you can encrypt too.          |
| **Rupee-native**              | Amounts are in INR, formatted the Indian way (₹1,22,999, and ₹1.2L / ₹1.2Cr where space is tight).                               |

---

## Getting Started

The first time you open Finio, a short wizard asks for your name, your first account, and its
current balance. Reinstalling? Tap **I have a backup** on the first step and restore a file or your
cloud backup right there. Already using sync on another device? Tap **I use Finio on another device**,
sign in and enter your passphrase. If you'd rather look around before entering real
numbers, the wizard also offers to load a **sample dataset** — a small, realistic set of accounts,
transactions, budgets and goals you can explore or delete at any time.

After that:

1. **Add a transaction** — tap the **+** button. Pick Expense, Income, or Transfer, punch in the
   amount on the number pad, choose the account and category, add a note, and save.
2. **Set a budget** — Settings → Budgets → **+**. Pick a category (or "Overall"), a limit, and
   whether it resets weekly, monthly, or yearly.
3. **Automate the regulars** — Settings → Recurring → **+** for rent, salary, subscriptions. Finio
   files them for you.
4. **Watch it come together** — the Analytics tab fills in as your history grows.

**Two shortcuts worth knowing early:** long-press the **+** button to re-add a saved template in
one tap, and tap **⋮** on any transaction row (or long-press it) for Duplicate / Save as template / Select /
Delete.

---

## Installing the App

**Android (Chrome / Edge)** — open the app, tap the ⋮ menu → **Add to Home Screen** → **Install**.

**iPhone / iPad (Safari)** — open the app, tap **Share** → **Add to Home Screen** → **Add**.

**Desktop (Chrome / Edge)** — click the install icon in the address bar, or menu → **Install
Finio**.

Once installed you also get **home-screen shortcuts** (long-press the icon for Add Expense, Add
Income, Transactions, Budgets) and Finio appears in your phone's **share sheet** — share a payment
SMS or a note to it and the Add Transaction screen opens with the amount already filled in.

---

## What's Inside

### Dashboard

Your financial state in one calm screen. With an overall budget set, the headline is **Safe to
spend today** — what's left of the budget divided by the days left in the period — with a progress
bar underneath. Without one, the headline is your total balance (plus an "after card dues" figure
when a credit card carries a balance) and a nudge to set a budget.

Below that:

- **This month at a glance** — money in, money out, daily average, savings rate (with the change
  versus last month), and your top category.
- **Needs attention** — a single banner for the most pressing thing this week (a budget past 85% or
  over, a card payment due, a bill coming up in the next 7 days). Tap **Review** for the full list;
  if nothing needs you, the banner simply isn't there.
- Your **Savings Goals** closest to done and your biggest open **Debts & Lending** balances.
- **Where it sits** — a row of your accounts and their balances.
- **Latest** — your five most recent transactions.

### Accounts

Six account types — Savings, Cash, Credit, Fixed deposit, Recurring deposit, Investment — each with its own name,
icon, and colour.

Credit cards get a full lifecycle: a credit limit with a utilization reading, plus an optional
statement cycle (close day, days until payment is due, minimum-due percentage). Set it once and
Finio tracks the due date and warns you before it arrives.

**Investments and property** (mutual funds, stocks, PPF, EPF, NPS, gold, property) hold the money you put in
and a value you update whenever you like. Finio shows the gain, and net worth uses the value.

Tap an account to see everything that moved it, with the balance after each transaction. The menu
there edits, archives or deletes it.

Balance drifted from your real bank or card statement? Edit the account and tap **Reconcile
balance** — enter the statement figure and Finio posts a single adjustment transaction to close
the gap, with a note you can edit. Want to find out *why* it drifted? **Match
statement** lets you tick transactions off against the bank's statement until the two agree. (There's
also a global, non-destructive **Reconcile balances**
in Settings that just recomputes every cached balance from history — see below.)

Closed an account? **Archive** it rather than deleting. Archived accounts keep every transaction
and drop out of your totals and pickers, and you can restore them any time. Deleting is still
available, and the confirmation tells you exactly how many transactions would go with it.

### Transactions

The full ledger, grouped by date and virtualized so it stays fast with tens of thousands of rows.

- **Search** across notes, categories, both sides of a transfer, labels, and amounts —
  typing `₹1,200` finds `1200`.
- **Filter** by type, account (closed ones too), category, label, dates and amount, with one-tap
  choices such as "Last month", and **sort** by date or amount.
- **Quick entry** — each type remembers the last account you used, your most used categories and
  labels come first, and **Save and add another** keeps the account and date.
- **Split one expense across categories** — a ₹3,000 supermarket run can be ₹2,200 Food and ₹800
  Household, and both budgets see their share.
- **Import a bank statement** — a CSV or Excel file from your bank, read on your device. Finio works out the
  columns, leaves out what you already recorded, and shows every row before anything is added.
- **Remembers categories** — pick a category for a merchant once and it is suggested next time.
- **Refunds** — link money you got back to the original expense, and it comes off that spending instead of
  counting as income.
- **Bulk actions** — select multiple rows to add a label, recategorize, or delete them together.
- **Templates and duplicates** — save any transaction's shape and re-add it in a tap, or edit and
  delete your templates under **Tools → Templates**.
- **CSV export** of whatever the current filter shows.
- **Keyboard shortcuts** on the web: **N** adds a transaction, **/** jumps to search.
- Deleting a transaction doesn't nag you with a dialog; it shows an **Undo** toast instead.

### Budgets

Budgets can be **overall** (all spending), **per category**, or **per label**, and each one runs on
its own **weekly, monthly, or yearly** cycle. Weeks start on Monday or Sunday, as set in Settings.

Turn on **rollover** and unspent money carries into the next period, envelope-style — and an
overspend carries forward as a debt, which is the honest version. Every budget card shows a
progress bar with a plain-language badge (On track / Near limit / Over budget) and a collapsible
history so you can see whether you actually hit it last month.

### Savings Goals

Set a target amount and an optional deadline, then log contributions and withdrawals against the
goal. Finio shows the percentage complete, what's left, and — once it has enough history — a
projected completion date based on your actual pace. You can also point a recurring rule at a
goal so every occurrence auto-logs a contribution, instead of remembering to do it by hand. Any
entry can be dated in the past and edited later.

Goal contributions are their own ledger, deliberately separate from your accounts, so tracking a
goal can never accidentally move a real balance.

### Debts & Lending

Track who owes you and who you owe, per person. Log entries as **They owe me** or **I owe them**,
and see each person's running balance.

**Settle up** is the one moment real money moves: enter the amount and the account, and Finio
creates a genuine income or expense transaction _and_ balances the person's ledger in one step.

### Loans & EMI

Add a loan with its principal, annual interest rate, and tenure, and Finio computes the EMI and
creates a recurring rule that posts it automatically every month — no manual entry, no risk of
the EMI drifting out of sync with the numbers that produced it. Each loan's card shows the full
amortization picture: outstanding balance, interest paid so far, next due date, and payoff date.

Bank's EMI a little different? Enter theirs. On a floating rate, add each **rate change** with its date.
Already part-way through a loan? Choose **I already have it** and copy today's outstanding, the rate,
the EMI and the next date from your statement.

Made an extra payment? Log a **prepayment** and Finio shows exactly how many months and how much
interest it saves, before you confirm — prepayments are real money leaving an account, so they
post a genuine expense transaction alongside the ledger entry. Mark a loan paid off (or reopen it)
any time; closing pauses its EMI rule without touching what it already posted.

### Merchants

A grouped view of where your money actually goes — and comes from — built from the merchant on each
transaction, or its note when you left the merchant blank. Finio recognizes that "Swiggy 449" and "Swiggy/9921" are the
same merchant and rolls them into one card with a running total, transaction count, and every
transaction underneath. A **Top Merchants** card on the Analytics page surfaces the five biggest
at a glance.

### Recurring Transactions

Rules for income, expenses, or transfers: daily, weekly, monthly, quarterly, half-yearly, yearly, or
every N days, weeks, months or years, with labels if you like. Open the app after a
week away and everything you missed is filed automatically.

Rules are fully editable — pause and resume them, set an end date or a maximum number of
occurrences, and see "next due", "3 of 12", or "until 31 Dec" on each card. Create a rule dated in
the past and Finio asks first, showing you exactly how many transactions it would add and their
total, so you can add them or just start from today.

### Analytics

Filter by this month, last 3 or 6 months, this year, all time, or a custom range, then explore:

|                         |                                                                                                                                                                                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Insights feed**       | Plain-language observations — a category running above its 3-month average, a budget on pace to blow past its limit, a savings rate worth noticing. It also spots **subscriptions** hiding in your history and offers to turn them into recurring rules. |
| **Cash-flow forecast**  | Projects your liquid cash 30 / 60 / 90 days ahead from your recurring bills and your everyday spending, flags the low point, and names the date you'd run dry.                                                                                           |
| **Net worth over time** | A trend line that freezes each month as it closes, so editing old history doesn't silently rewrite your past.                                                                                                                                            |
| **Compare periods**     | This period vs. the last one vs. the same one a year ago, with the biggest category swings ranked. An in-progress period is labelled as such and shows what it's on pace for.                                                                            |
| **Spending heatmap**    | A calendar of your spending, month by month, with the busiest day called out.                                                                                                                                                                            |
| **Top Merchants**       | Your five biggest merchants by spend, linking through to the full Merchants view.                                                                                                                                                                        |
| **Charts**              | Spending by category, income vs. expenses, balance trend, and spending by label.                                                                                                                                                                         |

Every chart has a **View data table** toggle — the same numbers as plain text, for screen readers
or for anyone who'd rather read the figures than the picture.

### Year in Review

An annual look back, one financial year at a time: total income and expenses, the categories that
moved the most versus last year, and the headline numbers you'd want at year-end. Switch between
January–December and the April–March financial year. Step backwards
through past years or stay on the one in progress, which is labelled and paced accordingly.

### Bill Calendar

A month at a time: card dues, loan EMIs, recurring bills and income, and deposit maturities on the day they
fall, with what is still to pay and still to come in.

### Categories and Labels

**22 built-in categories** and **14 built-in labels** ship with the app, and you can add, edit, or
delete any of them. Categories have an icon, a colour, and a type (expense, income, or both);
labels are free-form tags you can stack on any transaction.

### Reminders

Optional local notifications for bills coming due, budgets crossing their limit, credit card
payments — with your own lead time of up to 7 days — and an evening nudge to log the day's
transactions if you haven't yet. Nothing is on until you turn it on.

On Android these can arrive while the app is closed. On iOS and Firefox they arrive the next time
you open the app, and the Settings screen says so plainly rather than pretending otherwise.

### On Your Android Phone

- **Home-screen widget** — what is safe to spend today, with a button to add a transaction. Amounts stay
  hidden when you hide them in the app or use the app lock.
- **Quick Settings tile** — add a transaction from anywhere.

### App Lock

Lock Finio behind a 4- or 6-digit PIN, with optional face or fingerprint unlock, and auto-lock
after 0, 1, 5, 15, or 60 minutes in the background. Repeated wrong PINs trigger a growing delay.

Finio is straight with you about what this is: **a screen gate, not encryption.** Your data behind
it is still stored unencrypted, and there is deliberately no wipe-after-N-attempts, because in a
local-only app that turns a forgotten PIN into permanent data loss.

### Backups

Finio gives you four ways to not lose your data, and you can use any combination:

1. **Export / Import a JSON file** — no account needed. Every import runs a dry-run preview first,
   showing you exactly what will be accepted, what's malformed, and what references are missing,
   then lets you **Merge** or **Replace**.
2. **Automatic daily local backup** — Finio downloads a backup file once a day when you open it.
   On supporting browsers you can point it at a folder and it keeps the 10 most recent, tidying up
   the older ones for you.
3. **Cloud backup** — register with an email, verify the OTP, and Finio uploads a backup once a
   day. **Backup History** lists every version by date and size so you can restore or delete a
   specific one.
4. **End-to-end encrypted cloud backup** — turn on a passphrase and your backup is encrypted in
   your browser before it ever leaves. The server stores an opaque blob. Nobody who has the server
   can read your finances. There's no passphrase recovery, because that's the whole point.

### Sync Between Your Devices

Use Finio on your phone and laptop and keep them the same. Sync is optional, needs a free cloud account,
and is turned on under **Settings → Cloud account**. Every record is encrypted on your device before
it is sent, with a key protected by your passphrase.

- A change is sent a few seconds after you make it, and another device that is open picks it up within
  about a minute. The Android app also syncs every 15 minutes or so in the background; the web app syncs
  only while it is open.
- Everything you record is synced, with your month start day, week start day and tracking mode. Theme, app
  lock, hidden amounts, reminders and your name stay on each device.
- A device that already has its own data asks whether to use the synced data or combine both.
- Daily cloud backups carry on as before, and are how you undo a mistake that has synced everywhere.
- The passphrase can't be recovered. If you forget it, **Reset sync** on a device that is still syncing
  sets a new one.

Sync is for one person's devices. It is not for sharing a ledger with someone else.

### Settings

Everything above is configured from one screen: display name, theme (light / dark / follow
system — both built on the same warm, paper-toned palette), **hide amounts** (masks every figure app-wide behind dots when you're in public), the day
your financial month starts (1–28, so a 25th-of-the-month salary cycle really runs 25 Jun – 24
Jul), reminders, app lock, cloud account and password, encryption, backups, category /
label management, and quick links out to Loans, Merchants, and Year in Review.

There's also a global **Reconcile balances**, which rebuilds every account balance from its
opening balance and its transactions and reports what it corrected — a safety net you'll probably
never need day-to-day (see Accounts, above, for reconciling a single account against a real
statement instead).

The footer links to Finio's **Privacy Policy** and **Terms of Service**.

---

## Frequently Asked

**Do I need an account?** No. Every feature works signed out. An account only adds cloud backup and sync.

**Where is my data?** In your browser's local storage on that device. Clearing your browser data
for the site deletes it — which is why the backup options above are worth setting up.

**Can I use it on two devices?** Yes. Turn on sync and both stay up to date. Without sync you can still
back up on one and restore on the other.

**Can two people share one ledger?** No. Sync is for your own devices, and shared or household accounts
are not planned.

**Does it connect to my bank?** No. You add transactions manually.

**Is it free?** Yes, and the source is here.

---

---

# Part 2 — For Developers

Finio is a React 19 + TypeScript PWA. The optional backend is a small PHP 8 app built to run on
ordinary cPanel shared hosting.

**You do not need the backend.** The frontend is a complete application on its own; the backend
only adds user accounts, cloud backup storage and sync.

## Tech Stack

| Layer             | Technology                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| Framework         | React 19                                                                                           |
| Language          | TypeScript 6                                                                                       |
| Build tool        | Vite 8                                                                                             |
| Styling           | Tailwind CSS v4 (no config file — `@theme` in CSS), "Mudra" design system ([design.md](design.md))  |
| Fonts             | Instrument Sans and Familjen Grotesk (`@fontsource-variable`)                                      |
| UI components     | shadcn/ui (`base-nova`) on Base UI                                                                 |
| State             | Zustand 5, persisted to `localStorage`                                                             |
| Routing           | React Router 7 (`react-router`)                                                                    |
| Charts            | Recharts 3                                                                                         |
| Dates             | date-fns 4                                                                                         |
| Virtual scrolling | @tanstack/react-virtual                                                                            |
| Icons             | Lucide React                                                                                       |
| Tests             | Vitest (node environment)                                                                          |
| PWA               | vite-plugin-pwa with `injectManifest` + a hand-written Workbox service worker                      |
| Backend           | PHP 8 + Composer                                                                                   |
| Auth              | firebase/php-jwt (renewed while in use, revocable via a `token_version` counter)                   |
| Rate limiting     | Custom file-based fixed-window limiter (no Redis/APCu dependency)                                  |
| Email             | PHPMailer over SMTP                                                                                |
| Database          | MySQL                                                                                              |

## Local Development

**Requirements:** Node.js 18+ and npm.

```bash
git clone https://github.com/abhi-sawant/finio.git
cd finio/web
npm install
npm run dev
```

The app runs at `http://localhost:5173`. `npm run dev` points at a
[local backend](#local-backend-for-development), which matters only if you sign in.

### Android app

`android/` is a native Kotlin + Jetpack Compose port of the PWA — same screens, same Mudra look,
same data model. Its `:core` module holds every money rule (a module-for-module port of
`web/src/utils` and the store), and `:app` holds the UI and the Android equivalents of the PWA's
browser features (WorkManager reminders, biometric unlock, Storage Access Framework backups, share
sheet, launcher shortcuts).

**Requirements:** Android Studio (its bundled JDK) and the Android SDK.

```bash
cd android
./gradlew :core:test           # domain logic + golden cases generated from the web code
./gradlew :app:installDebug    # build and install on a connected device
```

The two apps read and write the same backup files — see [spec/backup-format.md](spec/backup-format.md).
Any change to money logic lands in both, and `cd web && npm run gen:fixtures` regenerates the golden
fixtures that keep them identical. [android/CLAUDE.md](android/CLAUDE.md) has the details.

### Scripts

Run from `web/`:

```bash
npm run dev          # Vite dev server
npm run build        # tsc -b && vite build → dist/
npm run preview      # Serve the production build (required to exercise the PWA)
npm test             # Vitest, single run
npm run test:watch   # Vitest watch mode
npm run test:sync-e2e # Sync against the local backend (not part of npm test)
npm run lint         # ESLint
npm run format       # Prettier (with the Tailwind class-sorting plugin)
npm run format:check # Check formatting without writing
```

### Tests

892 tests across 51 files (in `web/`), living next to their subjects as `*.test.ts`. They cover the pure money
logic — balance deltas and reconciliation, the recurring planner, budget status and rollover,
period math, backup validation, forecasting, net worth,
insights, loan amortization, merchant grouping, the notification schedule, PIN and backup crypto,
device sync —
plus the finance, app-lock, and backup-crypto stores, and the deterministic onboarding sample
dataset.

`vitest.config.ts` is deliberately separate from `vite.config.ts` and runs in the **node**
environment: no jsdom, no setup file, and `include` matches `.test.ts` only. That's a real
constraint — `window`, `Notification`, and IndexedDB don't exist, so anything platform-facing has
to be split into a pure module (tested) and a thin I/O wrapper (not). Node does provide
`crypto.subtle`, which is why the PIN and backup crypto are fully testable.

### A Few Things That Will Bite You

Read [CLAUDE.md](CLAUDE.md) for the full set. The short version:

- **Balances are derived.** `Account.openingBalance` is the source of truth; `balance` is a cache
  of `openingBalance + Σ(deltas)`. Bulk mutations must apply deltas or call `recomputeBalances()`.
- **There are two different "reconcile" flows.** Settings' global `recomputeBalances()` just
  recomputes the cache; the per-account `ReconcileAccountDialog` posts a real adjustment
  transaction against a bank/card statement. They are not interchangeable.
- **A loan's EMI is derived unless the bank's differs** — `web/src/utils/loan.ts` works it out from
  principal/rate/tenure every time; only an EMI you typed in, or a rate change, is stored.
- **Merchants are a computed view, not a schema entity.** `web/src/utils/merchants.ts` groups
  transactions by merchant, or by note when there is none; there's no `Merchant` id anywhere.
- **"This month" is a financial month.** Never call `startOfMonth`/`endOfMonth` in feature code —
  go through `web/src/utils/period.ts`, which honours `Settings.monthStartDay` and `Settings.weekStartsOn`.
- **The PWA doesn't run under `vite dev`.** Use `npm run build && npm run preview`.
- **The service worker is hand-written.** `runtimeCaching`, `navigateFallback`,
  `cleanupOutdatedCaches`, and `clientsClaim` are `generateSW`-only options that `injectManifest`
  ignores _silently_. `web/src/sw/sw.ts` writes them all out by hand; the SPA navigation fallback is
  the one that matters most.
- **Never put secrets in `Settings`.** It's serialized into every export and cloud upload. The PIN
  hash and backup-encryption config live in their own stores for exactly this reason.
- **New entity?** Wire it into `services/backup.ts` and `utils/importValidation.ts` too, or it
  silently drops out of every backup. A new entity or field also has to be added to sync
  (`web/src/sync/`, [spec/sync.md](spec/sync.md)).
- **New backend route?** Register it in `backend/public/index.php` with a rate-limit bucket
  (`$rl(...)`) — nothing applies a limit automatically.

### Project Layout

```
finio/
├── web/                     # The PWA (React + Vite) — run npm commands from here
│   ├── src/
│   │   ├── App.tsx          # Router + the hydration / lock / onboarding gates
│   │   ├── pages/           # One file per route, all lazy-loaded (incl. legal/, auth/)
│   │   ├── components/      # ui/ charts/ analytics/ applock/ onboarding/ layout/ …
│   │   ├── sw/sw.ts         # Hand-written service worker (its own TS project)
│   │   ├── store/           # Zustand stores + pure balance/recurring modules
│   │   ├── sync/            # Device sync: merge, crypto, engine
│   │   ├── services/        # API client, backup, notifications, app lock, downloads
│   │   ├── utils/           # All the pure logic (and all the tests)
│   │   ├── types/index.ts   # Every domain interface
│   │   └── data/            # Default categories/labels/settings, colour palette, sample data
│   ├── public/              # PWA icons, .htaccess
│   ├── scripts/             # gen-dummydata.mjs, gen-icons.mjs, gen-fixtures.mts
│   ├── vite.config.ts       # Vite + PWA manifest + chunk splitting
│   ├── vitest.config.ts     # Test config (node environment)
│   └── tsconfig.sw.json     # Separate TS project for the service worker
├── android/                 # Native Android app (Kotlin + Jetpack Compose)
├── backend/                 # Optional PHP API (see below)
├── spec/                    # Shared contract: backup format, sync, golden test fixtures
└── design.md                # The visual system: tokens, layout shell, component rules
```

### Deploying the Frontend

```bash
cd web
npm run build
```

Deploy `web/dist/` to any static host. Because it's an SPA, the host must rewrite unknown paths to
`index.html` — `web/public/.htaccess` does this for Apache/cPanel; on Netlify, Vercel, or Nginx use
their equivalent.

---

## Local Backend for Development

`npm run dev` and Android `debug` builds use a backend on your own PC, so testing never touches the live
data. On Windows with XAMPP, start Apache and MySQL, then from the repo root:

```powershell
composer install -d backend
```

```powershell
powershell -ExecutionPolicy Bypass -File backend/local/setup.ps1
```

The API is then at `http://localhost/finio-api`. No email is sent: read sign-up and reset codes in
`C:\xampp\finio-local\mail.log`. For an Android device, also run `adb reverse tcp:8080 tcp:80`.
`node backend/local/sync-test.mjs` checks the sync routes; it refuses any server but your own machine.

---

## Self-Hosting the Backend

> **Optional.** The live app at [finio.slowatcoding.com](https://finio.slowatcoding.com) already
> runs a working backend — create a free account and you're done. Self-host only if you want your
> backup data on infrastructure you control.
>
> Worth knowing: synced data is always encrypted. With **encrypted cloud backup** turned on, and no
> older readable backups left on the server, the operator can't read your finance data there (your name,
> email, and the size and timing of what you upload stay visible), so self-hosting isn't the only way to
> keep the operator out of your data.

The backend is a single-entry-point PHP app designed for **cPanel shared hosting** (MilesWeb,
Hostinger, SiteGround, and similar). It provides JWT auth, email OTP verification, per-route rate
limiting, JSON backup storage and sync. No prior PHP or server experience is required.

**Estimated time: ~45 minutes.** `backend/SETUP_GUIDE.txt` has the same steps in plain text.

### Prerequisites

- A cPanel hosting account with PHP 8.0+, MySQL, and Composer (or Terminal access to install it)
- An email account on your domain, for sending OTPs
- A subdomain for the API (e.g. `api.yourdomain.com`)

### Step 1 — Create the MySQL database

1. Log in to cPanel (usually `https://yourdomain.com:2083`).
2. **Databases → MySQL® Databases**.
3. Create a database named `finio`. cPanel prefixes it with your username (e.g. `johndoe_finio`).
   Note the full name.
4. Under **MySQL Users**, create `finiouser` with a strong password (full name:
   `johndoe_finiouser`). Save the password.
5. Under **Add User to Database**, grant `johndoe_finiouser` **ALL PRIVILEGES** on `johndoe_finio`.

### Step 2 — Import the schema

> **Upgrading a server from 3.5.0 or earlier?** Skip the import. Run this in phpMyAdmin's **SQL** tab
> _before_ uploading the new PHP files, or sign-up and password reset will fail:
>
> ```sql
> ALTER TABLE users
>   ADD COLUMN otp_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER otp_expires,
>   ADD COLUMN reset_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER reset_token_expires;
> ```

> **Upgrading a server from 4.0.0 or earlier (adds sync)?** Skip the import. _Before_ uploading the new
> PHP files, run the two statements at the end of `backend/schema.sql` that create `sync_state` and
> `sync_rows` in the **SQL** tab, then upload `public/index.php` and `src/controllers/SyncController.php`.
> Without the tables the apps don't offer sync, and backups work as before. `config.php` needs no change.

> **Upgrading a server from 4.0.0 or earlier (sessions no longer expire while in use)?** Upload
> `public/index.php`, `src/helpers.php`, `src/controllers/AuthController.php` and
> `src/middleware/AuthMiddleware.php` (`index.php` also needs the sync controller, above). No SQL and no
> `config.php` change: `access_expiry` and `refresh_expiry` are no longer read.

1. **Databases → phpMyAdmin**, click your database in the sidebar.
2. **Import** tab → **Choose File** → select `backend/schema.sql` → **Go**.
3. You should now have four tables:

```sql
users   — id, name, email, password_hash, is_verified, otp_hash, otp_expires, otp_attempts,
          reset_token_hash, reset_token_expires, reset_attempts, token_version, created_at
backups — id, user_id, backup_date, file_size, created_at
          (unique constraint: one backup per user per day)
sync_state — one row per synced user: sequence number, wrapped key, space used
sync_rows  — one encrypted row per record
```

`token_version` is what makes a JWT revocable — see "JWT sessions" in the API Reference below.

### Step 3 — Create the API subdomain

1. cPanel → **Domains** (or **Subdomains**).
2. Create the subdomain `api`, giving you `api.yourdomain.com`.
3. Accept the default Document Root of `public_html/api`.
4. **Create**, then wait 5–10 minutes for DNS.

### Step 4 — Generate a JWT secret

In cPanel → **Advanced → Terminal**:

```bash
openssl rand -hex 32
```

Copy the 64-character output. This signs your tokens — keep it private.

### Step 5 — Create the email account

1. cPanel → **Email → Email Accounts**.
2. Create `noreply@yourdomain.com` with a strong password.
3. Note the SMTP settings: host `mail.yourdomain.com`, port `465` (SSL) or `587` (TLS) — try 465
   first, username `noreply@yourdomain.com`.

This address sends OTP verification and password-reset emails.

### Step 6 — Create the config file and data folders

In cPanel Terminal:

```bash
mkdir -p ~/finio-backups && chmod 750 ~/finio-backups
mkdir -p ~/finio-ratelimit && chmod 750 ~/finio-ratelimit
mkdir -p ~/finio-config
```

Both folders live **outside** `public_html` so they are never web-accessible. `finio-ratelimit`
holds the small per-client JSON counters the rate limiter uses — safe to empty at any time, it
just resets everyone's limits.

Then, in **File Manager**, create `~/finio-config/config.php` and paste in the entire contents of
`backend/config.example.php`. Replace every placeholder:

| Placeholder                                          | Replace with                            |
| ---------------------------------------------------- | --------------------------------------- |
| `CPANEL_USER_finio`                                  | Your DB name (e.g. `johndoe_finio`)     |
| `CPANEL_USER_finiouser`                              | Your DB user (e.g. `johndoe_finiouser`) |
| `YOUR_DB_PASSWORD`                                   | The DB password from Step 1             |
| `CHANGE_THIS_TO_...`                                 | The 64-char JWT secret from Step 4      |
| `mail.yourdomain.com`                                | Your mail host                          |
| `noreply@yourdomain.com`                             | Your noreply address from Step 5        |
| `YOUR_EMAIL_PASSWORD`                                | The email password from Step 5          |
| `CPANEL_USER` (in `backup_dir` and `rate_limit_dir`) | Your cPanel username (e.g. `johndoe`)   |
| `https://api.yourdomain.com`                         | Your API subdomain URL                  |

Then set `allowed_origins` to the frontends allowed to call the API — CORS is enforced against
this list:

```php
'allowed_origins' => [
    'https://finio.yourdomain.com',  // your frontend
    'http://localhost:5173',         // Vite dev server (remove in production)
],
```

Two more knobs worth knowing about, both with sane defaults:

```php
'backup_retention_days' => 30,   // daily backups older than this are purged automatically
'backup_min_keep' => 10,         // ...except this many of the newest, which are always kept
'backup_max_size_mb'    => 10,   // uploads larger than this are rejected with 413
'sync_quota_mb'         => 50,   // synced data per user; a push past it is rejected with 413
```

### Step 7 — Upload the backend

**Via File Manager (recommended):**

```bash
cd /path/to/finio
zip -r backend.zip backend/ --exclude "backend/vendor/*"
```

Upload `backend.zip` to `public_html/api/`, extract it there, move everything from
`public_html/api/backend/` up into `public_html/api/`, then delete the empty folder and the zip.

The result should be:

```
public_html/api/
  public/
    .htaccess
    index.php
  src/
    Config.php  Database.php  Router.php  RateLimiter.php  helpers.php
    controllers/  middleware/
  composer.json
  schema.sql
  config.example.php
```

**Via FTP:** host `ftp.yourdomain.com`, your cPanel credentials, upload the contents of `backend/`
straight into `public_html/api/`, skipping `vendor/`.

### Step 8 — Install Composer dependencies

Two packages: `firebase/php-jwt` and `phpmailer/phpmailer`.

```bash
cd ~/public_html/api
curl -sS https://getcomposer.org/installer | php
php composer.phar install --no-dev
ls vendor/   # expect: autoload.php  composer/  firebase/  phpmailer/
```

### Step 9 — Point the subdomain at `public/`

The entry point is `public/index.php`, one level below the default document root.

**Option A (recommended):** cPanel → **Subdomains** → edit `api.yourdomain.com` → change the
Document Root from `public_html/api` to `public_html/api/public` → **Change**.

**Option B (fallback):** create `public_html/api/.htaccess`:

```apache
RewriteEngine On
RewriteRule ^(.*)$ public/$1 [L]
```

### Step 10 — Test the API

```bash
curl -X POST https://api.yourdomain.com/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"John","email":"john@example.com","password":"secret1234"}'
```

```bash
curl -X POST https://api.yourdomain.com/auth/verify-otp \
  -H "Content-Type: application/json" \
  -d '{"email":"john@example.com","otp":"123456"}'
```

```bash
curl -X POST https://api.yourdomain.com/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"john@example.com","password":"secret1234"}'
```

```bash
curl -X POST https://api.yourdomain.com/backup/upload \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"accounts":[],"transactions":[],"categories":[],"labels":[],"budgets":[],"recurring":[],"settings":{}}'
```

```bash
curl https://api.yourdomain.com/backup/latest -H "Authorization: Bearer YOUR_TOKEN"
```

Expected, in order: the "check your email" message, then `{"token":"eyJ...","user":{...}}` twice,
then `{"message":"Backup uploaded successfully.",...}`, then the payload you uploaded. Hammering
any of these repeatedly in a short window should eventually get you a `429` with a `Retry-After`
header — that's the rate limiter working, not a bug.

### Step 11 — Point the frontend at your API

Create `web/.env.local`:

```
VITE_API_URL=https://api.yourdomain.com
```

`VITE_*` variables are inlined at **build time**, so rebuild and redeploy:

```bash
cd web
npm run build
```

Deploy `web/dist/` to your web host (e.g. `public_html/` or `finio.yourdomain.com`). Make sure that
origin is in the backend's `allowed_origins`.

### API Reference

| Method + path                | Auth | Rate limit (per IP unless noted) | Purpose                                                               |
| ---------------------------- | ---- | -------------------------------- | --------------------------------------------------------------------- |
| `POST /auth/register`        | —    | 5 / hour                         | Create account, email an OTP                                          |
| `POST /auth/verify-otp`      | —    | 10 / 15 min                      | → `{ token, user }`                                                   |
| `POST /auth/resend-otp`      | —    | 3 / 15 min                       | Re-send the verification OTP                                          |
| `POST /auth/login`           | —    | 10 / 15 min                      | → `{ token, user }`                                                   |
| `POST /auth/refresh`         | JWT  | 30 / hour, per user              | New token for a session in use → `{ token, user }`                    |
| `POST /auth/forgot-password` | —    | 5 / hour                         | Email a reset OTP                                                     |
| `POST /auth/reset-password`  | —    | 10 / 15 min                      | Set a new password with the OTP                                       |
| `POST /backup/upload`        | JWT  | 30 / min, per user               | Store a backup (one per user per day, capped at `backup_max_size_mb`) |
| `GET /backup/latest`         | JWT  | 60 / min, per user               | Most recent backup                                                    |
| `GET /backup/list`           | JWT  | 60 / min, per user               | Every backup's date and size                                          |
| `GET /backup/{date}`         | JWT  | 60 / min, per user               | One specific backup                                                   |
| `DELETE /backup/{date}`      | JWT  | 30 / min, per user               | Delete one backup                                                     |
| `GET /user/me`               | JWT  | 60 / min, per user               | Profile                                                               |
| `PUT /user/me`               | JWT  | 10 / min, per user               | Change password → returns a fresh token                               |
| `DELETE /user/me`            | JWT  | 5 / min, per user                | Delete the account, its backups and synced data                       |
| `GET /capabilities`          | —    | 60 / min                         | `{ sync: 1 }`; 404 means this server has no sync                      |
| `GET /sync`                  | JWT  | 30 / min, per user               | Sync state and wrapped key                                            |
| `PUT /sync`                  | JWT  | 30 / min, per user               | Set up sync or change the wrapped key                                 |
| `DELETE /sync`               | JWT  | 5 / hour, per user               | Delete the server copy                                                |
| `GET /sync/rows`             | JWT  | 600 / min, per user              | Pull encrypted rows                                                   |
| `POST /sync/rows`            | JWT  | 60 / min, per user               | Push encrypted rows                                                   |

The backup body is opaque to the server. With encryption enabled the client uploads an
`{v, enc, kdf, iterations, salt, iv, ciphertext}` envelope instead of the finance payload — no
backend change was needed, and older plaintext backups remain restorable. Sync rows are always encrypted
on the device; the protocol is in [spec/sync.md](spec/sync.md).

**JWT sessions.** A token lasts 185 days (`session_idle_days` in `config.php`), and the apps renew it
through `POST /auth/refresh` while they are used, so a session ends only after about six months without
use. A stateless JWT can't be revoked on its
own — so every token also carries a `tv` (token version) claim, checked against the user's
`token_version` column on every authenticated request. Changing your password (via `PUT /user/me`)
or completing a password reset bumps that column, which instantly invalidates every session issued
before it, however long it had left.

**Rate limiting.** Every route above enforces a fixed-window limit via a small file-based counter
(no Redis/APCu required, which matters on shared hosting) — exceeding it returns `429` with a
`Retry-After` header. Limits fail _open_, not closed: if the counter storage itself has a problem,
requests are allowed through rather than the API going down.

---

## Contributing

[CLAUDE.md](CLAUDE.md) is the architecture guide — domain types, state management, the PWA setup,
and a long list of gotchas worth reading before you change anything money-related.
[design.md](design.md) covers the look — read it before changing any styling.

Before opening a PR: in `web/`, `npm test`, `npm run lint`, `npm run format`; in `android/`, `./gradlew test`.

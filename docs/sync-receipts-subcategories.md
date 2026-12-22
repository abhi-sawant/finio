# Sync, receipts and subcategories — plan for F12, F9 and F10

Status: **future scope. Nothing here is built or scheduled.** Written 22 December 2026, after F1–F8 and F11,
and set aside the same day.

## If this is picked up again

A review on 22 December 2026 suggested a smaller scope than the full plan below. These are suggestions, not
decisions:

- **F9 doesn't need sync.** A photo never changes once added, so there is nothing to merge. Start with
  photos on the device plus the zip export, and say clearly that unexported photos are lost with the device.
  An encrypted cloud copy, using the backup key, can follow.
- **F12 is only worth it for someone who edits on more than one device.** Households aren't wanted for now.
  Without them, one encrypted, compressed file per user with a version number could replace the row tables,
  key pairs, invites and ledger switcher: download, merge on the device, upload, and repeat if the version
  moved. Measure the file size on a realistic ledger first. Still needed: the three-way merge, shared ids for
  automatic rows (3.6), the deletion guards (3.4), keeping unknown fields (3.7) and a remembered key.
- **F10 is optional.** Its gain is a combined total and budget over several categories. Separate categories
  or a label with its own budget come close today. Build it only if that total is missed.

Suggested order: F9 on the device, F12 phase 0, single-person sync if needed, cloud copy of photos, then F10
if wanted.

## The full plan

The original order, with households included:

1. **F12 — real sync**, first between one person's devices, then shared with a household.
2. **F9 — receipt photos**, which need sync's encrypted storage.
3. **F10 — subcategories and account groups**, which need sync's rule for unknown fields.

Read [CLAUDE.md](../CLAUDE.md), [spec/backup-format.md](../spec/backup-format.md) and this file before
starting. How to begin the session is at the end.

---

## 1. Decisions to make before writing code

Each has a recommendation. The first three change the design, so settle them first.

| # | Question | Recommendation | Why |
| - | -------- | -------------- | --- |
| 1 | May a device remember the sync key? Today the backup key is in memory only, and "remember the key on this device" was rejected. | **Yes, for sync only.** Web: a non-extractable `CryptoKey` in IndexedDB. Android: wrapped by a Keystore key. | Sync that stops at every restart until a passphrase is typed isn't sync. The finance data already sits unencrypted on the same device, so a thief of the device gains old versions and later changes, not a first look. Backups can keep the stricter rule. |
| 2 | One shared ledger per household, or a private ledger plus a shared one? | **Separate ledgers with a switcher.** Everyone keeps a personal one; a household is another. | Hiding some accounts inside one ledger breaks it: a transfer from a hidden account is half visible and no total adds up. Separate ledgers need no change to the money code. The cost: no transfers between ledgers. |
| 3 | Is encryption optional for sync? | **No, always on.** | A household's server copy would otherwise be readable by whoever runs the server. It also leaves one code path. |
| 4 | What may a member do? | **Owner** (invite, remove, delete the ledger) and **member** (read and edit everything). | A read-only role can come later as a server check. |
| 5 | Do daily cloud backups stay? | **Yes, unchanged.** | Sync spreads mistakes to every device within seconds. Backups are what undoes that. |
| 6 | Must self-hosters upgrade? | **No.** The app asks the server what it supports and hides sync if it can't. | Self-hosted servers are updated by hand. |

---

## 2. What exists today

| Piece | Where | What it means for sync |
| ----- | ----- | ---------------------- |
| All data in one blob | Web: `localStorage` `finio-storage` (persist v19). Android: one JSON file. | About 5 MB on the web. Sync's bookkeeping must live elsewhere. |
| Three-way merge by id | [`financeStorage.ts`](../web/src/store/financeStorage.ts): `mergeRows`, `mergeValue`, `mergeConcurrentState` | Already the right rule between two browser windows: whoever changed a row since the shared base wins, and an edit outlives a delete. Reuse it. Android has no counterpart yet. |
| Rows have no edit time | `createdAt` on some types only | Don't add clocks. Section 3 orders changes on the server. |
| Derived figures | `Account.balance`, EMIs, deposit values, refunds | Never sync them. Recompute after every merge. |
| Random ids | `generateId()`, `newId()` | Rows the app creates by itself would appear once per device. See 3.6. |
| Encrypted backup | [`backupCrypto.ts`](../web/src/utils/backupCrypto.ts), `BackupCrypto.kt`: PBKDF2-SHA256 600,000 → AES-256-GCM | Same primitives. The passphrase can wrap the sync key. |
| Server | PHP 8 + MySQL on shared cPanel hosting. No Redis, no WebSockets, no long-running process. | Polling only. Every route needs a `$rl(...)` bucket. |
| Sign-in | JWT with a `token_version` check on every request | Reuse. There is no notion of a device yet. |
| Validation | [`importValidation.ts`](../web/src/utils/importValidation.ts), `ImportValidation.kt` | Incoming rows need the same checks. Note that it **drops unknown keys** (see 3.7). |

---

## 3. F12: design

### 3.1 In one paragraph

Each ledger is a *space* on the server: a table of encrypted rows, one per record, latest version only.
The server gives every accepted write the next number in that space. A device remembers the last number it
has seen and, for each row, the version it last agreed on with the server (its *base*). To sync, it pulls
everything newer, three-way merges row by row, then pushes what differs from the base. If somebody else
wrote a row first, the server refuses that row and returns the current version, and the device merges again.
No device clock decides anything.

### 3.2 Alternatives considered

| Option | Verdict |
| ------ | ------- |
| Upload the whole file and merge it | Simplest, but megabytes per change, and two devices saving together keep retrying. |
| **Row per record, server-numbered, three-way merge** | **Recommended.** Small transfers, no clocks, reuses the existing merge, fits PHP and MySQL. |
| Append-only change log | Grows forever and needs compaction. The history isn't needed; backups cover it. |
| CRDT library (Automerge, Yjs) | No equal implementation on both clients, large bundles, and merging characters is no use for amounts. |

### 3.3 Server

New tables, to add to `schema.sql` with an upgrade note like the one for 3.5.0:

```sql
spaces         (id CHAR(36) PK, owner_id, kind ENUM('personal','household'), seq BIGINT, key_epoch INT,
                min_schema INT, purged_seq BIGINT, bytes_used BIGINT, created_at)
space_members  (space_id, user_id, role ENUM('owner','member'), wrapped_key TEXT, wrap_kind, joined_at,
                PRIMARY KEY (space_id, user_id))
space_rows     (space_id, row_key CHAR(43), seq BIGINT, key_epoch INT, iv, ciphertext MEDIUMBLOB,
                deleted TINYINT, updated_by, updated_at,
                PRIMARY KEY (space_id, row_key), UNIQUE KEY (space_id, seq))
space_invites  (id CHAR(36) PK, space_id, created_by, wrapped_key, expires_at, used_at)
user_keys      (user_id PK, public_key, wrapped_private_key, salt, iterations)
```

- **Numbering.** One transaction per push: `SELECT seq FROM spaces WHERE id = ? FOR UPDATE`, give each
  accepted row the next number, save the new `seq`, commit. The lock is what stops a reader seeing 12 before
  11 exists and then never fetching 11.
- **Row keys.** `row_key = base64url(HMAC-SHA256(space MAC key, collection + ":" + id))`. Default ids such
  as `cat-1` would otherwise show the server what a row is. The collection and real id go inside the
  ciphertext.
- **Tombstones** (deleted rows) stay 180 days. Purging raises `purged_seq`; a device asking from before it
  gets `410` and does a full pull.

| Method + path | Purpose | Limit (per user) |
| ------------- | ------- | ---------------- |
| `GET /capabilities` | `{ sync: 1, blobs: 0, … }`; public, so by IP. An older server answers 404: no sync | 60 / min |
| `GET /spaces`, `POST /spaces`, `DELETE /spaces/{id}` | List, create, delete (owner) | 60 / min, 5 / hour, 5 / hour |
| `GET /spaces/{id}/rows?since=&limit=` | Changes after a number, 500 at a time, plus the head number | 120 / min |
| `POST /spaces/{id}/rows` | `[{ rowKey, baseSeq, epoch, iv, ciphertext, deleted }]`, up to 500 rows or 1 MB. Answers `accepted` and `conflicts` (with the current rows) | 60 / min |
| `POST /spaces/{id}/invites`, `GET /invites/{id}`, `POST /invites/{id}/accept` | Sharing | 10 / hour, 20 / hour, 10 / hour |
| `GET` / `DELETE /spaces/{id}/members[/{userId}]` | See, remove, leave | 60 / min |
| `POST /spaces/{id}/rotate` | New key epoch, with the key wrapped for each remaining member | 5 / hour |
| `GET` / `PUT /user/keys` | Key pair and wrapped personal key | 30 / min |

- Check membership **inside** every handler, in one shared helper: a JWT only proves who somebody is.
  Answer 404, not 403, for a space they aren't in.
- Keep the double size check used for backups, and a quota per space (suggest 50 MB of rows).
- `AuthMiddleware` keeps working. "Sign out this device" would need a device table; it can wait.
- Deleting an account (`DELETE /user/me`) deletes personal spaces. If the user owns a household with other
  members, make them transfer or delete it first.

### 3.4 Client: finding what changed

**Don't add "dirty" flags to the store's actions.** There are too many, and one forgotten flag is a
silently lost change. Work it out instead: *pending changes = current state compared with the base*.

Per space, in IndexedDB on the web (`finio-sync`) and in one file on Android (`finio-sync.json`):

```
{ spaceId, epoch, lastSeq, linkId, base: { rowKey → { collection, id, json, seq } } }
```

The base roughly doubles stored data, so on the web it must not go in `localStorage`.

**The danger to design out.** A row in the base but not in the state reads as "deleted here". If the ledger
is lost (site data cleared, unreadable file, Reset to defaults) while the base survives, the device would
delete everything for everybody. Three guards, all required:

1. `linkId` is a random id kept both in the persisted ledger and in the sync file. If they differ or one is
   missing, throw the base away and pull from zero, as a new device would.
2. Never push deletions of more than 20 rows *and* a quarter of any collection without asking.
3. "Reset to defaults" and restoring a backup in replace mode ask first: *this device only* (stop syncing
   here) or *everyone*.

**One sync at a time.** Web: `navigator.locks.request('finio-sync', …)`, because every open tab would
otherwise sync. Android: one coroutine `Mutex` shared by the app and the worker.

**When to sync.** Two seconds after the last change, on opening or returning to the app, every 45 seconds
while visible, when the network returns, and before `processRecurring` runs. Android adds a WorkManager job.
Back off after failures and honour `Retry-After`.

### 3.5 Client: merging

Pull to the head number first, then apply everything in **one** store action. Applying page by page would
show transactions before their account exists.

For each pulled row: base = last agreed version, theirs = pulled, ours = current.

- Only one side changed: take that side.
- Both changed: merge field by field, in the groups below. If both changed the same group, **theirs** wins,
  because it was accepted first, and the row is noted in a small "changed by both" list the user can open.
- One side deleted, the other edited: the edit wins, as between two windows today.

| Fields that move together | Why |
| ------------------------- | --- |
| `type, amount, accountId, toAccountId, categoryId, splits, refundOf` on a transaction | Half of each would break the split sum or a transfer |
| `lastRunDate, occurrenceCount` on a rule | Take the pair that is further along |
| `principal, interestRate, tenureMonths, emi, rateChanges` on a loan | The schedule reads them as one |
| `deposit` on an account | Contract terms |
| `labels`, `clearedFor`, `investment.valuations` | Merge as sets (valuations by `date`) so nobody's addition is lost |

After applying, in this order: check rows with the import validators; fix references; dedupe; recompute
balances; `syncLoanRules`; rebuild reminders.

- **References.** If a transaction arrives for an account deleted here, or the other way round, bring the
  account back. Losing a payment is worse than an account that needs deleting twice. A missing category
  falls back to Miscellaneous.
- **Linked rows** (settlements, prepayments, goal contributions): if one side of a pair was deleted, delete
  the other, using the existing `removeLinkedRows`.
- **Budgets** are identified by `budgetScopeKey()` and snapshots by `periodKey`, not `id`. Build their row
  keys from those, so two devices creating "Food" meet on one row.
- **Undo** restores rows with their old ids. That becomes a new write over the tombstone, which is right.

### 3.6 Rows the app creates by itself

`processRecurring`, `processMaturities`, `captureNetWorthSnapshots` and automatic loan closing run on every
device. With random ids, rent due on the 1st would be posted once per phone.

- Give these rows **the same id everywhere**: UUIDv5 of a fixed Finio namespace and
  `rule:{ruleId}:{yyyy-MM-dd}`, `maturity:{accountId}:interest`, `maturity:{accountId}:payout`, and so on.
  Add one golden fixture for them. This is useful on its own and can ship first.
- For such an id **a tombstone wins over a new copy**, or a rent payment deleted on one phone returns from
  the other. This is the one exception to "an edit outlives a delete".
- Rows posted before the change keep their ids.
- The day is the device's local day. Two members in different time zones may disagree for a few hours; the
  shared id makes that harmless.

### 3.7 Versions

Users update at different times, so an old app will meet rows from a new one.

- Every encrypted row holds `{ s: <row schema>, c: <collection>, id, d: <row> }`.
- **Keep what you don't understand.** The validators drop unknown keys, which is right for a file but
  destroys a newer app's fields once the row is pushed back. The base keeps the raw JSON; before pushing,
  copy its unknown keys into the outgoing row. Test this with a made-up field.
- For a change old apps can't safely live with, raise the space's `min_schema`. Older apps then stop syncing
  and say "Update Finio to keep syncing". They keep working offline.

### 3.8 What is synced

| Synced | Not synced |
| ------ | ---------- |
| All 14 collections in a backup | `Account.balance`, `lastLocalBackupAt` |
| Per space: `monthStartDay`, `weekStartsOn`, `trackingMode` (they change the figures) | Per device: `theme`, `amoledDark`, `hideAmounts`, `userName`, `autoLocalBackup`, every `notify*`, `onboardedAt` |
| | App lock, unhide PIN, backup encryption, visual theme, payment inbox, unsaved drafts |

A settings row per space holds the three shared settings. Say in the UI that they apply to everyone.

### 3.9 Keys and sharing

```
passphrase ──PBKDF2──▶ user key ──wraps──▶ private key (P-256), personal space key
                                           household space key ◀──wrapped for each member's public key
space key ──HKDF──▶ encryption key (AES-256-GCM) + MAC key (row keys)
```

- **P-256 ECDH, not X25519.** `minSdk` is 26, and Android's own X25519 only arrived in API 31. P-256 is in
  WebCrypto and on every supported Android. HKDF is a few lines over HMAC on the JVM. Record test vectors as
  a golden fixture, as `backupCrypto` does.
- **Bind the context.** AES-GCM additional data = space id, row key, epoch and the deleted flag. Without it
  the server could swap two rows unnoticed.
- **Invite.** The link is `https://<app>/join#<inviteId>.<secret>`. Browsers never send the part after `#`,
  so the server can't read the secret. It unwraps the space key *and* authenticates the public keys both
  sides exchange, so a dishonest server can't slip in its own. One use, 24 hours, shown as a link and a QR
  code. Tell people to send it privately.
- **Removing a member.** The server refuses them at once. An owner's device then makes a new space key,
  wraps it for everyone left, and re-encrypts rows in the background (epoch + 1). Say plainly that they keep
  whatever their device already holds.
- **Forgotten passphrase.** Any device still signed in can set a new one. With no device left, the server
  copy is lost, as with backups today. Offer a recovery code at set-up.
- **What the server still sees:** who shares with whom, how many rows, their rough size, and when they
  change. The privacy policy must say so.
- Get this section reviewed separately before release (`/security-review` at least).

### 3.10 What the user sees

- **Settings → Cloud: "Sync this ledger".** Asks for the passphrase, or sets one. Shows "Up to date · 2
  minutes ago", "Syncing…", "Offline, 3 changes waiting" or what is wrong. No spinner over the app: every
  change is local first.
- **Second device with data of its own**: *Combine both* (merge), *Use the synced ledger* or *Not now*. It
  replaces `CloudConflictDialog` for sync users. Keep a safety copy first, as imports do, with Undo.
- **Household**: create, invite, members, leave. A ledger switcher sits in the page header once there is
  more than one.
- **Several ledgers on a device** means one persisted blob per space, and a store that can be re-pointed.
  Reminders, the widget, share targets and the payment inbox each need to know which ledger they mean:
  reminders cover all of them, the others use the last one opened.
- An optional "added by" on a transaction in a household. It lives in the synced envelope, not on
  `Transaction`, so backups don't change.

### 3.11 Phases

Each phase can be released on its own. Commit per phase.

| Phase | Contents | Done when |
| ----- | -------- | --------- |
| 0. Groundwork | Shared ids for automatic rows (3.6), field groups, a pure `mergeLedger(base, theirs, ours)` on both clients with fixtures | Fixtures pass on both; `financeStorage.ts` uses the same merge |
| 1. Server | Tables, routes, limits, quotas, purge | Tested against a real MySQL, including two pushes at once; upgrade note written |
| 2. Crypto | Key pair, wrapping, row encryption, remembered key | A row encrypted by either client opens on the other, from fixtures |
| 3. One person, several devices | Sync engine, set-up, status, second-device flow | The scenarios in 3.12 pass web ↔ phone |
| 4. Household | Invites, members, rotation, ledger switcher | The same scenarios pass with two accounts; a removed member gets nothing new |
| 5. Finish | Privacy policy, README, `SETUP_GUIDE.txt`, sync chapter in `spec/`, onboarding "I use Finio on another device" | Docs match the build |

Phase 0 changes logic already in use. Ship it first and alone.

### 3.12 Tests that matter

**Property test, on both clients.** Three simulated devices and a fake server; random adds, edits, deletes,
offline spells and lost replies; a fixed seed. After everyone syncs twice: all three states are identical,
every balance equals its recompute, no transfer is half there, every split adds up. This one test finds more
than all the hand-written ones, so write it in phase 0 beside the merge.

**Scenarios to run live**

1. Edit the amount on one device and the note on another while both are offline. Both changes survive.
2. Delete on one, edit on the other. The edit survives.
3. Rent falls due while both are offline. It is posted once.
4. Delete an account on one device while adding a transaction to it on the other.
5. Clear the browser's site data, sign in again. Nothing is deleted anywhere.
6. Reset to defaults and restore a backup, on "this device" and on "everyone".
7. Kill the app mid-push. No duplicates.
8. 10,000 transactions on first sync, on a slow connection.
9. An older app and a newer one on the same ledger.
10. Change the password (`token_version`) and the passphrase while another device is offline.

### 3.13 Traps

- `max_allowed_packet` on shared hosting can be as low as 1 MB. Keep pushes under it.
- `set()` on the web can fail when storage is full (`useStorageStatus`). If the ledger didn't save, don't
  advance `lastSeq`.
- The service worker can't read `localStorage`, so there is no background sync on the web.
- `importData`, `resetToDefaults`, `withUndo` and cross-window reloads all change the state in bulk. The
  comparison in 3.4 covers them, but test each.
- On Android, workers must `awaitHydrated()` first.
- The comparison runs often. Both stores replace arrays immutably, so skip a collection whose reference
  hasn't changed.

---

## 4. F9: receipt photos

**Asked for by** Actual Budget users: [actual#530](https://github.com/actualbudget/actual/issues/530),
about 220 votes when checked for the report.

### Data

```ts
// Transaction
attachments?: {
  id: string;         // random; also the blob's name
  mime: 'image/jpeg' | 'image/webp' | 'application/pdf';
  size: number;       // bytes, unencrypted
  width?: number; height?: number;
  addedAt: string;
}[];
```

Up to 5 per transaction. **The bytes never go in the ledger, `localStorage` or the backup JSON**: one photo
as base64 is larger than a year of transactions, and backups are capped at 10 MB. The list above syncs with
its row; merge it as a set by `id`.

| Where | How |
| ----- | --- |
| Web | IndexedDB `finio-attachments`. Call `navigator.storage.persist()` on the first photo and handle a full disk. |
| Android | `filesDir/attachments/<id>`. Camera through `ACTION_IMAGE_CAPTURE` and the existing FileProvider, so no camera permission; the photo picker for existing pictures. Wrap both in `launchPicker` / `PickerPause`, or "Lock immediately" interrupts them. |
| Cloud | `PUT` / `GET` / `DELETE /spaces/{id}/blobs/{blobId}`, stored as files beside backups, encrypted with the space key and the blob id as additional data. Suggest 5 MB a file and 250 MB a space. |

### Rules

- Shrink to 1600 px on the long side, JPEG quality about 0.8 (roughly 200–400 KB). Re-encoding also removes
  EXIF, which holds **where the photo was taken**. PDFs are kept as they are.
- Upload on Wi-Fi by default on Android. Download on opening, then keep. A transaction whose photo isn't
  here yet shows "On another device" rather than a broken picture.
- Deleting a transaction or photo must not delete the bytes at once, because of Undo. At start-up, remove
  files no transaction refers to that are over 30 days old, here and on the server. The server can't work
  that out itself.
- Duplicates, templates, recurring rules and CSV exports don't carry attachments. A split keeps them on the
  whole transaction.
- "Hide amounts" hides thumbnails, because receipts show amounts. The app lock already covers them.
- **Backup with photos**: a second export, `finio-backup-YYYY-MM-DD.zip`, holding the normal JSON and an
  `attachments/` folder, without compression. `statementFile.ts` and `StatementFile.kt` can already read zip
  entries. The plain JSON stays the default and says how many photos it leaves out.

**Done when** a photo added on the phone opens on the web after a sync, the server's copy is unreadable, a
zip export restores on the other client, and deleting then undoing loses nothing.

Without sync, F9 could ship for one device only. The zip export would then be the only copy of the photos,
which is why it comes second.

---

## 5. F10: subcategories and account groups

**Asked for by** Actual Budget users: subcategories
([actual#1320](https://github.com/actualbudget/actual/issues/1320), about 350 votes) and account groups
([actual#1683](https://github.com/actualbudget/actual/issues/1683), about 150). The two are independent; do
subcategories first.

### Subcategories

`Category.parentId?: string`. **One level only**: a child can't have children.

| Rule | Decision |
| ---- | -------- |
| What a transaction can use | A parent or a child. "Food" on its own stays valid. |
| Type | A child takes its parent's `type`. Changing the parent changes the children. |
| Totals | A parent's figure includes its children. Lists show parents, and a tap opens the split, with "Food (general)" for what sits on the parent itself. |
| Budgets | A budget on a parent counts its children. A child can have its own as well; both count, and the screen says so. |
| Filters | Choosing a parent includes its children. |
| Merchant memory, templates, rules, splits | Store the exact category chosen. |
| Deleting a parent | Ask: move its children and transactions to another category, or make the children top-level. |
| Bad data on import | An unknown parent, a loop or a second level makes the category top-level. The row is never dropped. |

**Where to change it.** Add `categoryRollup(categories)` (id → top-level id) beside
`transactionCategoryAmounts()` in `calculations.ts` and make every total go through it. These read
`categoryId` today and need checking:

- `utils/`: `calculations`, `analytics`, `billCalendar`, `entryDefaults`, `forecast`, `importValidation`,
  `insights`, `notificationSchedule`, `statementImport`
- `pages/`: `AddLoan`, `AddTransaction`, `Budgets`, `Dashboard`, `Debts`, `ImportStatement`,
  `MatchStatement`, `Recurring`, `Templates`, `Transactions`, `YearInReview`
- `components/`: `CashFlowForecast`, `InsightsFeed`, `PeriodComparison`, `SpendingDonut`,
  `TransactionItem`, `Layout`, `ReconcileAccountDialog`
- `store/useFinanceStore.ts`, `data/sampleData.ts`, and the Android file of the same name for each

The picker shows the most used categories first (`frequentCategoryIds`), then groups the rest under their
parents. Turn none of the built-in categories into children; people have history on them.

### Account groups

A new collection `accountGroups: { id, name, order }[]` and `Account.groupId?`.

- Accounts are grouped by type today. Once a user makes a group, that group is shown first and the rest stay
  by type.
- A group's total uses `accountDisplayValue()` and takes off what is owed on cards.
- Deleting a group ungroups its accounts, never deletes them. An unknown `groupId` is dropped on import.
- A new collection touches the store, `collectBackupPayload`, both validators, `UNDO_KEYS` / `UndoPlan`,
  `sampleData`, the sync collection list and the fixtures.

### Format

Bump `BACKUP_SCHEMA_VERSION` to 3 and the persisted store version. An app that only knows version 2 reads
the file with every category at the top level and every total still right, so the warning is enough. Under
sync, 3.7 stops an old app erasing `parentId`; that rule is why F10 waits for F12.

**Done when** the category fixtures cover roll-ups, budgets on both levels and bad parents, both clients
agree, and a version 2 app opens a version 3 file without losing money.

---

## 6. Starting the session

Suggested first message:

> Read docs/sync-receipts-subcategories.md, starting with "If this is picked up again". Settle the scope with
> me, then the decisions in section 1 that still apply, before building anything.

Working rules that held for A–F and still apply:

- Web is the reference; port function for function to Android in the same change.
- A persisted field means `spec/backup-format.md`, both validators and the fixtures together.
- `cd web && npm run gen:fixtures`, `npx tsc -b`, `npm test`; then
  `./gradlew :core:test :app:testDebugUnitTest :app:assembleDebug` from `android/`.
- Test Android on the connected USB phone first, the emulator only if there is none.
- Database changes need an upgrade note in `schema.sql` and `SETUP_GUIDE.txt`: servers are updated by hand,
  and the SQL has to run before the new PHP files go up.
- Commit and push only when asked.

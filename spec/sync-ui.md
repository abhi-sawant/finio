# Sync: what the user sees

The one UI contract for both apps. Behaviour is in [sync.md](sync.md); this file says which screen shows
what, with the exact words. Both apps use these strings unchanged (straight apostrophes). `{n}` is a number;
every counted string has a singular for 1 ("1 change waiting").

One name for each thing: **sync**, **passphrase** (never "key" or "password" for it), **synced data** (the
copy on the server), **record** (a row of any kind).

## 1. Where it lives

No new route. Everything is in **Settings → Backup & sync** (`/settings/backup`), in a **Sync** section at
the top, above **Cloud backup** and **On this device** (section 6), built from the existing parts (settings
rows in one card, `SecretDialogShell`, `FinioDialog`, `useConfirm`, toasts). Sync runs from the app layer, never from a screen, so leaving a screen never stops it.

| # | Screen | New or changed |
| - | ------ | -------------- |
| 1 | Sync section (Backup & sync) | new |
| 2 | Turn on sync dialog | new |
| 3 | Enter passphrase dialog | new |
| 4 | This device has its own data dialog (two steps) | new |
| 5 | Delete on other devices dialog | new |
| 6 | Record list dialog (changed on both devices; too large) | new |
| 7 | Change passphrase and Reset sync dialogs | new (Change passphrase replaces the backup one while sync is on) |
| 8 | This device or every device dialog | new |
| 9 | Delete readable backups confirm | new |
| 10 | Onboarding: I use Finio on another device | new step |
| 11 | Backup & sync, Profile & preferences, backup unlock prompt, sign out, delete account, privacy policy | wording and rules |

### Is sync available?

`GET /capabilities`, asked when the Backup & sync page or the onboarding name step opens: **yes**
(`sync: 1`), **no** (`404`), or **unknown** (no answer, any other error). A yes or no is remembered per server
address (outside `Settings`); unknown keeps the last one.

| Availability | Sync off on this device | Sync on |
| ------------ | ----------------------- | ------- |
| yes | section shown | section shown |
| no | section hidden | section shown: status *This server doesn't support sync.* and **Turn off on this device** only |
| unknown, never answered | section hidden | section shown, normal |

"Sync on" means the engine's `status().on`, or a result that only a linked device gets (section 3).
Before showing `removed`, ask `/capabilities` again: on **no**, show the server message instead.

## 2. The Sync section

Heading **Sync**, with this line under it in every state: *Each change is sent within seconds, so your devices
stay the same. Only the latest version is kept.*

**Signed out** (availability yes): one row, **Sync between your devices**, subtitle *Sign in to use sync.*
Opens sign-in.

**Signed in, off:** one row, **Turn on sync**, subtitle *Keep your devices up to date. Always encrypted.*
While it reads `GET /sync` the subtitle is *Checking…*. No synced data: dialog 2. Otherwise: dialog 3.
A failed read is an error toast and nothing opens.

**On:** rows in this order.

| Row | Shown when | Does |
| --- | ---------- | ---- |
| Status line (title), with a second line where given below | always | not tappable |
| The state's action button | the state has one | |
| **Sync now** | state is normal, offline or failed (`storage`, `413`, `429`, `retry`, other errors) | one sync now, skipping the wait |
| **Changed on both devices**, subtitle *{n} records* | `conflicts` is not empty | dialog 6 |
| **Too large to sync**, subtitle *{n} records stay on this device only.* | last `ok` had `tooLarge` | dialog 6 |
| **Change passphrase** | normal, offline or failed | dialog 7 |
| **Turn off on this device** | always | confirm below |
| **Reset sync** (destructive) | normal, offline or failed | dialog 7 |

**Turn off confirm:** title *Turn off sync on this device?*; description *Your data stays on this device. Your
other devices keep syncing, and the synced data stays on the server.* When changes are waiting, add first:
*{n} changes haven't synced yet.* Button **Turn off**. Then `turnOff()`; toast *Sync is off on this device*.

The Backup & sync row on the Settings index reads *Sync needs your attention* while a state with "attention"
below holds. Otherwise it joins with " · " whichever apply: *Sync on*, *Last backup {date}*; with neither,
*Export, import, restore*.

## 3. Status line and states

First match wins. `{ago}`: *just now* (under 1 minute), *{n} min ago* (under 1 hour), *{n} hr ago* (under
24 hours), else `formatShortDate` and time. It is refreshed each minute.

| State (from) | Title | Second line | Button | Attention |
| ------------ | ----- | ----------- | ------ | --------- |
| run in progress | *Syncing…* | | | |
| server has no sync | *This server doesn't support sync.* | | | |
| session expired (`401`) | *Sync paused. Your session expired.* | | **Sign in again** | yes |
| `join` | *Choose what to keep on this device* | *Nothing is synced until you choose.* | **Choose** (dialog 4) | yes |
| `confirmDeletions` | *Waiting for your answer* | *{n} deletions haven't synced.* | **Review** (dialog 5) | yes |
| `locked` | *Enter your passphrase to sync* | | **Enter passphrase** (dialog 3) | yes |
| `keyChanged` | *Sync was reset on another device* | *Enter the new passphrase.* | **Enter passphrase** | yes |
| `removed` | *The synced data was deleted* | *Sync is paused. Nothing on this device changed.* | **Turn on again** (dialog 2) | yes |
| `update` | *Update Finio to keep syncing* | *Your data is safe on this device.* | web **Reload**; Android none (the update dialog handles it) | yes |
| `storage` | *Couldn't save on this device* | *Free up some space, then tap Sync now.* | | yes |
| `413` | *Sync storage is full* | *{n} changes waiting* | | yes |
| offline (device offline, or no answer) | *Offline* or *Offline, {n} changes waiting* | *Last synced {ago}* | | |
| `429` | *Waiting to sync* | *The server is busy. Trying again soon.* | | |
| `retry`, `5xx`, anything else thrown | *Couldn't sync* | *Trying again soon. {n} changes waiting.* (no second sentence at 0) | | |
| `ok` or idle, pending > 0 | *{n} changes waiting* | *Last synced {ago}* | | |
| `ok` or idle | *Up to date · {ago}* | | | |
| on, never synced | *Not synced yet* | | | |

Silent results: `off` and `signedOut` (show the off or signed-out rows), `aborted` (nothing), `exists`
(open dialog 3 with the text in section 5). `ok` with `changed` shows no toast.

**Attention toast.** When an automatic run first enters an attention state (once per state per app start),
toast *Sync needs your attention* with action **Open** (to Backup & sync). Automatic runs never open a
dialog. Not shown while that page is open. Toasts and dialogs wait for the app lock and onboarding.

The last result is kept in memory; nothing about sync goes into `Settings` or a backup.

## 4. When sync runs

Only signed in. At app start call `sync()` once (with sync never turned on it answers `off` without a
request). After that only while the device is linked or waiting on a choice.

| Trigger | Rule |
| ------- | ---- |
| Change | 2 s after the last ledger change (debounced) |
| Timer | 45 s after the last run ended, while visible |
| Return | app or tab becomes visible |
| Reconnect | the network comes back; also clears the failure count |
| **Sync now** | at once |
| Android worker | every 15 minutes with a network; no notification, no dialog |

- One run at a time; triggers during a run queue at most one more.
- **Failure** = a thrown error (except `401`), `retry`, `storage` or `413`. Wait `retryDelay(failures,
  status)`: 5 s doubling to 5 min, at least 60 s after `429`. Change and timer triggers wait it out; return,
  reconnect and Sync now do not (after `429` only Sync now). `ok` clears the count.
- `join`, `locked`, `keyChanged`, `removed`, `update`: no change or timer runs; only app start, return,
  reconnect and Sync now.
- `confirmDeletions`: normal triggers (other devices' changes still arrive).
- `401`: nothing until signed in again. `update`: also runs after an app update.
- If `setUp`, `unlock`, `join` or `resetSync` throws, read `status().on` again: the device may already be
  linked, and then the section shows the on rows.

## 5. Flows

While a dialog is working its buttons are disabled, the main one reads as given, and it can't be dismissed.
Errors show in the dialog (`SecretDialogError`). No answer from the server: *Can't reach the Finio server.
Check your connection and try again.* `429`: *Too many tries. Wait a little and try again.* Other errors:
the server's message, else *Something went wrong. Please try again.*

### 2. Turn on sync

Title **Turn on sync**. Button **Turn on sync** (working: **Turning on…**).

- **Backup encryption on** (and not flagged "passphrase changed", section 6): one field *Backup passphrase*. Text: *Sync uses your backup passphrase. It is
  never sent to the server.* Checked against the stored verifier; wrong: *Incorrect passphrase*.
- **Off:** fields *Passphrase* and *Confirm passphrase*. Text: *Choose a passphrase. You need it on every
  device, and it can't be recovered if you forget it.* Under 8 characters: *Use at least 8 characters*.
  Different: *Those didn't match. Try again.* A ticked box **Also encrypt cloud backups with it**. If the
  account's latest backup is already encrypted, add: *Your cloud backups are encrypted. Use the same
  passphrase to have one for both.*

On `ok`: toast *Sync is on*, then, if the box was ticked: set backup encryption to this passphrase and upload
a backup (a cloud conflict opens its own dialog, and then skip the rest). After an upload, fetch each older
backup in the list and count the readable ones. If any, confirm 9: title *Delete readable backups?*;
description *{n} older backups on the server are not encrypted. Delete them?*; buttons **Delete** and
**Keep**. A failure here is a toast *Couldn't delete the readable backups*; sync stays on.

If the first sync fails or does not end in `ok` but sync is on (`status().on`), a ticked box still counts:
set backup encryption to this passphrase without asking the server, so that no later backup goes up
readable (a failure is the toast *Couldn't encrypt your cloud backups*).

On `exists`: switch to dialog 3 with *Sync is already set up for this account. Enter its passphrase.*

### 3. Enter passphrase

Used to add a device, after `locked`, `keyChanged`, and after a passphrase change elsewhere. Title **Enter
your passphrase**. Field *Passphrase*. Text: *Enter the passphrase you chose when you turned on sync.* (after
`keyChanged` or a change: *Enter the new passphrase.*). Button **Continue** (working: **Checking…**, then
**Syncing…**). Wrong: *Incorrect passphrase*.

Under the field, a text button **Forgot passphrase?** shows: *On a device that is still syncing, open
Settings, Backup & sync and choose Reset sync. If no device is syncing, you can only delete the cloud account,
which also deletes its backups.*

Result `join` opens dialog 4; `removed` closes it and shows that state; `ok` toasts *Sync is on*.

**After any success here:** if backup encryption is on, or the account's latest backup is encrypted, set
backup encryption to this passphrase and clear the "passphrase changed" flag (section 6).

### 4. This device has its own data

Shown for `join`. Backdrop taps do nothing; Escape or Back means **Not now**.

Step 1. Title **This device has its own data**. Text: *Choose what to do with it.*
- **Use the synced data** (primary), note: *Recommended. What is on this device is replaced. A copy is kept,
  and you can undo from Backup & sync.*
- **Combine both** (secondary) goes to step 2.
- **Not now** (ghost): `turnOff()`; sync stays off on this device.

Step 2. Title **Combine both**. A table of record types (import preview names, types with a zero on both
sides left out) with columns *This device* and *Synced data*. Text: *Nothing is removed. Accounts with the
same name stay separate.* When `duplicates` > 0, a warning line: *{n} transactions on this device look like
ones already synced. They will appear twice.* Buttons **Combine** and **Back**.

Working: **Syncing…**. On `ok`: close, toast *Sync is on*. Then, for either choice, mark this device as linked
to the cloud backups (`markCloudLinked`), so the first backup does not ask about the account's existing one.
A failed safety copy replaces nothing: *Couldn't keep a copy of your data, so nothing was replaced.*

**Editing something that has gone.** An edit screen (account, transaction, template, loan) knows it is an
edit from what it was opened on, not from whether the row is still there. If a sync removed the row, saving
writes nothing, closes the screen and says *This was deleted elsewhere, so nothing was saved*.

### 5. Delete on other devices

Title **Delete on your other devices too?** Text: *{n} records were deleted on this device: {types}. Nothing
has been deleted anywhere else yet.* `{types}` is the `collections` as import preview names in lower case,
joined with commas and "and". Buttons **Delete everywhere** (destructive; `confirmDeletions('delete', keys)`
with the `keys` of the answer this dialog was opened from),
**Bring them back** (`'restore'`), **Not now** (closes; the state stays). Toasts: *Deletions synced* or
*Records brought back*.

### 6. Record lists

- Title **Changed on both devices**. Text: *The same detail was changed on two devices. The change that
  synced first was kept. Check these.*
- Title **Too large to sync**. Text: *These are too big to sync and stay on this device. Shorten their notes,
  then sync again.*

One row per record, newest first: name, then type and `formatShortDate(at)` (no date for too large). Name:
transaction: note, else merchant, else category, then amount (honours hidden amounts); account, category,
label, goal, person, loan, template: its name; recurring: note, else category; budget: its category or label
name, else *Overall*; goal contribution, debt entry, loan prepayment: the goal, person or loan name; net worth
snapshot: its month; settings: *Shared settings*. Missing: *Deleted record*. A tap closes the dialog and opens
the transaction editor or the account page; other types open their list page. No clear button: the list keeps
the latest 50.

### 7. Change passphrase, Reset sync

While sync is on, **Change passphrase** under Sync and under Cloud backup open the same dialog. Fields *Current
passphrase*, *New passphrase*, *Confirm new passphrase*. Text: *Your other devices will ask for the new
passphrase before they back up again. Devices already syncing keep syncing. To stop them, use Reset sync.*
Button **Change passphrase** (working: **Changing…**). Errors: *Incorrect passphrase*; `409`: *The passphrase
was just changed on another device. Try again with that one.*; no answer: *Couldn't confirm the change. If the
current passphrase stops working, use the new one.* On success, if backup encryption is on, set it to the new
passphrase (never turn it on). Toast *Passphrase changed*.

**Reset sync.** Title **Reset sync**. Text: *The synced data is deleted and made again from this device, with
a new passphrase. Your other devices stop syncing until you enter it on them. Use this if you forgot your
passphrase, or to shut out a device.* Fields *New passphrase*, *Confirm passphrase*. Button **Reset sync**
(destructive; working: **Resetting…**). On `ok`: if backup encryption is on, set it to the new passphrase;
toast *Sync was reset*. Older backups still need the old one.
- `join`: close and open dialog 4; nothing was deleted.
- `keyChanged`, `locked`, `update`, `storage`: close and show that state; nothing was deleted.
- Throws and `status().on` is now false: *The old synced data was deleted, but sync couldn't be turned on
  again. Turn on sync to finish.*
- Changing a lost device's access also needs **Change password** (signs other devices out).

### 8. This device or every device

Asked, with sync on, before: **Reset to defaults** (after its existing confirm), **Replace everything** in
the import preview (file, cloud, history, conflict dialog), and **Undo last import** (also the undo of *Use
the synced data*; after its existing confirm). **Merge with existing data** never asks.

Title **Where should this apply?** Text: *Sync is on, so this can change your other devices too. Finio may ask
once more before many records are deleted there.* Buttons:
- **This device only**, note *Turns off sync here first.*: `await turnOff()`, then do the action.
- **Every device**: do the action; it syncs as ordinary changes.
- **Cancel**: nothing happens.

With sync off, all three flows are exactly as today.

## 6. Changes to existing screens

**Passphrase changed elsewhere.** A persisted flag beside the backup encryption config (never in
`Settings`), set when the engine calls `passphraseChanged()` or returns `keyChanged`, only while backup
encryption is on. While set: no backup is uploaded; Backup & sync shows the locked row as **Cloud backup
locked**, *Your passphrase was changed on another device. Enter the new one.*; every action that would ask for
the old backup passphrase (back up, change, turn off, the daily unlock prompt) opens dialog 3 instead, which
checks against the synced data. If there is no synced data any more, it opens **Set a backup passphrase**
instead. Restoring an old backup still asks for that backup's own passphrase.

If sync is off on this device, dialog 3 there only checks the passphrase (unwrap `wrappedKey` from
`GET /sync`) and sets the backup passphrase. **Never call `unlock()` with sync off** for this: it would start
joining.

The daily unlock prompt never opens over a sync dialog.

**Backup & sync** has three headed sections, each with one line saying what it is for, so sync and backup are
not taken for each other:

| Heading | Line | Holds |
| ------- | ---- | ----- |
| **Sync** | *Each change is sent within seconds, so your devices stay the same. Only the latest version is kept.* | section 2 |
| **Cloud backup** (signed in only) | *A full copy saved about once a day, so you can go back to an earlier day.* | **Back up now** (*Last backup: {date}, {time}*, or *No backup from this device yet*), **Restore from cloud**, **Backup history**, **Encrypt cloud backups** |
| **On this device** | *Backup files you keep yourself, and tools for the data on this device.* | daily backup file, backup folder, export, import, undo last import, reconcile, reset |

**Backup & sync, sync on:**
- Turning encryption on asks for one field, *Sync passphrase*, with the text *Backups use the same passphrase
  as sync.*, checked against the synced data.
- The turn-off text ends with *Sync stays encrypted.*

**Profile & preferences, sync on:** **Month starts on**, **Week starts on** and **Transactions only** each
add the line *Applies to every synced device.*

**Sign out, sync on:** description *Your finance data stays on this device. Cloud backup and sync stop here.*
plus, when changes are waiting, *{n} changes haven't synced yet.* Order: `turnOff()`, then clear the sign-in.
Sync off: unchanged.

**Delete cloud account:** when the account has synced data (sync on here, or `GET /sync` finds it), the
description is *Your account, every backup and the synced data on the server will be permanently deleted.
This cannot be undone. Finance data on this device is not affected.* and the toast *Cloud account, backups and
synced data permanently deleted*. Order: delete on the server, `turnOff()`, clear the sign-in.

### Onboarding

On the name step, under **I have a backup**, when availability is yes: a ghost button **I use Finio on another
device**. It opens a step (no progress bar), title **Get your data**, text *Sign in, then enter your
passphrase. Your data downloads to this device.*

- Signed out: button **Sign in to the cloud**. Remember that this step was chosen (web: `sessionStorage`;
  Android: saved state), so signing in comes back here, not to the restore step.
- Signed in: button **Continue** reads `GET /sync`. Synced data: the passphrase field of dialog 3 (same
  button, errors and **Forgot passphrase?**). None: *Sync isn't turned on for this account. Turn it on under
  Settings, Backup & sync on your other device, then try again.* with **Try again**.
- **Back** returns to the name step.

On `ok`: set `userName` (typed name, else the signed-in account's name, else "there") and `onboardedAt`
only. **Never write `trackingMode`,
`monthStartDay` or `weekStartsOn`**: they came from the synced data. Then mark the device linked to the cloud
and apply "after any success" from dialog 3. No account is created. A run that fails stays on this step with
the error; `update` shows *Update Finio to keep syncing*.

## 7. Privacy policy

Both apps. Date: *24 December 2026*.

- Section 2 intro: *Cloud backup and sync are optional. If you register for them, we collect:* and a new
  bullet: *Sync data. If you turn on sync, each record is encrypted on your device before it is sent, and we
  cannot read it. We can see how many encrypted records there are, their size and when they change. We also
  keep your sync key, locked with your passphrase, which we never receive.*
- Section 4: *…and storing, restoring and syncing your data.*
- Section 5, new paragraph: *Synced data is kept until you delete your account. Reset sync replaces it.
  Turning sync off on a device does not delete it. The marks left by deleted records are kept for at least 180 days and removed at a later sync.* The account sentence becomes *Deleting your account immediately and permanently deletes every backup
  and all synced data tied to it.*
- Section 6, Erasure: *…your account record, every backup and all synced data on the server.* Objection:
  *stop using cloud backup or sync at any time…*
- Section 7, add: *Sync is always end-to-end encrypted. A device with sync on keeps the key, so it can sync
  without asking; the passphrase itself is never stored.*

# Sync between one person's devices

The contract between the web app, the Android app and the backend. Where it differs from
[the plan](../docs/sync-receipts-subcategories.md), this file wins. Web is the reference; Android ports it
function for function, and `spec/fixtures/sync*.json` keep them identical.

Sync is optional, per device, needs a cloud account, is always encrypted, and leaves daily backups as they
are. Schema number of this document: `SYNC_SCHEMA = 1`. Screens, wording and when a sync runs are in
[sync-ui.md](sync-ui.md).

## 1. Records

A *record* is one row of one collection: `(collection, identity, data)`.

| Collection | Identity |
| ---------- | -------- |
| `accounts`, `transactions`, `categories`, `labels`, `recurring`, `templates`, `goals`, `goalContributions`, `people`, `debtEntries`, `loans`, `loanPrepayments` | `id` |
| `budgets` | `budgetScopeKey(budget)` |
| `netWorthSnapshots` | `periodKey` |
| `settings` | the string `shared`: one record `{ monthStartDay, weekStartsOn, trackingMode }` |

`data` is the row as stored, except that an account never carries `balance`. No other setting, and nothing
outside the backup payload, is ever synced. If two rows of a collection share an identity, the last one wins
and the others are removed.

**Place (`pos`).** The data of a pushed `categories`, `labels`, `accounts`, `people`, `goals`, `loans`,
`recurring`, `budgets` or `templates` row carries `pos`, a number. A row with no base entry gets one more than
the highest `pos` the base holds in that collection (0 without one), in the order of the ledger. It then
keeps it: `pos` is never part of the ledger or of the canonical form, so order alone never makes a row
pending. Where new rows are applied, they go in by `createdAt` (ascending; descending for the collections the
store keeps newest first: transactions, goal contributions, debt entries, loan prepayments), then by `pos`.
On the first pull of a join, categories and labels, built-in ones included, are also rearranged by `pos`;
rows without one keep their order, after the others.

`extra`: top-level keys of a pulled row that this app version does not know (each app keeps an explicit list
of known keys per collection). They are remembered and copied back when the row is pushed; a current value
always wins over `extra`.

**Canonical form** (only for comparing, never sent): JSON with object keys sorted at every level, keys whose
value is `null` or an empty array removed, numbers written as `JSON.stringify` writes them.

## 2. Shared ids for rows the app creates by itself

`sharedId(name) = UUIDv5(namespace 8f6e2c1a-4b7d-4e0a-9c35-2d1f6a8b9e47, name)` (SHA-1, RFC 4122). Used
whether or not sync is on. `date` is the occurrence's day in India (UTC+05:30), `yyyy-MM-dd`, whatever the
device's time zone.

| Row | Name |
| --- | ---- |
| Transaction posted by a rule | `rule:{ruleId}:{date}` |
| Goal contribution posted with it | `rule-contribution:{ruleId}:{date}` |
| Deposit interest | `maturity:{accountId}:interest` |
| Deposit payout | `maturity:{accountId}:payout` |
| Net-worth snapshot | `snapshot:{periodKey}` |

A generator never adds a row whose id is already there (and then applies no balance change for it); the rule
still advances. An id is *shared* when it is a UUID whose version digit (character 15) is `5`. Ids made by
hand stay random (version 4). Rows posted earlier keep their ids.

## 3. Base and pending changes

Each device keeps, apart from the ledger (web: IndexedDB `finio-sync`; Android: `finio-sync.json`):

```
{ userId, keyId, keyVersion, linkId, gen, lastSeq, schema,
  base: { "{c}:{id}" → { c, id, seq, deleted, data, local, with?, held? } },
  outbox: { "{c}:{id}" → { deleted, data, local } },   // pushed, no answer yet
  incoming: { gen, rows, head } | null,                // pulled, being applied
  conflicts: [ { c, id, at } ],                        // newest first, at most 50
  app,                                                 // app version that last synced
  rekeyed?, joining?, syncedAt?                        // see Resync and Link guard; for the status line
}
```

The base is keyed by collection and identity, so it survives a change of keys. `data` is the record as last
agreed with the server, raw, including unknown keys; `local` is the canonical form of that record as *this*
app holds it after validation. Both are kept after a deletion, so a record can be revived. `held: true` marks
a pulled record this version cannot apply: it is never pushed or read as deleted.

**Pending** = the ledger compared with the base. A record is pending when its canonical data differs from
`local`, when it has no base entry, or when a live base entry (not `deleted`, not `held`) has no record in
the ledger (a deletion). A record with a live entry at `seq` 0 is pending whatever its data (the server does
not have it). There are no dirty flags.

**Journals** close the gaps a crash or a lost reply leaves. Before a push the `outbox` is saved; it is
cleared per record by a definite answer. A pulled record equal to its outbox entry becomes its base entry
first and is then merged. So does a pulled tombstone whose outbox entry is live, when there is no base entry
(or a deleted one with a lower `seq`): a row sent as new, or revived, can only have been deleted by someone who
got it, and would otherwise come back. This does not apply to names other devices can make themselves:
settings, budgets, snapshots, shared ids and built-in category and label ids. Before applying a pull, `incoming` is saved (with the `gen` the ledger will get); if
it is still there at the next sync and the ledger's `gen` has reached it, it is folded into the base,
otherwise dropped.

**Link guard.** The ledger persists `syncLink: { linkId, gen }` (never in a backup, kept by import). If the
base's `userId` is not the signed-in user, the ledger has no `syncLink`, its `linkId` differs, or its `gen`
is lower than the base's (an older copy of the ledger came back), the base cannot be trusted: it is thrown
away and the device **joins again** (section 8: it is asked what to do if it has data of its own). So does a
device that died after linking but before the first pull of its join reached the ledger (the sync file says
`joining` until then): a plain sync would combine, whatever the user had chosen. `gen` goes
up by one each time a sync changes the ledger or gets a push accepted, and the ledger is saved before the
base.

**Resync** keeps the base, sets `lastSeq = 0` and pulls everything. It happens when the server answers
`410`, when `keyId` changed and the user entered the passphrase, and when the app's sync schema or version
changed (held records are then read again). Any pull that starts at 0 returns every row, so it is
authoritative: a live base entry with `seq > 0` that it did not return is treated as a pulled tombstone and
merged by 4.1.

A new `keyId` is the exception (`rekeyed` is set until that pull is applied, also when it returns no rows: a
new copy that is still empty says nothing). The new copy was filled from one
device, which may never have seen rows this one had already sent to the old copy, so missing does not mean
deleted. Before the merge, base entries whose key was not returned are dropped if the ledger still has the
row (it is pushed again), and kept at `seq` 0 if it does not (the deletion made here still stands). The outbox
is kept. A deletion can be undone this way, when the device that reset had not seen it; no row is lost.

If the server's `seq` is lower than `lastSeq` or than any base entry's `seq` (a database restored from a dump),
the base and outbox are dropped and the device combines again, which deletes nothing. Not checked while
`rekeyed`.

**Deletion guard.** If, in any one collection, a push would delete more than 20 records *and* more than a
quarter of the records the base holds live there, nothing is pushed until the user chooses *Delete everywhere* or
*Bring them back* (drop those base entries, set `lastSeq` = 0). *Delete everywhere* approves the deletions that
were waiting when the question was asked and no others: later ones are counted by the guard again.

## 4. Merging

Pure function, identical on both apps:

```
mergeSync(current: records, base, pulled: records-with-seq) → { upserts, removals, base, conflicts }
```

All pages are pulled first, then applied in **one** store action against the ledger as it is at that moment.
A row pulled twice counts once, at its highest `seq`. For each pulled record, with B = base entry, O =
current data, T = pulled data or a tombstone:

### 4.1 With a base entry
- O unchanged from B: take T (upsert, or remove).
- T equal to B: keep O (it stays pending).
- O equals T (both deleted, or same data): nothing to change.
- One side deleted, the other changed: **the change wins**. Fields a generator writes by itself do not count
  as a change here: `lastRunDate`, `occurrenceCount`, `pausedAt`, `maxOccurrences`, `amount` of rules;
  `closedAt` of loans; `archivedAt` and `deposit.maturedAt` of accounts. When a rule's deletion wins, rows it
  posted that were never synced (shared id, no base entry, `recurringId` = that rule), and their
  contributions, are removed too. A rule that comes back from a deletion, by this bullet or by being pulled
  live again after it, keeps the further position (4.3) of the row, the base entry and the tombstone, so that
  it does not post again what it has posted (the tombstone's data: 4.4).
- Both changed: merge field by field (4.3).

"Never sent" below means a shared id with no base entry, this pull's included.

**A device that had not heard.** Its generators run before its first pull, so after all records:

- *Rules.* For every live rule in this pull that differs from the base: look at the never-sent transactions of
  that rule dated (day in India) after the base rule's `lastRunDate`, oldest first. One is removed, with its
  contribution, when the pulled rule changed `pausedAt` or `endDate` to before it, or `maxOccurrences` to
  below the base `occurrenceCount` plus its place in that list (each only if the merged rule kept the change),
  or when the pulled rule's `lastRunDate` is on or after its day (the other device posted, skipped or deleted
  that occurrence). It stays when it is no longer as its rule posts it, or a debt entry or prepayment points
  at it. If any was removed, the merged rule gets the pulled `lastRunDate` and `occurrenceCount`, advanced by
  the removed list's rows that stayed and are later than the pulled `lastRunDate`. A loan of that rule whose
  `closedAt` is the `createdAt` of a removed row (the row had paid it off), and that the new base entry does not
  have closed, loses `closedAt`, and the rule the `pausedAt` of the same moment.
- *Deposits.* For an account a pulled tombstone removed, its never-sent interest and payout are removed.
- *Closed or emptied deposits.* A deposit matured here may have been closed or emptied elsewhere first. When
  the base entry is not matured, neither maturity row has a base entry, and either the pulled account is newly
  archived or matured, or a pulled transaction changes `type`, `amount`, `accountId` or `toAccountId` of
  something on it (old or new), or a row on it was removed by the two rules above: the never-sent interest and payout are removed, unless one of them is no longer
  as the app posts it (its type, accounts, category, date and note; no labels, merchant, splits or ticks; the interest
  the terms give; a payout of everything the deposit holds here). The account loses `maturedAt` (unless the
  pulled one has its own) and the `archivedAt` the maturity set, and an RD's rule the `pausedAt` of the same
  moment. The next run of due work decides again. A maturity that both devices posted has base entries and stays.
  With sync on (the ledger has a link), due work marks an archived deposit that holds nothing as matured and
  posts nothing, so it does not post the removed rows again. A ledger without a link matures it as before.
- *Goals.* For a goal a pulled tombstone removed, its never-sent rule contributions are removed (the
  transactions stay), unless another contribution to it is left, which brings the goal back (4.4).
- *Net worth.* Only with a base (not on the first pull of a join, where the snapshots here are this device's
  own history): never-sent snapshots dated on or after the earliest date of any transaction this pull changes
  (old or new date), or of a maturity row removed above, are removed; the next run of due work takes them again (a month further back than it
  looks is then worked out from the transactions, like any month without a snapshot).

*As its rule posts it*: the id is `sharedId("rule:{recurringId}:{day}")` of its own date, it has no `splits`,
`refundOf` or `clearedFor`, and `type`, `amount`, `accountId`, `toAccountId`, `categoryId`, `note`,
`merchant` and `labels` equal those of the rule as it is here, as the base has it, or as pulled.

### 4.2 Without a base entry
- O absent: T live → add; tombstone → record it.
- Both live: **T wins**; if they differ (for a shared id, in more than `createdAt`), the record is noted in
  `conflicts`. Except a rule's posting that was corrected here: when O is not as its rule posts it and T is,
  **O is kept** (and pushed), and so is its rule contribution.
  A live rule takes the further position (4.3) of O and T: the rows this device posted stay, and a rule behind
  them would post again one the user deletes.
- O absent but deleted here before it was ever sent: T is a rule's posting, untouched, dated after the base
  rule's `lastRunDate` and on or before the current one, and the current `occurrenceCount` exceeds the
  base's by more than the number of transactions of that rule here dated after the base `lastRunDate` (one is
  missing; skipped occurrences are not counted). It is not added, and the live base entry makes the next push delete it. So does its contribution
  (also when only the contribution is pulled and the transaction is a deletion waiting to be pushed).
  Not for a loan's rule: reopening a loan counts the EMIs that fell due without posting them, so the count
  says nothing there.
- T a tombstone, O live: the tombstone wins for a shared id (section 2) and for built-in category and label
  ids (`cat-<n>`, `lbl-<n>`); otherwise O is kept and pushed. A rule kept this way (an older copy of the
  ledger joining) takes the further position (4.3) of O and the tombstone.

### 4.3 Field merge
Each field, or group below, is taken from whichever side changed it from B. If both changed it, **T wins** and
the record is noted in `conflicts` (not for the sets).

| Collection | Fields that move together |
| ---------- | ------------------------- |
| transactions | `type, amount, accountId, toAccountId, categoryId, splits, refundOf` |
| recurring | `lastRunDate, occurrenceCount`: not T-wins; take the pair with the larger `occurrenceCount`, then the later `lastRunDate` |
| loans | `principal, interestRate, tenureMonths, emi, rateChanges` |
| accounts | `deposit` |

After the field merge of a transaction, if `type`, `amount`, `accountId` or `toAccountId` differ from what a
side had when it added a `clearedFor` tick, that side's added ticks are dropped.

Sets, merged as `(T ∪ added by O) − removed by O`: transaction `labels` and `clearedFor`; `labels` of rules
and templates; `investment.valuations` of accounts, keyed by `date` (same date changed on both: T).

### 4.4 Repairs, after all records

A *parent* is an account, person, goal or loan. A **tombstone** carries the record's last data (`d`) for
parents, for rules and for rows deleted together with a parent; the last also carry `with`: the parent's
identity (set when both are deleted in the same push). A linked row (rule 1) deleted in the same push as its
transaction takes that transaction's `with` when it has none of its own, so reviving the parent brings both
back.

A rule's last data is the one last agreed, moved on to its latest posting on record. Among the transactions
in the ledger and in the base with its `recurringId`, dated (day in India) after its `lastRunDate` and still
under the shared id of their own date, `lastRunDate` becomes the latest date and `occurrenceCount` grows by
their number: they may have been posted after the rule was last sent. A rule's tombstone without data
(`d` null) deletes as any other and says nothing about its position.

1. **Linked pairs** (a transaction and the `debtEntries.settledTransactionId`,
   `goalContributions.transactionId` or `loanPrepayments.transactionId` row on it): if the change won over a
   deletion for one side, the other side is kept too. Deletions are never spread to rows that were not deleted.
   A debt entry or prepayment can only be deleted alone while its transaction is gone, so (after rule 2) one
   whose transaction this merge brings into the ledger (again or for the first time), or keeps against a
   tombstone, is brought back,
   unless the person or loan it belongs to is still gone. A goal contribution is not: it can be deleted alone.
2. **Revive parents**: only when a live row refers to a parent that has a **tombstone** (never when it is
   merely absent): `accountId`, `toAccountId`, `deposit.linkedAccountId`, `debtEntries.personId`,
   `goalContributions.goalId`, `loanPrepayments.loanId`. The parent comes back from its last data, together
   with every tombstoned record whose `with` is that parent. Repeat until nothing changes.
3. **Categories**: an expense, expense template, rule or loan whose `categoryId` (or split) names a category
   with a **tombstone** moves to `cat-24`. (A loan's category is what its rule and prepayments are filed
   under.)
4. **Rules catch up**: a live rule is moved on, as a rule's last data is (above), over the transactions of the
   merged ledger. It can be behind them: brought back after a deletion, or rows arriving from the device that
   had deleted it. Left there, it would post a row again once the user deleted it.
5. Balances are recomputed (full tracking mode), `syncLoanRules` runs, reminders are rebuilt.

A pulled record is validated with the same rules as an import; an account must also carry `openingBalance`,
and the validated row must have the record's identity. One that fails, or whose schema `s` or collection this
version does not know, is `held`. A held entry keeps the `local` and `deleted` of the entry it replaces (`''`
and `false` without one); with `local` `''` the next good pull is merged by 4.2. A settings tombstone is
ignored.

Readings both apps share:
- In 4.4 a parent has a tombstone when its base entry is not held and the merged records lack it, so a
  deletion this device has not pushed yet counts, and so does its `with` (worked out as for a push). The
  same holds for categories and for the other side of a linked pair (there: a tombstone from this pull, or
  such an unpushed deletion).
- `accountId` and `toAccountId` count on transactions, rules, templates and loans. `linkedAccountId` of a
  matured deposit does not: its account may be deleted for good.
- A loan's rule is deleted *with* the loan (`with` = the loan) unless it already went with an account.
- Rows of a deleted rule are removed only when the deletion was pulled, not when it was made here.
- `upserts`, `removals` and pushed upserts are ordered by collection (the order in section 5 step 5, then transactions,
  budgets, templates, goalContributions, debtEntries, loanPrepayments, netWorthSnapshots) and then identity.
  Deletions: transactions, budgets, templates, goalContributions, debtEntries, loanPrepayments,
  netWorthSnapshots, settings, recurring, labels, accounts, people, goals, loans, categories.

## 5. One sync

Only one at a time (web: `navigator.locks` `finio-sync`, after re-reading the signed-in account and what other
windows saved; Android: a `Mutex` shared by app and worker). Signing out, deleting the account and signing in
as someone else abort the running sync and take the same lock before removing base, keys and link. Stored
keys carry `userId` and `keyId` and are refused on a mismatch.

1. `GET /sync`. `404` (the server copy was removed) or another `keyId`: stop, change nothing, ask. A new
   server copy is never created automatically. A new `version` with the same `keyId` means the passphrase was
   changed elsewhere (section 6).
2. Fold or drop `incoming`; link guard.
3. Pull from `lastSeq` until `hasMore` is false, sending the starting point as `from` on every page; check
   `keyId` on every page before decrypting. `410` → resync. A page that says `hasMore` but has no rows ends
   the run: a partial answer must never count as the whole copy.
4. Save `incoming`. Apply `mergeSync` in one store action; save the ledger; if it did not save, stop.
   `lastSeq` = `head` of the last page. Save the base, clear `incoming`.
5. Encrypt the pending records, deletion guard, save `outbox`, push in batches of at most 500 rows and 900 KB
   of body, **in this order**: upserts of settings, categories, labels, accounts, people, goals, loans,
   recurring, then everything else; then deletions, rows first and parents and categories last. Accepted rows
   update the base. On conflicting rows, steps 3–5 repeat, at most 5 times: the conflicting rows are merged
   along with a new pull, because whoever got in the way may have changed more than the refused rows (the
   other half of a linked pair). **A push itself never moves `lastSeq`.**

When: 2 s after the last change, on opening or returning to the app, every 45 s while visible, when the
network returns; Android also from a periodic worker. After a failure wait 5 s, doubling to 5 min (at least
60 s after `429`). States that need the user stop the timers ([sync-ui.md](sync-ui.md) section 4). Requests time out after 30 s. Sync never delays recurring processing.

## 6. Keys

All base64 is base64url without padding. Strings are UTF-8.

```
userKey   = PBKDF2-HMAC-SHA256(passphrase, salt[16], 600000, 32)
syncKey   = 32 random bytes        keyId = 16 random bytes, base64url
wrappedKey= b64(iv[12]) + "." + b64(AES-256-GCM(userKey, iv, syncKey, aad="finio-sync-key:v1:{userId}:{keyId}"))
encKey    = HKDF-SHA256(ikm=syncKey, salt=32 zero bytes, info="finio-sync-enc-v1", 32)
macKey    = HKDF-SHA256(ikm=syncKey, salt=32 zero bytes, info="finio-sync-mac-v1", 32)
rowKey    = b64(HMAC-SHA256(macKey, "{collection}:{identity}"))            // 43 characters
row       = AES-256-GCM(encKey, iv[12] random, JSON {s, c, id, d, with?}, aad="finio-sync-row:v1:{userId}:{rowKey}:{0|1}")
```

The last part of the row AAD is the deleted flag. A tombstone's `d` is `null` except as 4.4 says.

A device remembers its keys: web, `encKey` and `macKey` as non-extractable `CryptoKey`s in the `finio-sync`
database; Android, `syncKey` encrypted by an Android Keystore key. The passphrase is never stored. Signing
out, deleting the account or signing in as someone else removes base, keys and link. An expired session keeps
them.

- **Set-up with backup encryption on** asks for the backup passphrase and checks it against the stored
  verifier first. **Off:** asks for a new passphrase twice, and offers (ticked) to encrypt backups with it.
  After an encrypted backup has uploaded, offer to delete the readable ones.
- **Another device** asks for the passphrase and unwraps `wrappedKey`.
- **One passphrase.** After a passphrase has unwrapped `wrappedKey` on any device (adding it, or after another
  key), and after Reset sync, backup encryption is set to that passphrase if it is on (or, when entering it,
  if the account's latest backup is encrypted). A device that finds another key marks its backup configuration
  stale, as for a changed passphrase. An app that only needs to check a passphrase while sync is off unwraps
  `wrappedKey` itself; `unlock()` would start a join.
- **Change passphrase** (with sync on) asks for the current one, unwraps, rewraps with a new salt
  (`PUT /sync`, same `keyId`), and sets the backup passphrase too. Another device that sees the new `version`
  marks its backup configuration stale: it uploads no backup until the new passphrase has been entered and
  has unwrapped `wrappedKey`. Changing the passphrase does not change `syncKey`; **Reset sync** does, and the
  screen says so.
- **Forgotten:** *Reset sync* on a device that still syncs: take in what is there, delete the server copy and
  set up again from this device with a new passphrase. It is refused if the server copy already has another
  `keyId`, if this device cannot read it (no keys, or `426`), if the ledger cannot be saved, or if the device
  would first have to join again. Another device sees a different `keyId`, stops, and asks for the passphrase; it then resyncs as
  section 3 says.

## 7. Server

`users` and `backups` don't change.

```sql
sync_state (user_id INT PK → users ON DELETE CASCADE, seq BIGINT, purged_seq BIGINT, min_schema INT,
            bytes_used BIGINT, key_id, wrapped_key, salt, iterations INT, version INT, created_at)
sync_rows  (user_id INT → sync_state ON DELETE CASCADE, row_key CHAR(43) ascii_bin, seq BIGINT, iv,
            ciphertext MEDIUMTEXT, deleted TINYINT, updated_at,
            PK (user_id, row_key), UNIQUE (user_id, seq))
```

| Route | Body → answer | Limit per user / min |
| ----- | ------------- | -------------------- |
| `GET /capabilities` (public, per IP) | → `{ "sync": 1 }`. `404` on an older server | 60 |
| `GET /sync` | → state: `{ seq, purgedSeq, minSchema, bytesUsed, keyId, wrappedKey, salt, iterations, version }`, or `404` | 30 |
| `PUT /sync` | `{ keyId, wrappedKey, salt, iterations, expectedVersion }` → state. `expectedVersion` 0 creates; otherwise it must match and `keyId` must be unchanged. Else `409` | 30 |
| `DELETE /sync` | removes state and rows → `{ success }` | 5 per hour |
| `GET /sync/rows?since=&from=&limit=` | → `{ rows: [{rowKey, seq, iv, ciphertext, deleted}], head, hasMore, keyId }`, ascending `seq`, `since < seq ≤ head`, `limit` ≤ 500 and about 900 KB a page. `410` when `0 < from < purgedSeq` (never for a pull that began at 0); `404` when not set up | 600 |
| `POST /sync/rows` | `{ keyId, schema, minSchema?, rows: [{rowKey, baseSeq, iv, ciphertext, deleted}] }` → `{ accepted: [{rowKey, seq}], conflicts: [{rowKey, seq, iv, ciphertext, deleted}], head }`. `409` for another `keyId`, `404` when not set up, `426` when `schema < min_schema` (`minSchema` raises it) | 60 |

A row is accepted when `baseSeq` equals its current `seq` (`0`: not there yet), or when it is not there at all
(its tombstone was purged). One transaction per push, `sync_state` row locked with `FOR UPDATE`. Body ≤ 1 MB
(header and bytes read), ≤ 500 rows, ciphertext ≤ 700,000 characters, quota `sync_quota_mb` (default 50,
`413`). A refused pull starts again from the beginning, so the pull limit is high enough for a full quota in one
window. Tombstones older than 180 days are purged on a push and raise `purged_seq`. Every query filters by the
JWT's user.

## 8. What the user sees

In Settings → Cloud account, under **Sync** (hidden when `/capabilities` says no and sync is off here,
explained when signed out). A `404` from `GET /sync` is only shown as *the synced data was deleted* after
`/capabilities` still says yes: a server rolled back to an older version answers `404` too.

- Set up, then a status line: *Up to date · 2 min ago*, *Syncing…*, *Offline, 3 changes waiting*, or what is
  wrong, with **Sync now**, **Changed on both devices** (the `conflicts` list), **Change passphrase**, **Turn
  off on this device** and **Reset sync** (deletes the server copy and sets it up again from this device; there
  is no action that only deletes it, short of deleting the account).
- The shared settings say they apply to every device.
- A client that gets `426` stops and shows *Update Finio to keep syncing*.
- **A device with data of its own** joining an existing sync is asked: **Use the synced data** (recommended:
  this device's data is replaced, a safety copy is kept and can be undone) or **Combine both** (first shows
  how many records each side has and how many transactions look like duplicates: same day, amount, type and
  account, different id; an account is the same by name, since two devices give it different ids) or
  **Not now** (turns sync off on this device). A device with nothing of its own just downloads, and so does one joining a copy with no live
  rows. Nothing of its own means no record but the settings and unchanged built-in categories and labels.
  After a join the device counts as linked to the account's cloud backups, so its first upload does not ask
  about the existing one. If the safety copy can't be written, nothing is replaced.
  The safety copy holds the ledger as it is at the moment of replacing: it is taken again if something was
  recorded while it was being written.
- **Joining never brings back a built-in.** A built-in category or label that the server copy does not have at
  all (deleted before sync was set up) is merged as a pulled tombstone, unless a row this device keeps uses it.
  Only when the copy has at least one live category.
- **Reset to defaults**, **restore in replace mode**, **Undo last import** and undoing *Use the synced data*
  with sync on ask first: *This device only* (turn sync
  off here, then do it) or *Every device*.
- Onboarding offers *I use Finio on another device*: sign in, then enter the passphrase. It writes no synced
  setting (`trackingMode`, `monthStartDay`, `weekStartsOn`) after the download.

## 9. Known limits

No push: another device sees a change when it next syncs. The web app cannot sync while closed. A form opened
before a remote change and saved after it overwrites that change (one deleted underneath saves nothing).
Reordering is not synced: a row's place is the one it had when first pushed. Two devices in different time
zones can still give a rule posting at a month-end two ids.

A loan installment posted and deleted on one device before it was ever sent comes back if another device
sends the same posting. So does one of a rule deleted on that device and changed on another: the rule comes
back and posts again. A deleted rule's position lasts as long as its tombstone: after the 180 days of
section 7, or after Reset sync, an older copy of the rule that comes back can post again what was posted and
then deleted. A tombstone also knows only what the device that wrote it knew: with a rule deleted on two
devices, a posting only the second had, sent afterwards and deleted again before the rule comes back, can be
posted again.

A posting not yet sent, of a rule edited since it was posted, looks corrected (4.2): it is kept over the same
posting another device sent, and so over a deletion of it that device has not sent yet.

The "had not heard" rules of 4.1 cover only what the stale device has not sent. If it syncs first, what it
posted is real everywhere: a pause, end or deletion made on a device that was still offline does not remove
it, and a deposit or goal deleted there comes back when those rows arrive. A new amount (or account, note or
category) set on a rule elsewhere does not rewrite an occurrence a stale device already posted. A correction
made to a deposit's posted interest or payout loses to another device's untouched posting (it is listed
under *Changed on both devices*).

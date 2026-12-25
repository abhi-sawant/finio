package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.calc.TRANSFER_CATEGORY_ID
import com.slowatcoding.finio.core.id.indiaDate
import com.slowatcoding.finio.core.id.sharedId
import com.slowatcoding.finio.core.js.iso
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.BudgetPeriod
import com.slowatcoding.finio.core.model.CategoryType
import com.slowatcoding.finio.core.model.DepositTerms
import com.slowatcoding.finio.core.model.FinanceState
import com.slowatcoding.finio.core.model.RecurrenceFrequency
import com.slowatcoding.finio.core.model.TransactionSplit
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.store.*
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.Instant
import kotlin.math.roundToLong
import kotlin.random.Random

/**
 * Port of web/src/sync/engine.property.test.ts: three devices, random work on the real store, random
 * trouble, many seeds. After everyone has synced until quiet the devices must agree and no money may
 * be lost, doubled or half there. `SYNC_SEEDS=2000 SYNC_FIRST_SEED=1 ./gradlew :core:test
 * --rerun-tasks --tests '*EnginePropertyTest'` runs more.
 */
class EnginePropertyTest {
    private val seeds = System.getenv("SYNC_SEEDS")?.toInt() ?: 60
    private val firstSeed = System.getenv("SYNC_FIRST_SEED")?.toInt() ?: 1
    private val steps = System.getenv("SYNC_STEPS")?.toInt() ?: 90

    @Test fun agreesAndLosesNothingOverRandomHistories() {
        val stats = sortedMapOf<String, Int>()
        for (seed in firstSeed until firstSeed + seeds) {
            try {
                runBlocking { Scenario(seed, stats).run() }
            } catch (error: Throwable) {
                throw AssertionError("seed $seed: ${error.message}", error)
            }
        }
        if (System.getenv("SYNC_SEEDS") != null) println(stats)
    }
}

private val day: Duration = Duration.ofDays(1)
private val PARENT_KEY = Regex("^(accounts|people|goals|loans):.*")
private val PARENT_COLLECTIONS = listOf("accounts", "people", "goals", "loans")

private fun JsonObject.text(name: String): String? = get(name).stringOrNull()
private fun JsonObject.texts(name: String): List<String> =
    (get(name) as? JsonArray)?.mapNotNull { it.stringOrNull() } ?: emptyList()
private fun JsonElement?.splitCategories(): List<String> =
    (this as? JsonArray)?.mapNotNull { (it as? JsonObject)?.text("categoryId") } ?: emptyList()

private fun isMark(label: String) = label.startsWith("mark-")

/** What happened, for judging the end state. Keys are record keys, values device numbers. */
private class History {
    /** Every transaction any device ever held, with the rule that posted it. */
    val seen = LinkedHashMap<String, String?>()
    val deleted = LinkedHashMap<String, MutableSet<Int>>()
    val touched = HashMap<String, MutableSet<Int>>()

    /** Record key to the parents deleted in the same action as it. */
    val wentWith = HashMap<String, MutableList<String>>()
    val referencedBy = HashMap<String, MutableSet<Int>>()

    /** Transaction ids some device has agreed with the server on. */
    val sent = HashSet<String>()

    /** Rules some device paused (closing a loan pauses its rule). */
    val stopped = HashSet<String>()

    /** Deletions a "Reset sync" may have forgotten. */
    val forgiven = HashSet<String>()

    /** `transaction id|mark` for every mark a user added. */
    val marks = LinkedHashSet<String>()

    /** Accounts a user added, changed or removed a transaction on. */
    val changedByHand = HashSet<String>()

    /** Rule occurrence to the one id it may be posted under. */
    val posts = HashMap<String, String>()
    val settled = LinkedHashMap<String, String>()
    val rolledBack = HashSet<String>()

    /** Transactions deleted on a device that had not had them accepted by the server. */
    val deletedUnsent = HashSet<String>()
    val conflicted = HashSet<String>()
}

private class Scenario(seed: Int, private val stats: MutableMap<String, Int>) {
    private val random = Random(seed)
    private fun int(n: Int) = random.nextInt(n)
    private fun chance(p: Double) = random.nextDouble() < p
    private fun <T> pick(list: List<T>): T? = if (list.isEmpty()) null else list[int(list.size)]
    private fun money() = (int(50_000) + 1) / 100.0

    private val world = World(Instant.parse("2026-03-01T06:00:00.000Z")).also {
        it.prefix = seed.toString(16).padStart(8, '0')
        it.server.pageRows = 3 + Random(seed + 1).nextInt(40)
    }
    private val server = world.server
    private val history = History()
    private val devices = List(3) { Device(world) }
    private var passphrase = "first"

    private fun count(what: String) {
        stats[what] = (stats[what] ?: 0) + 1
    }

    private fun daysAgo(n: Int) = world.now.minus(day.multipliedBy(n.toLong())).toIso()

    // ---- random work -----------------------------------------------------------------------------

    private fun pickCategory(s: FinanceState) = pick(s.categories.filter { it.type != CategoryType.Both })!!.id

    private fun <T> some(rows: List<T>, id: (T) -> String) = rows.filter { chance(0.2) }.map(id)

    private fun splits(s: FinanceState, total: Double): List<TransactionSplit>? {
        val paise = (total * 100).roundToLong().toInt()
        if (paise < 2) return null
        val first = 1 + int(paise - 1)
        return listOf(
            TransactionSplit(pickCategory(s), first / 100.0),
            TransactionSplit(pickCategory(s), (paise - first) / 100.0),
        )
    }

    private fun addTransaction(store: FinanceStore) {
        val s = store.current
        val account = pick(s.accounts) ?: return
        val to = pick(s.accounts.filter { it.id != account.id })
        val type = if (to != null && chance(0.25)) TransactionType.Transfer
        else if (chance(0.3)) TransactionType.Income else TransactionType.Expense
        val amount = money()
        val split = if (type == TransactionType.Expense && chance(0.2)) splits(s, amount) else null
        store.addTransaction(
            NewTransaction(
                type = type, amount = amount, accountId = account.id,
                toAccountId = if (type == TransactionType.Transfer) to!!.id else null,
                categoryId = if (split != null) "" else if (type == TransactionType.Transfer) TRANSFER_CATEGORY_ID else pickCategory(s),
                splits = split, date = daysAgo(int(30)),
            ),
        )
    }

    private fun edit(store: FinanceStore) {
        val s = store.current
        val tx = pick(s.transactions) ?: return
        val account = pick(s.accounts)
        when (int(6)) {
            0 -> store.updateTransaction(tx.id) { it.copy(note = "note ${int(99)}") }
            1 -> if (tx.splits != null) store.updateTransaction(tx.id) { it.copy(note = "split") }
            else money().let { amount -> store.updateTransaction(tx.id) { it.copy(amount = amount) } }
            2 -> daysAgo(int(40)).let { date -> store.updateTransaction(tx.id) { it.copy(date = date) } }
            3 -> if (account != null && tx.type != TransactionType.Transfer && tx.splits == null) {
                store.updateTransaction(tx.id) { it.copy(accountId = account.id) }
            } else store.updateTransaction(tx.id) { it.copy(note = "") }
            4 -> {
                // Too small to split in two: left alone.
                val parts = if (tx.type == TransactionType.Expense) splits(s, tx.amount) else null
                store.updateTransaction(tx.id) { if (parts != null) it.copy(splits = parts, categoryId = "") else it }
            }
            else -> {
                val label = pick(s.labels)?.id
                val labels = tx.labels.filter(::isMark) + listOfNotNull(label)
                store.updateTransaction(tx.id) { it.copy(labels = labels) }
            }
        }
    }

    /** One random thing a user might do, with its weight. */
    private val operations: List<Pair<Int, (FinanceStore) -> Unit>> = listOf(
        6 to { store ->
            store.addAccount(
                NewAccount(
                    "acc${int(999)}", if (chance(0.8)) AccountType.Savings else AccountType.Cash,
                    "#000", "landmark", money(),
                ),
            )
        },
        30 to ::addTransaction,
        12 to ::edit,
        // A label nothing else ever removes: it must outlive every merge.
        6 to { store -> pick(store.current.transactions)?.let { store.bulkAddLabel(listOf(it.id), "mark-${int(1_000_000_000)}") } },
        8 to { store -> store.deleteTransaction(pick(store.current.transactions)?.id ?: "") },
        2 to { store -> store.bulkDeleteTransactions(some(store.current.transactions) { it.id }) },
        1 to { store -> store.bulkDeleteTransactions(store.current.transactions.map { it.id }) },
        2 to { store -> repeat(25) { addTransaction(store) } },
        2 to { store -> store.bulkRecategorize(some(store.current.transactions) { it.id }, pickCategory(store.current)) },
        2 to { store -> store.bulkAddLabel(some(store.current.transactions) { it.id }, pick(store.current.labels)?.id ?: "x") },
        2 to { store -> pick(store.current.transactions)?.let { store.setCleared(listOf(it.id), it.accountId, chance(0.7)) } },
        3 to { store -> store.addCategory(NewCategory("c${int(99)}", "x", "#000", CategoryType.Expense)) },
        2 to { store -> store.updateCategory(pickCategory(store.current)) { it.copy(name = "c${int(99)}") } },
        3 to { store -> store.deleteCategory(pickCategory(store.current)) },
        2 to { store -> store.addLabel(NewLabel("l${int(99)}", "#000")) },
        1 to { store -> store.deleteLabel(pick(store.current.labels)?.id ?: "") },
        3 to { store ->
            val category = if (chance(0.3)) "" else pickCategory(store.current)
            store.addBudget(NewBudget(category, null, money(), BudgetPeriod.Monthly, false))
        },
        1 to { store -> store.deleteBudget(pick(store.current.budgets)?.id ?: "") },
        2 to { store ->
            pick(store.current.accounts)?.let { account ->
                store.addTemplate(
                    NewTemplate(
                        name = "t${int(99)}", type = TransactionType.Expense, amount = money(),
                        accountId = account.id, categoryId = pickCategory(store.current), note = "",
                    ),
                )
            }
        },
        1 to { store -> store.deleteTemplate(pick(store.current.templates)?.id ?: "") },
        4 to { store ->
            val s = store.current
            val account = pick(s.accounts)
            val to = pick(s.accounts)
            if (account != null) {
                val transfer = to != null && to.id != account.id && chance(0.3)
                store.addRecurring(
                    NewRecurring(
                        type = if (transfer) TransactionType.Transfer else TransactionType.Expense,
                        amount = money(), accountId = account.id, toAccountId = if (transfer) to!!.id else null,
                        categoryId = if (transfer) TRANSFER_CATEGORY_ID else pickCategory(s), note = "rule ${int(99)}",
                        frequency = if (chance(0.5)) RecurrenceFrequency.Weekly else RecurrenceFrequency.Daily,
                        interval = 3, startDate = daysAgo(int(12)),
                        goalId = if (!transfer && chance(0.4)) pick(s.goals)?.id else null,
                    ),
                )
            }
        },
        2 to { store -> store.updateRecurring(pick(store.current.recurring)?.id ?: "") { it.copy(note = "n${int(99)}") } },
        2 to { store -> store.setRecurringPaused(pick(store.current.recurring)?.id ?: "", chance(0.6)) },
        2 to { store -> store.deleteRecurring(pick(store.current.recurring)?.id ?: "") },
        10 to { store -> store.processRecurring() },
        2 to { store ->
            pick(store.current.accounts.filter { it.type == AccountType.Savings })?.let { linked ->
                val fd = chance(0.5)
                store.addDeposit(
                    NewDeposit(
                        type = if (fd) AccountType.Fd else AccountType.Rd, name = "dep${int(99)}", color = "#000",
                        deductPast = chance(0.5),
                        terms = DepositTerms(
                            amount = money(), interestRate = 7.0, startDate = daysAgo(40 + int(40)),
                            linkedAccountId = linked.id,
                            maturityDate = if (fd) daysAgo(int(30) - 15) else null,
                            tenureMonths = if (fd) null else 1 + int(3),
                        ),
                    ),
                )
            }
        },
        4 to { store -> store.processMaturities() },
        3 to { store -> store.captureNetWorthSnapshots() },
        3 to { store -> store.addGoal(NewGoal("g", "x", "#000", 10.0)) },
        4 to { store ->
            pick(store.current.goals)?.let { store.addContribution(NewContribution(it.id, money(), daysAgo(1), "")) }
        },
        2 to { store -> store.deleteGoal(pick(store.current.goals)?.id ?: "") },
        3 to { store -> store.addPerson(NewPerson("p", "x", "#000")) },
        4 to { store ->
            pick(store.current.people)?.let { store.addDebtEntry(NewDebtEntry(it.id, money(), daysAgo(1), "")) }
        },
        // "Settle up": a real transaction and the entry that balances it.
        3 to { store ->
            val person = pick(store.current.people)
            val account = pick(store.current.accounts)
            if (person != null && account != null) {
                val amount = money()
                val txId = store.addTransaction(
                    NewTransaction(
                        type = TransactionType.Income, amount = amount, accountId = account.id,
                        categoryId = "cat-36", date = daysAgo(1),
                    ),
                )
                store.addDebtEntry(NewDebtEntry(person.id, -amount, daysAgo(1), "", txId))
            }
        },
        2 to { store -> store.deleteDebtEntry(pick(store.current.debtEntries)?.id ?: "") },
        4 to { store ->
            pick(store.current.debtEntries.filter { it.settledTransactionId != null })?.let { entry ->
                store.updateTransaction(entry.settledTransactionId!!) { it.copy(note = "s${int(99)}") }
            }
        },
        1 to { store -> store.deletePerson(pick(store.current.people)?.id ?: "") },
        2 to { store ->
            pick(store.current.accounts)?.let { account ->
                store.addLoan(
                    NewLoan(
                        name = "loan", principal = 1000.0 + int(9000), interestRate = 10.0,
                        tenureMonths = 2 + int(8), startDate = daysAgo(int(70)), accountId = account.id,
                        categoryId = pickCategory(store.current),
                    ),
                )
            }
        },
        3 to { store ->
            pick(store.current.loans)?.let {
                store.addLoanPrepayment(NewLoanPrepayment(it.id, 100.0 + int(500), daysAgo(1), ""))
            }
        },
        1 to { store -> store.deleteLoanPrepayment(pick(store.current.loanPrepayments)?.id ?: "") },
        1 to { store -> store.setLoanClosed(pick(store.current.loans)?.id ?: "", chance(0.6)) },
        1 to { store -> store.updateLoan(pick(store.current.loans)?.id ?: "") { it.copy(name = "loan ${int(99)}") } },
        1 to { store -> store.deleteLoan(pick(store.current.loans)?.id ?: "") },
        3 to { store -> store.deleteAccount(pick(store.current.accounts)?.id ?: "") },
        2 to { store -> store.updateAccount(pick(store.current.accounts)?.id ?: "") { it.copy(name = "a${int(99)}") } },
        1 to { store -> store.updateAccount(pick(store.current.accounts)?.id ?: "") { it.copy(balance = money()) } },
        1 to { store -> store.setAccountArchived(pick(store.current.accounts)?.id ?: "", chance(0.6)) },
        1 to { store -> store.updateSettings { it.copy(monthStartDay = 1 + int(28)) } },
    )
    private val totalWeight = operations.sumOf { it.first }

    private fun note(map: MutableMap<String, MutableSet<Int>>, key: String, device: Int) {
        map.getOrPut(key) { HashSet() } += device
    }

    private fun operate(index: Int) {
        val device = devices[index]
        val before = device.records()
        var roll = int(totalWeight)
        operations.first { (weight, _) ->
            roll -= weight
            roll < 0
        }.second(device.store)
        val after = device.records()
        for ((key, r) in after) {
            if (r.c == "debtEntries") r.data.text("settledTransactionId")?.let { history.settled[it] = r.id }
            if (r.c != "transactions") continue
            for (label in r.data.texts("labels")) if (isMark(label)) history.marks += "${r.id}|$label"
            val rule = r.data.text("recurringId")
            if (key !in before && rule != null) {
                val at = "$rule|${indiaDate(iso(r.data.text("date")!!))}"
                // Only a fresh posting has these; an Undo or a restore would bring the same id anyway.
                assertEquals("two ids for $at", history.posts[at] ?: r.id, r.id)
                history.posts[at] = r.id
            }
        }
        val gone = before.keys.filter { it !in after }
        for (key in before.keys + after.keys) {
            val rows = listOfNotNull(before[key], after[key]).filter { it.c == "transactions" }
            if (rows.isEmpty() || before[key]?.data?.let { canonical(it) } == after[key]?.data?.let { canonical(it) }) continue
            for (r in rows) {
                val on = listOfNotNull(r.data.text("accountId"), r.data.text("toAccountId"))
                val own = on.any { r.id == sharedId("maturity:$it:interest") || r.id == sharedId("maturity:$it:payout") }
                if (!own) history.changedByHand += on
            }
        }
        val parentsGone = gone.filter { PARENT_KEY.matches(it) }
        for (key in gone) {
            if (key.startsWith("transactions:") && device.file?.base?.containsKey(key) != true) history.deletedUnsent += key
            note(history.deleted, key, index)
            for (parent in parentsGone) {
                if (parent != key) history.wentWith.getOrPut(key) { mutableListOf() } += parent
            }
        }
        for ((key, record) in after) {
            val was = before[key]
            if (was == null || canonical(was.data) != canonical(record.data)) {
                note(history.touched, key, index)
                for (p in parentRefs(record.c, record.data)) note(history.referencedBy, recordKey(p.c, p.id), index)
            }
        }
        for (r in after.values) if (r.c == "recurring" && !r.data.text("pausedAt").isNullOrEmpty()) history.stopped += r.id
        remember(after)
    }

    private fun remember(records: SyncRecords) {
        for (r in records.values) if (r.c == "transactions") history.seen[r.id] = r.data.text("recurringId")
    }

    // ---- syncing ---------------------------------------------------------------------------------

    /** One sync the way the app would run it, answering whatever it asks. */
    private suspend fun sync(device: Device): SyncResult {
        var result = device.engine.sync()
        if (result == SyncResult.KeyChanged || result == SyncResult.Locked) {
            count("unlock")
            result = device.engine.unlock(passphrase)
        }
        if (result == SyncResult.Off) result = device.engine.unlock(passphrase)
        if (result is SyncResult.Join) {
            count("join")
            val mode = if (chance(0.5)) "use" else "combine"
            val before = device.records()
            device.kept = emptyMap()
            try {
                result = device.engine.join(mode)
            } finally {
                if (mode == "use") {
                    // What only this device had is given up, by choice (also if it died right
                    // after). What it had by then is in the safety copy.
                    val after = device.records()
                    for (key in before.keys + device.kept.keys) if (key !in after) note(history.deleted, key, -1)
                }
            }
        }
        if (result is SyncResult.ConfirmDeletions) {
            count("guard")
            result = device.engine.confirmDeletions("delete", (result as SyncResult.ConfirmDeletions).keys)
        }
        count("sync:${result.status}")
        for (e in device.file?.base?.values ?: emptyList()) {
            if (e.c == "transactions" && !e.deleted) history.sent += e.id
        }
        for (x in device.file?.conflicts ?: emptyList()) history.conflicted += recordKey(x.c, x.id)
        return result
    }

    /** The app dies, or the network does: both are part of the test. Anything else is a failure. */
    private suspend fun troubled(device: Device, work: suspend () -> Unit) {
        try {
            work()
        } catch (error: Exception) {
            if (error is Crash) count("crash")
            else if (error is Offline) count(error.message!!)
            else if (!device.crashed) throw error
        }
        if (device.crashed) device.restart()
    }

    /** Whether the server copy opens with this passphrase. */
    private suspend fun unlocks(device: Device, candidate: String): Boolean =
        runCatching { device.engine.changePassphrase(candidate, candidate) }.isSuccess

    private fun behind(d: Device): Boolean {
        val file = d.file ?: return false
        return file.keyId != server.copy?.state?.keyId || file.rekeyed
    }

    // ---- the run ---------------------------------------------------------------------------------

    suspend fun run() {
        val push = server.push
        server.push = { body ->
            val purged = server.copy?.state?.purgedSeq ?: 0
            val answer = push(body)
            // A device still on an older key cannot tell "purged" from "never uploaded to this
            // copy", and keeps what it has: nothing is lost, but such a deletion can be undone.
            if (server.copy!!.state.purgedSeq > purged && devices.any(::behind)) history.forgiven += history.deleted.keys
            if (answer.conflicts.isNotEmpty()) count("conflicts")
            answer
        }
        val pull = server.pull
        server.pull = { since, from, limit ->
            try {
                pull(since, from, limit)
            } catch (error: SyncHttpException) {
                if (error.status == 410) count("gone")
                throw error
            }
        }
        /** A ledger as it was some time ago, to bring back later. */
        val old = HashMap<Device, FinanceState>()

        repeat(8) { operate(0) }
        devices[0].engine.setUp(passphrase)
        for (d in devices.drop(1)) d.engine.unlock(passphrase)

        val steps = System.getenv("SYNC_STEPS")?.toInt() ?: 90
        for (step in 0 until steps) {
            // Mostly hours; sometimes long enough for tombstones to be purged and a device to get a 410.
            world.now = world.now.plus(
                if (chance(0.01)) day.multipliedBy(200) else Duration.ofMillis(int(43_200_000).toLong()),
            )
            val index = int(devices.size)
            val device = devices[index]
            val what = random.nextDouble()
            if (what < 0.55) operate(index)
            else if (what < 0.6) {
                device.online = if (device.online) chance(0.4) else true
            } else if (what < 0.62) {
                // Reset sync, after which the deletions some device has not seen may be undone.
                val records = devices.map { it.records() }
                val forgotten = history.deleted.keys.filter { key -> records.any { key in it } }
                val next = "pass $step"
                troubled(device) {
                    if (device.keys != null && device.file != null) {
                        count("reset:${device.engine.resetSync(next).status}")
                    }
                }
                val copy = server.copy
                if (copy == null || copy.state.seq == 0L) {
                    // Died half-way: finish, as the user would.
                    device.online = true
                    device.engine.turnOff()
                    server.copy = null
                    device.engine.setUp(next)
                }
                // A reset that never got as far as deleting leaves the old passphrase.
                if (unlocks(device, next)) passphrase = next
                history.forgiven += forgotten
            } else if (what < 0.63) {
                troubled(device) {
                    if (device.keys != null && device.file != null) {
                        device.engine.changePassphrase(passphrase, "pass $step")
                        count("passphrase")
                    }
                }
                if (unlocks(device, "pass $step")) passphrase = "pass $step"
            } else if (what < 0.645) {
                val saved = old[device]
                val file = device.file
                if (saved == null) old[device] = device.copyLedger()
                else if (file != null && file.gen > (saved.syncLink?.gen ?: 0)) {
                    // An older copy of the ledger comes back: what it lacks is still on the server
                    // or gone, and what was deleted since may return.
                    val now = device.records()
                    device.restoreLedger(saved)
                    val then = device.records()
                    history.forgiven += then.keys
                    // Deletions it had not sent are forgotten with its base.
                    for ((key, by) in history.deleted) if (index in by) history.forgiven += key
                    for ((key, r) in now) {
                        if (r.c == "transactions") history.rolledBack += r.id
                        if (key !in then) history.forgiven += key
                    }
                    old.remove(device)
                    count("rollback")
                }
            } else {
                if (chance(0.12)) device.loseReply = true
                if (chance(0.15)) device.crashIn = 1 + int(20)
                if (chance(0.25)) {
                    // The user goes on working while requests are in the air.
                    device.duringRequest = { if (chance(0.3)) operate(index) }
                }
                val inner = server.push
                if (chance(0.3)) {
                    val other = devices[(index + 1 + int(2)) % 3]
                    server.push = { body ->
                        server.push = inner
                        troubled(other) { sync(other) }
                        inner(body)
                    }
                }
                troubled(device) { sync(device) }
                server.push = inner
                device.duringRequest = null
                device.loseReply = false
                device.crashIn = Int.MAX_VALUE
            }
        }

        for (device in devices) {
            device.online = true
            device.restart()
        }
        var quiet = false
        var round = 0
        while (round < 12 && !quiet) {
            quiet = true
            for (device in devices) {
                val pushes = server.pushes.size
                val before = fingerprint(device)
                assertEquals("ok", sync(device).status)
                if (server.pushes.size != pushes || fingerprint(device) != before) quiet = false
                remember(device.records())
            }
            round += 1
        }
        assertTrue("still changing after 12 rounds", quiet)

        for (other in devices.drop(1)) assertEquals(fingerprint(devices[0]), fingerprint(other))
        devices.forEach(::checkDevice)
        checkHistory(devices[0].records())
        stats["rows"] = (stats["rows"] ?: 0) + devices[0].records().size
    }

    // ---- the verdict -----------------------------------------------------------------------------

    private fun checkDevice(device: Device) {
        val s = device.store.current
        val ids = s.accounts.mapTo(HashSet()) { it.id }
        assertEquals(recomputeAccountBalances(s.accounts, s.transactions.map { it.balanceTx() }), s.accounts)
        assertEquals(s.transactions.size, s.transactions.map { it.id }.toSet().size)
        for (t in s.transactions) {
            assertTrue("account of ${t.id}", t.accountId in ids)
            if (t.type == TransactionType.Transfer) assertTrue("other half of ${t.id}", t.toAccountId in ids)
            val splits = t.splits ?: continue
            assertEquals("splits of ${t.id}", (t.amount * 100).roundToLong(), splits.sumOf { (it.amount * 100).roundToLong() })
        }
    }

    private fun checkHistory(end: SyncRecords) {
        fun onlyBy(key: String): Boolean {
            val deleters = history.deleted[key]
            // With two deleters, one may have changed it again in between: too unclear to judge.
            if (deleters?.size != 1) return false
            return history.touched[key].orEmpty().all { it in deleters }
        }
        val rows = end.values
        val referenced = rows.flatMapTo(HashSet()) { r -> parentRefs(r.c, r.data).map { recordKey(it.c, it.id) } }
        fun parentDeleted(r: SyncRecord) = parentRefs(r.c, r.data).any { recordKey(it.c, it.id) in history.deleted }

        /** Records a live parent brought back with it, or a linked partner kept. */
        fun broughtBack(key: String): Boolean {
            val record = end.getValue(key)
            val c = record.c
            val data = record.data
            // Repair 4.4.3 moved it off a deleted category, and that change beats the deletion (4.1).
            val moved = (listOfNotNull(data.text("categoryId")) + data["splits"].splitCategories()).contains("cat-24")
            if (moved && (c == "transactions" || c == "recurring" || c == "templates" || c == "loans")) return true
            if (parentDeleted(record)) return true
            if (c == "recurring") {
                val loan = rows.find { it.c == "loans" && it.data.text("recurringId") == record.id }
                if (loan != null && "loans:${loan.id}" in history.deleted) return true
            }
            val link = data.text("settledTransactionId") ?: data.text("transactionId")
            if (link != null && !onlyBy("transactions:$link")) return true
            // The other half of a pair whose transaction came back with its account.
            val money = link?.let { end["transactions:$it"] }
            if (money != null && parentDeleted(money)) return true
            return c == "transactions" && rows.any {
                (it.data.text("settledTransactionId") ?: it.data.text("transactionId")) == record.id &&
                    !onlyBy(recordKey(it.c, it.id))
            }
        }

        // A parent somebody else used comes back with everything that was deleted along with it.
        fun revivable(parent: String): Boolean {
            val others = history.referencedBy[parent].orEmpty()
            return parent in end || !onlyBy(parent) || others.any { it !in history.deleted.getValue(parent) }
        }

        val returned = end.keys.filter { key ->
            val c = end.getValue(key).c
            if (!onlyBy(key) || key in history.forgiven) return@filter false
            // Budgets and snapshots are named by what they are about, so they are made again.
            if (c == "budgets" || c == "netWorthSnapshots") return@filter false
            // Revived by a row that still refers to it, or once did before that row was deleted too.
            val usedByOther = history.referencedBy[key].orEmpty().any { it !in history.deleted.getValue(key) }
            if (c in PARENT_COLLECTIONS && (key in referenced || usedByOther)) return@filter false
            if (history.wentWith[key]?.any(::revivable) == true) return@filter false
            // A rule deleted here and changed elsewhere comes back as the server last had it, and posts
            // again. Nobody else can know that this device had posted and deleted the row (spec section 9).
            val rule = "recurring:${end.getValue(key).data.text("recurringId")}"
            if (key in history.deletedUnsent && rule in history.deleted && rule in end) return@filter false
            !broughtBack(key)
        }
        assertEquals("deleted by one, untouched by others, yet back", emptyList<String>(), returned)

        // What a generator posted for something another device had since stopped or deleted, and that
        // was never sent.
        val maturity = history.deleted.keys.filter { it.startsWith("accounts:") }.flatMapTo(HashSet()) {
            val id = it.removePrefix("accounts:")
            listOf(sharedId("maturity:$id:interest"), sharedId("maturity:$id:payout"))
        }
        // So does one a user took money from or added it to: a device that had not heard takes its
        // maturity back, and what is decided again may pay nothing out.
        for (id in history.changedByHand) {
            maturity += sharedId("maturity:$id:interest")
            maturity += sharedId("maturity:$id:payout")
        }
        fun stale(id: String, rule: String?) =
            id !in history.sent && (id in maturity || (rule != null && rule in history.stopped))
        val lost = history.seen.filter { (id, rule) ->
            "transactions:$id" !in end && !stale(id, rule) && "transactions:$id" !in history.deleted &&
                // A deleted rule takes what it had posted and nobody else had seen.
                !(rule != null && "recurring:$rule" in history.deleted)
        }.keys.filter { it !in history.rolledBack }
        assertEquals("money rows nobody deleted are gone", emptyList<String>(), lost)

        val unmarked = history.marks.filter { entry ->
            val (id, mark) = entry.split('|')
            val row = end["transactions:$id"]
            val key = "transactions:$id"
            if (row == null || key in history.forgiven || id in history.rolledBack) return@filter false
            // Two devices posting one occurrence, or one brought back: the synced row wins whole (4.2).
            if (row.data.text("recurringId") != null || key in history.deleted) return@filter false
            // The user is told: e.g. a new row edited again after a lost reply, and elsewhere too (4.2).
            if (key in history.conflicted) return@filter false
            mark !in row.data.texts("labels")
        }
        assertEquals("an edit nobody undid is gone", emptyList<String>(), unmarked)

        // Both halves of a settlement, unless the money went with its account or the person was deleted.
        val halved = history.settled.filter { (txId, entryId) ->
            "transactions:$txId" in end && "debtEntries:$entryId" !in end && txId !in history.rolledBack &&
                history.deleted.keys.none { it.startsWith("people:") }
        }.keys
        assertEquals("a settlement without its entry", emptySet<String>(), halved)

        val categories = rows.filter { it.c == "categories" }.mapTo(HashSet()) { it.id }
        val uncategorised = rows.filter { r ->
            val filed = r.c == "recurring" || r.c == "loans"
            val expense = (r.c == "transactions" || r.c == "templates") && r.data.text("type") == "expense"
            if (!filed && !expense) return@filter false
            val splits = r.data["splits"].splitCategories()
            val used = splits.ifEmpty { listOf(r.data.text("categoryId") ?: "") }
            used.any { it !in categories }
        }.map { recordKey(it.c, it.id) }
        assertEquals("something filed under a deleted category", emptyList<String>(), uncategorised)
    }
}

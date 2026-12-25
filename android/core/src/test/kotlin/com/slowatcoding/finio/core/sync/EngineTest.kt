package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.CategoryType
import com.slowatcoding.finio.core.model.DepositTerms
import com.slowatcoding.finio.core.model.RecurrenceFrequency
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.store.NewAccount
import com.slowatcoding.finio.core.store.NewCategory
import com.slowatcoding.finio.core.store.NewDeposit
import com.slowatcoding.finio.core.store.NewGoal
import com.slowatcoding.finio.core.store.NewLabel
import com.slowatcoding.finio.core.store.NewLoan
import com.slowatcoding.finio.core.store.NewRecurring
import com.slowatcoding.finio.core.store.NewDebtEntry
import com.slowatcoding.finio.core.store.NewPerson
import com.slowatcoding.finio.core.store.NewTransaction
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.Instant

private const val PASS = "correct horse"

/** Port of web/src/sync/engine.test.ts. */
class EngineTest {
    private var world = World()
    private val server get() = world.server

    private fun addAccount(device: Device, name: String = "Bank") = device.store.addAccount(
        NewAccount(name, AccountType.Savings, "#000", "landmark", 1000.0),
    )

    private fun spend(device: Device, accountId: String, amount: Double = 100.0, note: String = "") =
        device.store.addTransaction(
            NewTransaction(
                type = TransactionType.Expense, amount = amount, accountId = accountId, categoryId = "cat-1",
                date = "2026-06-01T06:00:00.000Z", note = note,
            ),
        )

    private fun ids(device: Device) = device.store.current.transactions.map { it.id }.sorted()

    private fun status(result: SyncResult) = result.status

    private class Pair2(val a: Device, val b: Device, val accountId: String, val txId: String)

    /** A device that set sync up with one account and one expense, and a second that joined it. */
    private suspend fun pair(): Pair2 {
        val a = Device(world)
        val accountId = addAccount(a)
        val txId = spend(a, accountId)
        assertEquals("ok", status(a.engine.setUp(PASS)))
        val b = Device(world)
        assertEquals("ok", status(b.engine.unlock(PASS)))
        return Pair2(a, b, accountId, txId)
    }

    private suspend fun expectFailure(message: String, run: suspend () -> Unit) {
        val error = runCatching { run() }.exceptionOrNull()
        assertEquals(message, error?.message)
    }

    // ---- set up and join ---------------------------------------------------------------------

    @Test fun sendsNothingThatIsNotOnDisk(): Unit = runBlocking {
        val p = pair()
        spend(p.a, p.accountId, note = "unsaved")
        p.a.diskFull = true
        assertEquals("storage", status(p.a.engine.sync()))
        p.b.engine.sync()
        assertEquals(1, ids(p.b).size)

        p.a.diskFull = false
        assertEquals("ok", status(p.a.engine.sync()))
        p.b.engine.sync()
        assertEquals(2, ids(p.b).size)
    }

    @Test fun saysWhetherADeviceIsLinkedAndStillJoining(): Unit = runBlocking {
        val p = pair()
        assertTrue(p.a.engine.status().let { it.on && it.linked && !it.joining })

        // The key alone, waiting for the choice: linked, not on.
        val c = Device(world)
        spend(c, addAccount(c, "Mine"), 55.0)
        c.engine.unlock(PASS)
        assertTrue(c.engine.status().let { !it.on && it.linked })

        c.online = false
        assertThrows(Exception::class.java) { runBlocking { c.engine.join("combine") } }
        c.engine.turnOff()
        assertTrue(c.engine.status().let { !it.on && !it.linked })
    }

    @Test fun uploadsFromOneDeviceAndDownloadsOnAnEmptyOne(): Unit = runBlocking {
        val p = pair()
        assertEquals(fingerprint(p.a), fingerprint(p.b))
        assertEquals(900.0, p.b.store.current.accounts[0].balance, 0.0)
        assertTrue(p.b.file!!.conflicts.isEmpty())
        assertEquals("exists", status(p.a.engine.setUp(PASS)))
        assertEquals(0, p.b.engine.status().pending)
    }

    @Test fun doesNotBringBackABuiltInDeletedBeforeSetUp(): Unit = runBlocking {
        val a = Device(world)
        spend(a, addAccount(a))
        a.store.deleteCategory("cat-5")
        a.engine.setUp(PASS)
        val b = Device(world)
        b.engine.unlock(PASS)
        a.engine.sync()
        assertEquals(fingerprint(a), fingerprint(b))
        assertFalse(b.store.current.categories.any { it.id == "cat-5" })
    }

    @Test fun refusesAWrongPassphraseAndKeepsNothing(): Unit = runBlocking {
        pair()
        val c = Device(world)
        assertThrows(WrongPassphraseError::class.java) { runBlocking { c.engine.unlock("nope") } }
        assertNull(c.keys)
        assertEquals("off", status(c.engine.sync()))
    }

    @Test fun asksADeviceWithItsOwnData(): Unit = runBlocking {
        val p = pair()
        val c = Device(world)
        val own = addAccount(c, " bank ")
        spend(c, own, 100.0)
        spend(c, own, 55.0)
        val asked = c.engine.unlock(PASS) as SyncResult.Join
        assertEquals(2, asked.preview.local["transactions"])
        assertEquals(1, asked.preview.synced["transactions"])
        assertEquals(1, asked.preview.duplicates)
        // "Not now" changes nothing on either side.
        assertNull(c.file)
        assertEquals("join", status(c.engine.sync()))
        assertEquals(1, ids(p.a).size)

        assertEquals("ok", status(c.engine.join("combine")))
        assertEquals(3, ids(c).size)
        p.a.engine.sync()
        assertEquals(fingerprint(c), fingerprint(p.a))
        assertEquals(0, c.copies)
    }

    @Test fun replacesTheDeviceWithTheSyncedDataKeepingACopy(): Unit = runBlocking {
        val p = pair()
        val c = Device(world)
        spend(c, addAccount(c, "Mine"), 55.0)
        c.engine.unlock(PASS)
        assertEquals("ok", status(c.engine.join("use")))
        assertEquals(1, c.copies)
        assertEquals(fingerprint(p.a), fingerprint(c))
        assertTrue(c.file!!.conflicts.isEmpty())
    }

    @Test fun joinsAgainWhenItDiedBeforeTheSyncedDataLanded(): Unit = runBlocking {
        for (step in 1 until 40) {
            world = World()
            val p = pair()
            val c = Device(world)
            spend(c, addAccount(c, "Mine"), 55.0)
            c.engine.unlock(PASS)
            c.crashIn = step
            val done = try {
                c.engine.join("use")
                true
            } catch (error: Exception) {
                if (!c.crashed) throw error
                false
            }
            c.restart()
            if (c.engine.sync().status == "join") c.engine.join("use")
            c.engine.sync()
            p.a.engine.sync()
            assertEquals("crash at step $step", 1, ids(p.a).size)
            assertEquals("crash at step $step", fingerprint(p.a), fingerprint(c))
            if (done) break
        }
    }

    @Test fun hasARowAddedWhileJoiningInTheSafetyCopy(): Unit = runBlocking {
        pair()
        val c = Device(world)
        val own = addAccount(c, "Mine")
        c.engine.unlock(PASS)
        var late = ""
        // Typed in while the copy is being written.
        c.duringCopy = { if (late.isEmpty()) late = spend(c, own, 7.0) }
        c.engine.join("use")
        assertTrue("transactions:$late" in c.kept)
        assertEquals(2, c.copies)
    }

    @Test fun forgetsEverythingWhenTurnedOffOrSignedInAsSomeoneElse(): Unit = runBlocking {
        val p = pair()
        p.a.engine.turnOff()
        assertNull(p.a.file)
        assertNull(p.a.keys)
        assertNull(p.a.store.current.syncLink)
        p.b.userId = 2
        assertEquals("off", status(p.b.engine.sync()))
        assertNull(p.b.keys)
        p.b.userId = null
        assertEquals("signedOut", status(p.b.engine.sync()))
    }

    @Test fun stopsARunningSyncWhenTurnedOff(): Unit = runBlocking {
        val p = pair()
        spend(p.a, p.accountId)
        var off: Job? = null
        p.a.duringRequest = {
            if (off == null) off = launch(start = CoroutineStart.UNDISPATCHED) { p.a.engine.turnOff() }
        }
        assertEquals("aborted", status(p.a.engine.sync()))
        off!!.join()
        assertNull(p.a.file)
        assertEquals(1, server.pushes.size)
    }

    @Test fun turnsOffEvenWhenItsCallerGoesAwayWhileWaiting(): Unit = runBlocking {
        val p = pair()
        val started = CompletableDeferred<Unit>()
        val answer = CompletableDeferred<Unit>()
        p.a.duringRequest = {
            started.complete(Unit)
            answer.await()
        }
        val sync = launch { p.a.engine.sync() }
        started.await()
        // Signing out from a screen that closes while a sync holds the lock.
        val off = launch(start = CoroutineStart.UNDISPATCHED) { p.a.engine.turnOff() }
        off.cancel()
        answer.complete(Unit)
        off.join()
        sync.join()
        assertNull(p.a.file)
        assertNull(p.a.keys)
        assertNull(p.a.store.current.syncLink)
    }

    // ---- one sync ----------------------------------------------------------------------------

    @Test fun pagesThePullAndBatchesThePush(): Unit = runBlocking {
        server.pageRows = 40
        val a = Device(world)
        val accountId = addAccount(a)
        a.store.bulkAddTransactions(
            List(1200) {
                NewTransaction(
                    type = TransactionType.Expense, amount = 1.0, accountId = accountId, categoryId = "cat-1",
                    date = "2026-06-01T06:00:00.000Z", note = "n$it",
                )
            },
        )
        a.engine.setUp(PASS)
        assertTrue(server.pushes.size > 2)
        assertTrue(server.pushes.all { it.rows.size <= 500 })
        val b = Device(world)
        b.engine.unlock(PASS)
        assertEquals(fingerprint(a), fingerprint(b))
    }

    @Test fun keepsWhatALostReplyHadSentWithoutDoublingIt(): Unit = runBlocking {
        val p = pair()
        spend(p.a, p.accountId, 7.0)
        p.a.loseReply = true
        expectFailure("reply lost") { p.a.engine.sync() }
        assertEquals(1, p.a.file!!.outbox.size)
        p.a.engine.sync()
        p.b.engine.sync()
        assertTrue(p.a.file!!.outbox.isEmpty())
        assertTrue(p.a.file!!.conflicts.isEmpty())
        assertEquals(2, ids(p.b).size)
    }

    @Test fun doesNotBringBackARowDeletedElsewhereAfterALostReply(): Unit = runBlocking {
        val p = pair()
        val id = spend(p.a, p.accountId, 7.0)
        p.a.loseReply = true
        expectFailure("reply lost") { p.a.engine.sync() }
        p.b.engine.sync()
        p.b.store.deleteTransaction(id)
        p.b.engine.sync()
        p.a.engine.sync()
        p.b.engine.sync()
        assertFalse(id in ids(p.a))
        assertFalse(id in ids(p.b))
    }

    @Test fun mergesAConflictAndPushesAgain(): Unit = runBlocking {
        val p = pair()
        p.a.store.updateTransaction(p.txId) { it.copy(note = "from a") }
        p.b.store.updateTransaction(p.txId) { it.copy(amount = 250.0) }
        // b pushes between a's pull and a's push.
        var armed = false
        val push = server.push
        server.push = { body ->
            if (!armed) {
                armed = true
                p.b.engine.sync()
            }
            push(body)
        }
        assertEquals("ok", status(p.a.engine.sync()))
        p.b.engine.sync()
        assertEquals(fingerprint(p.a), fingerprint(p.b))
        val tx = p.b.store.current.transactions[0]
        assertEquals("from a", tx.note)
        assertEquals(250.0, tx.amount, 0.0)
    }

    @Test fun keepsBothHalvesOfASettlementDeletedElsewhereWhilePushing(): Unit = runBlocking {
        val p = pair()
        val personId = p.a.store.addPerson(NewPerson("p", "x", "#000"))
        val tx = spend(p.a, p.accountId, 40.0)
        val entry = p.a.store.addDebtEntry(NewDebtEntry(personId, 40.0, "2026-06-01T06:00:00.000Z", "", tx))
        p.a.engine.sync()
        p.b.engine.sync()
        p.b.store.updateTransaction(tx) { it.copy(note = "from b") }
        p.a.store.deleteDebtEntry(entry)
        val push = server.push
        server.push = { body ->
            server.push = push
            p.a.engine.sync()
            push(body)
        }
        p.b.engine.sync()
        p.a.engine.sync()
        for (device in listOf(p.a, p.b)) {
            assertTrue(tx in ids(device))
            assertTrue(device.store.current.debtEntries.any { it.id == entry })
        }
        assertEquals(fingerprint(p.a), fingerprint(p.b))
    }

    @Test fun bringsBackTheEntryDeletedWhileItsTransactionWasGone(): Unit = runBlocking {
        for (whenSent in listOf("unsent", "sent", "sent blind")) {
            world = World()
            val p = pair()
            val personId = p.a.store.addPerson(NewPerson("p", "x", "#000"))
            val tx = spend(p.a, p.accountId, 40.0)
            val entry = p.a.store.addDebtEntry(NewDebtEntry(personId, 40.0, "2026-06-01T06:00:00.000Z", "", tx))
            p.a.engine.sync()
            p.b.engine.sync()
            // B deletes the account, and later the entry left without its money.
            p.b.store.deleteAccount(p.accountId)
            p.b.engine.sync()
            p.b.store.deleteDebtEntry(entry)
            if (whenSent == "sent") p.b.engine.sync()
            // A, which has not heard, uses the account, so it comes back with its transactions.
            spend(p.a, p.accountId, 5.0)
            if (whenSent == "sent blind") {
                val push = server.push
                server.push = { body ->
                    server.push = push
                    p.a.engine.sync()
                    push(body)
                }
                p.b.engine.sync()
            } else p.a.engine.sync()
            for (device in listOf(p.b, p.a, p.b)) device.engine.sync()
            for (device in listOf(p.a, p.b)) {
                assertTrue(whenSent, tx in ids(device))
                assertTrue(whenSent, device.store.current.debtEntries.any { it.id == entry })
            }
            assertEquals(whenSent, fingerprint(p.a), fingerprint(p.b))
        }
    }

    @Test fun keepsTheEntryOfAPairDeletedAfterALostReplyWhenTheTransactionWasEdited(): Unit = runBlocking {
        val p = pair()
        val personId = p.a.store.addPerson(NewPerson("p", "x", "#000"))
        val tx = spend(p.a, p.accountId, 40.0)
        val entry = p.a.store.addDebtEntry(NewDebtEntry(personId, 40.0, "2026-06-01T06:00:00.000Z", "", tx))
        p.a.loseReply = true
        assertThrows(Exception::class.java) { runBlocking { p.a.engine.sync() } }
        p.b.engine.sync()
        p.b.store.updateTransaction(tx) { it.copy(note = "from b") }
        p.b.engine.sync()
        p.a.store.deleteTransaction(tx)
        for (device in listOf(p.a, p.b)) device.engine.sync()
        for (device in listOf(p.a, p.b)) {
            assertTrue(tx in ids(device))
            assertTrue(device.store.current.debtEntries.any { it.id == entry })
        }
        assertEquals(fingerprint(p.a), fingerprint(p.b))
    }

    @Test fun keepsARowDeletedAfterItWasAppliedAndTheAppDied(): Unit = runBlocking {
        for (step in 1 until 20) {
            world = World()
            val p = pair()
            val id = spend(p.a, p.accountId, 7.0)
            p.a.engine.sync()
            p.b.crashIn = step
            val done = try {
                p.b.engine.sync()
                true
            } catch (error: Exception) {
                if (!p.b.crashed) throw error
                false
            }
            p.b.restart()
            // Only a row that reached the ledger can be deleted there.
            if (id in ids(p.b)) {
                p.b.store.deleteTransaction(id)
                p.b.engine.sync()
                p.a.engine.sync()
                assertFalse("crash at step $step", id in ids(p.a))
                assertFalse("crash at step $step", id in ids(p.b))
            }
            if (done) break
        }
    }

    @Test fun doesNotReadAShortPageAsTheWholeCopy(): Unit = runBlocking {
        val p = pair()
        val pull = server.pull
        server.pull = { since, from, limit -> pull(since, from, limit).copy(rows = emptyList(), hasMore = true) }
        p.a.appVersion = "2"
        p.a.restart()
        assertEquals("retry", status(p.a.engine.sync()))
        assertTrue(p.txId in ids(p.a))
    }

    @Test fun startsOverAfterA410(): Unit = runBlocking {
        val p = pair()
        p.b.store.deleteTransaction(p.txId)
        p.b.engine.sync()
        world.now = world.now.plus(Duration.ofDays(200))
        spend(p.b, p.accountId, 3.0)
        p.b.engine.sync()
        assertTrue(server.copy!!.state.purgedSeq > p.a.file!!.lastSeq)
        assertEquals("ok", status(p.a.engine.sync()))
        assertEquals(fingerprint(p.b), fingerprint(p.a))
        assertFalse(p.txId in ids(p.a))
    }

    @Test fun combinesAgainWhenTheServerWentBackInTime(): Unit = runBlocking {
        val p = pair()
        val dump = server.copy!!.dump()
        val id = spend(p.a, p.accountId, 7.0)
        p.a.engine.sync()
        p.a.engine.sync()
        server.copy = dump
        assertEquals("ok", status(p.a.engine.sync()))
        p.b.engine.sync()
        assertTrue(id in ids(p.b))
        assertEquals(fingerprint(p.a), fingerprint(p.b))
    }

    @Test fun joinsAgainWhenAnOlderCopyOfTheLedgerCameBack(): Unit = runBlocking {
        val p = pair()
        val old = p.a.store.current.syncLink
        val before = p.a.store.current.transactions
        spend(p.b, p.accountId, 9.0)
        p.b.engine.sync()
        p.a.engine.sync()
        p.a.store.setState { it.copy(syncLink = old, transactions = before) }
        assertEquals("join", status(p.a.engine.sync()))
        assertEquals("ok", status(p.a.engine.join("combine")))
        assertEquals(2, ids(p.a).size)
    }

    @Test fun asksBeforeAPushThatWouldDeleteMuch(): Unit = runBlocking {
        for (answer in listOf("delete", "restore")) {
            world = World()
            val p = pair()
            val many = List(30) { spend(p.a, p.accountId, it + 1.0) }
            p.a.engine.sync()
            p.a.store.bulkDeleteTransactions(many)
            val asked = p.a.engine.sync() as SyncResult.ConfirmDeletions
            assertEquals(listOf("transactions") to 30, asked.collections to asked.count)
            p.b.engine.sync()
            assertEquals(31, ids(p.b).size)
            assertEquals("ok", status(p.a.engine.confirmDeletions(answer, asked.keys)))
            p.b.engine.sync()
            assertEquals(if (answer == "delete") 1 else 31, ids(p.a).size)
            assertEquals(fingerprint(p.a), fingerprint(p.b))
        }
    }

    @Test fun approvesOnlyTheDeletionsItAskedAbout(): Unit = runBlocking {
        val p = pair()
        val many = List(100) { spend(p.a, p.accountId, it + 1.0) }
        p.a.engine.sync()
        p.a.store.bulkDeleteTransactions(many.subList(0, 30))
        val asked = p.a.engine.sync() as SyncResult.ConfirmDeletions
        p.a.store.bulkDeleteTransactions(many.subList(30, 90))
        p.a.engine.sync()
        val again = p.a.engine.confirmDeletions("delete", asked.keys) as SyncResult.ConfirmDeletions
        assertEquals(60, again.count)
        p.b.engine.sync()
        assertEquals(101, ids(p.b).size)
    }

    // ---- a device that had not heard ---------------------------------------------------------

    private fun at(iso: String) {
        world.now = Instant.parse(iso)
    }

    private fun balanceOf(device: Device, id: String) = device.store.current.accounts.first { it.id == id }.balance

    private fun dueWork(device: Device) {
        device.store.processRecurring()
        device.store.processMaturities()
        device.store.captureNetWorthSnapshots()
    }

    private class Funded(val a: Device, val b: Device, val bank: String)

    private suspend fun funded(build: (a: Device, bank: String) -> Unit): Funded {
        world = World(Instant.parse("2026-01-01T06:00:00.000Z"))
        val a = Device(world)
        val bank = addAccount(a)
        spend(a, bank, 0.5)
        build(a, bank)
        a.engine.setUp(PASS)
        val b = Device(world)
        b.engine.unlock(PASS)
        return Funded(a, b, bank)
    }

    private fun rent(a: Device, bank: String, goalId: String? = null) = a.store.addRecurring(
        NewRecurring(
            type = TransactionType.Expense, amount = 100.0, accountId = bank, categoryId = "cat-1", note = "Rent",
            frequency = RecurrenceFrequency.Monthly, startDate = "2026-02-01T06:00:00.000Z", goalId = goalId,
        ),
    )

    private fun trip(a: Device) = a.store.addGoal(NewGoal("Trip", "x", "#000", 900.0))

    private fun posted(device: Device) = device.store.current.transactions.first { it.recurringId != null }.id

    private suspend fun settle(f: Funded) {
        for (device in listOf(f.b, f.a, f.b, f.a)) assertEquals("ok", status(device.engine.sync()))
        assertEquals(fingerprint(f.a), fingerprint(f.b))
    }

    @Test fun doesNotBringADeletedDepositBackByMaturingIt(): Unit = runBlocking {
        var fd = ""
        val f = funded { a, bank ->
            fd = a.store.addDeposit(
                NewDeposit(
                    type = AccountType.Fd, name = "FD", color = "#000", deductPast = true,
                    terms = DepositTerms(
                        amount = 500.0, interestRate = 7.0, startDate = "2026-01-01T06:00:00.000Z",
                        maturityDate = "2026-02-01T06:00:00.000Z", linkedAccountId = bank,
                    ),
                ),
            )
        }
        assertTrue(f.a.store.deleteAccount(fd))
        f.a.engine.sync()
        at("2026-03-05T06:00:00.000Z")
        dueWork(f.b)
        settle(f)
        assertEquals(listOf(f.bank), f.a.store.current.accounts.map { it.id })
        assertEquals(999.5, balanceOf(f.a, f.bank), 0.0)
    }

    @Test fun keepsASentPostingOfAnOccurrenceThisDeviceSkipped(): Unit = runBlocking {
        var id = ""
        val f = funded { a, bank -> id = rent(a, bank) }
        at("2026-02-05T06:00:00.000Z")
        dueWork(f.a)
        f.a.engine.sync()
        at("2026-03-15T06:00:00.000Z")
        f.b.store.setRecurringPaused(id, true)
        f.b.store.setRecurringPaused(id, false, skipMissed = true)
        at("2026-04-05T06:00:00.000Z")
        dueWork(f.b)
        settle(f)
        // February, posted by A, and April, posted by B.
        assertEquals(799.5, balanceOf(f.a, f.bank), 0.0)
    }

    @Test fun leavesALoanOpenWhenTheInstallmentThatClosedItIsTakenOut(): Unit = runBlocking {
        val f = funded { a, bank ->
            a.store.addLoan(
                NewLoan(
                    name = "Loan", principal = 200.0, interestRate = 0.0, tenureMonths = 2,
                    startDate = "2026-02-01T06:00:00.000Z", accountId = bank, categoryId = "cat-1",
                ),
            )
        }
        at("2026-02-15T06:00:00.000Z")
        f.a.store.setRecurringPaused(f.a.store.current.loans.single().recurringId!!, true)
        f.a.engine.sync()
        at("2026-05-15T06:00:00.000Z")
        dueWork(f.b)
        assertTrue(!f.b.store.current.loans.single().closedAt.isNullOrEmpty())
        settle(f)
        assertEquals(899.5, balanceOf(f.a, f.bank), 0.0)
        assertTrue(f.a.store.current.loans.single().closedAt.isNullOrEmpty())
    }

    @Test fun keepsALoanInstallmentPostedElsewhereWhenTheLoanWasClosedAndReopenedHere(): Unit = runBlocking {
        val f = funded { a, bank ->
            a.store.addLoan(
                NewLoan(
                    name = "Loan", principal = 600.0, interestRate = 0.0, tenureMonths = 6,
                    startDate = "2026-02-01T06:00:00.000Z", accountId = bank, categoryId = "cat-1",
                ),
            )
        }
        at("2026-02-15T06:00:00.000Z")
        dueWork(f.a)
        val emi = posted(f.a)
        f.a.engine.sync()
        // Reopening counts the installment as paid outside Finio, without a row for it.
        val loanId = f.b.store.current.loans.single().id
        f.b.store.setLoanClosed(loanId, true)
        f.b.store.setLoanClosed(loanId, false)
        settle(f)
        assertTrue(emi in ids(f.a))
        assertEquals(899.5, balanceOf(f.a, f.bank), 0.0)
    }

    @Test fun keepsTheMonthsAJoiningDeviceCapturedLongAgo(): Unit = runBlocking {
        world = World(Instant.parse("2024-02-10T06:00:00.000Z"))
        val b = Device(world)
        val own = addAccount(b, "Old")
        fun add(device: Device, account: String, date: String) = device.store.addTransaction(
            NewTransaction(type = TransactionType.Expense, amount = 1.0, accountId = account, categoryId = "cat-1", date = date),
        )
        add(b, own, "2024-01-05T06:00:00.000Z")
        dueWork(b)
        at("2026-02-10T06:00:00.000Z")
        val a = Device(world)
        add(a, addAccount(a), "2023-12-01T06:00:00.000Z")
        a.engine.setUp(PASS)
        b.engine.unlock(PASS)
        assertEquals("ok", status(b.engine.join("combine")))
        // Too old to be captured again, so dropping it would lose it for good.
        assertTrue(b.store.current.netWorthSnapshots.any { it.periodKey == "2024-01" })
    }

    @Test fun postsNothingForARuleThatWasPaused(): Unit = runBlocking {
        var id = ""
        val f = funded { a, bank -> id = rent(a, bank) }
        at("2026-01-15T06:00:00.000Z")
        f.a.store.setRecurringPaused(id, true)
        f.a.engine.sync()
        at("2026-05-15T06:00:00.000Z")
        dueWork(f.b)
        settle(f)
        assertEquals(999.5, balanceOf(f.b, f.bank), 0.0)
        val rule = f.b.store.current.recurring.single()
        assertEquals(0, rule.occurrenceCount)
        assertNull(rule.lastRunDate)
    }

    @Test fun keepsWhatWasDueBeforeThePauseAndDropsTheRest(): Unit = runBlocking {
        var id = ""
        val f = funded { a, bank -> id = rent(a, bank) }
        at("2026-03-15T06:00:00.000Z")
        f.a.store.setRecurringPaused(id, true)
        f.a.engine.sync()
        at("2026-05-15T06:00:00.000Z")
        dueWork(f.b)
        settle(f)
        // February and March were due while it ran; nobody posted them but B.
        assertEquals(799.5, balanceOf(f.a, f.bank), 0.0)
        assertEquals(2, f.a.store.current.recurring.single().occurrenceCount)
    }

    @Test fun doesNotBringADeletedGoalBackWithAnAutoFundingContribution(): Unit = runBlocking {
        var goalId = ""
        val f = funded { a, bank ->
            goalId = trip(a)
            rent(a, bank, goalId)
        }
        f.a.store.deleteGoal(goalId)
        f.a.engine.sync()
        at("2026-02-05T06:00:00.000Z")
        dueWork(f.b)
        settle(f)
        assertTrue(f.a.store.current.goals.isEmpty())
        assertTrue(f.a.store.current.goalContributions.isEmpty())
        assertEquals(2, f.a.store.current.transactions.size)
    }

    @Test fun keepsACorrectionToAPostedRowOverAnUntouchedPosting(): Unit = runBlocking {
        val f = funded { a, bank -> rent(a, bank, trip(a)) }
        at("2026-02-05T06:00:00.000Z")
        dueWork(f.a)
        f.a.store.updateTransaction(posted(f.a)) { it.copy(amount = 123.0) }
        dueWork(f.b)
        settle(f)
        assertEquals(876.5, balanceOf(f.b, f.bank), 0.0)
        assertEquals(listOf(123.0), f.b.store.current.goalContributions.map { it.amount })
    }

    @Test fun keepsAPostedRowDeletedWhenItWasDeletedBeforeItWasSent(): Unit = runBlocking {
        val f = funded { a, bank -> rent(a, bank, trip(a)) }
        at("2026-02-05T06:00:00.000Z")
        dueWork(f.a)
        f.a.store.deleteTransaction(posted(f.a))
        dueWork(f.b)
        settle(f)
        assertEquals(999.5, balanceOf(f.b, f.bank), 0.0)
        assertTrue(f.b.store.current.goalContributions.isEmpty())
    }

    @Test fun takesAClosedMonthAgainOnceItHasTheRowsItMissed(): Unit = runBlocking {
        fun spendNow(device: Device, accountId: String, amount: Double) = device.store.addTransaction(
            NewTransaction(
                type = TransactionType.Expense, amount = amount, accountId = accountId, categoryId = "cat-1",
                date = world.now.toIso(),
            ),
        )
        // January needs a row both know, or B would have nothing to capture.
        val f = funded { a, bank -> spendNow(a, bank, 1.0) }
        at("2026-01-20T06:00:00.000Z")
        spendNow(f.a, f.bank, 70.0)
        f.a.engine.sync()
        at("2026-02-01T06:00:00.000Z")
        dueWork(f.b)
        settle(f)
        dueWork(f.a)
        dueWork(f.b)
        settle(f)
        // The first expense of all is dated in June. Without B's capture being redone this is 999.
        assertEquals(929.0, f.a.store.current.netWorthSnapshots.first { it.periodKey == "2026-01" }.assets, 0.0)
    }

    @Test fun doesNotCallTwoPostingsOfOneOccurrenceAChangeOnBothDevices(): Unit = runBlocking {
        val f = funded { a, bank -> rent(a, bank) }
        at("2026-02-05T06:00:00.000Z")
        dueWork(f.a)
        at("2026-02-05T07:00:00.000Z")
        dueWork(f.b)
        settle(f)
        assertTrue(f.a.file!!.conflicts.isEmpty())
        assertTrue(f.b.file!!.conflicts.isEmpty())
    }

    // ---- the order of a joined device --------------------------------------------------------

    @Test fun showsAJoinedDeviceInTheOrderOfTheDeviceItCameFrom(): Unit = runBlocking {
        val a = Device(world)
        // Made in one go, so `createdAt` can be the same.
        for (i in 0 until 6) addAccount(a, "acc $i")
        for (i in 0 until 6) {
            a.store.addCategory(NewCategory("cat $i", "x", "#000", CategoryType.Expense))
            a.store.addLabel(NewLabel("lbl $i", "#000"))
        }
        // A ledger whose built-ins are not in the order a fresh install has them.
        a.store.setState { it.copy(categories = it.categories.drop(1) + it.categories.first()) }
        a.engine.setUp(PASS)
        // A later edit must not move a row for whoever joins next.
        val renamed = a.store.current.categories.let { it[it.size - 3].id }
        a.store.updateCategory(renamed) { it.copy(name = "renamed") }
        a.engine.sync()
        val pushed = server.pushes.size

        val b = Device(world)
        b.engine.unlock(PASS)
        assertEquals(a.store.current.accounts.map { it.name }, b.store.current.accounts.map { it.name })
        assertEquals(a.store.current.categories.map { it.name }, b.store.current.categories.map { it.name })
        assertEquals(a.store.current.labels.map { it.name }, b.store.current.labels.map { it.name })
        // And nothing is sent just to say so.
        a.engine.sync()
        b.engine.sync()
        assertEquals(pushed, server.pushes.size)
    }

    @Test fun holdsARecordItCannotApplyAndReadsItAgainAfterAnUpdate(): Unit = runBlocking {
        val p = pair()
        val a = p.a
        val row = sealRow(a.keys!!.keys, 1, SyncPlainRow(2, "transactions", "new-kind"), false)
        server.transport.push(
            PushBody(a.keys!!.keyId, 1, rows = listOf(PushRow(row.rowKey, 0, row.iv, row.ciphertext, false))),
        )
        assertEquals("ok", status(a.engine.sync()))
        assertEquals(true, a.file!!.base.getValue("transactions:new-kind").held)
        val pushes = server.pushes.size
        a.engine.sync()
        assertEquals(pushes, server.pushes.size)

        a.appVersion = "1.1.0"
        a.restart()
        val seen = mutableListOf<Long>()
        val pull = server.pull
        server.pull = { since, from, limit ->
            seen += since
            pull(since, from, limit)
        }
        a.engine.sync()
        assertEquals(0L, seen.first())
    }

    @Test fun stopsWithoutTouchingAnythingFor426AFullDiskOrARemovedCopy(): Unit = runBlocking {
        val p = pair()
        spend(p.a, p.accountId)
        val before = fingerprint(p.a)
        server.copy!!.state = server.copy!!.state.copy(minSchema = 2)
        assertEquals("update", status(p.a.engine.sync()))
        server.copy!!.state = server.copy!!.state.copy(minSchema = 1)
        p.a.diskFull = true
        assertEquals("storage", status(p.a.engine.sync()))
        p.a.diskFull = false
        server.copy = null
        assertEquals("removed", status(p.a.engine.sync()))
        assertNull(server.copy)
        assertEquals(before, fingerprint(p.a))
    }

    // ---- keys --------------------------------------------------------------------------------

    @Test fun changesThePassphraseWithoutChangingTheKey(): Unit = runBlocking {
        val p = pair()
        val keyId = p.a.keys!!.keyId
        assertThrows(WrongPassphraseError::class.java) { runBlocking { p.a.engine.changePassphrase("nope", "x") } }
        p.a.engine.changePassphrase(PASS, "new pass")
        assertEquals(2, p.a.file!!.keyVersion)
        assertEquals("ok", status(p.b.engine.sync()))
        assertEquals(1, p.b.passphraseChanges)
        assertEquals("ok", status(p.b.engine.unlock("new pass")))
        assertEquals(keyId, p.b.keys!!.keyId)
    }

    @Test fun resetsSyncAndAnotherDeviceLosesNothing(): Unit = runBlocking {
        val p = pair()
        // b sends a row that a never sees before it resets, and keeps another to itself.
        val sent = spend(p.b, p.accountId, 11.0)
        p.b.engine.sync()
        val unsent = spend(p.b, p.accountId, 12.0)
        val pull = server.pull
        server.pull = { _, _, _ -> throw Offline("no network") }
        val delete = server.deleteState
        server.deleteState = {
            server.pull = pull
            delete()
        }
        assertEquals("ok", status(p.a.engine.resetSync("second")))

        assertEquals("keyChanged", status(p.b.engine.sync()))
        assertEquals("ok", status(p.b.engine.unlock("second")))
        p.a.engine.sync()
        assertEquals(ids(p.b), ids(p.a))
        assertTrue(ids(p.a).containsAll(listOf(sent, unsent)))
    }

    // ---- after another device reset sync -----------------------------------------------------

    @Test fun deletesNothingWhenTheNewCopyIsStillEmpty(): Unit = runBlocking {
        val p = pair()
        val sent = spend(p.b, p.accountId, 11.0)
        p.b.engine.sync()
        // a never sees that row, resets, and its upload does not get through.
        val pull = server.pull
        val push = server.push
        val delete = server.deleteState
        server.pull = { _, _, _ -> throw Offline("no network") }
        server.deleteState = {
            server.pull = pull
            delete()
        }
        server.push = { throw Offline("no network") }
        expectFailure("no network") { p.a.engine.resetSync("second") }
        server.push = push
        p.b.engine.unlock("second")
        // The new copy's numbers pass those of the old one before b looks again.
        for (i in 0 until 100) spend(p.a, p.accountId, i + 1.0)
        p.a.engine.sync()
        p.b.engine.sync()
        p.a.engine.sync()
        assertTrue(sent in ids(p.a))
        assertTrue(sent in ids(p.b))
        assertEquals(fingerprint(p.a), fingerprint(p.b))
    }

    @Test fun doesNotDeleteACopyThisAppIsTooOldToRead(): Unit = runBlocking {
        val p = pair()
        server.copy!!.state = server.copy!!.state.copy(minSchema = 2)
        assertEquals("update", status(p.a.engine.resetSync("second")))
        assertEquals(2, server.copy!!.state.minSchema)
    }

    @Test fun keepsADeletionMadeBeforeUnlockingAndWillNotResetTheNewCopy(): Unit = runBlocking {
        val p = pair()
        p.a.engine.resetSync("second")
        val copy = server.copy!!.state.keyId
        assertEquals("keyChanged", status(p.b.engine.resetSync("third")))
        assertEquals(copy, server.copy!!.state.keyId)
        p.b.store.deleteTransaction(p.txId)
        p.b.engine.unlock("second")
        p.a.engine.sync()
        assertEquals(emptyList<String>(), ids(p.a))
        assertEquals(emptyList<String>(), ids(p.b))
    }

    @Test fun stillKnowsARowItHadSentWithoutAnAnswer(): Unit = runBlocking {
        val p = pair()
        val id = spend(p.a, p.accountId, 7.0)
        p.a.loseReply = true
        expectFailure("reply lost") { p.a.engine.sync() }
        p.b.engine.sync()
        p.b.engine.resetSync("second")
        p.a.store.deleteTransaction(id)
        p.a.engine.unlock("second")
        p.b.engine.sync()
        assertFalse(id in ids(p.a))
        assertFalse(id in ids(p.b))
    }

    // ---- a rule deleted on its own, and a device with an older copy of it ----------------------

    private class Shared(val a: Device, val b: Device, val ruleId: String)

    /** A and B share a monthly rule; nothing is posted yet. */
    private suspend fun sharedRule(): Shared {
        world = World(Instant.parse("2026-01-01T06:00:00.000Z"))
        val a = Device(world)
        val id = rent(a, addAccount(a))
        a.engine.setUp(PASS)
        val b = Device(world)
        b.engine.unlock(PASS)
        return Shared(a, b, id)
    }

    private fun postings(device: Device) =
        device.store.current.transactions.filter { it.recurringId != null }.map { it.date.take(7) }.sorted()

    private suspend fun ok(device: Device) = assertEquals("ok", status(device.engine.sync()))

    private fun deletePostings(device: Device) {
        device.store.bulkDeleteTransactions(device.store.current.transactions.map { it.id })
    }

    /** A posts what is due and syncs it, then deletes those entries and the rule. */
    private suspend fun postAndDelete(f: Shared, pushes: Int) {
        f.a.store.processRecurring()
        ok(f.a)
        deletePostings(f.a)
        if (pushes == 2) ok(f.a)
        f.a.store.deleteRecurring(f.ruleId)
        ok(f.a)
    }

    /** After everyone has synced and done its due work, the deleted rows are still deleted. */
    private suspend fun staysDeleted(a: Device, other: Device) {
        for (device in listOf(other, a, other, a)) {
            ok(device)
            device.store.processRecurring()
        }
        ok(a)
        ok(other)
        assertEquals(emptyList<String>(), postings(a))
        assertEquals(emptyList<String>(), postings(other))
        assertEquals(fingerprint(a), fingerprint(other))
    }

    @Test fun keepsAPostingDeletedWhenItsRuleWasDeletedToo(): Unit = runBlocking {
        for (pushes in 1..2) {
            for (postsFirst in listOf(true, false)) {
                val f = sharedRule()
                at("2026-02-05T06:00:00.000Z")
                postAndDelete(f, pushes)
                at("2026-02-20T06:00:00.000Z")
                if (postsFirst) f.b.store.processRecurring()
                staysDeleted(f.a, f.b)
                assertTrue(f.b.store.current.recurring.isEmpty())
            }
        }
    }

    @Test fun keepsAPostingDeletedWhenTheRuleComesBackThroughAnEdit(): Unit = runBlocking {
        for (pushes in 1..2) {
            val f = sharedRule()
            at("2026-02-05T06:00:00.000Z")
            postAndDelete(f, pushes)
            f.b.store.updateRecurring(f.ruleId) { it.copy(note = "Flat") }
            staysDeleted(f.a, f.b)
            val rule = f.b.store.current.recurring.single()
            assertEquals("Flat", rule.note)
            assertEquals(1, rule.occurrenceCount)
        }
    }

    @Test fun keepsAPostingDeletedWhenTheEditedRuleHadNotGotAsFar(): Unit = runBlocking {
        for (pushes in 1..2) {
            val f = sharedRule()
            at("2026-02-05T06:00:00.000Z")
            f.b.store.processRecurring()
            f.b.store.updateRecurring(f.ruleId) { it.copy(note = "Flat") }
            at("2026-03-05T06:00:00.000Z")
            postAndDelete(f, pushes)
            staysDeleted(f.a, f.b)
        }
    }

    @Test fun keepsAPostingDeletedWhenAnOlderCopyOfTheLedgerJoinsLater(): Unit = runBlocking {
        for (pushes in 1..2) {
            val f = sharedRule()
            val older = f.b.copyLedger()
            at("2026-02-05T06:00:00.000Z")
            postAndDelete(f, pushes)
            // As restored from a backup file: the rows and the rule, no link.
            val c = Device(world)
            c.restoreLedger(older.copy(syncLink = null))
            assertEquals("join", status(c.engine.unlock(PASS)))
            assertEquals("ok", status(c.engine.join("combine")))
            c.store.processRecurring()
            staysDeleted(f.a, c)
        }
    }

    @Test fun keepsAPostingDeletedWhenItsRuleWasDeletedBeforeItWasSent(): Unit = runBlocking {
        val f = sharedRule()
        at("2026-02-05T06:00:00.000Z")
        // Posted and the rule deleted between two syncs: the entry goes up with the tombstone.
        f.a.store.processRecurring()
        f.a.store.deleteRecurring(f.ruleId)
        ok(f.a)
        deletePostings(f.a)
        ok(f.a)
        f.b.store.updateRecurring(f.ruleId) { it.copy(note = "Flat") }
        staysDeleted(f.a, f.b)
    }

    @Test fun doesNotWindARuleBackWhenACopyThatRanFurtherJoinsAgain(): Unit = runBlocking {
        val f = sharedRule()
        at("2026-02-05T06:00:00.000Z")
        // Posted, and the entry deleted, before this device ever sent either.
        f.b.store.processRecurring()
        deletePostings(f.b)
        val copy = f.b.copyLedger()
        f.b.engine.turnOff()
        f.b.restoreLedger(copy.copy(syncLink = null))
        assertEquals("join", status(f.b.engine.unlock(PASS)))
        assertEquals("ok", status(f.b.engine.join("combine")))
        f.b.store.processRecurring()
        staysDeleted(f.a, f.b)
    }

    @Test fun movesARevivedRuleOverPostingsThatArrivedAfterItsTombstone(): Unit = runBlocking {
        val f = sharedRule()
        val c = Device(world)
        c.engine.unlock(PASS)
        at("2026-02-05T06:00:00.000Z")
        // B posts; A deletes the rule without having heard, and B deletes it before sending.
        f.b.store.processRecurring()
        f.a.store.deleteRecurring(f.ruleId)
        ok(f.a)
        f.b.store.deleteRecurring(f.ruleId)
        ok(f.b)
        // C's edit brings the rule back, from before anything was posted.
        c.store.updateRecurring(f.ruleId) { it.copy(note = "Flat") }
        ok(c)
        ok(f.a)
        deletePostings(f.a)
        staysDeleted(f.a, c)
        staysDeleted(f.a, f.b)
    }

    @Test fun waitsLongerAfterEachFailure() {
        assertEquals(listOf(5000L, 10000L, 20000L, 300000L), listOf(1, 2, 3, 20).map { retryDelay(it) })
        assertEquals(60000L, retryDelay(1, 429))
    }
}

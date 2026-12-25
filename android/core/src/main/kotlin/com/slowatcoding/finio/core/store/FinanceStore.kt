package com.slowatcoding.finio.core.store

import com.slowatcoding.finio.core.calc.PlannedSnapshot
import com.slowatcoding.finio.core.calc.SnapshotPlanInput
import com.slowatcoding.finio.core.calc.TRANSFER_CATEGORY_ID
import com.slowatcoding.finio.core.calc.budgetScopeKey
import com.slowatcoding.finio.core.calc.isCategoryValidForType
import com.slowatcoding.finio.core.calc.isUpcoming
import com.slowatcoding.finio.core.calc.planNetWorthSnapshots
import com.slowatcoding.finio.core.calc.withCleared
import com.slowatcoding.finio.core.calc.withValuation
import com.slowatcoding.finio.core.data.MISC_CATEGORY_ID
import com.slowatcoding.finio.core.data.NewSampleAccount
import com.slowatcoding.finio.core.data.NewSampleBudget
import com.slowatcoding.finio.core.data.NewSampleContribution
import com.slowatcoding.finio.core.data.NewSampleDebtEntry
import com.slowatcoding.finio.core.data.NewSampleGoal
import com.slowatcoding.finio.core.data.NewSamplePerson
import com.slowatcoding.finio.core.data.NewSampleRecurring
import com.slowatcoding.finio.core.data.NewSampleTransaction
import com.slowatcoding.finio.core.data.SampleDataActions
import com.slowatcoding.finio.core.data.defaultCategories
import com.slowatcoding.finio.core.data.defaultLabels
import com.slowatcoding.finio.core.data.defaultSettings
import com.slowatcoding.finio.core.deposit.accountDeleteBlockers
import com.slowatcoding.finio.core.deposit.depositInvested
import com.slowatcoding.finio.core.deposit.depositMaturityAmount
import com.slowatcoding.finio.core.deposit.depositMaturityDate
import com.slowatcoding.finio.core.deposit.planMaturities
import com.slowatcoding.finio.core.deposit.rdInstallmentsOnOrBefore
import com.slowatcoding.finio.core.id.indiaDate
import com.slowatcoding.finio.core.id.newId
import com.slowatcoding.finio.core.id.sharedId
import com.slowatcoding.finio.core.sync.PulledRecord
import com.slowatcoding.finio.core.sync.SyncApplied
import com.slowatcoding.finio.core.sync.SyncBase
import com.slowatcoding.finio.core.sync.applyToLedger
import com.slowatcoding.finio.core.sync.arrangeByPosition
import com.slowatcoding.finio.core.sync.positionOf
import com.slowatcoding.finio.core.sync.ledgerToRecords
import com.slowatcoding.finio.core.sync.mergeSync
import com.slowatcoding.finio.core.calc.reassignTransactionCategory
import com.slowatcoding.finio.core.model.SyncLink
import com.slowatcoding.finio.core.importing.importedAccounts
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.parseJsDate
import com.slowatcoding.finio.core.js.startOfDay
import com.slowatcoding.finio.core.js.iso
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.loan.LoanScheduleInput
import com.slowatcoding.finio.core.loan.buildAmortizationSchedule
import com.slowatcoding.finio.core.loan.loanInstallmentAmount
import com.slowatcoding.finio.core.loan.loanRuleAmount
import com.slowatcoding.finio.core.loan.loanScheduleInput
import com.slowatcoding.finio.core.loan.loanTermsOn
import com.slowatcoding.finio.core.loan.maxPrepayment
import com.slowatcoding.finio.core.loan.syncLoanRules
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.Budget
import com.slowatcoding.finio.core.model.BudgetPeriod
import com.slowatcoding.finio.core.model.Category
import com.slowatcoding.finio.core.model.CategoryType
import com.slowatcoding.finio.core.model.DebtEntry
import com.slowatcoding.finio.core.model.DepositCompounding
import com.slowatcoding.finio.core.model.DepositTerms
import com.slowatcoding.finio.core.model.FinanceState
import com.slowatcoding.finio.core.model.Goal
import com.slowatcoding.finio.core.model.GoalContribution
import com.slowatcoding.finio.core.model.ImportMode
import com.slowatcoding.finio.core.model.ImportPayload
import com.slowatcoding.finio.core.model.InvestmentTerms
import com.slowatcoding.finio.core.model.InvestmentValuation
import com.slowatcoding.finio.core.model.Label
import com.slowatcoding.finio.core.model.Loan
import com.slowatcoding.finio.core.model.LoanPrepayment
import com.slowatcoding.finio.core.model.LoanRateChange
import com.slowatcoding.finio.core.model.NetWorthSnapshot
import com.slowatcoding.finio.core.model.Person
import com.slowatcoding.finio.core.model.RecurrenceFrequency
import com.slowatcoding.finio.core.model.RecurringTransaction
import com.slowatcoding.finio.core.model.Settings
import com.slowatcoding.finio.core.model.TrackingMode
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionSplit
import com.slowatcoding.finio.core.model.TransactionTemplate
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.period.normalizeMonthStartDay
import com.slowatcoding.finio.core.util.MAX_NAME_LENGTH
import com.slowatcoding.finio.core.util.MAX_NOTE_LENGTH
import com.slowatcoding.finio.core.util.cleanText
import com.slowatcoding.finio.core.util.jsTrim
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import java.time.Instant
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sign

// Port of web/src/store/useFinanceStore.ts — every finance action, as an atomic reducer over
// [FinanceState]. Persistence is the app layer's job (observe [FinanceStore.state] and write
// `encodePersisted`); the persisted envelope and the v1→v16 migrations live in Persistence.kt.
//
// Differences from the Zustand store, all deliberate:
//  - `Partial<T>` updates are `(T) -> T` transforms (the id is always kept). A transform can clear
//    an optional field by setting it to null, which the TS did with an explicit `undefined`.
//  - "Settle up" is a real atomic action ([FinanceStore.settleUp]) instead of two calls from
//    the Debts page.
//  - The undo stashes for linked rows are per store instance rather than module-level.

/** Default category for interest a deposit pays out — the built-in "Interest". */
internal const val INTEREST_CATEGORY_ID = "cat-23"

/** The store state of a fresh install: default categories, labels and settings, no data. */
fun initialFinanceState(): FinanceState =
    FinanceState(categories = defaultCategories, labels = defaultLabels, settings = defaultSettings)

/**
 * Categories the app cannot work without: Transfer (what every transfer is filed under) and
 * Miscellaneous (the catch-all a deleted category's rows are reassigned to).
 */
fun isProtectedCategory(id: String): Boolean = id == TRANSFER_CATEGORY_ID || id == MISC_CATEGORY_ID

/** The category a system-posted transfer carries — the same pick `AddTransaction` makes. */
internal fun transferCategoryId(categories: List<Category>): String =
    categories.find { it.type == CategoryType.Both }?.id ?: MISC_CATEGORY_ID

internal fun interestCategoryId(categories: List<Category>): String {
    if (categories.any { it.id == INTEREST_CATEGORY_ID }) return INTEREST_CATEGORY_ID
    return categories.find { it.type == CategoryType.Income }?.id ?: MISC_CATEGORY_ID
}

private fun reassignTransactionCategory(t: Transaction, deletedId: String, fallbackId: String): Transaction {
    val (categoryId, splits) = reassignTransactionCategory(t.categoryId, t.splits, deletedId, fallbackId)
    return t.copy(categoryId = categoryId, splits = splits)
}

/**
 * Adds the incoming rows this device does not have (JS Map insertion order). On a shared id the row
 * here stays: rows carry no edit time, and a backup is by nature the older copy.
 */
private fun <T> mergeById(existing: List<T>, incoming: List<T>?, id: (T) -> String): List<T> {
    if (incoming == null) return existing
    val byId = LinkedHashMap<String, T>()
    for (row in existing) byId[id(row)] = row
    for (row in incoming) byId.putIfAbsent(id(row), row)
    return byId.values.toList()
}

/** `addBudget` allows one budget per scope, so a merge must not bring in a second one. */
private fun mergeBudgets(existing: List<Budget>, incoming: List<Budget>?): List<Budget> {
    val scopes = existing.mapTo(HashSet()) { budgetScopeKey(it) }
    return mergeById(existing, incoming?.filter { budgetScopeKey(it) !in scopes }) { it.id }
}

/** One snapshot per financial month; the later capture wins. Sorted by period key. */
internal fun dedupeSnapshotsByPeriod(snapshots: List<NetWorthSnapshot>): List<NetWorthSnapshot> {
    val byPeriod = LinkedHashMap<String, NetWorthSnapshot>()
    for (snapshot in snapshots) {
        val existing = byPeriod[snapshot.periodKey]
        if (existing == null || snapshot.createdAt > existing.createdAt) byPeriod[snapshot.periodKey] = snapshot
    }
    return byPeriod.values.sortedBy { it.periodKey }
}

private fun List<Transaction>.balanceTxs(): List<BalanceTx> = map { it.balanceTx() }

// ---- Action inputs (the TS `Omit<T, 'id' | 'createdAt' …>` shapes) ---------------------------

/** `Omit<Account, 'id' | 'createdAt' | 'openingBalance'>`. */
@Serializable
data class NewAccount(
    val name: String,
    val type: AccountType,
    val color: String,
    val icon: String,
    val balance: Double,
    val creditLimit: Double? = null,
    val statementCloseDay: Int? = null,
    val paymentDueDays: Int? = null,
    val minimumDuePercent: Double? = null,
    val archivedAt: String? = null,
    val deposit: DepositTerms? = null,
    val investment: InvestmentTerms? = null,
)

/** `Omit<Transaction, 'id' | 'createdAt'>`. */
@Serializable
data class NewTransaction(
    val type: TransactionType,
    val amount: Double,
    val accountId: String,
    val toAccountId: String? = null,
    val categoryId: String,
    val date: String,
    val note: String = "",
    val merchant: String? = null,
    val labels: List<String> = emptyList(),
    val recurringId: String? = null,
    val splits: List<TransactionSplit>? = null,
    val refundOf: String? = null,
    val clearedFor: List<String>? = null,
) {
    fun toTransaction(id: String, createdAt: String, note: String = this.note) = Transaction(
        id = id, type = type, amount = amount, accountId = accountId, toAccountId = toAccountId,
        categoryId = categoryId, date = date, note = note, merchant = merchant,
        labels = labels, createdAt = createdAt, recurringId = recurringId, splits = splits,
        refundOf = refundOf, clearedFor = clearedFor,
    )
}

/** `Omit<TransactionTemplate, 'id' | 'createdAt'>`. */
@Serializable
data class NewTemplate(
    val name: String,
    val type: TransactionType,
    val amount: Double,
    val accountId: String,
    val toAccountId: String? = null,
    val categoryId: String,
    val note: String,
    val merchant: String? = null,
    val labels: List<String> = emptyList(),
    val splits: List<TransactionSplit>? = null,
)

/** `Omit<Category, 'id'>`. */
@Serializable
data class NewCategory(val name: String, val icon: String, val color: String, val type: CategoryType)

/** `Omit<Label, 'id'>`. */
@Serializable
data class NewLabel(val name: String, val color: String)

/** `Omit<Budget, 'id' | 'createdAt'>`. */
@Serializable
data class NewBudget(
    val categoryId: String,
    val labelId: String? = null,
    val amount: Double,
    val period: BudgetPeriod,
    val rollover: Boolean,
)

/** `Omit<RecurringTransaction, 'id' | 'createdAt' | 'occurrenceCount' | 'lastRunDate'> & { lastRunDate? }`. */
@Serializable
data class NewRecurring(
    val type: TransactionType,
    val amount: Double,
    val accountId: String,
    val toAccountId: String? = null,
    val categoryId: String,
    val note: String,
    val merchant: String? = null,
    val labels: List<String> = emptyList(),
    val frequency: RecurrenceFrequency,
    val interval: Int? = null,
    val startDate: String,
    val endDate: String? = null,
    val maxOccurrences: Int? = null,
    val pausedAt: String? = null,
    /** Start the schedule mid-stream: occurrences on or before this date are never generated. */
    val lastRunDate: String? = null,
    val goalId: String? = null,
)

/** `Omit<Goal, 'id' | 'createdAt'>`. */
@Serializable
data class NewGoal(
    val name: String,
    val icon: String,
    val color: String,
    val targetAmount: Double,
    val targetDate: String? = null,
    val linkedAccountId: String? = null,
)

/** `Omit<GoalContribution, 'id' | 'createdAt'>`. Negative amount = withdrawal. */
@Serializable
data class NewContribution(val goalId: String, val amount: Double, val date: String, val note: String)

/** `Omit<Person, 'id' | 'createdAt'>`. */
@Serializable
data class NewPerson(val name: String, val icon: String, val color: String)

/** `Omit<DebtEntry, 'id' | 'createdAt'>`. Positive amount = they owe you. */
@Serializable
data class NewDebtEntry(
    val personId: String,
    val amount: Double,
    val date: String,
    val note: String,
    val settledTransactionId: String? = null,
)

/** `Omit<Loan, 'id' | 'createdAt' | 'recurringId'>`. */
@Serializable
data class NewLoan(
    val name: String,
    val principal: Double,
    val interestRate: Double,
    val tenureMonths: Int,
    val startDate: String,
    val accountId: String,
    val categoryId: String,
    val closedAt: String? = null,
    /** The bank's own EMI, when it isn't the formula's. */
    val emi: Double? = null,
    val rateChanges: List<LoanRateChange>? = null,
)

/** `Omit<LoanPrepayment, 'id' | 'createdAt' | 'transactionId'>`. */
@Serializable
data class NewLoanPrepayment(val loanId: String, val amount: Double, val date: String, val note: String)

/** The TS `NewDeposit`. [terms] never carries `recurringId`/`maturedAt`. */
@Serializable
data class NewDeposit(
    /** [AccountType.Fd] or [AccountType.Rd]. */
    val type: AccountType,
    val name: String,
    val color: String,
    val terms: DepositTerms,
    /** Start date in the past: post the FD funding / past RD installments (true), or treat them as already in the deposit (false). */
    val deductPast: Boolean = false,
)

/** `updateDeposit` updates — null = leave unchanged. Compounding and maturity apply to FDs only. */
@Serializable
data class DepositUpdate(
    val name: String? = null,
    val color: String? = null,
    val interestRate: Double? = null,
    val compounding: DepositCompounding? = null,
    val maturityDate: String? = null,
)

/** `updateDebtEntry` updates — null = leave unchanged. */
@Serializable
data class DebtEntryUpdate(val amount: Double? = null, val date: String? = null, val note: String? = null)

/** What [FinanceStore.settleUp] created. Undo is `deleteTransaction(transactionId)` — it removes both. */
data class SettleUpResult(val transactionId: String, val entryId: String)

/**
 * The finance store. Every public method is one atomic step: it reads the current state, computes
 * the next one and publishes it under a lock, so no observer ever sees a half-applied action.
 *
 * [clock] and [idGen] are the TS `new Date()` and `crypto.randomUUID()`; tests inject
 * deterministic ones. Ids are minted in the same order as the TS store mints them.
 */
class FinanceStore(
    initial: FinanceState = initialFinanceState(),
    private val clock: () -> Instant = ::nowInstant,
    private val idGen: () -> String = ::newId,
) {
    private val lock = Any()
    private val _state = MutableStateFlow(initial)
    private val _isHydrated = MutableStateFlow(false)

    /** True while the unhide PIN is active; wired by the app container (the store knows nothing of PINs). */
    @Volatile
    var keepAmountsHidden: () -> Boolean = { false }

    val state: StateFlow<FinanceState> = _state.asStateFlow()
    val isHydrated: StateFlow<Boolean> = _isHydrated.asStateFlow()

    /** Snapshot of the current state (Zustand's `getState()`). */
    val current: FinanceState get() = _state.value

    /**
     * Transactions removed alongside a deleted "Settle up" debt entry, keyed by entry id, so
     * `restoreDebtEntry` (the undo) can put both back. In-memory only.
     */
    private val removedSettlementTransactions = HashMap<String, Transaction>()

    /** Rows in other ledgers that exist because a transaction does. */
    private class LinkedRows {
        val debtEntries = mutableListOf<DebtEntry>()
        val goalContributions = mutableListOf<GoalContribution>()
        val loanPrepayments = mutableListOf<LoanPrepayment>()
    }

    /**
     * The reverse, for every kind of linked row: a "Settled up" entry, the contribution a
     * goal-funding rule posted, and a loan prepayment. Kept by transaction id when that transaction
     * is deleted, so restoring it (Undo) brings them back too.
     */
    private val removedLinks = HashMap<String, LinkedRows>()

    /** The transaction removed together with a deleted prepayment, by prepayment id, for undo. */
    private val removedPrepaymentTransactions = HashMap<String, Transaction>()

    private val isTransactionsOnly: Boolean get() = _state.value.settings.trackingMode == TrackingMode.Transactions

    /**
     * `applyBalanceDelta` that stands down in transactions-only mode. Every balance write in the
     * store goes through this, so the mode is one check rather than one per action. The balances
     * left behind are stale, not wrong: [updateSettings] recomputes them on returning to full mode.
     */
    private fun applyBalanceDelta(accounts: List<Account>, tx: Transaction, direction: Int): List<Account> =
        if (isTransactionsOnly) accounts else applyBalanceDelta(accounts, tx.balanceTx(), direction)

    private inline fun <R> atomically(block: (FinanceState) -> R): R = synchronized(lock) { block(_state.value) }

    private fun publish(next: FinanceState) {
        _state.value = next
    }

    // ---- Linked rows ------------------------------------------------------------------------

    /** Marks a loan paid off and stops its EMI rule, stamping both with the same moment. */
    private fun closeLoan(s: FinanceState, loanId: String, at: String): FinanceState {
        val ruleId = s.loans.find { it.id == loanId }?.recurringId
        return s.copy(
            loans = s.loans.map { if (it.id == loanId) it.copy(closedAt = at) else it },
            recurring = s.recurring.map { if (it.id == ruleId) it.copy(pausedAt = at) else it },
        )
    }

    /**
     * Reopens a loan. EMIs that fell due while it was closed are treated as paid outside Finio, as
     * when a loan is first added — resuming must not charge them all at once.
     */
    private fun reopenLoan(s: FinanceState, loanId: String): FinanceState {
        val ruleId = s.loans.find { it.id == loanId }?.recurringId
        return s.copy(
            loans = s.loans.map { if (it.id == loanId) it.copy(closedAt = null) else it },
            recurring = s.recurring.map {
                if (it.id == ruleId && !it.pausedAt.isNullOrEmpty()) skipMissedOccurrences(withoutPause(it), clock(), true) else it
            },
        )
    }

    /** Lengthens each loan's rule again, and reopens a loan that one of these prepayments had closed. */
    private fun afterPrepaymentsRemoved(s: FinanceState, removed: List<LoanPrepayment>): FinanceState {
        var next = s
        for (p in removed) {
            // `addLoanPrepayment` closes with the prepayment's own timestamp, so a loan the user
            // closed by hand is left closed.
            if (next.loans.any { it.id == p.loanId && it.closedAt == p.createdAt }) next = reopenLoan(next, p.loanId)
        }
        return next.copy(recurring = syncLoanRules(next.recurring, next.loans, next.loanPrepayments))
    }

    /** Shortens each loan's rule to match, and closes a loan these prepayments clear. */
    private fun afterPrepaymentsAdded(s: FinanceState, added: List<LoanPrepayment>): FinanceState {
        var next = s
        for (p in added) {
            val loan = next.loans.find { it.id == p.loanId } ?: continue
            if (loan.closedAt.isNullOrEmpty() && maxPrepayment(loanScheduleInput(loan, next.loanPrepayments), clock()) <= 0) {
                next = closeLoan(next, loan.id, p.createdAt)
            }
        }
        return next.copy(recurring = syncLoanRules(next.recurring, next.loans, next.loanPrepayments))
    }

    /** Takes out everything a deleted transaction carries with it, stashed for undo. */
    private fun removeLinkedRows(s: FinanceState, transactionIds: Set<String>): FinanceState {
        for (id in transactionIds) removedLinks.remove(id)
        fun stash(id: String?): LinkedRows? =
            if (!id.isNullOrEmpty() && id in transactionIds) removedLinks.getOrPut(id) { LinkedRows() } else null

        val removedPrepayments = mutableListOf<LoanPrepayment>()
        val next = s.copy(
            debtEntries = s.debtEntries.filter { e -> stash(e.settledTransactionId)?.debtEntries?.add(e) == null },
            goalContributions = s.goalContributions.filter { c -> stash(c.transactionId)?.goalContributions?.add(c) == null },
            loanPrepayments = s.loanPrepayments.filter { p ->
                val rows = stash(p.transactionId) ?: return@filter true
                rows.loanPrepayments += p
                removedPrepayments += p
                false
            },
        )
        return if (removedPrepayments.isEmpty()) next else afterPrepaymentsRemoved(next, removedPrepayments)
    }

    /** Puts back the rows stashed for these transaction ids (never duplicates). */
    private fun restoreLinkedRows(s: FinanceState, transactionIds: List<String>): FinanceState {
        val back = LinkedRows()
        for (id in transactionIds) {
            val rows = removedLinks.remove(id) ?: continue
            back.debtEntries += rows.debtEntries.filter { row -> s.debtEntries.none { it.id == row.id } }
            back.goalContributions += rows.goalContributions.filter { row -> s.goalContributions.none { it.id == row.id } }
            back.loanPrepayments += rows.loanPrepayments.filter { row -> s.loanPrepayments.none { it.id == row.id } }
        }
        val next = s.copy(
            debtEntries = back.debtEntries + s.debtEntries,
            goalContributions = back.goalContributions + s.goalContributions,
            loanPrepayments = back.loanPrepayments + s.loanPrepayments,
        )
        return if (back.loanPrepayments.isEmpty()) next else afterPrepaymentsAdded(next, back.loanPrepayments)
    }

    /** Carries an edited transaction's amount and date over to its contribution or prepayment. */
    private fun syncLinkedRows(s: FinanceState, tx: Transaction): FinanceState {
        val next = s.copy(
            goalContributions = s.goalContributions.map { if (it.transactionId == tx.id) it.copy(amount = tx.amount, date = tx.date) else it },
        )
        if (s.loanPrepayments.none { it.transactionId == tx.id }) return next
        val prepayments = s.loanPrepayments.map { if (it.transactionId == tx.id) it.copy(amount = tx.amount, date = tx.date) else it }
        return next.copy(loanPrepayments = prepayments, recurring = syncLoanRules(s.recurring, s.loans, prepayments))
    }

    // ---- Hydration / plumbing ---------------------------------------------------------------

    fun setHydrated(hydrated: Boolean) {
        _isHydrated.value = hydrated
    }

    /** Replace the whole state — e.g. with the result of `decodePersisted` on app start. */
    fun replaceState(next: FinanceState) = atomically { publish(next) }

    /** Zustand's `setState(fn)` — a raw state transform with no domain rules. Tests and hydration only. */
    fun setState(transform: (FinanceState) -> FinanceState) = atomically { publish(transform(it)) }

    fun setLastLocalBackupAt(date: String?) = atomically { publish(it.copy(lastLocalBackupAt = date)) }

    // ---- Accounts ---------------------------------------------------------------------------

    fun addAccount(account: NewAccount): String = atomically { s ->
        val created = Account(
            id = idGen(),
            name = cleanText(account.name, MAX_NAME_LENGTH),
            type = account.type,
            color = account.color,
            icon = account.icon,
            balance = account.balance,
            // A brand-new account has no transactions, so the balance typed *is* the opening balance.
            openingBalance = account.balance,
            createdAt = clock().toIso(),
            creditLimit = account.creditLimit,
            statementCloseDay = account.statementCloseDay,
            paymentDueDays = account.paymentDueDays,
            minimumDuePercent = account.minimumDuePercent,
            archivedAt = account.archivedAt,
            deposit = account.deposit,
            investment = account.investment,
        )
        publish(s.copy(accounts = s.accounts + created))
        created.id
    }

    /**
     * Editing the balance is a statement about the *current* balance: when [updates] changes
     * `balance` but leaves `openingBalance` alone, the opening balance shifts by the same amount
     * so `balance === openingBalance + Σ deltas` stays true. Set `openingBalance` explicitly
     * in the transform to override that.
     */
    fun updateAccount(id: String, updates: (Account) -> Account) = atomically { s ->
        val target = s.accounts.find { it.id == id } ?: return@atomically
        var next = updates(target).copy(id = target.id)
        if (next.balance != target.balance && next.openingBalance == target.openingBalance) {
            val delta = sumTransactionDeltas(s.transactions.balanceTxs())[id] ?: 0.0
            next = next.copy(openingBalance = roundMoney(next.balance - delta))
        }
        publish(s.copy(accounts = s.accounts.map { if (it.id == id) next else it }))
    }

    /** Close or reopen an account — non-destructive, unlike [deleteAccount]. */
    fun setAccountArchived(id: String, archived: Boolean) = atomically { s ->
        val now = clock().toIso()
        publish(
            s.copy(
                accounts = s.accounts.map { a ->
                    when {
                        a.id != id -> a
                        archived -> a.copy(archivedAt = now)
                        else -> a.copy(archivedAt = null)
                    }
                },
            ),
        )
    }

    /** Refuses (returns false) while an open deposit pays out into this account. */
    fun deleteAccount(id: String): Boolean = atomically { s ->
        if (accountDeleteBlockers(s.accounts, id).isNotEmpty()) return@atomically false
        val removed = s.transactions.filter { it.accountId == id || it.toAccountId == id }
        // Reverse each removed transaction first, or the other side of a transfer stays inflated.
        var accounts = s.accounts
        for (tx in removed) accounts = applyBalanceDelta(accounts, tx, -1)
        val orphanedLoanIds = s.loans.filter { it.accountId == id }.map { it.id }.toSet()
        publish(
            s.copy(
                accounts = accounts.filter { it.id != id },
                transactions = s.transactions.filter { it.accountId != id && it.toAccountId != id },
                recurring = s.recurring.filter { it.accountId != id && it.toAccountId != id },
                loans = s.loans.filter { it.accountId != id },
                loanPrepayments = s.loanPrepayments.filter { it.loanId !in orphanedLoanIds },
                // A template without its account could only fail when used.
                templates = s.templates.filter { it.accountId != id && it.toAccountId != id },
                goals = s.goals.map { if (it.linkedAccountId == id) it.copy(linkedAccountId = null) else it },
            ),
        )
        true
    }

    // ---- Deposits ---------------------------------------------------------------------------

    /** Creates a deposit account plus its funding transfer (FD) or installment rule (RD). Returns the account id. */
    fun addDeposit(input: NewDeposit): String = atomically { s ->
        val now = clock()
        val createdAt = now.toIso()
        val accountId = idGen()
        val terms = input.terms

        if (input.type == AccountType.Fd) {
            val startedInPast = parseJsDate(terms.startDate)?.isBefore(startOfDay(now)) ?: false
            val alreadyFunded = startedInPast && !input.deductPast
            val account = Account(
                id = accountId,
                name = input.name,
                type = input.type,
                color = input.color,
                icon = "vault",
                balance = if (alreadyFunded) terms.amount else 0.0,
                openingBalance = if (alreadyFunded) terms.amount else 0.0,
                createdAt = createdAt,
                deposit = terms.copy(compounding = terms.compounding ?: DepositCompounding.Quarterly),
            )
            if (alreadyFunded) {
                publish(s.copy(accounts = s.accounts + account))
                return@atomically accountId
            }
            val funding = Transaction(
                id = idGen(),
                type = TransactionType.Transfer,
                amount = terms.amount,
                accountId = terms.linkedAccountId,
                toAccountId = accountId,
                categoryId = transferCategoryId(s.categories),
                date = terms.startDate,
                note = "Fixed deposit — ${input.name}",
                labels = emptyList(),
                createdAt = createdAt,
            )
            publish(
                s.copy(
                    accounts = applyBalanceDelta(s.accounts + account, funding, 1),
                    transactions = listOf(funding) + s.transactions,
                ),
            )
            return@atomically accountId
        }

        var recurring = RecurringTransaction(
            id = idGen(),
            type = TransactionType.Transfer,
            amount = terms.amount,
            accountId = terms.linkedAccountId,
            toAccountId = accountId,
            categoryId = transferCategoryId(s.categories),
            note = "RD installment — ${input.name}",
            labels = emptyList(),
            frequency = RecurrenceFrequency.Monthly,
            startDate = terms.startDate,
            maxOccurrences = terms.tenureMonths,
            occurrenceCount = 0,
            lastRunDate = null,
            createdAt = createdAt,
        )
        // Installments already paid before the RD was entered: either let processRecurring post
        // them, or treat them as money already sitting in the RD.
        var openingBalance = 0.0
        if (!input.deductPast) {
            val paid = rdInstallmentsOnOrBefore(terms, now)
            if (paid > 0) {
                openingBalance = roundMoney(terms.amount * paid)
                recurring = recurring.copy(
                    occurrenceCount = paid,
                    lastRunDate = lastOccurrenceOnOrBefore(recurring, now)?.toIso(),
                )
            }
        }
        val account = Account(
            id = accountId,
            name = input.name,
            type = input.type,
            color = input.color,
            icon = "calendar-clock",
            balance = openingBalance,
            openingBalance = openingBalance,
            createdAt = createdAt,
            deposit = terms.copy(recurringId = recurring.id),
        )
        publish(s.copy(accounts = s.accounts + account, recurring = s.recurring + recurring))
        accountId
    }

    /** Only fields that don't rewrite posted history: name, color, rate, and an FD's compounding/maturity. */
    fun updateDeposit(id: String, updates: DepositUpdate) = atomically { s ->
        val target = s.accounts.find { it.id == id } ?: return@atomically
        val deposit = target.deposit ?: return@atomically
        val isFd = target.type == AccountType.Fd
        val next = target.copy(
            name = updates.name ?: target.name,
            color = updates.color ?: target.color,
            deposit = deposit.copy(
                interestRate = updates.interestRate ?: deposit.interestRate,
                compounding = if (isFd && updates.compounding != null) updates.compounding else deposit.compounding,
                maturityDate = if (isFd && !updates.maturityDate.isNullOrEmpty()) updates.maturityDate else deposit.maturityDate,
            ),
        )
        val ruleId = deposit.recurringId
        publish(
            s.copy(
                accounts = s.accounts.map { if (it.id == id) next else it },
                // Keep the installment rule's note in step with a rename.
                recurring = if (!ruleId.isNullOrEmpty() && updates.name != null) {
                    s.recurring.map { if (it.id == ruleId) it.copy(note = "RD installment — ${updates.name}") else it }
                } else s.recurring,
            ),
        )
    }

    /** Pay out every matured deposit (interest income, transfer to the linked account, archive). Runs once each. */
    fun processMaturities(): List<Transaction> = atomically { s ->
        val due = planMaturities(s.accounts, clock())
        if (due.isEmpty()) return@atomically emptyList()

        val createdAt = clock().toIso()
        val interestCat = interestCategoryId(s.categories)
        val transferCat = transferCategoryId(s.categories)
        val posted = mutableListOf<Transaction>()
        val matured = LinkedHashMap<String, Account>()
        val pausedRuleIds = HashSet<String>()
        // Another device may have posted these already (sync, or a merged backup).
        val existingIds = s.transactions.mapTo(HashSet()) { it.id }

        for (account in due) {
            val terms = account.deposit!!
            val maturedAt = depositMaturityDate(account)!!.toIso()
            val interestId = sharedId("maturity:${account.id}:interest")
            val payoutId = sharedId("maturity:${account.id}:payout")
            // Pay out whatever the deposit holds once interest lands.
            // The book balance isn't maintained in transactions-only mode, so derive what the deposit
            // holds from its opening balance and transactions — the same figure, by definition.
            val held = if (isTransactionsOnly) {
                roundMoney(account.openingBalance + (sumTransactionDeltas(s.transactions.balanceTxs())[account.id] ?: 0.0))
            } else account.balance
            // With sync on, archived with nothing left in it was closed by hand: nothing to earn or pay,
            // or a device that had not heard would pay it again. A ledger that never syncs is as before.
            // Interest already in the ledger is already part of what the deposit holds.
            val closed = s.syncLink != null && !account.archivedAt.isNullOrEmpty() && held <= 0
            val interest = if (interestId in existingIds || closed) 0.0
            else roundMoney(depositMaturityAmount(account) - depositInvested(account))
            if (interest > 0) {
                posted += Transaction(
                    id = interestId, type = TransactionType.Income, amount = interest, accountId = account.id,
                    categoryId = interestCat, date = maturedAt, note = "Interest — ${account.name}",
                    labels = emptyList(), createdAt = createdAt,
                )
            }
            val payout = roundMoney(held + max(0.0, interest))
            if (payout > 0 && payoutId !in existingIds) {
                posted += Transaction(
                    id = payoutId, type = TransactionType.Transfer, amount = payout, accountId = account.id,
                    toAccountId = terms.linkedAccountId, categoryId = transferCat, date = maturedAt,
                    note = "Maturity — ${account.name}", labels = emptyList(), createdAt = createdAt,
                )
            }
            terms.recurringId?.takeIf { it.isNotEmpty() }?.let { pausedRuleIds += it }
            matured[account.id] = account.copy(archivedAt = maturedAt, deposit = terms.copy(maturedAt = maturedAt))
        }

        var accounts = s.accounts.map { a -> matured[a.id]?.copy(balance = a.balance) ?: a }
        for (tx in posted) accounts = applyBalanceDelta(accounts, tx, 1)
        publish(
            s.copy(
                accounts = accounts,
                transactions = posted + s.transactions,
                recurring = s.recurring.map {
                    if (it.id in pausedRuleIds && it.pausedAt.isNullOrEmpty()) it.copy(pausedAt = createdAt) else it
                },
            ),
        )
        posted.toList()
    }

    /** Rebuild every balance from opening balance + transactions. Reports what moved. */
    fun recomputeBalances(): BalanceDiff = atomically { s ->
        val after = recomputeAccountBalances(s.accounts, s.transactions.balanceTxs())
        val result = diffBalances(s.accounts, after)
        if (result.changed > 0) publish(s.copy(accounts = after))
        result
    }

    // ---- Transactions -----------------------------------------------------------------------

    fun addTransaction(tx: NewTransaction): String = atomically { s ->
        val transaction = tx.toTransaction(idGen(), clock().toIso(), note = cleanText(tx.note, MAX_NOTE_LENGTH))
        publish(
            s.copy(
                transactions = listOf(transaction) + s.transactions,
                accounts = applyBalanceDelta(s.accounts, transaction, 1),
            ),
        )
        transaction.id
    }

    /** Swap one transaction for an edited copy, reversing the original's delta and applying the edit's. */
    private fun replaceTransaction(s: FinanceState, original: Transaction, updated: Transaction): FinanceState {
        val afterReverse = applyBalanceDelta(s.accounts, original, -1)
        val next = withoutStaleLinks(original, updated)
        return s.copy(
            transactions = s.transactions.map { if (it.id == original.id) next else it },
            accounts = applyBalanceDelta(afterReverse, next, 1),
        )
    }

    /** An edit that changes what happened takes the links with it that were only true of the old row. */
    private fun withoutStaleLinks(original: Transaction, updated: Transaction): Transaction {
        val moved = updated.amount != original.amount || updated.type != original.type ||
            updated.accountId != original.accountId || updated.toAccountId != original.toAccountId
        return updated.copy(
            // It no longer says what the bank's line said, so it has to be checked again.
            clearedFor = if (moved) null else updated.clearedFor,
            refundOf = updated.refundOf.takeIf { updated.type == TransactionType.Income },
        )
    }

    /**
     * Balance-safe edit. A settlement transaction's amount/date/type change carries over to its
     * "Settled up" entry in the same step (income → entry < 0, expense → entry > 0).
     */
    fun updateTransaction(id: String, updates: (Transaction) -> Transaction) = atomically { s ->
        val original = s.transactions.find { it.id == id } ?: return@atomically
        val updated = updates(original).copy(id = original.id)
        val synced = updated.amount != original.amount || updated.date != original.date || updated.type != original.type
        val linked = synced && s.debtEntries.any { it.settledTransactionId == id }
        var next = replaceTransaction(s, original, updated)
        if (linked) {
            next = next.copy(
                debtEntries = s.debtEntries.map { e ->
                    if (e.settledTransactionId != id) return@map e
                    val direction = when (updated.type) {
                        TransactionType.Income -> -1.0
                        TransactionType.Expense -> 1.0
                        else -> if (e.amount != 0.0 && !e.amount.isNaN()) sign(e.amount) else 1.0
                    }
                    e.copy(amount = direction * abs(updated.amount), date = updated.date)
                },
            )
        }
        publish(if (synced) syncLinkedRows(next, updated) else next)
    }

    /**
     * Reverses the transaction's delta and removes it, along with the settled debt, goal contribution
     * or loan prepayment it belongs to: each pair is one event. Returns it for undo.
     */
    fun deleteTransaction(id: String): Transaction? = atomically { s ->
        val tx = s.transactions.find { it.id == id } ?: return@atomically null
        publish(withoutTransaction(s, tx))
        tx
    }

    private fun withoutTransaction(s: FinanceState, tx: Transaction): FinanceState = removeLinkedRows(
        s.copy(transactions = s.transactions.filter { it.id != tx.id }, accounts = applyBalanceDelta(s.accounts, tx, -1)),
        setOf(tx.id),
    )

    private fun withTransactionRestored(s: FinanceState, tx: Transaction): FinanceState = restoreLinkedRows(
        s.copy(transactions = listOf(tx) + s.transactions, accounts = applyBalanceDelta(s.accounts, tx, 1)),
        listOf(tx.id),
    )

    /** Re-insert a deleted transaction verbatim (same id, same delta). A repeat is a no-op. */
    fun restoreTransaction(transaction: Transaction) = atomically { s ->
        if (s.transactions.any { it.id == transaction.id }) return@atomically
        publish(withTransactionRestored(s, transaction))
    }

    fun bulkDeleteTransactions(ids: Collection<String>): List<Transaction> = atomically { s ->
        val idSet = ids.toSet()
        val removed = s.transactions.filter { it.id in idSet }
        if (removed.isEmpty()) return@atomically emptyList()
        var accounts = s.accounts
        for (tx in removed) accounts = applyBalanceDelta(accounts, tx, -1)
        publish(removeLinkedRows(s.copy(transactions = s.transactions.filter { it.id !in idSet }, accounts = accounts), idSet))
        removed
    }

    fun restoreTransactions(transactions: List<Transaction>) = atomically { s ->
        val existingIds = s.transactions.map { it.id }.toSet()
        val toRestore = transactions.filter { it.id !in existingIds }
        if (toRestore.isEmpty()) return@atomically
        var accounts = s.accounts
        for (tx in toRestore) accounts = applyBalanceDelta(accounts, tx, 1)
        publish(
            restoreLinkedRows(s.copy(transactions = toRestore + s.transactions, accounts = accounts), toRestore.map { it.id }),
        )
    }

    /**
     * Move every listed transaction to one category. Transfers and rows the category isn't valid
     * for are skipped; a split row is flattened. Returns how many rows changed.
     */
    fun bulkRecategorize(ids: Collection<String>, categoryId: String): Int = atomically { s ->
        val idSet = ids.toSet()
        val category = s.categories.find { it.id == categoryId } ?: return@atomically 0
        var changed = 0
        val transactions = s.transactions.map { t ->
            if (t.id !in idSet || t.type == TransactionType.Transfer) return@map t
            if (!isCategoryValidForType(category, t.type)) return@map t
            if (t.categoryId == categoryId && t.splits == null) return@map t
            changed += 1
            t.copy(categoryId = categoryId, splits = null)
        }
        publish(s.copy(transactions = transactions))
        changed
    }

    fun bulkAddLabel(ids: Collection<String>, labelId: String) = atomically { s ->
        val idSet = ids.toSet()
        publish(
            s.copy(
                transactions = s.transactions.map { t ->
                    if (t.id in idSet && labelId !in t.labels) t.copy(labels = t.labels + labelId) else t
                },
            ),
        )
    }

    /** Insert many transactions at once (CSV import, sample data). Notes are taken as-is. */
    /** Inserts many transactions at once (e.g. from a bank statement). Returns the new ids. */
    fun bulkAddTransactions(rows: List<NewTransaction>): List<String> = atomically { s ->
        if (rows.isEmpty()) return@atomically emptyList()
        val createdAt = clock().toIso()
        val newTxns = rows.map { it.toTransaction(idGen(), createdAt) }
        var accounts = s.accounts
        for (tx in newTxns) accounts = applyBalanceDelta(accounts, tx, 1)
        publish(s.copy(transactions = newTxns + s.transactions, accounts = accounts))
        newTxns.map { it.id }
    }

    /** Ticks rows off against [accountId]'s statement, or unticks them. */
    fun setCleared(ids: List<String>, accountId: String, cleared: Boolean) = atomically { s ->
        val idSet = ids.toHashSet()
        publish(
            s.copy(
                transactions = s.transactions.map { t ->
                    if (t.id in idSet && (t.accountId == accountId || t.toAccountId == accountId)) withCleared(t, accountId, cleared) else t
                },
            ),
        )
    }

    /** Records what an investment is worth. A valuation at the same moment is replaced. */
    fun addValuation(accountId: String, valuation: InvestmentValuation) = updateInvestment(accountId) {
        it.copy(valuations = withValuation(it.valuations, valuation))
    }

    fun deleteValuation(accountId: String, date: String) = updateInvestment(accountId) { terms ->
        terms.copy(valuations = terms.valuations.filter { it.date != date })
    }

    private fun updateInvestment(accountId: String, change: (InvestmentTerms) -> InvestmentTerms) = atomically { s ->
        publish(
            s.copy(
                accounts = s.accounts.map {
                    if (it.id == accountId && it.type == AccountType.Investment) it.copy(investment = change(it.investment ?: InvestmentTerms())) else it
                },
            ),
        )
    }

    // ---- Categories & labels ----------------------------------------------------------------

    fun addCategory(category: NewCategory) = atomically { s ->
        val created = Category(idGen(), category.name, category.icon, category.color, category.type)
        publish(s.copy(categories = s.categories + created))
    }

    fun updateCategory(id: String, updates: (Category) -> Category) = atomically { s ->
        publish(s.copy(categories = s.categories.map { if (it.id == id) updates(it).copy(id = id) else it }))
    }

    /**
     * Transfer and Miscellaneous are permanent. Everything pointing at the deleted category —
     * transactions and templates (splits included), recurring rules, loans — moves to the catch-all;
     * its budgets are dropped.
     */
    fun deleteCategory(id: String) = atomically { s ->
        if (isProtectedCategory(id)) return@atomically
        val remaining = s.categories.filter { it.id != id }
        val fallbackId = remaining.find { it.id == MISC_CATEGORY_ID }?.id
            ?: remaining.find { it.type == CategoryType.Both && it.id != TRANSFER_CATEGORY_ID }?.id
            ?: MISC_CATEGORY_ID
        publish(
            s.copy(
                categories = remaining,
                budgets = s.budgets.filter { it.categoryId != id },
                transactions = s.transactions.map { reassignTransactionCategory(it, id, fallbackId) },
                recurring = s.recurring.map { if (it.categoryId == id) it.copy(categoryId = fallbackId) else it },
                templates = s.templates.map { t ->
                    val (categoryId, splits) = reassignTransactionCategory(t.categoryId, t.splits, id, fallbackId)
                    t.copy(categoryId = categoryId, splits = splits)
                },
                loans = s.loans.map { if (it.categoryId == id) it.copy(categoryId = fallbackId) else it },
            ),
        )
    }

    fun addLabel(label: NewLabel) = atomically { s ->
        publish(s.copy(labels = s.labels + Label(idGen(), label.name, label.color)))
    }

    fun updateLabel(id: String, updates: (Label) -> Label) = atomically { s ->
        publish(s.copy(labels = s.labels.map { if (it.id == id) updates(it).copy(id = id) else it }))
    }

    /** Strips the label from transactions and templates, and drops budgets scoped to it. */
    fun deleteLabel(id: String) = atomically { s ->
        val anyHasLabel = s.transactions.any { id in it.labels }
        publish(
            s.copy(
                labels = s.labels.filter { it.id != id },
                transactions = if (anyHasLabel) {
                    s.transactions.map { t -> if (id in t.labels) t.copy(labels = t.labels.filter { it != id }) else t }
                } else s.transactions,
                templates = s.templates.map { t -> if (id in t.labels) t.copy(labels = t.labels - id) else t },
                budgets = s.budgets.filter { it.labelId != id },
            ),
        )
    }

    // ---- Budgets ----------------------------------------------------------------------------

    /** Adding a budget for a scope that already has one replaces it — one limit per scope. */
    fun addBudget(budget: NewBudget) = atomically { s ->
        val created = Budget(
            id = idGen(), categoryId = budget.categoryId, labelId = budget.labelId, amount = budget.amount,
            period = budget.period, rollover = budget.rollover, createdAt = clock().toIso(),
        )
        val scope = budgetScopeKey(created)
        publish(s.copy(budgets = s.budgets.filter { budgetScopeKey(it) != scope } + created))
    }

    fun updateBudget(id: String, updates: (Budget) -> Budget) = atomically { s ->
        publish(s.copy(budgets = s.budgets.map { if (it.id == id) updates(it).copy(id = id) else it }))
    }

    fun deleteBudget(id: String) = atomically { s -> publish(s.copy(budgets = s.budgets.filter { it.id != id })) }

    // ---- Recurring --------------------------------------------------------------------------

    fun addRecurring(rule: NewRecurring): String = atomically { s ->
        val created = RecurringTransaction(
            id = idGen(), type = rule.type, amount = rule.amount, accountId = rule.accountId,
            toAccountId = rule.toAccountId, categoryId = rule.categoryId, note = rule.note, merchant = rule.merchant, labels = rule.labels,
            frequency = rule.frequency, interval = rule.interval, startDate = rule.startDate, endDate = rule.endDate,
            maxOccurrences = rule.maxOccurrences, occurrenceCount = 0, pausedAt = rule.pausedAt,
            lastRunDate = rule.lastRunDate, createdAt = clock().toIso(), goalId = rule.goalId,
        )
        publish(s.copy(recurring = s.recurring + created))
        created.id
    }

    fun updateRecurring(id: String, updates: (RecurringTransaction) -> RecurringTransaction) = atomically { s ->
        publish(s.copy(recurring = s.recurring.map { if (it.id == id) updates(it).copy(id = id) else it }))
    }

    /**
     * Pause or resume a rule. Resuming posts whatever fell due meanwhile on the next
     * [processRecurring], unless [skipMissed] moves the rule past it.
     */
    fun setRecurringPaused(id: String, paused: Boolean, skipMissed: Boolean = false) = atomically { s ->
        val now = clock()
        publish(
            s.copy(
                recurring = s.recurring.map { rule ->
                    when {
                        rule.id != id -> rule
                        paused -> rule.copy(pausedAt = now.toIso())
                        !skipMissed -> withoutPause(rule)
                        else -> skipMissedOccurrences(withoutPause(rule), now, s.loans.any { it.recurringId == id })
                    }
                },
            ),
        )
    }

    fun deleteRecurring(id: String) = atomically { s -> publish(s.copy(recurring = s.recurring.filter { it.id != id })) }

    /**
     * Generate every due recurring occurrence. Goal-linked rules also post a matching
     * contribution (skipped if the goal no longer exists). Returns the generated rows for undo.
     */
    fun processRecurring(): List<Transaction> = atomically { s ->
        val now = clock()
        // Loans changed before rules followed their prepayments still have over-long ones.
        val rules = syncLoanRules(s.recurring, s.loans, s.loanPrepayments)
        val plan = planRecurring(rules, s.accounts.map { it.id }, now)
        if (plan.occurrences.isEmpty()) {
            if (rules !== s.recurring) publish(s.copy(recurring = rules))
            return@atomically emptyList()
        }

        val generatedByRule = HashMap<String, Int>()
        fun amountOf(rule: RecurringTransaction): Double {
            val nth = (generatedByRule[rule.id] ?: 0) + 1
            generatedByRule[rule.id] = nth
            val loan = s.loans.find { it.recurringId == rule.id } ?: return rule.amount
            return loanInstallmentAmount(loan, s.loanPrepayments, rule.occurrenceCount + nth, rule.amount)
        }

        val createdAt = now.toIso()
        val planned = plan.occurrences.map { (rule, date) ->
            Transaction(
                id = sharedId("rule:${rule.id}:${indiaDate(date)}"), type = rule.type, amount = amountOf(rule), accountId = rule.accountId,
                toAccountId = if (rule.type == TransactionType.Transfer && !rule.toAccountId.isNullOrEmpty()) rule.toAccountId else null,
                categoryId = rule.categoryId, date = date.toIso(), note = rule.note, merchant = rule.merchant, labels = rule.labels.toList(),
                createdAt = createdAt, recurringId = rule.id,
            )
        }
        // An occurrence another device already posted is not posted again; the rule still advances.
        val existingIds = s.transactions.mapTo(HashSet()) { it.id }
        val added = planned.map { existingIds.add(it.id) }
        val newTxns = planned.filterIndexed { i, _ -> added[i] }
        var accounts = s.accounts
        for (tx in newTxns) accounts = applyBalanceDelta(accounts, tx, 1)

        val goalIds = s.goals.map { it.id }.toSet()
        val contributionIds = s.goalContributions.mapTo(HashSet()) { it.id }
        val newContributions = plan.occurrences.mapIndexedNotNull { i, (rule, date) ->
            val goalId = rule.goalId
            if (goalId.isNullOrEmpty() || goalId !in goalIds || !added[i]) return@mapIndexedNotNull null
            val id = sharedId("rule-contribution:${rule.id}:${indiaDate(date)}")
            if (id in contributionIds) return@mapIndexedNotNull null
            GoalContribution(
                id = id, goalId = goalId, amount = rule.amount, date = planned[i].date,
                note = rule.note, createdAt = createdAt, transactionId = planned[i].id,
            )
        }

        var next = s.copy(
            transactions = newTxns + s.transactions,
            accounts = accounts,
            recurring = plan.rules,
            goalContributions = if (newContributions.isNotEmpty()) newContributions + s.goalContributions else s.goalContributions,
        )
        // A loan whose last installment was just posted is paid off.
        for (loan in s.loans) {
            val rule = plan.rules.find { it.id == loan.recurringId } ?: continue
            val limit = rule.maxOccurrences ?: continue
            if (loan.closedAt.isNullOrEmpty() && rule.id in generatedByRule && rule.occurrenceCount >= limit) {
                next = closeLoan(next, loan.id, createdAt)
            }
        }
        publish(next)
        newTxns
    }

    // ---- Templates --------------------------------------------------------------------------

    fun addTemplate(template: NewTemplate): String = atomically { s ->
        val created = TransactionTemplate(
            id = idGen(), name = template.name, type = template.type, amount = template.amount,
            accountId = template.accountId, toAccountId = template.toAccountId, categoryId = template.categoryId,
            note = template.note, merchant = template.merchant, labels = template.labels, createdAt = clock().toIso(), splits = template.splits,
        )
        publish(s.copy(templates = s.templates + created))
        created.id
    }

    fun updateTemplate(id: String, updates: (TransactionTemplate) -> TransactionTemplate) = atomically { s ->
        publish(s.copy(templates = s.templates.map { if (it.id == id) updates(it).copy(id = id) else it }))
    }

    fun deleteTemplate(id: String) = atomically { s -> publish(s.copy(templates = s.templates.filter { it.id != id })) }

    // ---- Goals ------------------------------------------------------------------------------

    fun addGoal(goal: NewGoal): String = atomically { s ->
        val created = Goal(
            id = idGen(), name = cleanText(goal.name, MAX_NAME_LENGTH), icon = goal.icon, color = goal.color,
            targetAmount = goal.targetAmount, targetDate = goal.targetDate, linkedAccountId = goal.linkedAccountId,
            createdAt = clock().toIso(),
        )
        publish(s.copy(goals = s.goals + created))
        created.id
    }

    fun updateGoal(id: String, updates: (Goal) -> Goal) = atomically { s ->
        publish(s.copy(goals = s.goals.map { if (it.id == id) updates(it).copy(id = id) else it }))
    }

    /** Removes the goal and its contributions; recurring rules funding it just lose the link. */
    fun deleteGoal(id: String) = atomically { s ->
        publish(
            s.copy(
                goals = s.goals.filter { it.id != id },
                goalContributions = s.goalContributions.filter { it.goalId != id },
                recurring = s.recurring.map { if (it.goalId == id) it.copy(goalId = null) else it },
            ),
        )
    }

    /** A withdrawal is clamped to what the goal holds. */
    fun addContribution(contribution: NewContribution): String = atomically { s ->
        var amount = contribution.amount
        if (amount < 0) {
            val saved = s.goalContributions.filter { it.goalId == contribution.goalId }.fold(0.0) { sum, c -> sum + c.amount }
            amount = max(amount, -max(0.0, saved))
        }
        val created = GoalContribution(
            id = idGen(), goalId = contribution.goalId, amount = amount, date = contribution.date,
            note = contribution.note, createdAt = clock().toIso(),
        )
        publish(s.copy(goalContributions = listOf(created) + s.goalContributions))
        created.id
    }

    /**
     * Edits an amount (signed, never zero), date or note. Neither a withdrawal nor a smaller
     * contribution may leave the goal below zero. One a rule posted takes its amount and date from
     * its transaction, so only its note can change here.
     */
    fun updateContribution(id: String, amount: Double? = null, date: String? = null, note: String? = null) = atomically { s ->
        val entry = s.goalContributions.find { it.id == id } ?: return@atomically
        var next = entry
        if (note != null) next = next.copy(note = cleanText(note, MAX_NOTE_LENGTH))
        val own = entry.transactionId.isNullOrEmpty()
        if (own && !date.isNullOrEmpty()) next = next.copy(date = date)
        if (own && amount != null && amount.isFinite()) {
            val others = s.goalContributions.filter { it.goalId == entry.goalId && it.id != id }.fold(0.0) { sum, c -> sum + c.amount }
            val clamped = roundMoney(max(amount, -others))
            if (clamped != 0.0) next = next.copy(amount = clamped)
        }
        publish(s.copy(goalContributions = s.goalContributions.map { if (it.id == id) next else it }))
    }

    fun deleteContribution(id: String): GoalContribution? = atomically { s ->
        val contribution = s.goalContributions.find { it.id == id } ?: return@atomically null
        publish(s.copy(goalContributions = s.goalContributions.filter { it.id != id }))
        contribution
    }

    fun restoreContribution(contribution: GoalContribution) = atomically { s ->
        if (s.goalContributions.any { it.id == contribution.id }) return@atomically
        publish(s.copy(goalContributions = listOf(contribution) + s.goalContributions))
    }

    // ---- People & debts ---------------------------------------------------------------------

    fun addPerson(person: NewPerson): String = atomically { s ->
        val created = Person(idGen(), person.name, person.icon, person.color, clock().toIso())
        publish(s.copy(people = s.people + created))
        created.id
    }

    fun updatePerson(id: String, updates: (Person) -> Person) = atomically { s ->
        publish(s.copy(people = s.people.map { if (it.id == id) updates(it).copy(id = id) else it }))
    }

    /** Removes the person and every debt entry logged against them. */
    fun deletePerson(id: String) = atomically { s ->
        publish(s.copy(people = s.people.filter { it.id != id }, debtEntries = s.debtEntries.filter { it.personId != id }))
    }

    fun addDebtEntry(entry: NewDebtEntry): String = atomically { s ->
        val created = DebtEntry(
            id = idGen(), personId = entry.personId, amount = entry.amount, date = entry.date, note = entry.note,
            settledTransactionId = entry.settledTransactionId, createdAt = clock().toIso(),
        )
        publish(s.copy(debtEntries = listOf(created) + s.debtEntries))
        created.id
    }

    /**
     * "Settle up" (web: Debts.tsx `handleSettleSubmit`, made one atomic action here). They owe
     * you (balance > 0) → an income into [accountId]; you owe them → an expense out of it. Creates
     * the real transaction and a balancing "Settled up" entry stamped with its id.
     *
     * Returns null — and changes nothing — when the person is unknown, nothing is outstanding, the
     * amount isn't positive or exceeds what is outstanding (by more than half a paisa), or
     * [accountId] is blank. Undo is `deleteTransaction(result.transactionId)`, which removes both.
     */
    fun settleUp(personId: String, amount: Double, accountId: String, note: String = ""): SettleUpResult? = atomically { s ->
        val person = s.people.find { it.id == personId } ?: return@atomically null
        val balance = s.debtEntries.filter { it.personId == personId }.fold(0.0) { sum, e -> sum + e.amount }
        if (amount.isNaN() || amount <= 0) return@atomically null
        if (amount > abs(balance) + 0.005) return@atomically null
        if (accountId.isEmpty()) return@atomically null

        val type = if (balance > 0) TransactionType.Income else TransactionType.Expense
        val entryNote = cleanText(note, MAX_NOTE_LENGTH).ifEmpty { "Settled up with ${person.name}" }
        val now = clock().toIso()

        val transaction = Transaction(
            id = idGen(), type = type, amount = amount, accountId = accountId, categoryId = MISC_CATEGORY_ID,
            date = now, note = cleanText(entryNote, MAX_NOTE_LENGTH), labels = emptyList(), createdAt = now,
        )
        val entry = DebtEntry(
            id = idGen(), personId = personId, amount = if (balance > 0) -amount else amount, date = now,
            note = entryNote, settledTransactionId = transaction.id, createdAt = now,
        )
        publish(
            s.copy(
                transactions = listOf(transaction) + s.transactions,
                accounts = applyBalanceDelta(s.accounts, transaction, 1),
                debtEntries = listOf(entry) + s.debtEntries,
            ),
        )
        SettleUpResult(transaction.id, entry.id)
    }

    /**
     * Removes the entry. A "Settle up" entry takes its transaction with it (balance reversed),
     * stashed so [restoreDebtEntry] brings both back. Returns the removed entry for undo.
     */
    fun deleteDebtEntry(id: String): DebtEntry? = atomically { s ->
        val entry = s.debtEntries.find { it.id == id } ?: return@atomically null
        val linked = entry.settledTransactionId?.takeIf { it.isNotEmpty() }?.let { txId -> s.transactions.find { it.id == txId } }
        if (linked == null) {
            publish(s.copy(debtEntries = s.debtEntries.filter { it.id != id }))
        } else {
            removedSettlementTransactions[entry.id] = linked
            publish(
                s.copy(
                    debtEntries = s.debtEntries.filter { it.id != id },
                    transactions = s.transactions.filter { it.id != linked.id },
                    accounts = applyBalanceDelta(s.accounts, linked, -1),
                ),
            )
        }
        entry
    }

    /**
     * Edit an entry's amount (signed), date or note. A settled entry keeps its sign (only the
     * magnitude changes) and its transaction follows, balance-safely. A zero or non-finite amount
     * is ignored. Returns false for an unknown id.
     */
    fun updateDebtEntry(id: String, updates: DebtEntryUpdate): Boolean = atomically { s ->
        val entry = s.debtEntries.find { it.id == id } ?: return@atomically false
        var next = entry
        updates.note?.let { next = next.copy(note = cleanText(it, MAX_NOTE_LENGTH)) }
        updates.date?.takeIf { it.isNotEmpty() }?.let { next = next.copy(date = it) }
        val rawAmount = updates.amount
        if (rawAmount != null && rawAmount.isFinite() && roundMoney(rawAmount) != 0.0) {
            val amount = roundMoney(rawAmount)
            next = next.copy(
                amount = if (!entry.settledTransactionId.isNullOrEmpty()) {
                    (if (entry.amount != 0.0) sign(entry.amount) else 1.0) * abs(amount)
                } else amount,
            )
        }
        val linked = entry.settledTransactionId?.takeIf { it.isNotEmpty() }?.let { txId -> s.transactions.find { it.id == txId } }
        val entries = s.debtEntries.map { if (it.id == id) next else it }
        if (linked == null) {
            publish(s.copy(debtEntries = entries))
        } else {
            // The note stays on the entry: the transaction's note is the user's to edit on its own screen.
            val updatedTx = linked.copy(amount = abs(next.amount), date = next.date)
            publish(replaceTransaction(s, linked, updatedTx).copy(debtEntries = entries))
        }
        true
    }

    fun restoreDebtEntry(entry: DebtEntry) = atomically { s ->
        if (s.debtEntries.any { it.id == entry.id }) return@atomically
        val linked = removedSettlementTransactions.remove(entry.id)
        if (linked == null || s.transactions.any { it.id == linked.id }) {
            publish(s.copy(debtEntries = listOf(entry) + s.debtEntries))
        } else {
            publish(
                s.copy(
                    debtEntries = listOf(entry) + s.debtEntries,
                    transactions = listOf(linked) + s.transactions,
                    accounts = applyBalanceDelta(s.accounts, linked, 1),
                ),
            )
        }
    }

    // ---- Net worth --------------------------------------------------------------------------

    /** Freeze every completed financial month that has no snapshot yet. Returns how many were added. */
    fun captureNetWorthSnapshots(): Int = atomically { s ->
        // No maintained balances means no net worth to freeze.
        if (s.settings.trackingMode == TrackingMode.Transactions) return@atomically 0
        val now = clock()
        val planned: List<PlannedSnapshot> = planNetWorthSnapshots(
            SnapshotPlanInput(
                accounts = s.accounts,
                transactions = s.transactions,
                snapshots = s.netWorthSnapshots,
                now = now,
                monthStartDay = normalizeMonthStartDay(s.settings.monthStartDay),
            ),
        )
        if (planned.isEmpty()) return@atomically 0
        val createdAt = now.toIso()
        val existingIds = s.netWorthSnapshots.mapTo(HashSet()) { it.id }
        val snapshots = planned
            .map { NetWorthSnapshot(sharedId("snapshot:${it.periodKey}"), it.periodKey, it.date, it.assets, it.liabilities, createdAt) }
            .filter { it.id !in existingIds }
        publish(s.copy(netWorthSnapshots = dedupeSnapshotsByPeriod(s.netWorthSnapshots + snapshots)))
        snapshots.size
    }

    // ---- Loans ------------------------------------------------------------------------------

    /**
     * Also creates the recurring rule that posts the EMI monthly. EMIs already due are treated as
     * paid outside Finio (the rule is advanced past them) unless [logPastEmis], in which case
     * the caller runs [processRecurring] to post them.
     */
    fun addLoan(loan: NewLoan, logPastEmis: Boolean = false): String = atomically { s ->
        val now = clock()
        val createdAt = now.toIso()
        val terms = LoanScheduleInput(
            loan.principal, loan.interestRate, loan.tenureMonths, loan.startDate, emi = loan.emi, rateChanges = loan.rateChanges,
        )
        var recurring = RecurringTransaction(
            id = idGen(),
            type = TransactionType.Expense,
            amount = loanTermsOn(terms, iso(loan.startDate)).emi,
            accountId = loan.accountId,
            categoryId = loan.categoryId,
            note = "EMI — ${loan.name}",
            labels = emptyList(),
            frequency = RecurrenceFrequency.Monthly,
            startDate = loan.startDate,
            maxOccurrences = buildAmortizationSchedule(terms).size.takeIf { it > 0 } ?: loan.tenureMonths,
            occurrenceCount = 0,
            lastRunDate = null,
            createdAt = createdAt,
        )
        if (!logPastEmis) {
            val past = previewBackfill(recurring, listOf(loan.accountId), now).count
            if (past > 0) {
                recurring = recurring.copy(occurrenceCount = past, lastRunDate = lastOccurrenceOnOrBefore(recurring, now)?.toIso())
            }
        }
        val created = Loan(
            id = idGen(), name = loan.name, principal = loan.principal, interestRate = loan.interestRate,
            tenureMonths = loan.tenureMonths, startDate = loan.startDate, accountId = loan.accountId,
            categoryId = loan.categoryId, emi = loan.emi, rateChanges = loan.rateChanges, recurringId = recurring.id,
            closedAt = loan.closedAt, createdAt = createdAt,
        )
        // Charges the EMI in force now, which a rate change may already have moved.
        val rule = syncLoanRules(listOf(recurring), listOf(created), emptyList())
        publish(s.copy(loans = s.loans + created, recurring = s.recurring + rule))
        created.id
    }

    /** Keeps the linked EMI rule's amount, account, category, start, note and cap in step. */
    fun updateLoan(id: String, updates: (Loan) -> Loan) = atomically { s ->
        val target = s.loans.find { it.id == id } ?: return@atomically
        val next = updates(target).copy(id = target.id, recurringId = target.recurringId)
        val ruleId = next.recurringId
        val recurring = if (!ruleId.isNullOrEmpty()) {
            s.recurring.map { r ->
                if (r.id != ruleId) r else r.copy(
                    amount = loanRuleAmount(next, r.occurrenceCount + 1),
                    accountId = next.accountId,
                    categoryId = next.categoryId,
                    startDate = next.startDate,
                    note = "EMI — ${next.name}",
                    maxOccurrences = next.tenureMonths,
                )
            }
        } else s.recurring
        val loans = s.loans.map { if (it.id == id) next else it }
        publish(s.copy(loans = loans, recurring = syncLoanRules(recurring, loans, s.loanPrepayments)))
    }

    /** Marks the loan paid off (or reopens it) and pauses/resumes its EMI rule. */
    fun setLoanClosed(id: String, closed: Boolean) = atomically { s ->
        if (s.loans.none { it.id == id }) return@atomically
        if (closed) return@atomically publish(closeLoan(s, id, clock().toIso()))
        val reopened = reopenLoan(s, id)
        publish(reopened.copy(recurring = syncLoanRules(reopened.recurring, reopened.loans, s.loanPrepayments)))
    }

    /** Removes the loan, its prepayments and its EMI rule — never the EMIs already posted. */
    fun deleteLoan(id: String) = atomically { s ->
        val target = s.loans.find { it.id == id }
        val ruleId = target?.recurringId
        publish(
            s.copy(
                loans = s.loans.filter { it.id != id },
                loanPrepayments = s.loanPrepayments.filter { it.loanId != id },
                recurring = if (!ruleId.isNullOrEmpty()) s.recurring.filter { it.id != ruleId } else s.recurring,
            ),
        )
    }

    /**
     * Records the ledger row plus a real expense. The amount is capped at what is still owed, and
     * clearing it closes the loan. Returns null when the loan is unknown or nothing is left.
     */
    fun addLoanPrepayment(prepayment: NewLoanPrepayment): String? = atomically { s ->
        val loan = s.loans.find { it.id == prepayment.loanId } ?: return@atomically null
        val now = clock()
        val owed = maxPrepayment(loanScheduleInput(loan, s.loanPrepayments), now)
        val amount = roundMoney(min(prepayment.amount, owed))
        if (amount <= 0) return@atomically null
        val createdAt = now.toIso()
        val transaction = Transaction(
            id = idGen(), type = TransactionType.Expense, amount = amount, accountId = loan.accountId,
            categoryId = loan.categoryId, date = prepayment.date,
            note = jsTrim(prepayment.note).ifEmpty { "Prepayment — ${loan.name}" }, labels = emptyList(), createdAt = createdAt,
        )
        val created = LoanPrepayment(
            id = idGen(), loanId = prepayment.loanId, amount = amount, date = prepayment.date, note = prepayment.note,
            transactionId = transaction.id, createdAt = createdAt,
        )
        val next = s.copy(
            transactions = listOf(transaction) + s.transactions,
            accounts = applyBalanceDelta(s.accounts, transaction, 1),
            loanPrepayments = listOf(created) + s.loanPrepayments,
        )
        // Clearing the whole balance finishes the loan, same as closing it by hand.
        publish(afterPrepaymentsAdded(next, listOf(created)))
        created.id
    }

    /**
     * Removes the prepayment and the transaction it created — one event — and reopens the loan if
     * this payment had closed it. Returns the removed row for undo.
     */
    fun deleteLoanPrepayment(id: String): LoanPrepayment? = atomically { s ->
        val prepayment = s.loanPrepayments.find { it.id == id } ?: return@atomically null
        val linked = prepayment.transactionId?.takeIf { it.isNotEmpty() }?.let { txId -> s.transactions.find { it.id == txId } }
        if (linked != null) {
            removedPrepaymentTransactions[id] = linked
            publish(withoutTransaction(s, linked))
        } else {
            val next = s.copy(loanPrepayments = s.loanPrepayments.filter { it.id != id })
            publish(afterPrepaymentsRemoved(next, listOf(prepayment)))
        }
        prepayment
    }

    fun restoreLoanPrepayment(prepayment: LoanPrepayment) = atomically { s ->
        val linked = removedPrepaymentTransactions.remove(prepayment.id)
        val next = if (linked != null && s.transactions.none { it.id == linked.id }) withTransactionRestored(s, linked) else s
        // Restoring the transaction brings the prepayment back; also guards a double undo.
        if (next.loanPrepayments.any { it.id == prepayment.id }) return@atomically publish(next)
        publish(afterPrepaymentsAdded(next.copy(loanPrepayments = listOf(prepayment) + next.loanPrepayments), listOf(prepayment)))
    }

    // ---- Settings, reset, import ------------------------------------------------------------

    fun updateSettings(updates: (Settings) -> Settings) = atomically { s ->
        val settings = updates(s.settings)
        val returningToFull = settings.trackingMode == TrackingMode.Full && s.settings.trackingMode == TrackingMode.Transactions
        // Balances were left alone while tracking only expenses — rebuild them now.
        val accounts = if (returningToFull) recomputeAccountBalances(s.accounts, s.transactions.balanceTxs()) else s.accounts
        publish(s.copy(settings = settings, accounts = accounts))
    }

    /**
     * Leave transactions-only mode. [currentBalances] maps an account id to what that account really
     * holds today (a credit card's figure is negative, the amount owed). Each listed account's opening
     * balance is set so `openingBalance + Σ transactions` equals it, which squares the books without
     * posting an adjustment transaction; accounts not listed keep their opening balance.
     */
    fun switchToFullMode(currentBalances: Map<String, Double>) = atomically { s ->
        // What the user typed is the balance today, so upcoming transactions are not in it yet.
        val now = clock()
        val deltas = sumTransactionDeltas(s.transactions.filter { !isUpcoming(it, now) }.balanceTxs())
        val accounts = s.accounts.map { a ->
            val entered = currentBalances[a.id] ?: return@map a
            a.copy(openingBalance = roundMoney(entered - (deltas[a.id] ?: 0.0)))
        }
        publish(
            s.copy(
                settings = s.settings.copy(trackingMode = TrackingMode.Full),
                accounts = recomputeAccountBalances(accounts, s.transactions.balanceTxs()),
            ),
        )
    }

    // ---- Sync (spec/sync.md) ----------------------------------------------------------------

    fun setSyncLink(link: SyncLink?) = atomically { publish(it.copy(syncLink = link)) }

    /** Records that a push was accepted. */
    fun bumpSyncGen() = atomically { s ->
        val link = s.syncLink ?: return@atomically
        publish(s.copy(syncLink = link.copy(gen = link.gen + 1)))
    }

    /** Merges pulled records into the ledger as it is now, in one step. [joining]: the first pull of a link. */
    fun applySync(pulled: List<PulledRecord>, base: SyncBase, joining: Boolean = false): SyncApplied =
        atomically { s -> applyMerged(s, pulled, base, joining) }

    /**
     * "Use the synced data": empties the ledger and applies what was pulled, as one step. Null, and
     * nothing changed, when [unchanged] says the ledger is no longer the one the safety copy holds:
     * unlike the web, another thread can record something in between.
     */
    fun replaceWithSync(pulled: List<PulledRecord>, unchanged: (FinanceState) -> Boolean): SyncApplied? = atomically { s ->
        if (!unchanged(s)) return@atomically null
        applyMerged(reset(s), pulled, emptyMap(), joining = true)
    }

    private fun applyMerged(s: FinanceState, pulled: List<PulledRecord>, base: SyncBase, joining: Boolean): SyncApplied {
        val merged = mergeSync(ledgerToRecords(s), base, pulled)
        var patched = applyToLedger(s, merged.upserts, merged.removals)
        // A device joining shows categories and labels as the ledger they came from does.
        if (joining) {
            val next = patched ?: s
            val at = { key: String -> positionOf(merged.base[key]?.data) }
            val categories = arrangeByPosition("categories", next.categories, { it.id }, at)
            val labels = arrangeByPosition("labels", next.labels, { it.id }, at)
            if (categories != next.categories || labels != next.labels) patched = next.copy(categories = categories, labels = labels)
        }
        if (patched == null) {
            publish(s)
            return SyncApplied(merged.base, merged.conflicts, changed = false)
        }
        publish(
            patched.copy(
                recurring = syncLoanRules(patched.recurring, patched.loans, patched.loanPrepayments),
                accounts = if (patched.settings.trackingMode == TrackingMode.Transactions) patched.accounts
                else recomputeAccountBalances(patched.accounts, patched.transactions.balanceTxs()),
                syncLink = s.syncLink?.let { it.copy(gen = it.gen + 1) },
            ),
        )
        return SyncApplied(merged.base, merged.conflicts, changed = true)
    }

    // `syncLink` stays: with sync on, a reset is a change like any other. "This device only" turns
    // sync off first.
    private fun reset(s: FinanceState): FinanceState =
        initialFinanceState().copy(settings = s.settings, lastLocalBackupAt = s.lastLocalBackupAt, syncLink = s.syncLink)

    /** Finance data only — settings (incl. `onboardedAt`) and `lastLocalBackupAt` survive. */
    fun resetToDefaults() = atomically { s -> publish(reset(s)) }

    /**
     * Restore a validated backup (spec/backup-format.md §5). merge = union by id, incoming wins;
     * replace = every collection swapped, absent ones emptied — except categories and labels,
     * which keep the current set. Then: snapshots deduped by period, missing opening balances
     * backfilled, every balance recomputed, settings merged.
     */
    fun importData(data: ImportPayload, mode: ImportMode = ImportMode.Merge) = atomically { s ->
        val incomingAccounts = data.importedAccounts()
        val next: FinanceState
        val accounts: List<ImportedAccount>
        if (mode == ImportMode.Merge) {
            accounts = mergeById(s.accounts.map { ImportedAccount(it, it.openingBalance) }, incomingAccounts) { it.account.id }
            next = s.copy(
                transactions = mergeById(s.transactions, data.transactions) { it.id },
                categories = mergeById(s.categories, data.categories) { it.id },
                labels = mergeById(s.labels, data.labels) { it.id },
                budgets = mergeBudgets(s.budgets, data.budgets),
                recurring = mergeById(s.recurring, data.recurring) { it.id },
                templates = mergeById(s.templates, data.templates) { it.id },
                goals = mergeById(s.goals, data.goals) { it.id },
                goalContributions = mergeById(s.goalContributions, data.goalContributions) { it.id },
                people = mergeById(s.people, data.people) { it.id },
                debtEntries = mergeById(s.debtEntries, data.debtEntries) { it.id },
                netWorthSnapshots = mergeById(s.netWorthSnapshots, data.netWorthSnapshots) { it.id },
                loans = mergeById(s.loans, data.loans) { it.id },
                loanPrepayments = mergeById(s.loanPrepayments, data.loanPrepayments) { it.id },
            )
        } else {
            accounts = incomingAccounts ?: emptyList()
            next = s.copy(
                transactions = data.transactions ?: emptyList(),
                categories = data.categories ?: s.categories,
                labels = data.labels ?: s.labels,
                budgets = data.budgets ?: emptyList(),
                recurring = data.recurring ?: emptyList(),
                templates = data.templates ?: emptyList(),
                goals = data.goals ?: emptyList(),
                goalContributions = data.goalContributions ?: emptyList(),
                people = data.people ?: emptyList(),
                debtEntries = data.debtEntries ?: emptyList(),
                netWorthSnapshots = data.netWorthSnapshots ?: emptyList(),
                loans = data.loans ?: emptyList(),
                loanPrepayments = data.loanPrepayments ?: emptyList(),
            )
        }
        val txs = next.transactions.balanceTxs()
        // A merge only adds what is missing, so this device's settings stay.
        // `{...state.settings, ...data.settings}`: a validated backup never carries
        // `onboardedAt`, so this device's own value survives.
        var settings = data.settings?.takeIf { mode == ImportMode.Replace }?.let { it.copy(onboardedAt = it.onboardedAt ?: s.settings.onboardedAt) } ?: s.settings
        // A backup must not be a way round the unhide PIN: while one protects this device,
        // restoring can hide amounts but never reveal them.
        if (keepAmountsHidden()) settings = settings.copy(hideAmounts = s.settings.hideAmounts || settings.hideAmounts)
        publish(
            next.copy(
                netWorthSnapshots = dedupeSnapshotsByPeriod(next.netWorthSnapshots),
                accounts = recomputeAccountBalances(backfillOpeningBalances(accounts, txs), txs),
                settings = settings,
            ),
        )
    }

    // ---- Sample data ------------------------------------------------------------------------

    /** The store actions `loadSampleData` drives — the same path manual entry takes. */
    fun sampleDataActions(): SampleDataActions = object : SampleDataActions {
        override fun addAccount(account: NewSampleAccount): String = this@FinanceStore.addAccount(
            NewAccount(
                name = account.name, type = account.type, color = account.color, icon = account.icon,
                balance = account.balance, creditLimit = account.creditLimit,
                statementCloseDay = account.statementCloseDay, paymentDueDays = account.paymentDueDays,
            ),
        )

        override fun addGoal(goal: NewSampleGoal): String =
            this@FinanceStore.addGoal(NewGoal(goal.name, goal.icon, goal.color, goal.targetAmount, goal.targetDate))

        override fun addPerson(person: NewSamplePerson): String =
            this@FinanceStore.addPerson(NewPerson(person.name, person.icon, person.color))

        override fun addBudget(budget: NewSampleBudget) =
            this@FinanceStore.addBudget(NewBudget(budget.categoryId, budget.labelId, budget.amount, budget.period, budget.rollover))

        override fun addRecurring(rule: NewSampleRecurring): String = this@FinanceStore.addRecurring(
            NewRecurring(
                type = rule.type, amount = rule.amount, accountId = rule.accountId, toAccountId = rule.toAccountId,
                categoryId = rule.categoryId, note = rule.note, merchant = rule.merchant, labels = rule.labels,
                frequency = rule.frequency, interval = rule.interval, startDate = rule.startDate, goalId = rule.goalId,
            ),
        )

        override fun addContribution(contribution: NewSampleContribution): String = this@FinanceStore.addContribution(
            NewContribution(contribution.goalId, contribution.amount, contribution.date, contribution.note),
        )

        override fun addDebtEntry(entry: NewSampleDebtEntry): String =
            this@FinanceStore.addDebtEntry(NewDebtEntry(entry.personId, entry.amount, entry.date, entry.note))

        override fun bulkAddTransactions(transactions: List<NewSampleTransaction>): Int =
            this@FinanceStore.bulkAddTransactions(
                transactions.map {
                    NewTransaction(
                        type = it.type, amount = it.amount, accountId = it.accountId, toAccountId = it.toAccountId,
                        categoryId = it.categoryId, date = it.date, note = it.note, merchant = it.merchant,
                        labels = it.labels, splits = it.splits,
                    )
                },
            ).size

        override fun addDeposit(input: NewDeposit): String = this@FinanceStore.addDeposit(input)

        override fun addLoan(loan: NewLoan, logPastEmis: Boolean): String = this@FinanceStore.addLoan(loan, logPastEmis)

        override fun addTemplate(template: NewTemplate): String = this@FinanceStore.addTemplate(template)
    }
}

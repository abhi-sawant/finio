package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.deposit.depositMaturityAmount
import com.slowatcoding.finio.core.deposit.depositMaturityDate
import com.slowatcoding.finio.core.deposit.isDepositAccount
import com.slowatcoding.finio.core.js.addDays
import com.slowatcoding.finio.core.js.addMonths
import com.slowatcoding.finio.core.js.dayOfMonth
import com.slowatcoding.finio.core.js.endOfMonth
import com.slowatcoding.finio.core.js.format
import com.slowatcoding.finio.core.js.fullYear
import com.slowatcoding.finio.core.js.localDate
import com.slowatcoding.finio.core.js.month0
import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.js.startOfMonth
import com.slowatcoding.finio.core.js.startOfWeek
import com.slowatcoding.finio.core.loan.loanInstallmentAmount
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.Category
import com.slowatcoding.finio.core.model.Loan
import com.slowatcoding.finio.core.model.LoanPrepayment
import com.slowatcoding.finio.core.model.RecurringTransaction
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.period.DEFAULT_WEEK_STARTS_ON
import com.slowatcoding.finio.core.period.normalizeMonthStartDay
import com.slowatcoding.finio.core.store.futureOccurrences
import com.slowatcoding.finio.core.util.jsTrim
import java.time.Instant
import kotlin.math.max

// Port of web/src/utils/billCalendar.ts — everything with a date on one month's page: card bills,
// EMIs, recurring rules, deposit maturities and transactions entered ahead. Nothing is stored; each
// comes from the data that already exists.

/** In the order a day lists them. */
enum class BillKind(val wire: String) {
    Card("card"), Emi("emi"), Bill("bill"), Transfer("transfer"), Income("income"), Maturity("maturity")
}

/** [Done]: already in the ledger. [Overdue]: a card bill past its date. */
enum class BillState(val wire: String) { Due("due"), Done("done"), Overdue("overdue") }

data class BillEvent(
    /** Unique within the month. */
    val id: String,
    val kind: BillKind,
    /** `yyyy-MM-dd`. */
    val day: String,
    val title: String,
    val amount: Double,
    val state: BillState,
    /** Where tapping it leads. */
    val url: String,
    /** The next card bill, whose statement hasn't closed yet: what is on it so far. */
    val estimate: Boolean = false,
)

data class BillDay(
    val key: String,
    val date: Instant,
    /** False for the days that only fill up the first and last week. */
    val inMonth: Boolean,
    val isToday: Boolean,
    val events: List<BillEvent>,
)

data class BillCalendar(
    /** "June 2026". */
    val label: String,
    val weeks: List<List<BillDay>>,
    /** Every event of the month, earliest first. */
    val events: List<BillEvent>,
    /** Still to be paid this month. Transfers between own accounts are not in it, card bills are. */
    val toPay: Double,
    /** Still to come in this month, maturities included. */
    val toReceive: Double,
)

data class BillCalendarInput(
    /** Raw store lists; what isn't posted yet is worked out here. */
    val accounts: List<Account>,
    val transactions: List<Transaction>,
    val recurring: List<RecurringTransaction>,
    val loans: List<Loan>,
    val loanPrepayments: List<LoanPrepayment>,
    val categories: List<Category>,
    val now: Instant,
    /** 0 = this calendar month, 1 = next month, -1 = last month. */
    val monthOffset: Int = 0,
    val weekStartsOn: Int = DEFAULT_WEEK_STARTS_ON,
    /** Card bills need balances, which transactions-only mode doesn't keep. */
    val includeCards: Boolean = true,
)

private fun dayKey(date: Instant) = format(date, "yyyy-MM-dd")

fun buildBillCalendar(input: BillCalendarInput): BillCalendar {
    val now = input.now
    val start = startOfMonth(addMonths(startOfMonth(now), input.monthOffset))
    val end = endOfMonth(start)
    fun inMonth(date: Instant) = !date.isBefore(start) && !date.isAfter(end)
    val categoryName = input.categories.associate { it.id to it.name }
    fun titleOf(note: String, merchant: String?, categoryId: String) =
        jsTrim(note).ifEmpty { merchant.orEmpty() }.ifEmpty { categoryName[categoryId].orEmpty() }.ifEmpty { "Recurring" }
    val loanByRule = input.loans.filter { !it.recurringId.isNullOrEmpty() }.associateBy { it.recurringId!! }
    fun kindOf(type: TransactionType, ruleId: String?): BillKind = when {
        ruleId != null && ruleId in loanByRule -> BillKind.Emi
        type == TransactionType.Expense -> BillKind.Bill
        type == TransactionType.Income -> BillKind.Income
        else -> BillKind.Transfer
    }

    val events = mutableListOf<BillEvent>()
    val (upcomingRows, posted) = input.transactions.partition { isUpcoming(it, now) }
    val upcomingIds = upcomingRows.mapTo(HashSet()) { it.id }

    // Posted by a rule, or entered ahead of its day.
    for (t in input.transactions) {
        val upcoming = t.id in upcomingIds
        if (t.recurringId.isNullOrEmpty() && !upcoming) continue
        val date = parseIso(t.date) ?: continue
        if (!inMonth(date)) continue
        events += BillEvent(
            id = "transaction:${t.id}",
            kind = kindOf(t.type, t.recurringId),
            day = dayKey(date),
            title = loanByRule[t.recurringId]?.name ?: titleOf(t.note, t.merchant, t.categoryId),
            amount = t.amount,
            state = if (upcoming) BillState.Due else BillState.Done,
            url = "/edit-transaction/${t.id}",
        )
    }

    for (rule in input.recurring) {
        val loan = loanByRule[rule.id]
        // Counted from now, so an installment's number says which one it is.
        futureOccurrences(rule, now, end).forEachIndexed { i, date ->
            if (!inMonth(date)) return@forEachIndexed
            events += BillEvent(
                id = "rule:${rule.id}:${dayKey(date)}",
                kind = kindOf(rule.type, rule.id),
                day = dayKey(date),
                title = loan?.name ?: titleOf(rule.note, rule.merchant, rule.categoryId),
                amount = if (loan != null) loanInstallmentAmount(loan, input.loanPrepayments, rule.occurrenceCount + i + 1, rule.amount) else rule.amount,
                state = BillState.Due,
                url = if (loan != null) "/loan-schedule/${loan.id}" else "/recurring",
            )
        }
    }

    if (input.includeCards) {
        for (card in activeAccounts(currentAccounts(input.accounts, input.transactions, now))) {
            val statementCloseDay = card.statementCloseDay ?: 0
            val paymentDueDays = card.paymentDueDays
            if (card.type != AccountType.Credit || statementCloseDay == 0 || paymentDueDays == null) continue
            val due = getCreditCardDueInfo(card, posted, now)
            fun bill(date: Instant, amount: Double, state: BillState, estimate: Boolean) = BillEvent(
                id = "card:${card.id}:${dayKey(date)}", kind = BillKind.Card, day = dayKey(date), title = card.name,
                amount = amount, state = state, estimate = estimate, url = "/account/${card.id}",
            )
            if (due != null && inMonth(due.dueDate)) {
                events += bill(due.dueDate, due.outstanding, if (due.isOverdue) BillState.Overdue else BillState.Due, false)
            }
            val closeDay = normalizeMonthStartDay(statementCloseDay)
            val closeThisMonth = localDate(now.fullYear, now.month0, closeDay)
            val nextClose = if (now.dayOfMonth >= closeDay) addMonths(closeThisMonth, 1) else closeThisMonth
            val nextDue = addDays(nextClose, max(0, paymentDueDays))
            val soFar = roundMoney(max(0.0, -card.balance) - (due?.outstanding ?: 0.0))
            if (soFar > 0 && inMonth(nextDue)) events += bill(nextDue, soFar, BillState.Due, true)
        }
    }

    for (account in input.accounts) {
        if (!isDepositAccount(account)) continue
        val maturity = depositMaturityDate(account) ?: continue
        val matured = !account.deposit?.maturedAt.isNullOrEmpty()
        if (!inMonth(maturity) || (!account.archivedAt.isNullOrEmpty() && !matured)) continue
        events += BillEvent(
            id = "maturity:${account.id}",
            kind = BillKind.Maturity,
            day = dayKey(maturity),
            title = account.name,
            amount = depositMaturityAmount(account),
            state = if (matured) BillState.Done else BillState.Due,
            url = "/account/${account.id}",
        )
    }

    events.sortWith(compareBy({ it.day }, { it.kind }, { it.title }, { it.id }))
    val byDay = events.groupBy { it.day }

    val weeks = mutableListOf<List<BillDay>>()
    val todayKey = dayKey(now)
    var weekStart = startOfWeek(start, input.weekStartsOn)
    while (!weekStart.isAfter(end)) {
        weeks += (0 until 7).map { i ->
            val date = addDays(weekStart, i)
            val key = dayKey(date)
            BillDay(key, date, inMonth(date), key == todayKey, byDay[key].orEmpty())
        }
        weekStart = addDays(weekStart, 7)
    }

    fun total(vararg kinds: BillKind) =
        roundMoney(events.filter { it.state != BillState.Done && it.kind in kinds }.fold(0.0) { sum, e -> sum + e.amount })
    return BillCalendar(
        label = format(start, "MMMM yyyy"),
        weeks = weeks,
        events = events,
        toPay = total(BillKind.Card, BillKind.Emi, BillKind.Bill),
        toReceive = total(BillKind.Income, BillKind.Maturity),
    )
}

package com.slowatcoding.finio.ui.screens.dashboard

import com.slowatcoding.finio.core.calc.BUDGET_NEAR_LIMIT_PERCENT
import com.slowatcoding.finio.core.calc.BudgetPeriodOptions
import com.slowatcoding.finio.core.calc.BudgetStatus
import com.slowatcoding.finio.core.calc.CreditCardDueInfo
import com.slowatcoding.finio.core.calc.DashboardQuickStats
import com.slowatcoding.finio.core.calc.GoalStatus
import com.slowatcoding.finio.core.calc.LedgerView
import com.slowatcoding.finio.core.calc.PersonBalance
import com.slowatcoding.finio.core.calc.activeAccounts
import com.slowatcoding.finio.core.calc.computeBudgetStatuses
import com.slowatcoding.finio.core.calc.computeGoalStatus
import com.slowatcoding.finio.core.calc.computePersonBalance
import com.slowatcoding.finio.core.calc.getCreditCardDueInfo
import com.slowatcoding.finio.core.calc.getCurrentMonthTransactions
import com.slowatcoding.finio.core.calc.getDashboardStats
import com.slowatcoding.finio.core.calc.getPreviousMonthTransactions
import com.slowatcoding.finio.core.calc.getTotalAccountBalance
import com.slowatcoding.finio.core.calc.getTotalCreditOutstanding
import com.slowatcoding.finio.core.calc.getTotalDepositValue
import com.slowatcoding.finio.core.calc.getTotalExpenses
import com.slowatcoding.finio.core.calc.getTotalIncome
import com.slowatcoding.finio.core.calc.getTotalInvestmentValue
import com.slowatcoding.finio.core.calc.sortTransactionsDateDesc
import com.slowatcoding.finio.core.calc.upcomingExpenseTotal
import com.slowatcoding.finio.core.deposit.accountDisplayValue
import com.slowatcoding.finio.core.format.shouldCompactGroup
import com.slowatcoding.finio.core.js.differenceInCalendarDays
import com.slowatcoding.finio.core.js.format
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.BudgetPeriod
import com.slowatcoding.finio.core.model.FinanceState
import com.slowatcoding.finio.core.model.RecurringTransaction
import com.slowatcoding.finio.core.model.TrackingMode
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.period.PeriodType
import com.slowatcoding.finio.core.period.normalizeMonthStartDay
import com.slowatcoding.finio.core.period.normalizeWeekStartsOn
import com.slowatcoding.finio.core.period.periodRange
import com.slowatcoding.finio.core.period.toPeriodType
import com.slowatcoding.finio.core.store.isRulePaused
import com.slowatcoding.finio.core.store.nextDueDate
import com.slowatcoding.finio.core.store.upcomingRuleExpenses
import kotlin.math.floor
import kotlin.math.max

/** Dashboard.tsx `AlertItem`. */
sealed interface AlertItem {
    data class Budget(val status: BudgetStatus, val label: String) : AlertItem
    data class Credit(val account: Account, val dueInfo: CreditCardDueInfo) : AlertItem
    data class Recurring(val rule: RecurringTransaction, val label: String, val daysUntil: Int) : AlertItem
}

/** Dashboard.tsx `BUDGET_PERIOD_NOUN`. */
fun BudgetPeriod.noun(): String = when (this) {
    BudgetPeriod.Weekly -> "week"
    BudgetPeriod.Monthly -> "month"
    BudgetPeriod.Yearly -> "year"
}

/** Every derived value the Dashboard renders — the page's `useMemo`s, computed off the main thread. */
data class DashboardData(
    val openAccounts: List<Account>,
    val accountValues: Map<String, Double>,
    val accountsCompact: Boolean,
    val trackerMode: Boolean,
    val totalBalance: Double,
    val creditOutstanding: Double,
    val depositValue: Double,
    val investmentValue: Double,
    val afterDues: Double,
    val monthTxnCount: Int,
    val prevMonthTxnCount: Int,
    val monthIncome: Double,
    val monthExpenses: Double,
    val prevMonthIncome: Double,
    val prevMonthExpenses: Double,
    val recentTxns: List<Transaction>,
    val stats: DashboardQuickStats,
    val overallBudget: BudgetStatus?,
    val daysLeftInPeriod: Int,
    /** 0–1: how far through the budget's period today is (Shunya's month line, the kits' hero pieces). */
    val periodElapsed: Float,
    /** Whole days in the budget's period, and which of them today is (1-based) — the themes' day counters. */
    val periodTotalDays: Int,
    val periodDay: Int,
    val periodNoun: String,
    val upcomingBillsTotal: Double,
    val safePerDay: Double,
    val periodLabel: String,
    val topGoals: List<GoalStatus>,
    val topDebts: List<PersonBalance>,
    val attentionItems: List<AlertItem>,
)

fun computeDashboardData(s: FinanceState, ledger: LedgerView): DashboardData {
    val now = nowInstant()
    val monthStartDay = normalizeMonthStartDay(s.settings.monthStartDay)
    val weekStartsOn = normalizeWeekStartsOn(s.settings.weekStartsOn)
    val transactions = ledger.reportable
    val accounts = ledger.accounts

    val monthTxns = getCurrentMonthTransactions(transactions, monthStartDay)
    val prevMonthTxns = getPreviousMonthTransactions(transactions, monthStartDay)
    val openAccounts = activeAccounts(accounts)
    val totalBalance = getTotalAccountBalance(accounts)
    val creditOutstanding = getTotalCreditOutstanding(accounts)
    val depositValue = getTotalDepositValue(accounts)
    val investmentValue = getTotalInvestmentValue(accounts, ledger.posted, now)
    val accountValues = openAccounts.associate { it.id to accountDisplayValue(it, ledger.posted, now) }
    val accountsCompact = shouldCompactGroup(openAccounts.map { accountValues.getValue(it.id) })
    val recentTxns = sortTransactionsDateDesc(ledger.posted).take(5)
    val stats = getDashboardStats(monthTxns, prevMonthTxns, s.categories, BudgetPeriodOptions(monthStartDay = monthStartDay))
    val allBudgetStatuses = computeBudgetStatuses(s.budgets, transactions, BudgetPeriodOptions(monthStartDay = monthStartDay, weekStartsOn = weekStartsOn))
    val overallBudget = allBudgetStatuses.find { it.budget.labelId.isNullOrEmpty() && it.budget.categoryId == "" }

    // Days left in the overall budget's *own* period.
    val budgetPeriod = overallBudget?.budget?.period ?: BudgetPeriod.Monthly
    val range = periodRange(budgetPeriod.toPeriodType(), now, monthStartDay, weekStartsOn)
    val daysLeftInPeriod = max(1, differenceInCalendarDays(range.end, now) + 1)
    val periodSpan = (range.end.toEpochMilli() - range.start.toEpochMilli()).toFloat()
    val periodTotalDays = max(1, differenceInCalendarDays(range.end, range.start) + 1)
    val periodDay = (periodTotalDays - daysLeftInPeriod + 1).coerceIn(1, periodTotalDays)
    val periodElapsed = if (periodSpan > 0f) {
        ((now.toEpochMilli() - range.start.toEpochMilli()) / periodSpan).coerceIn(0f, 1f)
    } else 0f

    // The overall budget has its own hero card, so it's excluded from the alert list.
    val nearLimitBudgets = allBudgetStatuses
        .filter { it.percent >= BUDGET_NEAR_LIMIT_PERCENT && it.budget.id != overallBudget?.budget?.id }
        .sortedWith(compareByDescending<BudgetStatus> { if (it.isOver) 1 else 0 }.thenByDescending { it.percent })

    // Paused and finished rules have no next bill to warn about.
    val upcomingRecurring = s.recurring
        .filter { !isRulePaused(it) }
        .mapNotNull { rule ->
            val nextDue = nextDueDate(rule) ?: return@mapNotNull null
            Triple(rule, nextDue, differenceInCalendarDays(nextDue, now))
        }
        .filter { (_, _, d) -> d in 0..7 }
        .sortedBy { (_, due, _) -> due.toEpochMilli() }

    // Everything already known to leave before the period ends, not just this week's: rent due on the
    // 28th is as spoken for on the 5th as it is on the 27th.
    val upcomingBillsTotal = upcomingRuleExpenses(s.recurring, now, range.end) +
        upcomingExpenseTotal(ledger.upcoming, s.debtEntries, now, range.end)

    // Floored, never rounded: a "safe" figure that rounds up could overspend by a rupee.
    val safePerDay = if (overallBudget != null) {
        floor(max(overallBudget.remaining - upcomingBillsTotal, 0.0) / daysLeftInPeriod)
    } else 0.0

    val monthRange = periodRange(PeriodType.Monthly, now, monthStartDay)
    val periodLabel = "${format(monthRange.start, "d MMM")} – ${format(monthRange.end, "d MMM")}"

    val topGoals = s.goals
        .map { computeGoalStatus(it, s.goalContributions) }
        .filter { !it.isComplete }
        .sortedByDescending { it.percent }
        .take(2)
    val topDebts = s.people
        .map { computePersonBalance(it, s.debtEntries) }
        .filter { it.balance != 0.0 }
        .sortedByDescending { kotlin.math.abs(it.balance) }
        .take(3)
    // Card dues are worked out from the balance, which transactions-only mode doesn't keep.
    val trackerMode = s.settings.trackingMode == TrackingMode.Transactions
    val creditDues = if (trackerMode) emptyList() else openAccounts
        .filter { it.type == AccountType.Credit }
        .mapNotNull { account -> getCreditCardDueInfo(account, ledger.posted)?.takeIf { it.daysUntilDue <= 7 }?.let { account to it } }
        .sortedBy { it.second.daysUntilDue }

    fun budgetLabel(st: BudgetStatus): String {
        val labelId = st.budget.labelId
        return when {
            !labelId.isNullOrEmpty() -> s.labels.find { it.id == labelId }?.name ?: "Unknown label"
            st.budget.categoryId == "" -> "Overall expenses"
            else -> s.categories.find { it.id == st.budget.categoryId }?.name ?: "Unknown"
        }
    }

    val attention = buildList<AlertItem> {
        nearLimitBudgets.forEach { add(AlertItem.Budget(it, budgetLabel(it))) }
        creditDues.forEach { (account, info) -> add(AlertItem.Credit(account, info)) }
        upcomingRecurring.forEach { (rule, _, d) ->
            val cat = s.categories.find { it.id == rule.categoryId }
            add(AlertItem.Recurring(rule, rule.note.ifEmpty { rule.merchant ?: cat?.name ?: "Recurring" }, d))
        }
    }

    return DashboardData(
        openAccounts = openAccounts,
        accountValues = accountValues,
        accountsCompact = accountsCompact,
        trackerMode = trackerMode,
        totalBalance = totalBalance,
        creditOutstanding = creditOutstanding,
        depositValue = depositValue,
        investmentValue = investmentValue,
        afterDues = totalBalance - creditOutstanding,
        monthTxnCount = monthTxns.size,
        prevMonthTxnCount = prevMonthTxns.size,
        monthIncome = getTotalIncome(monthTxns),
        monthExpenses = getTotalExpenses(monthTxns),
        prevMonthIncome = getTotalIncome(prevMonthTxns),
        prevMonthExpenses = getTotalExpenses(prevMonthTxns),
        recentTxns = recentTxns,
        stats = stats,
        overallBudget = overallBudget,
        daysLeftInPeriod = daysLeftInPeriod,
        periodElapsed = periodElapsed,
        periodTotalDays = periodTotalDays,
        periodDay = periodDay,
        periodNoun = budgetPeriod.noun(),
        upcomingBillsTotal = upcomingBillsTotal,
        safePerDay = safePerDay,
        periodLabel = periodLabel,
        topGoals = topGoals,
        topDebts = topDebts,
        attentionItems = attention,
    )
}

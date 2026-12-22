package com.slowatcoding.finio.core.data

import com.slowatcoding.finio.core.js.addDays
import com.slowatcoding.finio.core.js.fullYear
import com.slowatcoding.finio.core.js.localDate
import com.slowatcoding.finio.core.js.month0
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.iso
import com.slowatcoding.finio.core.js.startOfDay
import com.slowatcoding.finio.core.js.subMonths
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.model.BudgetPeriod
import com.slowatcoding.finio.core.model.DepositCompounding
import com.slowatcoding.finio.core.model.DepositTerms
import com.slowatcoding.finio.core.model.RecurrenceFrequency
import com.slowatcoding.finio.core.model.TransactionSplit
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.store.NewDeposit
import com.slowatcoding.finio.core.store.NewLoan
import com.slowatcoding.finio.core.store.NewTemplate
import kotlinx.serialization.Serializable
import java.time.Instant

// Port of web/src/data/sampleData.ts — the hand-designed sample dataset offered in onboarding
// (and a manual-QA fixture). Accounts, goals and people have no ids yet (the store mints those),
// so everything references them by a local `key` that [loadSampleData] resolves once each is
// created. Deliberately deterministic: the same `now` always produces the same dataset.

@Serializable
data class SampleAccountSpec(
    val key: String,
    val name: String,
    val type: AccountType,
    val color: String,
    val icon: String,
    val balance: Double,
    val creditLimit: Double? = null,
    val statementCloseDay: Int? = null,
    val paymentDueDays: Int? = null,
)

@Serializable
data class SampleTransactionSpec(
    val type: TransactionType,
    val amount: Double,
    val accountKey: String,
    val toAccountKey: String? = null,
    val categoryId: String,
    val date: String,
    val note: String,
    val merchant: String? = null,
    val labels: List<String>,
    val splits: List<TransactionSplit>? = null,
)

@Serializable
data class SampleBudgetSpec(
    val categoryId: String,
    val labelId: String? = null,
    val amount: Double,
    val period: BudgetPeriod,
    val rollover: Boolean,
)

@Serializable
data class SampleRecurringSpec(
    val type: TransactionType,
    val amount: Double,
    val accountKey: String,
    val toAccountKey: String? = null,
    val categoryId: String,
    val note: String,
    val merchant: String? = null,
    val labels: List<String>,
    val frequency: RecurrenceFrequency,
    val interval: Int? = null,
    val startDate: String,
    val goalKey: String? = null,
)

@Serializable
data class SampleGoalSpec(
    val key: String,
    val name: String,
    val icon: String,
    val color: String,
    val targetAmount: Double,
    val targetDate: String? = null,
)

@Serializable
data class SampleContributionSpec(val goalKey: String, val amount: Double, val date: String, val note: String)

@Serializable
data class SamplePersonSpec(val key: String, val name: String, val icon: String, val color: String)

@Serializable
data class SampleDebtEntrySpec(val personKey: String, val amount: Double, val date: String, val note: String)

@Serializable
data class SampleDepositSpec(
    val type: AccountType,
    val name: String,
    val color: String,
    val amount: Double,
    val interestRate: Double,
    val startDate: String,
    val maturityDate: String? = null,
    val tenureMonths: Int? = null,
    val compounding: DepositCompounding? = null,
    val linkedAccountKey: String,
    val deductPast: Boolean,
)

@Serializable
data class SampleLoanSpec(
    val name: String,
    val principal: Double,
    val interestRate: Double,
    val tenureMonths: Int,
    val startDate: String,
    val accountKey: String,
    val categoryId: String,
    val logPastEmis: Boolean,
)

@Serializable
data class SampleTemplateSpec(
    val name: String,
    val type: TransactionType,
    val amount: Double,
    val accountKey: String,
    val categoryId: String,
    val note: String,
    val merchant: String? = null,
    val labels: List<String>,
)

@Serializable
data class SampleData(
    val accounts: List<SampleAccountSpec>,
    val transactions: List<SampleTransactionSpec>,
    val budgets: List<SampleBudgetSpec>,
    val recurring: List<SampleRecurringSpec>,
    val goals: List<SampleGoalSpec>,
    val contributions: List<SampleContributionSpec>,
    val people: List<SamplePersonSpec>,
    val debtEntries: List<SampleDebtEntrySpec>,
    val deposits: List<SampleDepositSpec>,
    val loans: List<SampleLoanSpec>,
    val templates: List<SampleTemplateSpec>,
)

private const val PRIMARY = "primary"
private const val SAVINGS = "savings"
private const val CARD = "card"
private const val WALLET = "wallet"
private const val VACATION_GOAL = "vacation"
private const val EMERGENCY_GOAL = "emergency"
private const val RAHUL = "rahul"
private const val PRIYA = "priya"

/** Full months before the current one. */
private const val MONTHS_OF_HISTORY = 3

/** Day-of-month offsets used to spread a category's charges across a sample month. */
private val GROCERY_DAYS = listOf(3, 10, 17, 24)
private val FOOD_DAYS = listOf(2, 6, 13, 20, 27)
private val GROCERY_AMOUNTS = listOf(1800.0, 2200.0, 1500.0, 2000.0)
private val FOOD_AMOUNTS = listOf(350.0, 620.0, 480.0, 900.0, 275.0)

/** Everything one sample month puts on the card. */
private const val CARD_MONTH_TOTAL = 499.0 + 1400.0 + 800.0

/** `new Date(base.getFullYear(), base.getMonth(), day, hour)` where base = subMonths(now, monthsAgo). */
private fun at(now: Instant, monthsAgo: Int, day: Int, hour: Int = 12): String {
    val base = subMonths(now, monthsAgo)
    return localDate(base.fullYear, base.month0, day, hour).toIso()
}

fun generateSampleData(now: Instant = nowInstant()): SampleData {
    val accounts = listOf(
        SampleAccountSpec(PRIMARY, "HDFC Savings", AccountType.Savings, "#146b54", "landmark", 28000.0),
        SampleAccountSpec(SAVINGS, "SBI Savings", AccountType.Savings, "#22c55e", "piggy-bank", 40000.0),
        // Owed from before the sample starts, and cleared by its first payment.
        SampleAccountSpec(
            CARD, "Credit Card", AccountType.Credit, "#ef4444", "credit-card", -4200.0,
            creditLimit = 100000.0, statementCloseDay = 28, paymentDueDays = 18,
        ),
        SampleAccountSpec(WALLET, "Cash", AccountType.Cash, "#f59e0b", "banknote", 2500.0),
    )

    val transactions = ArrayList<SampleTransactionSpec>()
    // Three full months, then the current one up to now: nothing here has a date still to come.
    fun add(
        type: TransactionType,
        amount: Double,
        account: String,
        categoryId: String,
        date: String,
        note: String,
        labels: List<String> = emptyList(),
        merchant: String? = null,
        to: String? = null,
        splits: List<TransactionSplit>? = null,
    ) {
        if (iso(date).isAfter(now)) return
        transactions += SampleTransactionSpec(type, amount, account, to, categoryId, date, note, merchant, labels, splits)
    }

    for (m in MONTHS_OF_HISTORY downTo 0) {
        // Midnight on the 1st, so even a first look on that day has income.
        add(TransactionType.Income, 65000.0, PRIMARY, "cat-9", at(now, m, 1, 0), "Monthly salary", merchant = "Acme Technologies")
        // The current month's rent comes from the recurring rule below.
        if (m > 0) add(TransactionType.Expense, 15000.0, PRIMARY, "cat-8", at(now, m, 2), "Monthly rent", listOf("lbl-1"))
        GROCERY_DAYS.forEachIndexed { i, day ->
            add(TransactionType.Expense, GROCERY_AMOUNTS[i], PRIMARY, "cat-1", at(now, m, day), "Groceries", listOf("lbl-1"), "BigBasket")
        }
        FOOD_DAYS.forEachIndexed { i, day ->
            val order = i % 2 != 0
            add(
                TransactionType.Expense, FOOD_AMOUNTS[i], if (order) PRIMARY else WALLET, "cat-1", at(now, m, day),
                if (order) "Dinner order" else "Lunch with friends", listOf("lbl-2"), if (order) "Zomato" else null,
            )
        }
        add(TransactionType.Transfer, 2000.0, PRIMARY, "cat-13", at(now, m, 4), "ATM withdrawal", to = WALLET)
        add(TransactionType.Expense, 1200.0, PRIMARY, "cat-2", at(now, m, 8), "Fuel", merchant = "Indian Oil")
        add(TransactionType.Expense, 450.0, PRIMARY, "cat-2", at(now, m, 22), "Cab rides", merchant = "Uber")
        // A recognisable subscription (same note, same amount, monthly), left uncovered by any
        // recurring rule on purpose, so the Insights feed offers to turn it into one.
        add(TransactionType.Expense, 499.0, CARD, "cat-18", at(now, m, 5), "Netflix", listOf("lbl-3"))
        // Last month's card spending, paid in full: the card never holds more than was put on it.
        add(
            TransactionType.Transfer, if (m == MONTHS_OF_HISTORY) 4200.0 else CARD_MONTH_TOTAL, PRIMARY, "cat-13",
            at(now, m, 10), "Credit card payment", to = CARD,
        )
        // One receipt, two categories.
        add(
            TransactionType.Expense, 1400.0, CARD, "", at(now, m, 14), "Clothes and toiletries", listOf("lbl-2"), "D-Mart",
            splits = listOf(TransactionSplit("cat-3", 950.0), TransactionSplit("cat-17", 450.0)),
        )
        add(TransactionType.Expense, 800.0, CARD, "cat-4", at(now, m, 19), "Movie night", listOf("lbl-2"), "PVR")
        add(TransactionType.Expense, 2200.0, PRIMARY, "cat-5", at(now, m, 12), "Electricity bill", listOf("lbl-1"))
    }

    add(TransactionType.Income, 12000.0, PRIMARY, "cat-10", at(now, 2, 15), "Freelance project", listOf("lbl-11"))
    add(TransactionType.Expense, 40.0, WALLET, "cat-1", startOfDay(now).toIso(), "Morning chai")
    // Entered ahead of time, so the list has something under "Upcoming".
    transactions += SampleTransactionSpec(
        TransactionType.Expense, 1800.0, PRIMARY, null, "cat-16", addDays(now, 5).toIso(), "Birthday gift", labels = listOf("lbl-13"),
    )

    val budgets = listOf(
        SampleBudgetSpec("", null, 45000.0, BudgetPeriod.Monthly, false),
        SampleBudgetSpec("cat-1", null, 11000.0, BudgetPeriod.Monthly, false),
        SampleBudgetSpec("cat-3", null, 3000.0, BudgetPeriod.Monthly, true),
        SampleBudgetSpec("", "lbl-2", 5000.0, BudgetPeriod.Monthly, false),
    )

    val goals = listOf(
        SampleGoalSpec(VACATION_GOAL, "Vacation Fund", "plane", "#f59e0b", 60000.0, addDays(now, 240).toIso()),
        SampleGoalSpec(EMERGENCY_GOAL, "Emergency Fund", "target", "#146b54", 100000.0),
    )

    val contributions = listOf(
        SampleContributionSpec(EMERGENCY_GOAL, 20000.0, at(now, 3, 5), "Starting balance"),
        SampleContributionSpec(EMERGENCY_GOAL, 5000.0, at(now, 1, 6), "Top-up"),
        SampleContributionSpec(VACATION_GOAL, 8000.0, at(now, 3, 20), "Starting balance"),
    )

    // Rent going forward as a real rule (the rent transactions above are its history), a
    // goal-linked transfer that auto-funds the Vacation Fund, and a quarterly premium. What they
    // already owe is posted by `processRecurring`.
    val recurring = listOf(
        SampleRecurringSpec(
            type = TransactionType.Expense, amount = 15000.0, accountKey = PRIMARY, categoryId = "cat-8",
            note = "Monthly rent", labels = listOf("lbl-1"), frequency = RecurrenceFrequency.Monthly, startDate = at(now, 0, 2),
        ),
        SampleRecurringSpec(
            type = TransactionType.Transfer, amount = 3000.0, accountKey = PRIMARY, toAccountKey = SAVINGS, categoryId = "cat-13",
            note = "Vacation savings", labels = emptyList(), frequency = RecurrenceFrequency.Monthly, startDate = at(now, 3, 25),
            goalKey = VACATION_GOAL,
        ),
        SampleRecurringSpec(
            type = TransactionType.Expense, amount = 3600.0, accountKey = PRIMARY, categoryId = "cat-26",
            note = "Health insurance", merchant = "Star Health", labels = listOf("lbl-1", "lbl-4"),
            frequency = RecurrenceFrequency.Monthly, interval = 3, startDate = at(now, 2, 7),
        ),
    )

    val people = listOf(
        SamplePersonSpec(RAHUL, "Rahul", "user", "#06b6d4"),
        SamplePersonSpec(PRIYA, "Priya", "user", "#ec4899"),
    )
    val debtEntries = listOf(
        SampleDebtEntrySpec(RAHUL, 1500.0, at(now, 1, 16), "Lent for dinner"),
        SampleDebtEntrySpec(PRIYA, -800.0, at(now, 1, 21), "Concert ticket"),
    )

    val deposits = listOf(
        SampleDepositSpec(
            type = AccountType.Fd, name = "SBI Fixed Deposit", color = "#eab308", amount = 50000.0, interestRate = 7.1,
            startDate = at(now, 5, 12), maturityDate = at(now, -7, 12), compounding = DepositCompounding.Quarterly,
            linkedAccountKey = SAVINGS, deductPast = false,
        ),
        SampleDepositSpec(
            type = AccountType.Rd, name = "HDFC Recurring Deposit", color = "#f97316", amount = 2000.0, interestRate = 6.8,
            startDate = at(now, 3, 11), tenureMonths = 12, linkedAccountKey = PRIMARY, deductPast = true,
        ),
    )

    val loans = listOf(
        SampleLoanSpec("Bike loan", 90000.0, 10.5, 24, at(now, 3, 6), PRIMARY, "cat-27", logPastEmis = true),
    )

    val templates = listOf(
        SampleTemplateSpec("Auto to office", TransactionType.Expense, 120.0, WALLET, "cat-2", "Auto to office", labels = emptyList()),
        SampleTemplateSpec(
            "Weekly groceries", TransactionType.Expense, 1800.0, PRIMARY, "cat-1", "Groceries", "BigBasket", listOf("lbl-1"),
        ),
    )

    return SampleData(
        accounts, transactions, budgets, recurring, goals, contributions, people, debtEntries, deposits, loans, templates,
    )
}

// ---- Loading through the store ----------------------------------------------------------------

/** Input of [SampleDataActions.addAccount] — the store's new-account shape. */
@Serializable
data class NewSampleAccount(
    val name: String,
    val type: AccountType,
    val color: String,
    val icon: String,
    val balance: Double,
    val creditLimit: Double? = null,
    val statementCloseDay: Int? = null,
    val paymentDueDays: Int? = null,
)

/** `Omit<Goal, 'id' | 'createdAt'>` (linkedAccountId is never set by the sample). */
@Serializable
data class NewSampleGoal(val name: String, val icon: String, val color: String, val targetAmount: Double, val targetDate: String? = null)

/** `Omit<Person, 'id' | 'createdAt'>`. */
@Serializable
data class NewSamplePerson(val name: String, val icon: String, val color: String)

/** `Omit<Budget, 'id' | 'createdAt'>`. */
@Serializable
data class NewSampleBudget(
    val categoryId: String,
    val labelId: String? = null,
    val amount: Double,
    val period: BudgetPeriod,
    val rollover: Boolean,
)

/** `Omit<RecurringTransaction, 'id' | 'createdAt' | 'occurrenceCount' | 'lastRunDate'>`, as the sample fills it. */
@Serializable
data class NewSampleRecurring(
    val type: TransactionType,
    val amount: Double,
    val accountId: String,
    val categoryId: String,
    val note: String,
    val labels: List<String>,
    val frequency: RecurrenceFrequency,
    val interval: Int? = null,
    val merchant: String? = null,
    val startDate: String,
    val toAccountId: String? = null,
    val goalId: String? = null,
)

/** `Omit<GoalContribution, 'id' | 'createdAt'>`. */
@Serializable
data class NewSampleContribution(val goalId: String, val amount: Double, val date: String, val note: String)

/** `Omit<DebtEntry, 'id' | 'createdAt'>` (never settled). */
@Serializable
data class NewSampleDebtEntry(val personId: String, val amount: Double, val date: String, val note: String)

/** `Omit<Transaction, 'id' | 'createdAt'>`, as the sample fills it (never recurring). */
@Serializable
data class NewSampleTransaction(
    val type: TransactionType,
    val amount: Double,
    val accountId: String,
    val categoryId: String,
    val date: String,
    val note: String,
    val labels: List<String>,
    val toAccountId: String? = null,
    val merchant: String? = null,
    val splits: List<TransactionSplit>? = null,
)

/** The store actions [loadSampleData] needs — mirrors the TS `SampleDataActions`. */
interface SampleDataActions {
    fun addAccount(account: NewSampleAccount): String
    fun addGoal(goal: NewSampleGoal): String
    fun addPerson(person: NewSamplePerson): String
    fun addBudget(budget: NewSampleBudget)
    fun addRecurring(rule: NewSampleRecurring): String
    fun addContribution(contribution: NewSampleContribution): String
    fun addDebtEntry(entry: NewSampleDebtEntry): String
    fun bulkAddTransactions(transactions: List<NewSampleTransaction>): Int
    fun addDeposit(input: NewDeposit): String
    fun addLoan(loan: NewLoan, logPastEmis: Boolean): String
    fun addTemplate(template: NewTemplate): String
}

/**
 * Applies [generateSampleData] through the store's own actions — the same path manual entry
 * takes, so balances, budgets and the recurring schedule end up exactly as consistent.
 * Call order matches the TS: accounts, goals, people, budgets, recurring, contributions, debts,
 * then one bulk transaction insert, then deposits, loans and templates.
 */
fun loadSampleData(actions: SampleDataActions, now: Instant = nowInstant()) {
    val data = generateSampleData(now)

    val accountIds = LinkedHashMap<String, String>()
    for (a in data.accounts) {
        accountIds[a.key] = actions.addAccount(
            NewSampleAccount(a.name, a.type, a.color, a.icon, a.balance, a.creditLimit, a.statementCloseDay, a.paymentDueDays),
        )
    }
    fun resolveAccount(key: String): String =
        accountIds[key]?.takeIf { it.isNotEmpty() } ?: error("Sample data referenced an unknown account key \"$key\"")

    val goalIds = LinkedHashMap<String, String>()
    for (g in data.goals) {
        goalIds[g.key] = actions.addGoal(NewSampleGoal(g.name, g.icon, g.color, g.targetAmount, g.targetDate?.takeIf { it.isNotEmpty() }))
    }

    val personIds = LinkedHashMap<String, String>()
    for (p in data.people) personIds[p.key] = actions.addPerson(NewSamplePerson(p.name, p.icon, p.color))

    for (b in data.budgets) actions.addBudget(NewSampleBudget(b.categoryId, b.labelId, b.amount, b.period, b.rollover))

    for (rule in data.recurring) {
        actions.addRecurring(
            NewSampleRecurring(
                type = rule.type,
                amount = rule.amount,
                accountId = resolveAccount(rule.accountKey),
                categoryId = rule.categoryId,
                note = rule.note,
                labels = rule.labels,
                frequency = rule.frequency,
                interval = rule.interval,
                merchant = rule.merchant,
                startDate = rule.startDate,
                toAccountId = rule.toAccountKey?.takeIf { it.isNotEmpty() }?.let(::resolveAccount),
                goalId = rule.goalKey?.takeIf { it.isNotEmpty() }?.let { goalIds[it] },
            ),
        )
    }

    for (c in data.contributions) {
        val goalId = goalIds[c.goalKey]?.takeIf { it.isNotEmpty() } ?: continue
        actions.addContribution(NewSampleContribution(goalId, c.amount, c.date, c.note))
    }

    for (e in data.debtEntries) {
        val personId = personIds[e.personKey]?.takeIf { it.isNotEmpty() } ?: continue
        actions.addDebtEntry(NewSampleDebtEntry(personId, e.amount, e.date, e.note))
    }

    actions.bulkAddTransactions(
        data.transactions.map { t ->
            NewSampleTransaction(
                type = t.type,
                amount = t.amount,
                accountId = resolveAccount(t.accountKey),
                categoryId = t.categoryId,
                date = t.date,
                note = t.note,
                labels = t.labels,
                toAccountId = t.toAccountKey?.takeIf { it.isNotEmpty() }?.let(::resolveAccount),
                merchant = t.merchant,
                splits = t.splits,
            )
        },
    )

    for (d in data.deposits) {
        actions.addDeposit(
            NewDeposit(
                type = d.type,
                name = d.name,
                color = d.color,
                terms = DepositTerms(
                    amount = d.amount,
                    interestRate = d.interestRate,
                    startDate = d.startDate,
                    maturityDate = d.maturityDate,
                    tenureMonths = d.tenureMonths,
                    compounding = d.compounding,
                    linkedAccountId = resolveAccount(d.linkedAccountKey),
                ),
                deductPast = d.deductPast,
            ),
        )
    }

    for (l in data.loans) {
        actions.addLoan(
            NewLoan(
                name = l.name,
                principal = l.principal,
                interestRate = l.interestRate,
                tenureMonths = l.tenureMonths,
                startDate = l.startDate,
                accountId = resolveAccount(l.accountKey),
                categoryId = l.categoryId,
            ),
            logPastEmis = l.logPastEmis,
        )
    }

    for (t in data.templates) {
        actions.addTemplate(
            NewTemplate(
                name = t.name,
                type = t.type,
                amount = t.amount,
                accountId = resolveAccount(t.accountKey),
                categoryId = t.categoryId,
                note = t.note,
                merchant = t.merchant,
                labels = t.labels,
            ),
        )
    }
}

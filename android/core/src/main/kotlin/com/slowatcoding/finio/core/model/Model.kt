package com.slowatcoding.finio.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// Kotlin twin of web/src/types/index.ts. Field names and JSON spellings are the backup contract
// (spec/backup-format.md): a file written by either client must read back in the other, so never
// rename a property without a @SerialName pinning the old spelling. Optional fields are nullable
// with a null default and are *omitted* from JSON (see FinioJson), matching the web's
// "delete the key" convention.

@Serializable
enum class AccountType {
    @SerialName("savings") Savings,
    @SerialName("cash") Cash,
    @SerialName("credit") Credit,
    @SerialName("fd") Fd,
    @SerialName("rd") Rd,
    @SerialName("investment") Investment;

    val wire: String get() = wireName(this)
}

@Serializable
enum class TransactionType {
    @SerialName("expense") Expense,
    @SerialName("income") Income,
    @SerialName("transfer") Transfer;

    val wire: String get() = wireName(this)
}

@Serializable
enum class CategoryType {
    @SerialName("expense") Expense,
    @SerialName("income") Income,
    @SerialName("both") Both;

    val wire: String get() = wireName(this)
}

@Serializable
enum class Theme {
    @SerialName("dark") Dark,
    @SerialName("light") Light,
    @SerialName("system") System,
}

/**
 * `Full` keeps every account's balance up to date; `Transactions` is the transactions-only mode, where
 * transactions are recorded but no balance is maintained or shown.
 */
@Serializable
enum class TrackingMode {
    @SerialName("full") Full,
    @SerialName("transactions") Transactions,
}

@Serializable
enum class RecurrenceFrequency {
    @SerialName("daily") Daily,
    @SerialName("weekly") Weekly,
    @SerialName("monthly") Monthly,
    @SerialName("yearly") Yearly;

    val wire: String get() = wireName(this)
}

@Serializable
enum class BudgetPeriod {
    @SerialName("weekly") Weekly,
    @SerialName("monthly") Monthly,
    @SerialName("yearly") Yearly;

    val wire: String get() = wireName(this)
}

/** How a fixed deposit compounds. `simple` pays flat interest at maturity. RDs are always quarterly. */
@Serializable
enum class DepositCompounding {
    @SerialName("monthly") Monthly,
    @SerialName("quarterly") Quarterly,
    @SerialName("half-yearly") HalfYearly,
    @SerialName("yearly") Yearly,
    @SerialName("simple") Simple;

    val wire: String get() = wireName(this)
}

enum class ImportMode { Replace, Merge }

@Serializable
data class DepositTerms(
    /** FD principal, or RD monthly installment. */
    val amount: Double,
    /** Annual rate, percent. */
    val interestRate: Double,
    /** FD investment date, or RD first installment date (ISO). */
    val startDate: String,
    /** FD only. */
    val maturityDate: String? = null,
    /** RD only — number of monthly installments. */
    val tenureMonths: Int? = null,
    /** FD only, default quarterly. */
    val compounding: DepositCompounding? = null,
    val linkedAccountId: String,
    /** RD only — the monthly transfer rule that posts installments. */
    val recurringId: String? = null,
    /** Set once, when the maturity payout is posted. */
    val maturedAt: String? = null,
)

@Serializable
data class Account(
    val id: String,
    val name: String,
    val type: AccountType,
    val color: String,
    val icon: String,
    /** Cache of `openingBalance + Σ(transaction deltas)`. Never the source of truth. */
    val balance: Double,
    /** The balance before any recorded transaction. */
    val openingBalance: Double,
    val createdAt: String,
    val creditLimit: Double? = null,
    /** Day of the month (1–28) a credit account's statement closes. */
    val statementCloseDay: Int? = null,
    val paymentDueDays: Int? = null,
    val minimumDuePercent: Double? = null,
    val archivedAt: String? = null,
    /** Present exactly when `type` is fd or rd. */
    val deposit: DepositTerms? = null,
    /** Present exactly when `type` is investment. */
    val investment: InvestmentTerms? = null,
)

@Serializable
enum class InvestmentKind {
    @SerialName("mutual-fund") MutualFund,
    @SerialName("stocks") Stocks,
    @SerialName("ppf") Ppf,
    @SerialName("epf") Epf,
    @SerialName("nps") Nps,
    @SerialName("gold") Gold,
    @SerialName("property") Property,
    @SerialName("other") Other;

    val wire: String get() = wireName(this)
}

/**
 * Something whose worth is updated by hand. [Account.balance] is the money put in (transfers in and
 * out move it); what it is worth comes from the last valuation, see calc/Investment.kt.
 */
@Serializable
data class InvestmentTerms(
    val kind: InvestmentKind = InvestmentKind.Other,
    /** Oldest first, one per moment. Empty until the first one is entered. */
    val valuations: List<InvestmentValuation> = emptyList(),
)

@Serializable
data class InvestmentValuation(
    /** ISO timestamp the value is as of. Money moved after it counts on top. */
    val date: String,
    val value: Double,
)

@Serializable
data class TransactionSplit(val categoryId: String, val amount: Double)

@Serializable
data class Transaction(
    val id: String,
    val type: TransactionType,
    val amount: Double,
    val accountId: String,
    val toAccountId: String? = null,
    /** `''` when [splits] is present — aggregate through transactionCategoryAmounts(). */
    val categoryId: String,
    val date: String,
    val note: String,
    /** Optional free text; `null` (omitted on the wire) when blank. */
    val merchant: String? = null,
    /** Who the transaction was for; `null` when blank. */
    val labels: List<String> = emptyList(),
    val createdAt: String,
    val recurringId: String? = null,
    val splits: List<TransactionSplit>? = null,
    /**
     * On an income row: the expense this money refunds. It then takes that much off the expense
     * instead of counting as income. An id that no longer exists just means ordinary income.
     */
    val refundOf: String? = null,
    /**
     * Accounts whose bank statement this row has been ticked off against. Per account because a
     * transfer is on two statements. Null when there are none.
     */
    val clearedFor: List<String>? = null,
)

@Serializable
data class Category(
    val id: String,
    val name: String,
    val icon: String,
    val color: String,
    val type: CategoryType,
)

@Serializable
data class Label(val id: String, val name: String, val color: String)

@Serializable
data class Budget(
    val id: String,
    /** `''` = overall budget across all expenses. Ignored when [labelId] is set. */
    val categoryId: String,
    val labelId: String? = null,
    val amount: Double,
    val period: BudgetPeriod,
    val rollover: Boolean,
    val createdAt: String,
)

@Serializable
data class RecurringTransaction(
    val id: String,
    val type: TransactionType,
    val amount: Double,
    val accountId: String,
    val toAccountId: String? = null,
    val categoryId: String,
    val note: String,
    val merchant: String? = null,
    val labels: List<String> = emptyList(),
    val frequency: RecurrenceFrequency,
    /** Runs every [interval] of [frequency]: monthly × 3 is quarterly. Null means every one. */
    val interval: Int? = null,
    val startDate: String,
    val endDate: String? = null,
    val maxOccurrences: Int? = null,
    val occurrenceCount: Int = 0,
    val pausedAt: String? = null,
    /** ISO date of the most recent auto-generated occurrence, or null. Always written (as null). */
    val lastRunDate: String? = null,
    val createdAt: String,
    val goalId: String? = null,
)

@Serializable
data class Settings(
    val theme: Theme = Theme.System,
    val trackingMode: TrackingMode = TrackingMode.Full,
    /** True-black dark mode for AMOLED panels; inert unless the resolved theme is dark. */
    val amoledDark: Boolean = false,
    val userName: String = "",
    val autoLocalBackup: Boolean = false,
    val monthStartDay: Int = 1,
    /** First day of the week in weekly budgets and every calendar: 0 = Sunday, 1 = Monday. */
    val weekStartsOn: Int = 1,
    val onboardedAt: String? = null,
    val hideAmounts: Boolean = false,
    val notificationsEnabled: Boolean = false,
    val notifyBills: Boolean = true,
    val notifyBudgets: Boolean = true,
    val notifyCreditDue: Boolean = true,
    val notifyLeadDays: Int = 2,
    val notifyDailyLog: Boolean = true,
)

/**
 * "Unhide amounts" PIN. Deliberately *not* in [Settings] (same reason as [AppLockConfig]); port of
 * web `UnhidePinConfig`. [source] is [UNHIDE_SOURCE_OWN] or [UNHIDE_SOURCE_APPLOCK] — strings, not
 * an enum, so R8 needs no extra keep rule. For `applock`, salt/hash/iterations are empty and the
 * app lock's PIN is verified instead.
 */
@Serializable
data class UnhidePinConfig(
    val source: String,
    val salt: String,
    val hash: String,
    val iterations: Int,
    val pinLength: Int,
    val autoHideOnExit: Boolean,
    /** Android: marker [UNHIDE_BIOMETRIC_MARKER] when biometrics are the first way to reveal amounts (web: WebAuthn rawId). */
    val biometricCredentialId: String? = null,
    val createdAt: String,
)

const val UNHIDE_BIOMETRIC_MARKER = "android-biometric"
const val UNHIDE_SOURCE_OWN = "own"
const val UNHIDE_SOURCE_APPLOCK = "applock"

/** App lock. Deliberately *not* in [Settings]: settings travel in every backup. */
@Serializable
data class AppLockConfig(
    val enabled: Boolean,
    val salt: String,
    val hash: String,
    val iterations: Int,
    val pinLength: Int,
    val autoLockMinutes: Int,
    /** Android: whether biometric unlock is on (web: the WebAuthn rawId). */
    val webauthnCredentialId: String? = null,
    val createdAt: String,
)

/** Cloud-backup encryption config. Same reason as [AppLockConfig] for living outside Settings. */
@Serializable
data class BackupCryptoConfig(
    val enabled: Boolean,
    val salt: String,
    val iterations: Int,
    val verifierIv: String,
    val verifierCiphertext: String,
    val createdAt: String,
)

@Serializable
data class Goal(
    val id: String,
    val name: String,
    val icon: String,
    val color: String,
    val targetAmount: Double,
    val targetDate: String? = null,
    val linkedAccountId: String? = null,
    val createdAt: String,
)

@Serializable
data class GoalContribution(
    val id: String,
    val goalId: String,
    /** Positive = contribution, negative = withdrawal. */
    val amount: Double,
    val date: String,
    val note: String,
    val createdAt: String,
    /** The recurring transaction this was posted alongside. Deleting that deletes this too. */
    val transactionId: String? = null,
)

@Serializable
data class Person(
    val id: String,
    val name: String,
    val icon: String,
    val color: String,
    val createdAt: String,
)

@Serializable
data class DebtEntry(
    val id: String,
    val personId: String,
    /** + = they owe you. */
    val amount: Double,
    val date: String,
    val note: String,
    val settledTransactionId: String? = null,
    val createdAt: String,
)

/**
 * From the installment due on or after [date], the loan runs at [interestRate]. The EMI stays the
 * same and the loan gets longer or shorter, which is what banks do by default, unless [emi] gives
 * the new one.
 */
@Serializable
data class LoanRateChange(val date: String, val interestRate: Double, val emi: Double? = null)

@Serializable
data class Loan(
    val id: String,
    val name: String,
    val principal: Double,
    val interestRate: Double,
    val tenureMonths: Int,
    /** ISO date of the first EMI. */
    val startDate: String,
    val accountId: String,
    val categoryId: String,
    val recurringId: String? = null,
    val closedAt: String? = null,
    val createdAt: String,
    /** The bank's exact EMI, when it differs from the formula's. Null means use the formula. */
    val emi: Double? = null,
    /** A floating rate's changes, oldest first. Null when there were none. */
    val rateChanges: List<LoanRateChange>? = null,
)

@Serializable
data class LoanPrepayment(
    val id: String,
    val loanId: String,
    val amount: Double,
    val date: String,
    val note: String,
    val transactionId: String? = null,
    val createdAt: String,
)

@Serializable
data class NetWorthSnapshot(
    val id: String,
    /** `yyyy-MM` of the financial month's start — the snapshot's real identity. */
    val periodKey: String,
    val date: String,
    val assets: Double,
    val liabilities: Double,
    val createdAt: String,
)

@Serializable
data class TransactionTemplate(
    val id: String,
    val name: String,
    val type: TransactionType,
    val amount: Double,
    val accountId: String,
    val toAccountId: String? = null,
    val categoryId: String,
    val note: String,
    val merchant: String? = null,
    val labels: List<String> = emptyList(),
    val createdAt: String,
    val splits: List<TransactionSplit>? = null,
)

/** Sanitized backup contents accepted by importData. A null collection = absent from the file. */
data class ImportPayload(
    val accounts: List<Account>? = null,
    val transactions: List<Transaction>? = null,
    val categories: List<Category>? = null,
    val labels: List<Label>? = null,
    val budgets: List<Budget>? = null,
    val recurring: List<RecurringTransaction>? = null,
    val templates: List<TransactionTemplate>? = null,
    val goals: List<Goal>? = null,
    val goalContributions: List<GoalContribution>? = null,
    val people: List<Person>? = null,
    val debtEntries: List<DebtEntry>? = null,
    val netWorthSnapshots: List<NetWorthSnapshot>? = null,
    val loans: List<Loan>? = null,
    val loanPrepayments: List<LoanPrepayment>? = null,
    val settings: Settings? = null,
    /** Ids of imported accounts that had no openingBalance (pre-v5 data) — backfilled on import. */
    val accountsMissingOpeningBalance: Set<String> = emptySet(),
)

/** Ties a ledger to its sync base (spec/sync.md section 3). Never part of a backup. */
@Serializable
data class SyncLink(
    val linkId: String,
    /** Goes up each time a sync changes the ledger or gets a push accepted. */
    val gen: Long,
)

/** The persisted finance data — the web's `finio-storage` state minus actions. */
@Serializable
data class FinanceState(
    val accounts: List<Account> = emptyList(),
    val transactions: List<Transaction> = emptyList(),
    val categories: List<Category> = emptyList(),
    val labels: List<Label> = emptyList(),
    val budgets: List<Budget> = emptyList(),
    val recurring: List<RecurringTransaction> = emptyList(),
    val templates: List<TransactionTemplate> = emptyList(),
    val goals: List<Goal> = emptyList(),
    val goalContributions: List<GoalContribution> = emptyList(),
    val people: List<Person> = emptyList(),
    val debtEntries: List<DebtEntry> = emptyList(),
    val netWorthSnapshots: List<NetWorthSnapshot> = emptyList(),
    val loans: List<Loan> = emptyList(),
    val loanPrepayments: List<LoanPrepayment> = emptyList(),
    val settings: Settings = Settings(),
    /** ISO date (YYYY-MM-DD) of the last automatic local backup, or null. */
    val lastLocalBackupAt: String? = null,
    /** Null while sync is off on this device. */
    val syncLink: SyncLink? = null,
)

/** The `@SerialName` of an enum constant — its spelling in JSON and in the web code. */
fun wireName(value: Enum<*>): String =
    value.declaringJavaClass.getField(value.name).getAnnotation(SerialName::class.java)?.value
        ?: value.name

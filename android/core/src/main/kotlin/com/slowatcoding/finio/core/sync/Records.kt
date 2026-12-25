package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.calc.budgetScopeKey
import com.slowatcoding.finio.core.crypto.jsonStringify
import com.slowatcoding.finio.core.importing.parseRow
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.parseJsDate
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.Budget
import com.slowatcoding.finio.core.model.Category
import com.slowatcoding.finio.core.model.DebtEntry
import com.slowatcoding.finio.core.model.FinanceState
import com.slowatcoding.finio.core.model.FinioJson
import com.slowatcoding.finio.core.model.Goal
import com.slowatcoding.finio.core.model.GoalContribution
import com.slowatcoding.finio.core.model.Label
import com.slowatcoding.finio.core.model.Loan
import com.slowatcoding.finio.core.model.LoanPrepayment
import com.slowatcoding.finio.core.model.NetWorthSnapshot
import com.slowatcoding.finio.core.model.Person
import com.slowatcoding.finio.core.model.RecurringTransaction
import com.slowatcoding.finio.core.model.Settings
import com.slowatcoding.finio.core.model.TrackingMode
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionTemplate
import com.slowatcoding.finio.core.period.normalizeMonthStartDay
import com.slowatcoding.finio.core.period.normalizeWeekStartsOn
import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// Port of web/src/sync/records.ts — the ledger as sync records (spec/sync.md section 1). A record is
// one row of one collection. Pure: no storage, no network.

const val SYNC_SCHEMA = 1

/** In the order upserts are pushed. */
val SYNC_COLLECTIONS: List<String> = listOf(
    "settings", "categories", "labels", "accounts", "people", "goals", "loans", "recurring",
    "transactions", "budgets", "templates", "goalContributions", "debtEntries", "loanPrepayments",
    "netWorthSnapshots",
)

/** [data] is the row as JSON; an account never carries `balance`. */
@Serializable
data class SyncRecord(
    val c: String,
    val id: String,
    val data: JsonObject,
    /** On a merge's upserts: the row's place in the ledger that first pushed it. */
    val pos: Double? = null,
)

/** Keyed by [recordKey]. */
typealias SyncRecords = Map<String, SyncRecord>

const val SETTINGS_ID = "shared"

/** Collections whose pushed rows carry `pos`, their place in that device's ledger (section 1). */
val POSITIONED: Set<String> =
    setOf("categories", "labels", "accounts", "people", "goals", "loans", "recurring", "budgets", "templates")

fun positionOf(data: JsonElement?): Double? =
    ((data as? JsonObject)?.get("pos") as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toDoubleOrNull()?.takeIf { it.isFinite() }

private val byPosition = Comparator<Double?> { a, b -> (a ?: Double.MAX_VALUE).compareTo(b ?: Double.MAX_VALUE) }

/**
 * Rows in the order of the ledger they were pushed from, as far as [positions] (by record key) knows;
 * the rest follow as they were. Nothing is added or dropped.
 */
fun <T> arrangeByPosition(c: String, rows: List<T>, id: (T) -> String, positions: (String) -> Double?): List<T> =
    rows.sortedWith(compareBy(byPosition) { positions(recordKey(c, id(it))) })

private fun createdAt(data: JsonObject): Long =
    data["createdAt"].stringOrNull()?.let { parseJsDate(it) }?.toEpochMilli() ?: 0

fun recordKey(c: String, id: String): String = "$c:$id"

fun isSyncCollection(c: String): Boolean = c in SYNC_COLLECTIONS

internal fun JsonElement?.stringOrNull(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

fun recordIdentity(c: String, row: JsonObject): String = when (c) {
    "settings" -> SETTINGS_ID
    "budgets" -> budgetScopeKey(row["categoryId"].stringOrNull() ?: "", row["labelId"].stringOrNull())
    "netWorthSnapshots" -> row["periodKey"].stringOrNull() ?: ""
    else -> row["id"].stringOrNull() ?: ""
}

private fun keys(list: String): Set<String> = list.split(' ').toSet()

/** Every top-level key this version knows. Anything else on a pulled row is kept as `extra`. */
val KNOWN_KEYS: Map<String, Set<String>> = mapOf(
    "settings" to keys("monthStartDay weekStartsOn trackingMode"),
    "categories" to keys("id name icon color type"),
    "labels" to keys("id name color"),
    "accounts" to keys(
        "id name type color icon balance openingBalance createdAt creditLimit statementCloseDay " +
            "paymentDueDays minimumDuePercent archivedAt deposit investment",
    ),
    "people" to keys("id name icon color createdAt"),
    "goals" to keys("id name icon color targetAmount targetDate linkedAccountId createdAt"),
    "loans" to keys(
        "id name principal interestRate tenureMonths startDate emi rateChanges accountId categoryId " +
            "recurringId closedAt createdAt",
    ),
    "recurring" to keys(
        "id type amount accountId toAccountId categoryId note merchant labels frequency interval " +
            "startDate endDate maxOccurrences occurrenceCount pausedAt lastRunDate createdAt goalId",
    ),
    "transactions" to keys(
        "id type amount accountId toAccountId categoryId date note merchant labels createdAt " +
            "recurringId splits refundOf clearedFor",
    ),
    "budgets" to keys("id categoryId labelId amount period rollover createdAt"),
    "templates" to keys("id name type amount accountId toAccountId categoryId note merchant labels createdAt splits"),
    "goalContributions" to keys("id goalId amount date note transactionId createdAt"),
    "debtEntries" to keys("id personId amount date note settledTransactionId createdAt"),
    "loanPrepayments" to keys("id loanId amount date note transactionId createdAt"),
    "netWorthSnapshots" to keys("id periodKey date assets liabilities createdAt"),
)

/** The top-level keys of a row that this version does not know. */
fun extraKeys(c: String, data: JsonElement?): JsonObject =
    JsonObject((data as? JsonObject)?.filterKeys { it !in KNOWN_KEYS.getValue(c) } ?: emptyMap())

private fun isEmpty(v: JsonElement?) = v == null || v is JsonNull || (v is JsonArray && v.isEmpty())

/** For comparing only: sorted keys at every level, no null or empty-array values. */
fun canonical(value: JsonElement?): String = when (value) {
    null -> "null"
    is JsonArray -> value.joinToString(",", "[", "]") { canonical(it) }
    is JsonObject -> value.keys.filter { !isEmpty(value[it]) }.sorted()
        .joinToString(",", "{", "}") { "${jsonStringify(JsonPrimitive(it))}:${canonical(value[it])}" }
    else -> jsonStringify(value)
}

/** One collection of [FinanceState]: its typed rows, their identity and how to put them back. */
private class Collection<T>(
    val serializer: KSerializer<T>,
    val rows: (FinanceState) -> List<T>,
    val replace: (FinanceState, List<T>) -> FinanceState,
    val identity: (T) -> String,
) {
    fun records(state: FinanceState): List<JsonObject> =
        rows(state).map { FinioJson.encodeToJsonElement(serializer, it) as JsonObject }

    /** The state with [incoming] and [gone] applied to this collection, or null when nothing changes. */
    fun apply(c: String, state: FinanceState, upserts: List<SyncRecord>, gone: Set<String>): FinanceState? {
        val incoming = upserts.associate { it.id to it.data }
        val rows = rows(state)
        val ids = rows.map(identity)
        val last = HashMap<String, Int>()
        ids.forEachIndexed { i, id -> last[id] = i }
        if (incoming.isEmpty() && gone.isEmpty() && last.size == rows.size) return null

        fun decode(data: JsonObject, previous: T?): T {
            // A record has no balance: keep the cached one, or start from the opening balance.
            val balance = if (c != "accounts") null
            else previous?.let { JsonPrimitive((it as Account).balance) } ?: data["openingBalance"]
            val row = if (balance == null) data else JsonObject(data + ("balance" to balance))
            return FinioJson.decodeFromJsonElement(serializer, row)
        }
        val next = rows.mapIndexedNotNull { i, row ->
            val id = ids[i]
            if (last[id] != i || id in gone) null else incoming[id]?.let { decode(it, row) } ?: row
        }
        // New rows go in the order they were made, not the order of their ids.
        val made = compareBy<SyncRecord> { createdAt(it.data) }
        val added = upserts.filter { it.id !in last }
            .sortedWith((if (c in NEWEST_FIRST) made.reversed() else made).thenBy(byPosition) { it.pos })
            .map { decode(it.data, null) }
        var all = if (c in NEWEST_FIRST) added + next else next + added
        if (c == "netWorthSnapshots") all = all.sortedBy { identity(it) }
        return replace(state, all)
    }
}

/** Collections whose new rows the store puts first. */
private val NEWEST_FIRST = setOf("transactions", "goalContributions", "debtEntries", "loanPrepayments")

private val COLLECTIONS: Map<String, Collection<*>> = mapOf(
    "categories" to Collection(Category.serializer(), { it.categories }, { s, r -> s.copy(categories = r) }, { it.id }),
    "labels" to Collection(Label.serializer(), { it.labels }, { s, r -> s.copy(labels = r) }, { it.id }),
    "accounts" to Collection(Account.serializer(), { it.accounts }, { s, r -> s.copy(accounts = r) }, { it.id }),
    "people" to Collection(Person.serializer(), { it.people }, { s, r -> s.copy(people = r) }, { it.id }),
    "goals" to Collection(Goal.serializer(), { it.goals }, { s, r -> s.copy(goals = r) }, { it.id }),
    "loans" to Collection(Loan.serializer(), { it.loans }, { s, r -> s.copy(loans = r) }, { it.id }),
    "recurring" to Collection(RecurringTransaction.serializer(), { it.recurring }, { s, r -> s.copy(recurring = r) }, { it.id }),
    "transactions" to Collection(Transaction.serializer(), { it.transactions }, { s, r -> s.copy(transactions = r) }, { it.id }),
    "budgets" to Collection(Budget.serializer(), { it.budgets }, { s, r -> s.copy(budgets = r) }, { budgetScopeKey(it) }),
    "templates" to Collection(TransactionTemplate.serializer(), { it.templates }, { s, r -> s.copy(templates = r) }, { it.id }),
    "goalContributions" to Collection(GoalContribution.serializer(), { it.goalContributions }, { s, r -> s.copy(goalContributions = r) }, { it.id }),
    "debtEntries" to Collection(DebtEntry.serializer(), { it.debtEntries }, { s, r -> s.copy(debtEntries = r) }, { it.id }),
    "loanPrepayments" to Collection(LoanPrepayment.serializer(), { it.loanPrepayments }, { s, r -> s.copy(loanPrepayments = r) }, { it.id }),
    "netWorthSnapshots" to Collection(NetWorthSnapshot.serializer(), { it.netWorthSnapshots }, { s, r -> s.copy(netWorthSnapshots = r) }, { it.periodKey }),
)

/** A row as it goes into a record: an account without its cached balance. */
private fun recordData(c: String, row: JsonObject): JsonObject =
    if (c == "accounts") JsonObject(row.filterKeys { it != "balance" }) else row

private fun sharedSettings(settings: Settings): JsonObject {
    val all = FinioJson.encodeToJsonElement(Settings.serializer(), settings) as JsonObject
    return JsonObject(all.filterKeys { it in KNOWN_KEYS.getValue("settings") })
}

/** Rows sharing an identity: the last one wins. */
fun ledgerToRecords(state: FinanceState): SyncRecords {
    val records = LinkedHashMap<String, SyncRecord>()
    for (c in SYNC_COLLECTIONS) {
        val rows = if (c == "settings") listOf(sharedSettings(state.settings)) else COLLECTIONS.getValue(c).records(state)
        for (row in rows) {
            val id = recordIdentity(c, row)
            records[recordKey(c, id)] = SyncRecord(c, id, recordData(c, row))
        }
    }
    return records
}

/**
 * [state] with [upserts] and [removals] applied, or null when nothing changes. Balances are left for
 * the caller to recompute.
 */
fun applyToLedger(state: FinanceState, upserts: List<SyncRecord>, removals: List<RecordRef>): FinanceState? {
    var next = state
    var changed = false
    for (c in SYNC_COLLECTIONS) {
        val mine = upserts.filter { it.c == c }
        if (c == "settings") {
            val data = mine.lastOrNull { it.id == SETTINGS_ID }?.data ?: continue
            next = next.copy(
                settings = next.settings.copy(
                    monthStartDay = normalizeMonthStartDay(data["monthStartDay"]),
                    weekStartsOn = normalizeWeekStartsOn(data["weekStartsOn"]),
                    trackingMode = if (data["trackingMode"].stringOrNull() == "transactions") TrackingMode.Transactions else TrackingMode.Full,
                ),
            )
            changed = true
            continue
        }
        val gone = removals.filter { it.c == c }.mapTo(HashSet()) { it.id }
        next = COLLECTIONS.getValue(c).apply(c, next, mine, gone)?.also { changed = true } ?: next
    }
    return if (changed) next else null
}

/**
 * A pulled row checked with the same rules as an import, or null when it cannot be applied (unknown
 * collection, invalid, or filed under the wrong identity).
 */
fun validateRecord(c: String, id: String, data: JsonElement?): JsonObject? {
    if (!isSyncCollection(c) || data !is JsonObject) return null
    if (c == "settings") {
        if (id != SETTINGS_ID) return null
        return JsonObject(
            linkedMapOf(
                "monthStartDay" to JsonPrimitive(normalizeMonthStartDay(data["monthStartDay"])),
                "weekStartsOn" to JsonPrimitive(normalizeWeekStartsOn(data["weekStartsOn"])),
                "trackingMode" to JsonPrimitive(if (data["trackingMode"].stringOrNull() == "transactions") "transactions" else "full"),
            ),
        )
    }
    var row: JsonObject = data
    if (c == "accounts") {
        // An import can derive a missing opening balance from `balance`; a record has no balance.
        val opening = data["openingBalance"] as? JsonPrimitive
        if (opening == null || opening is JsonNull || opening.isString || opening.content.toDoubleOrNull()?.isFinite() != true) return null
        row = JsonObject(data + ("balance" to JsonPrimitive(0)))
    }
    val parsed = parseRow(c, row, nowInstant().toIso()) ?: return null
    return if (recordIdentity(c, parsed) == id) recordData(c, parsed) else null
}

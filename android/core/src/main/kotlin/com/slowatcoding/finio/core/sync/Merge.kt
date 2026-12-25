package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.store.transferCategoryId
import com.slowatcoding.finio.core.store.interestCategoryId
import com.slowatcoding.finio.core.store.INTEREST_CATEGORY_ID
import com.slowatcoding.finio.core.model.Category
import com.slowatcoding.finio.core.calc.TRANSFER_CATEGORY_ID
import com.slowatcoding.finio.core.calc.reassignTransactionCategory
import com.slowatcoding.finio.core.data.MISC_CATEGORY_ID
import com.slowatcoding.finio.core.id.indiaDate
import com.slowatcoding.finio.core.id.isSharedId
import com.slowatcoding.finio.core.id.sharedId
import com.slowatcoding.finio.core.importing.jsString
import com.slowatcoding.finio.core.js.parseJsDate
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.FinioJson
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionSplit
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import com.slowatcoding.finio.core.store.BalanceTx
import com.slowatcoding.finio.core.store.sumTransactionDeltas
import com.slowatcoding.finio.core.deposit.depositInvested
import com.slowatcoding.finio.core.deposit.depositMaturityAmount
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

// Port of web/src/sync/merge.ts — the merge (spec/sync.md sections 3 and 4). Pure;
// spec/fixtures/sync.json keeps the two identical.

@Serializable
data class BaseEntry(
    val c: String,
    val id: String,
    val seq: Long,
    val deleted: Boolean,
    /** As last agreed with the server, unknown keys included. Kept after a deletion. */
    val data: JsonElement? = null,
    /** Canonical form of that record as this app holds it after validation; '' when it never did. */
    val local: String,
    /** On a tombstone: the parent this row was deleted together with. */
    val with: String? = null,
    /** True or absent. */
    val held: Boolean? = null,
)

typealias SyncBase = Map<String, BaseEntry>

@Serializable
data class PulledRecord(
    /** The schema the row was written with. */
    val s: Int,
    val c: String,
    val id: String,
    val seq: Long,
    val deleted: Boolean,
    val data: JsonElement? = null,
    val with: String? = null,
)

@Serializable
data class RecordRef(val c: String, val id: String)

@Serializable
data class MergeResult(
    val upserts: List<SyncRecord>,
    val removals: List<RecordRef>,
    val base: SyncBase,
    /** Records changed on both devices, in the order they were met. */
    val conflicts: List<RecordRef>,
)

/** What a store action that applied a pull reports. */
data class SyncApplied(val base: SyncBase, val conflicts: List<RecordRef>, val changed: Boolean)

@Serializable
data class PendingChange(
    val c: String,
    val id: String,
    val deleted: Boolean,
    /** What to send as `d`. */
    val data: JsonElement? = null,
    val local: String,
    val with: String? = null,
    val baseSeq: Long,
)

/** What was pushed and has no answer yet. */
@Serializable
data class OutboxEntry(val deleted: Boolean, val data: JsonElement? = null, val local: String, val with: String? = null)

/** By record key. */
typealias Outbox = Map<String, OutboxEntry>

@Serializable
data class Conflict(val c: String, val id: String, val at: String)

private val PARENTS = setOf("accounts", "people", "goals", "loans")

/** Deletions: rows first, parents and categories last. */
private val DELETION_ORDER = listOf(
    "transactions", "budgets", "templates", "goalContributions", "debtEntries", "loanPrepayments",
    "netWorthSnapshots", "settings", "recurring", "labels", "accounts", "people", "goals", "loans",
    "categories",
)

/** The field of each linked row that names its transaction. */
private val LINKS = mapOf(
    "debtEntries" to "settledTransactionId",
    "goalContributions" to "transactionId",
    "loanPrepayments" to "transactionId",
)

private val FIELD_GROUPS = mapOf(
    "transactions" to listOf(listOf("type", "amount", "accountId", "toAccountId", "categoryId", "splits", "refundOf")),
    "recurring" to listOf(listOf("lastRunDate", "occurrenceCount")),
    "loans" to listOf(listOf("principal", "interestRate", "tenureMonths", "emi", "rateChanges")),
)

private val SET_FIELDS = mapOf(
    "transactions" to setOf("labels", "clearedFor"),
    "recurring" to setOf("labels"),
    "templates" to setOf("labels"),
)

/** Fields a generator writes by itself: they don't save a record from being deleted. */
private val GENERATED_FIELDS = mapOf(
    "recurring" to setOf("lastRunDate", "occurrenceCount", "pausedAt", "maxOccurrences", "amount"),
    "loans" to setOf("closedAt"),
    "accounts" to setOf("archivedAt"),
)

private val MONEY = listOf("type", "amount", "accountId", "toAccountId")

private val byRecord = compareBy<RecordRef>({ SYNC_COLLECTIONS.indexOf(it.c) }, { it.id })

private fun JsonElement?.obj(): JsonObject? = this as? JsonObject

/** JavaScript truthiness. */
private fun truthy(v: JsonElement?): Boolean = when (v) {
    null, is JsonNull -> false
    is JsonPrimitive -> if (v.isString) v.content.isNotEmpty() else v.content != "false" && v.content.toDoubleOrNull() != 0.0
    else -> true
}

/** Canonical form of one field; absent, null and empty arrays are all the same. */
private fun field(value: JsonElement?): String = canonical(JsonObject(if (value == null) emptyMap() else mapOf("v" to value)))

private fun fields(row: JsonObject, names: List<String>): String =
    canonical(JsonArray(names.map { JsonPrimitive(field(row[it])) }))

/** The parents a row refers to (4.4). A matured deposit no longer needs its linked account. */
fun parentRefs(c: String, data: JsonElement?): List<RecordRef> {
    val row = data.obj() ?: return emptyList()
    val refs = mutableListOf<RecordRef>()
    fun add(parent: String, id: JsonElement?) {
        val text = id.stringOrNull()
        if (!text.isNullOrEmpty()) refs += RecordRef(parent, text)
    }
    if (c == "transactions" || c == "recurring" || c == "templates" || c == "loans") {
        add("accounts", row["accountId"])
        add("accounts", row["toAccountId"])
    }
    if (c == "accounts") {
        val deposit = row["deposit"].obj()
        if (deposit != null && !truthy(deposit["maturedAt"])) add("accounts", deposit["linkedAccountId"])
    }
    if (c == "debtEntries") add("people", row["personId"])
    if (c == "goalContributions") add("goals", row["goalId"])
    if (c == "loanPrepayments") add("loans", row["loanId"])
    return refs
}

/** For records being deleted together: which of them went with which parent, by record key. */
private fun deletedWith(deletions: List<BaseEntry>): Map<String, String> {
    val gone = deletions.mapTo(HashSet()) { recordKey(it.c, it.id) }
    val loanOfRule = HashMap<String, String>()
    for (e in deletions) {
        val ruleId = if (e.c == "loans") e.data.obj()?.get("recurringId").stringOrNull() else null
        if (ruleId != null) loanOfRule[recordKey("recurring", ruleId)] = e.id
    }
    val result = HashMap<String, String>()
    for (e in deletions) {
        val key = recordKey(e.c, e.id)
        val parent = parentRefs(e.c, e.data).find { recordKey(it.c, it.id) in gone }
        val id = parent?.id ?: loanOfRule[key]
        if (!id.isNullOrEmpty()) result[key] = id
    }
    // The other half of a linked pair goes where its money goes, or reviving the parent would bring
    // back one without the other.
    for (e in deletions) {
        val link = LINKS[e.c] ?: continue
        val key = recordKey(e.c, e.id)
        if (key in result) continue
        val id = result[recordKey("transactions", jsString(e.data.obj()?.get(link)))]
        if (id != null) result[key] = id
    }
    return result
}

/** The base entry a pulled record leaves behind. */
private fun entryFor(previous: BaseEntry?, t: PulledRecord): BaseEntry {
    val data = t.data?.takeIf { it !is JsonNull }
    val row = if (t.s == SYNC_SCHEMA && data != null) validateRecord(t.c, t.id, data) else null
    val known = t.s == SYNC_SCHEMA && isSyncCollection(t.c) && (t.deleted || row != null)
    if (!known) {
        return BaseEntry(
            c = t.c, id = t.id, seq = t.seq,
            deleted = previous?.deleted ?: false,
            data = data ?: previous?.data,
            local = previous?.local ?: "",
            held = true,
        )
    }
    return BaseEntry(
        c = t.c, id = t.id, seq = t.seq,
        deleted = t.deleted,
        data = if (row != null) data else previous?.data,
        local = if (row != null) canonical(row) else previous?.local ?: "",
        with = t.with?.takeIf { t.deleted && it.isNotEmpty() },
    )
}

/** Each record once, at its highest `seq`, in `seq` order. */
private fun latest(pulled: List<PulledRecord>): List<PulledRecord> {
    val byKey = LinkedHashMap<String, PulledRecord>()
    for (row in pulled.sortedBy { it.seq }) {
        val key = recordKey(row.c, row.id)
        byKey.remove(key)
        byKey[key] = row
    }
    return byKey.values.toList()
}

/** The base after pulled rows were already applied to the ledger (folding `incoming`). */
fun foldPulled(base: SyncBase, pulled: List<PulledRecord>): SyncBase {
    val next = LinkedHashMap(base)
    for (t in latest(pulled)) {
        val key = recordKey(t.c, t.id)
        next[key] = entryFor(next[key], t)
    }
    return next
}

private val BUILT_IN_ID = Regex("(cat|lbl)-\\d+")

/** Whether an id was made up on one device, so that nobody else can have a row under it unless they got it from there. */
private fun isOwnId(c: String, id: String): Boolean {
    if (c == "settings" || c == "budgets" || c == "netWorthSnapshots") return false
    return !isSharedId(id) && !BUILT_IN_ID.matches(id)
}

/**
 * A pulled record equal to what we pushed (the reply was lost) is already agreed. So is a tombstone
 * for a row we pushed as new (or back from the dead): it can only have been deleted by someone who
 * got it, and without this the row would come back.
 */
fun foldOutbox(base: SyncBase, outbox: Outbox, pulled: List<PulledRecord>): SyncBase {
    val next = LinkedHashMap(base)
    for (t in latest(pulled)) {
        val key = recordKey(t.c, t.id)
        val sent = outbox[key] ?: continue
        val before = next[key]
        val echo = sent.deleted == t.deleted && (t.deleted || canonical(sent.data) == canonical(t.data))
        val deletedSince = t.deleted && !sent.deleted &&
            (before == null || (before.deleted && t.seq > before.seq)) && isOwnId(t.c, t.id)
        if (echo || deletedSince) {
            next[key] = acceptedEntry(before, PendingChange(t.c, t.id, sent.deleted, sent.data, sent.local, sent.with, 0), t.seq)
        }
    }
    return next
}

/** The base entry of a pushed change the server accepted at [seq]. */
fun acceptedEntry(previous: BaseEntry?, change: PendingChange, seq: Long): BaseEntry = BaseEntry(
    c = change.c,
    id = change.id,
    seq = seq,
    deleted = change.deleted,
    data = change.data?.takeIf { it !is JsonNull } ?: previous?.data,
    local = change.local,
    with = change.with?.takeIf { it.isNotEmpty() },
)

private fun list(value: JsonElement?): List<JsonElement> = (value as? JsonArray) ?: emptyList()

/** Ticks a side added to a row that no longer says what that side ticked. */
private fun dropStaleTicks(merged: MutableMap<String, JsonElement>, sides: List<JsonObject>, before: JsonObject) {
    fun ticks(row: Map<String, JsonElement>) = list(row["clearedFor"])
    fun added(side: JsonObject) = ticks(side).filter { it !in ticks(before) }
    fun still(side: JsonObject) = fields(side, MONEY) == fields(JsonObject(merged), MONEY)
    val (same, moved) = sides.partition(::still)
    val valid = same.flatMapTo(HashSet(), ::added)
    val stale = moved.flatMapTo(HashSet(), ::added)
    merged["clearedFor"] = JsonArray(ticks(merged).filter { it in valid || it !in stale })
}

/** `(T ∪ added by O) − removed by O` */
private fun mergeSet(before: JsonElement?, ours: JsonElement?, theirs: JsonElement?): JsonArray {
    val b = list(before)
    val o = list(ours)
    val t = list(theirs)
    val all = t + o.filter { it !in b && it !in t }
    return JsonArray(all.filter { it in o || it !in b })
}

private fun byDate(valuations: JsonElement?): Map<String, JsonObject> =
    list(valuations).mapNotNull { it.obj() }.associateByTo(LinkedHashMap()) { jsString(it["date"]) }

/** `Date.parse`: a date without a time is midnight UTC, not local. */
private fun time(value: JsonElement?): Long = value.stringOrNull()?.let { parseJsDate(it) }?.toEpochMilli() ?: 0

private fun mergeValuations(before: JsonElement?, ours: JsonElement?, theirs: JsonElement?): JsonArray {
    val b = byDate(before)
    val o = byDate(ours)
    val t = byDate(theirs)
    val merged = mutableListOf<JsonObject>()
    for (date in LinkedHashSet(t.keys + o.keys)) {
        val was = b[date]
        val mine = o[date]
        val their = t[date]
        if (was != null && mine == null) continue
        // Theirs, unless only this device changed it.
        val changedHere = mine != null && canonical(mine) != canonical(was)
        val changedThere = their != null && canonical(their) != canonical(was)
        if (mine != null && (their == null || (changedHere && !changedThere))) {
            if (their != null || was == null) merged += mine
        } else if (their != null) merged += their
    }
    return JsonArray(merged.sortedBy { time(it["date"]) })
}

/** The later of two rule positions: more occurrences, then the later last run. */
private fun isFurther(a: JsonObject, b: JsonObject): Boolean {
    fun count(r: JsonObject) = (r["occurrenceCount"] as? JsonPrimitive)?.content?.toDoubleOrNull() ?: 0.0
    return if (count(a) != count(b)) count(a) > count(b) else time(a["lastRunDate"]) > time(b["lastRunDate"])
}

/**
 * 4.1: a rule that comes back from a deletion is not wound back to where an older copy of it was, or it
 * would post again what it has posted, rows the user has since deleted included.
 */
private fun keepPosition(result: MutableMap<String, SyncRecord>, key: String, known: List<JsonElement?>) {
    val record = result[key] ?: return
    var further = record.data
    for (row in known) row.obj()?.let { if (isFurther(it, further)) further = it }
    if (further === record.data) return
    val data = LinkedHashMap<String, JsonElement>(record.data)
    further["occurrenceCount"]?.let { data["occurrenceCount"] = it }
    further["lastRunDate"]?.let { data["lastRunDate"] = it }
    result[key] = record.copy(data = JsonObject(data))
}

/** 4.3: both sides changed. */
private fun mergeFields(c: String, before: JsonObject, ours: JsonObject, theirs: JsonObject): Pair<JsonObject, Boolean> {
    val merged = LinkedHashMap<String, JsonElement>()
    var conflict = false
    val names = LinkedHashSet(theirs.keys + ours.keys + before.keys)
    val groups = (FIELD_GROUPS[c] ?: emptyList()).toMutableList()
    val grouped = groups.flatten().toSet()
    for (name in names) if (name !in grouped) groups += listOf(name)

    for (group in groups) {
        val name = group[0]
        if (SET_FIELDS[c]?.contains(name) == true) {
            merged[name] = mergeSet(before[name], ours[name], theirs[name])
            continue
        }
        val from: JsonObject
        if (c == "accounts" && name == "investment" && truthy(ours["investment"]) && truthy(theirs["investment"])) {
            val b = before["investment"].obj() ?: JsonObject(emptyMap())
            val o = ours["investment"].obj() ?: JsonObject(emptyMap())
            val t = theirs["investment"].obj() ?: JsonObject(emptyMap())
            val oursKind = field(o["kind"]) != field(b["kind"])
            val theirsKind = field(t["kind"]) != field(b["kind"])
            if (oursKind && theirsKind && o["kind"] != t["kind"]) conflict = true
            val investment = LinkedHashMap<String, JsonElement>()
            (if (oursKind && !theirsKind) o["kind"] else t["kind"])?.let { investment["kind"] = it }
            investment["valuations"] = mergeValuations(b["valuations"], o["valuations"], t["valuations"])
            merged["investment"] = JsonObject(investment)
            continue
        } else if (fields(ours, group) == fields(before, group)) from = theirs
        else if (fields(theirs, group) == fields(before, group)) from = ours
        else if (c == "recurring" && "occurrenceCount" in group) from = if (isFurther(ours, theirs)) ours else theirs
        else {
            if (fields(ours, group) != fields(theirs, group)) conflict = true
            from = theirs
        }
        for (key in group) from[key]?.let { merged[key] = it }
    }
    if (c == "transactions") dropStaleTicks(merged, listOf(ours, theirs), before)
    return JsonObject(merged) to conflict
}

private fun withoutGenerated(c: String, row: JsonObject): String {
    val next = LinkedHashMap<String, JsonElement>(row)
    GENERATED_FIELDS[c]?.forEach { next.remove(it) }
    val deposit = next["deposit"].obj()
    if (c == "accounts" && deposit != null) next["deposit"] = JsonObject(deposit.filterKeys { it != "maturedAt" })
    return canonical(JsonObject(next))
}

/** The day in India a stored date falls on; '' without a readable one. */
private fun dayOf(iso: JsonElement?): String = iso.stringOrNull()?.let { parseJsDate(it) }?.let(::indiaDate) ?: ""

private fun millis(value: JsonElement?): Long? = value.stringOrNull()?.let { parseJsDate(it) }?.toEpochMilli()

private fun number(value: JsonElement?): Double? = (value as? JsonPrimitive)?.content?.toDoubleOrNull()

private val POSTED = listOf("type", "amount", "accountId", "toAccountId", "categoryId", "note", "merchant", "labels")

/** Whether a row is still exactly what one of these versions of its rule posts. */
private fun asPosted(row: JsonObject, rules: List<JsonObject?>): Boolean {
    if (row["id"].stringOrNull() != sharedId("rule:${jsString(row["recurringId"])}:${dayOf(row["date"])}")) return false
    if (truthy(row["splits"]) || truthy(row["refundOf"]) || list(row["clearedFor"]).isNotEmpty()) return false
    return rules.any { rule ->
        if (rule == null) return@any false
        val posts = if (rule["type"].stringOrNull() == "transfer") rule else JsonObject(rule - "toAccountId")
        fields(row, POSTED) == fields(posts, POSTED)
    }
}

/** What a row was when this device and the server last agreed on it. */
private fun agreedRow(entry: BaseEntry?): JsonObject? =
    if (entry != null && entry.held != true && entry.local.isNotEmpty()) FinioJson.parseToJsonElement(entry.local) as JsonObject else null

private class OwnPosts(val keep: Set<String>, val drop: Set<String>)

/**
 * 4.2 for rows a rule posts, where the generator's work must not overrule the user's: `keep` are rows
 * corrected here that the pulled, untouched posting must not overwrite; `drop` are rows this device
 * posted and then deleted before they were ever sent.
 */
private fun ownPosts(current: SyncRecords, base: SyncBase, pulled: List<PulledRecord>): OwnPosts {
    val keep = HashSet<String>()
    val drop = HashSet<String>()
    val theirRules = HashMap<String, JsonObject>()
    for (t in pulled) {
        if (t.c != "recurring" || t.deleted || t.s != SYNC_SCHEMA) continue
        validateRecord(t.c, t.id, t.data)?.let { theirRules[t.id] = it }
    }
    for (t in pulled) {
        val key = recordKey(t.c, t.id)
        if (t.c != "transactions" || t.deleted || t.s != SYNC_SCHEMA || key in base) continue
        val theirs = validateRecord(t.c, t.id, t.data) ?: continue
        if (!truthy(theirs["recurringId"])) continue
        val ruleId = jsString(theirs["recurringId"])
        val ruleKey = recordKey("recurring", ruleId)
        val rule = current[ruleKey]?.data
        val before = agreedRow(base[ruleKey])
        val versions = listOf(rule, before, theirRules[ruleId])
        val ours = current[key]?.data
        if (ours != null) {
            if (!asPosted(ours, versions) && asPosted(theirs, versions)) keep += t.id
            continue
        }
        // Deleted here: this device's rule has moved past the day since it last agreed with the server,
        // and has fewer rows to show for it than it counted. (Skipped occurrences are not counted, so
        // skipping and then posting again leaves no row missing.)
        // Reopening a loan counts the EMIs that fell due as paid without posting them, so for a loan's
        // rule a count with no row behind it says nothing about a deletion.
        val ofLoan = current.values.any { it.c == "loans" && it.data["recurringId"].stringOrNull() == ruleId }
        if (ofLoan || rule == null || before == null) continue
        val count = number(rule["occurrenceCount"]) ?: continue
        val was = number(before["occurrenceCount"]) ?: continue
        if (count - was > postedSince(current, ruleId, before) &&
            dayOf(theirs["date"]) > dayOf(before["lastRunDate"]) &&
            dayOf(theirs["date"]) <= dayOf(rule["lastRunDate"]) &&
            asPosted(theirs, versions)
        ) {
            drop += t.id
        }
    }
    return OwnPosts(keep, drop)
}

/** How many rows of a rule are here from after the day it had last run when last agreed. */
private fun postedSince(current: SyncRecords, ruleId: String, before: JsonObject): Int = current.values.count {
    it.c == "transactions" && it.data["recurringId"].stringOrNull() == ruleId &&
        dayOf(it.data["date"]) > dayOf(before["lastRunDate"])
}

/** Rows that were posted or settled by hand against a transaction. */
private fun handLinked(result: Map<String, SyncRecord>): Set<String> = result.values.mapNotNullTo(HashSet()) { r ->
    when (r.c) {
        "debtEntries" -> r.data["settledTransactionId"].stringOrNull()
        "loanPrepayments" -> r.data["transactionId"].stringOrNull()
        else -> null
    }
}

/**
 * A device that had not heard of a pause, an end or another device's run still posts. Takes out what it
 * posted and never sent, when the pulled rule rules it out, and winds its rule back.
 */
private fun dropStalePosts(
    result: MutableMap<String, SyncRecord>,
    current: SyncRecords,
    base: SyncBase,
    nextBase: SyncBase,
    pulledRules: Map<String, JsonObject>,
): MutableSet<String> {
    val removed = HashSet<String>()
    val linked = handLinked(result)
    for ((id, theirs) in pulledRules) {
        val ruleKey = recordKey("recurring", id)
        val record = result[ruleKey] ?: continue
        val before = agreedRow(base[ruleKey]) ?: continue
        if (canonical(theirs) == canonical(before)) continue
        val merged = record.data
        // A limit the other device set since we last agreed, and that the merge kept.
        fun limit(name: String): JsonElement? =
            theirs[name].takeIf { field(it) != field(before[name]) && field(merged[name]) == field(it) }
        val pausedAt = millis(limit("pausedAt"))
        val endDate = millis(limit("endDate"))
        val max = (limit("maxOccurrences") as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toDoubleOrNull()
        fun after(date: JsonElement?, end: Long?) = end != null && (millis(date) ?: Long.MIN_VALUE) > end

        // What this device posted since, oldest first.
        val posts = result.entries
            .filter { (key, r) ->
                r.c == "transactions" && key !in nextBase && r.data["recurringId"].stringOrNull() == id &&
                    isSharedId(r.id) && dayOf(r.data["date"]) > dayOf(before["lastRunDate"])
            }
            .map { it.key to it.value }
            .sortedBy { jsString(it.second.data["date"]) }
        val kept = mutableListOf<JsonElement>()
        // When the rows taken out were posted.
        val postedAt = HashSet<String>()
        var gone = 0
        posts.forEachIndexed { i, (key, r) ->
            val date = r.data["date"]
            val ruledOut = after(date, pausedAt) || after(date, endDate) ||
                (max != null && (number(before["occurrenceCount"]) ?: Double.NaN) + i + 1 > max) ||
                // The other device's rule is past this day without the row: it posts, skipped or deleted it.
                dayOf(date) <= dayOf(theirs["lastRunDate"])
            val versions = listOf(current[ruleKey]?.data, before, theirs)
            if (ruledOut && r.id !in linked && asPosted(r.data, versions)) {
                result.remove(key)
                removed += r.id
                r.data["createdAt"].stringOrNull()?.let { postedAt += it }
                gone += 1
            } else if (dayOf(date) > dayOf(theirs["lastRunDate"])) {
                date?.let { kept += it }
            }
        }
        if (gone == 0) continue
        val next = LinkedHashMap<String, JsonElement>(merged)
        val lastRunDate = kept.lastOrNull() ?: theirs["lastRunDate"]
        if (lastRunDate == null) next.remove("lastRunDate") else next["lastRunDate"] = lastRunDate
        next["occurrenceCount"] = JsonPrimitive((number(theirs["occurrenceCount"]) ?: 0.0).toLong() + kept.size)
        // A loan that one of those rows had paid off, closed here at that moment, is open again.
        for ((key, loan) in result.entries.map { it.key to it.value }) {
            val closedAt = loan.data["closedAt"].stringOrNull() ?: continue
            if (loan.c != "loans" || loan.data["recurringId"].stringOrNull() != id || closedAt !in postedAt) continue
            if (truthy(agreedRow(nextBase[key])?.get("closedAt"))) continue
            result[key] = loan.copy(data = JsonObject(loan.data - "closedAt"))
            if (next["pausedAt"].stringOrNull() == closedAt) next.remove("pausedAt")
        }
        result[ruleKey] = record.copy(data = JsonObject(next))
    }
    return removed
}

private fun maturityIds(accountId: String) =
    listOf(sharedId("maturity:$accountId:interest"), sharedId("maturity:$accountId:payout"))

private fun balanceTx(row: JsonObject): BalanceTx {
    val t = FinioJson.decodeFromJsonElement(Transaction.serializer(), row)
    return BalanceTx(t.type, t.accountId, t.toAccountId, t.amount)
}

/** Whether a maturity row is still what the app posted for the deposit as it is here. */
private fun asMatured(row: JsonObject, account: JsonObject, current: SyncRecords): Boolean {
    // A record carries no balance.
    val deposit = FinioJson.decodeFromJsonElement(Account.serializer(), JsonObject(account + ("balance" to JsonPrimitive(0))))
    val terms = deposit.deposit ?: return false
    val id = row["id"].stringOrNull()
    val interest = id == maturityIds(deposit.id)[0]
    if (truthy(row["splits"]) || truthy(row["refundOf"]) || truthy(row["recurringId"]) || truthy(row["merchant"])) return false
    if (list(row["labels"]).isNotEmpty() || list(row["clearedFor"]).isNotEmpty()) return false
    val t = FinioJson.decodeFromJsonElement(Transaction.serializer(), row)
    if (t.type != (if (interest) TransactionType.Income else TransactionType.Transfer) || t.accountId != deposit.id) return false
    if (!interest && t.toAccountId != terms.linkedAccountId) return false
    if (t.date != terms.maturedAt) return false
    val categories = current.values.filter { it.c == "categories" }
        .map { FinioJson.decodeFromJsonElement(Category.serializer(), it.data) }
    val filed = if (interest) listOf(INTEREST_CATEGORY_ID, interestCategoryId(categories))
    else listOf(TRANSFER_CATEGORY_ID, transferCategoryId(categories))
    if (t.categoryId !in filed) return false
    if (t.note != "${if (interest) "Interest" else "Maturity"} — ${deposit.name}") return false
    if (interest) return t.amount == roundMoney(depositMaturityAmount(deposit) - depositInvested(deposit))
    // The payout is everything the deposit held.
    val others = current.values.filter { it.c == "transactions" && it.id != id }.map { balanceTx(it.data) }
    return t.amount == roundMoney(deposit.openingBalance + (sumTransactionDeltas(others)[deposit.id] ?: 0.0))
}

/**
 * A device that had not heard that a deposit was closed by hand, or its money moved, still matures it and
 * would pay it out twice. Takes out an unsent, untouched maturity and reopens the deposit; the next run of
 * due work decides again. Returns the earliest date of a row taken out.
 */
private fun dropStaleMaturities(
    result: MutableMap<String, SyncRecord>,
    current: SyncRecords,
    base: SyncBase,
    nextBase: SyncBase,
    pulledAccounts: Map<String, JsonObject>,
    moved: Set<String>,
): Long {
    var since = Long.MAX_VALUE
    for ((key, record) in current) {
        if (record.c != "accounts") continue
        val id = record.id
        val terms = record.data["deposit"].obj() ?: continue
        val maturedAt = terms["maturedAt"]
        if (!truthy(maturedAt)) continue
        val before = agreedRow(base[key])
        // A maturity the server has agreed to is real.
        if (truthy(before?.get("deposit").obj()?.get("maturedAt"))) continue
        val theirs = pulledAccounts[id]
        val theirMaturedAt = theirs?.get("deposit").obj()?.get("maturedAt")?.takeIf(::truthy)
        val closedThere = theirs != null &&
            ((truthy(theirs["archivedAt"]) && !truthy(before?.get("archivedAt"))) || theirMaturedAt != null)
        if (!closedThere && id !in moved) continue
        val keys = maturityIds(id).map { recordKey("transactions", it) }
        if (keys.any { it in nextBase }) continue
        val rows = keys.filter { it in current }
        if (rows.isEmpty() || !rows.all { asMatured(current.getValue(it).data, record.data, current) }) continue

        val postedAt = rows.mapNotNullTo(HashSet()) { current.getValue(it).data["createdAt"].stringOrNull() }
        for (k in rows) result.remove(k)
        millis(maturedAt)?.let { since = minOf(since, it) }

        val account = result[key]
        if (account != null) {
            val deposit = LinkedHashMap<String, JsonElement>(account.data["deposit"].obj() ?: JsonObject(emptyMap()))
            if (theirMaturedAt != null) deposit["maturedAt"] = theirMaturedAt else deposit.remove("maturedAt")
            val next = LinkedHashMap<String, JsonElement>(account.data)
            next["deposit"] = JsonObject(deposit)
            if (next["archivedAt"] == maturedAt) {
                val archivedAt = theirs?.get("archivedAt") ?: before?.get("archivedAt")
                if (truthy(archivedAt)) next["archivedAt"] = archivedAt!! else next.remove("archivedAt")
            }
            result[key] = account.copy(data = JsonObject(next))
        }
        // The maturity paused the RD's rule at the moment it posted.
        val ruleKey = recordKey("recurring", jsString(terms["recurringId"]))
        val rule = result[ruleKey]
        if (rule != null && rule.data["pausedAt"].stringOrNull()?.let { it in postedAt } == true) {
            result[ruleKey] = rule.copy(data = JsonObject(rule.data - "pausedAt"))
        }
    }
    return since
}

/**
 * What a generator posted here, never sent, for something another device has since deleted: the interest
 * and payout of a deposit, and the contributions to a goal. Left in, they would bring the parent back (4.4).
 */
private fun dropPostsOfDeleted(result: MutableMap<String, SyncRecord>, nextBase: SyncBase, deleted: List<RecordRef>) {
    val unsent = result.entries
        .filter { (key, r) -> key !in nextBase && isSharedId(jsString(r.data["id"])) }
        .map { it.key to it.value }
    for ((c, id) in deleted) {
        if (c == "accounts") {
            val maturity = maturityIds(id)
            for ((key, r) in unsent) {
                if (r.c == "transactions" && r.id in maturity) result.remove(key)
            }
        } else if (c == "goals" && recordKey(c, id) !in result) {
            fun ofGoal(r: SyncRecord) = r.c == "goalContributions" && r.data["goalId"].stringOrNull() == id
            val posts = unsent.filter { ofGoal(it.second) }.mapTo(HashSet()) { it.first }
            // A contribution entered by hand brings the goal back, and then these belong to it.
            val usedByHand = result.entries.any { (key, r) -> ofGoal(r) && key !in posts }
            if (!usedByHand) for (key in posts) result.remove(key)
        }
    }
}

/**
 * A month captured before this device had the latest rows is wrong, and a captured month is never redone.
 * So unsent captures from the earliest changed day on are dropped, to be taken again.
 */
private fun dropStaleSnapshots(result: MutableMap<String, SyncRecord>, nextBase: SyncBase, since: Long) {
    result.entries.removeAll { (key, r) ->
        r.c == "netWorthSnapshots" && key !in nextBase && isSharedId(jsString(r.data["id"])) &&
            millis(r.data["date"]).let { it != null && it >= since }
    }
}

/**
 * Applies pulled records to the current ones. Returns what has to change in the ledger and the new
 * base; neither argument is modified.
 */
fun mergeSync(current: SyncRecords, base: SyncBase, pulled: List<PulledRecord>): MergeResult {
    val result = LinkedHashMap(current)
    val nextBase = LinkedHashMap(base)
    val conflicts = mutableListOf<RecordRef>()
    // Records where a change beat a deletion.
    val won = mutableListOf<String>()
    val pulledKeys = HashSet<String>()
    val deletedRules = HashSet<String>()
    val deletedParents = mutableListOf<RecordRef>()
    val pulledRules = LinkedHashMap<String, JsonObject>()
    val pulledAccounts = HashMap<String, JsonObject>()
    // Accounts whose money another device has changed.
    val moved = HashSet<String>()
    // The earliest day a pulled transaction changes anything on.
    var changedSince = Long.MAX_VALUE
    val posts = ownPosts(current, base, latest(pulled))

    for (t in latest(pulled)) {
        val key = recordKey(t.c, t.id)
        val entry = entryFor(base[key], t)
        nextBase[key] = entry
        pulledKeys += key
        if (entry.held == true || !isSyncCollection(t.c)) continue
        val c = t.c
        val id = t.id
        // Settings are never deleted.
        if (c == "settings" && t.deleted) continue

        val o = result[key]?.data
        val theirs = if (t.deleted) null else validateRecord(c, id, t.data)
        val oc = o?.let { canonical(it) }
        val tc = theirs?.let { canonical(it) }
        if (c == "transactions" && oc != tc) {
            for (row in listOfNotNull(o, theirs)) millis(row["date"])?.let { changedSince = minOf(changedSince, it) }
        }
        if (c == "recurring" && theirs != null) pulledRules[id] = theirs
        if (c == "accounts" && theirs != null) pulledAccounts[id] = theirs
        val changedThere = if (t.deleted) base[key]?.deleted == false else tc != base[key]?.local
        val none = JsonObject(emptyMap())
        if (c == "transactions" && changedThere && fields(o ?: none, MONEY) != fields(theirs ?: none, MONEY)) {
            for (row in listOfNotNull(o, theirs)) {
                row["accountId"].stringOrNull()?.let { moved += it }
                row["toAccountId"].stringOrNull()?.let { moved += it }
            }
        }
        fun take() {
            if (theirs != null) result[key] = SyncRecord(c, id, theirs)
            else {
                result.remove(key)
                if (c == "recurring" && o != null) deletedRules += id
                if (o != null && (c == "accounts" || c == "goals")) deletedParents += RecordRef(c, id)
            }
        }
        val b = base[key]

        if (b == null || (b.held == true && b.local.isEmpty())) {
            // 4.2
            if (o == null) {
                // A row posted here and deleted before it was sent stays deleted: the base entry stands
                // without a record, so the deletion is pushed.
                val txId = jsString(theirs?.get("transactionId"))
                val txKey = recordKey("transactions", txId)
                val unposted = (c == "transactions" && id in posts.drop) ||
                    (c == "goalContributions" && isSharedId(id) &&
                        (txId in posts.drop || (base[txKey]?.deleted == false && txKey !in current)))
                if (!unposted) take()
            } else if (theirs != null) {
                // Two devices posting one occurrence differ only in when they did it.
                fun what(row: JsonObject) = canonical(if (isSharedId(id)) JsonObject(row - "createdAt") else row)
                if (what(o) != what(theirs)) conflicts += RecordRef(c, id)
                val corrected = (c == "transactions" && id in posts.keep) ||
                    (c == "goalContributions" && isSharedId(id) && jsString(o["transactionId"]) in posts.keep)
                if (!corrected) take()
            } else if (
                isSharedId(jsString(o["id"])) ||
                (c == "categories" && id.startsWith("cat-") && BUILT_IN_ID.matches(id)) ||
                (c == "labels" && id.startsWith("lbl-") && BUILT_IN_ID.matches(id))
            ) {
                take()
            }
            // A join does not wind a rule back: it takes the further of the two, a tombstone's included.
            if (c == "recurring") keepPosition(result, key, listOf(if (t.deleted) entry.data else o))
            continue
        }

        // 4.1
        val oUnchanged = if (b.deleted) o == null else oc == b.local
        val tEqualsB = if (t.deleted) b.deleted else !b.deleted && tc == b.local
        fun before() = if (b.local.isEmpty()) JsonObject(emptyMap()) else FinioJson.parseToJsonElement(b.local) as JsonObject
        if (oUnchanged) take()
        else if (tEqualsB || oc == tc) continue
        else if (o == null || theirs == null) {
            val changed = withoutGenerated(c, (o ?: theirs)!!) != withoutGenerated(c, before())
            if (changed) {
                won += key
                if (theirs != null) take()
            } else if (theirs == null) take()
        } else {
            val (merged, conflict) = mergeFields(c, before(), o, theirs)
            val valid = validateRecord(c, id, merged)
            result[key] = SyncRecord(c, id, valid ?: theirs)
            if (conflict || valid == null) conflicts += RecordRef(c, id)
        }
        if (c == "recurring" && (t.deleted || b.deleted || o == null)) keepPosition(result, key, listOf(b.data, t.data))
    }

    // Rows a stale rule posted, and rows a deleted rule posted that no other device has seen.
    val removedPosts = dropStalePosts(result, current, base, nextBase, pulledRules)
    result.entries.removeAll { (key, r) ->
        val posted = r.c == "transactions" && key !in nextBase &&
            jsString(r.data["recurringId"]) in deletedRules && isSharedId(jsString(r.data["id"]))
        if (posted) removedPosts += jsString(r.data["id"])
        posted
    }
    result.entries.removeAll { (key, r) ->
        r.c == "goalContributions" && key !in nextBase && jsString(r.data["transactionId"]) in removedPosts
    }
    dropPostsOfDeleted(result, nextBase, deletedParents)
    // A maturity posted here paid out whatever was just taken out, too.
    for (id in removedPosts) {
        val row = current[recordKey("transactions", id)]?.data ?: continue
        row["accountId"].stringOrNull()?.let { moved += it }
        row["toAccountId"].stringOrNull()?.let { moved += it }
    }
    changedSince = minOf(changedSince, dropStaleMaturities(result, current, base, nextBase, pulledAccounts, moved))
    // Without a base this is a join: what was captured here is this device's history, not a stale copy.
    if (base.isNotEmpty()) dropStaleSnapshots(result, nextBase, changedSince)

    repair(result, current, nextBase, won, pulledKeys)
    moveRulesOn(result)

    val upserts = result.entries
        .filter { (key, r) -> current[key].let { it == null || canonical(it.data) != canonical(r.data) } }
        .map { (key, r) -> positionOf(nextBase[key]?.data)?.let { r.copy(pos = it) } ?: r }
        .sortedWith { a, b -> byRecord.compare(RecordRef(a.c, a.id), RecordRef(b.c, b.id)) }
    val removals = current.entries
        .filter { it.key !in result }
        .map { RecordRef(it.value.c, it.value.id) }
        .sortedWith(byRecord)
    return MergeResult(upserts, removals, nextBase, conflicts)
}

/** 4.4, on the merged records. */
private fun repair(
    result: MutableMap<String, SyncRecord>,
    current: SyncRecords,
    base: SyncBase,
    won: List<String>,
    pulledKeys: Set<String>,
) {
    // Deleted, here or elsewhere — not merely absent.
    fun isGone(key: String) = key !in result && base[key].let { it != null && it.held != true }
    val pendingWith = deletedWith(base.entries.filter { (key, e) -> isGone(key) && !e.deleted }.map { it.value })
    fun revive(key: String): Boolean {
        if (!isGone(key)) return false
        val entry = base.getValue(key)
        val row = validateRecord(entry.c, entry.id, entry.data) ?: return false
        result[key] = SyncRecord(entry.c, entry.id, row)
        return true
    }
    val entries = base.entries.sortedBy { it.key }.map { it.key to it.value }

    // 1. Linked pairs: whatever keeps one side keeps the other.
    fun deletedNow(key: String) = isGone(key) && (!base.getValue(key).deleted || key in pulledKeys)
    for (key in won) {
        val record = result[key] ?: continue
        if (record.c == "transactions") {
            for ((other, e) in entries) {
                val link = LINKS[e.c] ?: continue
                if (e.data.obj()?.get(link).stringOrNull() == record.id && deletedNow(other)) revive(other)
            }
        }
        val link = LINKS[record.c] ?: continue
        val txKey = recordKey("transactions", jsString(record.data[link]))
        if (deletedNow(txKey)) revive(txKey)
    }

    // 2. Parents a live row still needs, with everything that was deleted along with them.
    fun reviveParent(key: String): Boolean {
        if (!revive(key)) return false
        val id = base.getValue(key).id
        for ((other, e) in entries) {
            if ((if (e.deleted) e.with else pendingWith[other]) != id) continue
            if (e.c in PARENTS) reviveParent(other) else revive(other)
        }
        return true
    }
    var changed = true
    while (changed) {
        changed = false
        for (record in result.values.toList()) {
            for (ref in parentRefs(record.c, record.data)) {
                if (reviveParent(recordKey(ref.c, ref.id))) changed = true
            }
        }
    }

    // A debt entry or prepayment can only be deleted alone while its transaction is gone. When the
    // transaction comes (back) into the ledger, or is kept against a deletion, so does that row.
    for ((other, e) in entries) {
        if ((e.c != "debtEntries" && e.c != "loanPrepayments") || !isGone(other)) continue
        val txKey = recordKey("transactions", jsString(e.data.obj()?.get(LINKS.getValue(e.c))))
        if (txKey !in result || (txKey in current && base[txKey]?.deleted != true)) continue
        // Not one that went with a person or loan that is still gone.
        if (parentRefs(e.c, e.data).all { recordKey(it.c, it.id) in result }) revive(other)
    }

    // 3. Deleted categories.
    val goneCategories = entries.filter { (key, e) -> e.c == "categories" && isGone(key) }.map { it.second.id }
    if (goneCategories.isEmpty()) return
    for ((key, record) in result.entries.map { it.key to it.value }) {
        val expense = (record.c == "transactions" || record.c == "templates") && record.data["type"].stringOrNull() == "expense"
        // A loan's category is what its EMI rule and prepayments are filed under.
        if (!expense && record.c != "recurring" && record.c != "loans") continue
        var row = record.data
        // Only rows that name it: reassigning also tidies splits, which would count as a change.
        for (id in goneCategories) {
            val categoryId = row["categoryId"].stringOrNull() ?: ""
            val splits = (row["splits"] as? JsonArray)
                ?.let { FinioJson.decodeFromJsonElement(ListSerializer(TransactionSplit.serializer()), it) }
            if (categoryId != id && splits?.any { it.categoryId == id } != true) continue
            val (nextId, nextSplits) = reassignTransactionCategory(categoryId, splits, id, MISC_CATEGORY_ID)
            val next = LinkedHashMap<String, JsonElement>(row)
            next["categoryId"] = JsonPrimitive(nextId)
            if (nextSplits == null) next.remove("splits")
            else next["splits"] = FinioJson.encodeToJsonElement(ListSerializer(TransactionSplit.serializer()), nextSplits)
            row = JsonObject(next)
        }
        result[key] = record.copy(data = row)
    }
}

/**
 * A rule moved on to the latest of these postings of it. Only a row still under the id of its own
 * date counts: one whose date was edited says nothing about how far the rule got.
 */
private fun movedOn(data: JsonElement?, rows: List<JsonObject>): JsonElement? {
    val rule = data.obj() ?: return data
    val ruleId = rule["id"].stringOrNull() ?: return data
    val after = dayOf(rule["lastRunDate"])
    val later = LinkedHashMap<String, String>()
    for (row in rows) {
        val day = dayOf(row["date"])
        if (row["recurringId"].stringOrNull() != ruleId || day <= after) continue
        val id = row["id"].stringOrNull() ?: continue
        if (id == sharedId("rule:$ruleId:$day")) row["date"].stringOrNull()?.let { later[id] = it }
    }
    if (later.isEmpty()) return data
    val count = (number(rule["occurrenceCount"]) ?: 0.0) + later.size
    val moved = LinkedHashMap<String, JsonElement>(rule)
    moved["occurrenceCount"] = if (count % 1.0 == 0.0) JsonPrimitive(count.toLong()) else JsonPrimitive(count)
    moved["lastRunDate"] = JsonPrimitive(later.values.maxBy { parseJsDate(it)?.toEpochMilli() ?: 0L })
    return JsonObject(moved)
}

/**
 * 4.4: a live rule is not left behind a posting of it that is in the ledger, or it would post that again
 * once the user deleted it. A rule can fall behind: brought back after a deletion, or rows arriving from
 * the device that had deleted it.
 */
private fun moveRulesOn(result: MutableMap<String, SyncRecord>) {
    val rows = result.values.filter { it.c == "transactions" }.map { it.data }
    for ((key, record) in result.entries.map { it.key to it.value }) {
        if (record.c != "recurring") continue
        val data = movedOn(record.data, rows) as JsonObject
        if (data !== record.data) result[key] = record.copy(data = data)
    }
}

/** The ledger compared with the base, in the order it is pushed. */
fun pendingChanges(current: SyncRecords, base: SyncBase): List<PendingChange> {
    val upserts = mutableListOf<PendingChange>()
    // The next free place in each collection.
    val next = HashMap<String, Double>()
    for (e in base.values) {
        val pos = positionOf(e.data) ?: continue
        if (pos >= (next[e.c] ?: 0.0)) next[e.c] = pos + 1
    }
    // `current` is in ledger order.
    for ((key, record) in current) {
        val b = base[key]
        val local = canonical(record.data)
        // `seq` 0 on a live entry: the server copy does not have the row (kept through another key).
        if (b?.held == true || (b != null && !b.deleted && b.seq > 0 && b.local == local)) continue
        // A row gets its place when it is first sent, and keeps it: order alone never pushes a row.
        val place = LinkedHashMap<String, JsonElement>()
        if (b == null && record.c in POSITIONED) {
            val pos = next[record.c] ?: 0.0
            next[record.c] = pos + 1
            place["pos"] = if (pos % 1.0 == 0.0) JsonPrimitive(pos.toLong()) else JsonPrimitive(pos)
        }
        upserts += PendingChange(
            c = record.c,
            id = record.id,
            deleted = false,
            data = JsonObject(extraKeys(record.c, b?.data) + place + record.data),
            local = local,
            baseSeq = b?.seq ?: 0,
        )
    }
    val gone = base.entries
        .filter { (key, e) -> !e.deleted && e.held != true && key !in current && isSyncCollection(e.c) }
        .map { it.value }
    val withs = deletedWith(gone)
    val transactions = current.values.filter { it.c == "transactions" }.map { it.data } +
        base.values.filter { it.c == "transactions" }.mapNotNull { it.data.obj() }
    val deletions = gone.map { e ->
        val parent = withs[recordKey(e.c, e.id)]
        PendingChange(
            c = e.c,
            id = e.id,
            deleted = true,
            data = when {
                // The rule's last postings may have gone out after it last did.
                e.c == "recurring" -> movedOn(e.data, transactions)
                parent != null || e.c in PARENTS -> e.data
                else -> null
            },
            local = e.local,
            with = parent,
            baseSeq = e.seq,
        )
    }.sortedWith(compareBy({ DELETION_ORDER.indexOf(it.c) }, { it.id }))
    return upserts.sortedWith(compareBy({ SYNC_COLLECTIONS.indexOf(it.c) }, { it.id })) + deletions
}

/** The collections a push would gut; anything here needs the user's word first. */
fun deletionGuard(changes: List<PendingChange>, base: SyncBase): List<String> = SYNC_COLLECTIONS.filter { c ->
    val deletions = changes.count { it.c == c && it.deleted }
    deletions > 20 && deletions * 4 > base.values.count { it.c == c && !it.deleted && it.held != true }
}

/** After a complete pull that must be authoritative: what it did not return was deleted. */
fun missingAsTombstones(base: SyncBase, pulled: List<PulledRecord>): List<PulledRecord> {
    val returned = pulled.mapTo(HashSet()) { recordKey(it.c, it.id) }
    return base.entries
        .filter { (key, e) -> !e.deleted && e.held != true && e.seq > 0 && key !in returned }
        .map { (_, e) -> PulledRecord(SYNC_SCHEMA, e.c, e.id, e.seq, deleted = true) }
}

/** The link guard: whether a stored base still describes this ledger. */
fun isBaseTrusted(userId: Int, linkId: String, gen: Long, user: Int?, link: com.slowatcoding.finio.core.model.SyncLink?): Boolean =
    userId == user && link != null && link.linkId == linkId && link.gen >= gen

/** Newest first, one per record, at most 50. */
fun addConflicts(existing: List<Conflict>, found: List<RecordRef>, at: String): List<Conflict> {
    val keys = found.mapTo(HashSet()) { recordKey(it.c, it.id) }
    return (found.map { Conflict(it.c, it.id, at) } + existing.filter { recordKey(it.c, it.id) !in keys }).take(50)
}

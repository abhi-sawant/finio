package com.slowatcoding.finio.core.store

import com.slowatcoding.finio.core.js.addDays
import com.slowatcoding.finio.core.js.addMonths
import com.slowatcoding.finio.core.js.addWeeks
import com.slowatcoding.finio.core.js.addYears
import com.slowatcoding.finio.core.js.differenceInCalendarDays
import com.slowatcoding.finio.core.js.fullYear
import com.slowatcoding.finio.core.js.isAfter
import com.slowatcoding.finio.core.js.month0
import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.RecurrenceFrequency
import com.slowatcoding.finio.core.model.RecurringTransaction
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.money.roundMoney
import kotlinx.serialization.Serializable
import java.time.Instant
import kotlin.math.max
import kotlin.math.min

// Port of web/src/store/recurring.ts — the pure recurring planner behind processRecurring().

/** Safety cap on how many occurrences a single rule may generate in one pass. */
const val MAX_OCCURRENCES_PER_RULE = 365

/** Upper bound on the walk in [lastOccurrenceOnOrBefore] — ~55 years of a daily rule. */
private const val MAX_SCAN_STEPS = 20_000

/** The largest "every N" a rule may have. */
const val MAX_RULE_INTERVAL = 99

/**
 * Occurrence [index] (0-based) of a schedule. Always counted from the start date, never from the
 * previous run: stepping from 28 February would leave a rule that starts on the 31st on the 28th
 * for good.
 */
fun occurrenceAt(start: Instant, freq: RecurrenceFrequency, index: Int, interval: Int = 1): Instant {
    val steps = index * interval
    return when (freq) {
        RecurrenceFrequency.Daily -> addDays(start, steps)
        RecurrenceFrequency.Weekly -> addWeeks(start, steps)
        RecurrenceFrequency.Monthly -> addMonths(start, steps)
        RecurrenceFrequency.Yearly -> addYears(start, steps)
    }
}

/** A rule's "every N" as a usable whole number. Absent, zero or nonsense means every one. */
fun ruleInterval(interval: Int?): Int = if (interval != null && interval > 1) min(interval, MAX_RULE_INTERVAL) else 1

fun ruleInterval(rule: RecurringTransaction): Int = ruleInterval(rule.interval)

val FREQUENCY_UNITS: Map<RecurrenceFrequency, String> = mapOf(
    RecurrenceFrequency.Daily to "days",
    RecurrenceFrequency.Weekly to "weeks",
    RecurrenceFrequency.Monthly to "months",
    RecurrenceFrequency.Yearly to "years",
)

@Serializable
data class FrequencyPreset(val frequency: RecurrenceFrequency, val interval: Int)

/** The choices offered by name; anything else is "every N". */
val FREQUENCY_PRESETS: List<FrequencyPreset> = listOf(
    FrequencyPreset(RecurrenceFrequency.Daily, 1),
    FrequencyPreset(RecurrenceFrequency.Weekly, 1),
    FrequencyPreset(RecurrenceFrequency.Monthly, 1),
    FrequencyPreset(RecurrenceFrequency.Monthly, 3),
    FrequencyPreset(RecurrenceFrequency.Monthly, 6),
    FrequencyPreset(RecurrenceFrequency.Yearly, 1),
)

/** "Monthly", "Quarterly", "Every 2 weeks". */
fun frequencyLabel(freq: RecurrenceFrequency, interval: Int = 1): String = when {
    interval == 1 -> when (freq) {
        RecurrenceFrequency.Daily -> "Daily"
        RecurrenceFrequency.Weekly -> "Weekly"
        RecurrenceFrequency.Monthly -> "Monthly"
        RecurrenceFrequency.Yearly -> "Yearly"
    }
    freq == RecurrenceFrequency.Monthly && interval == 3 -> "Quarterly"
    freq == RecurrenceFrequency.Monthly && interval == 6 -> "Half-yearly"
    else -> "Every $interval ${FREQUENCY_UNITS[freq]}"
}

/**
 * The index of the period [date] falls in. Compared by calendar month or year rather than by exact
 * date, so a run recorded on the wrong day (a 28th from before this was anchored) still counts as
 * that month's run and is never charged twice.
 */
private fun occurrenceIndex(start: Instant, freq: RecurrenceFrequency, date: Instant, interval: Int): Int =
    Math.floorDiv(unitIndex(start, freq, date), interval)

private fun unitIndex(start: Instant, freq: RecurrenceFrequency, date: Instant): Int = when (freq) {
    RecurrenceFrequency.Daily -> differenceInCalendarDays(date, start)
    RecurrenceFrequency.Weekly -> Math.floorDiv(differenceInCalendarDays(date, start), 7)
    RecurrenceFrequency.Monthly -> (date.fullYear - start.fullYear) * 12 + (date.month0 - start.month0)
    RecurrenceFrequency.Yearly -> date.fullYear - start.fullYear
}

/** The index of the occurrence due after [last]: 0 when the rule never ran, or ran before [start]. */
private fun nextIndex(start: Instant, freq: RecurrenceFrequency, last: Instant?, interval: Int): Int =
    if (last == null || differenceInCalendarDays(last, start) < 0) 0 else occurrenceIndex(start, freq, last, interval) + 1

private fun parseDate(value: String?): Instant? = if (value.isNullOrEmpty()) null else parseIso(value)

fun isRulePaused(rule: RecurringTransaction): Boolean = !rule.pausedAt.isNullOrEmpty()

/**
 * How many occurrences the rule may still generate before hitting `maxOccurrences`.
 * `Double.POSITIVE_INFINITY` when the rule has no limit — the TS returns `Infinity` too.
 */
fun remainingOccurrences(rule: RecurringTransaction): Double {
    val maxOcc = rule.maxOccurrences ?: return Double.POSITIVE_INFINITY
    return max(0, maxOcc - rule.occurrenceCount).toDouble()
}

/**
 * The next date this rule is scheduled to fire, or null when it never will again — its
 * occurrence count is used up, its end date has passed, or its dates don't parse. Paused rules
 * still report a date; pausing is a state the UI shows, not a schedule change.
 */
fun nextDueDate(rule: RecurringTransaction): Instant? {
    if (remainingOccurrences(rule) <= 0) return null
    val start = parseDate(rule.startDate) ?: return null
    val interval = ruleInterval(rule)
    val index = nextIndex(start, rule.frequency, parseDate(rule.lastRunDate), interval)
    val next = occurrenceAt(start, rule.frequency, index, interval)
    val end = parseDate(rule.endDate)
    if (end != null && isAfter(next, end)) return null
    return next
}

/** A rule that will never fire again — exhausted, ended, or with unusable dates. */
fun isRuleFinished(rule: RecurringTransaction): Boolean = nextDueDate(rule) == null

/**
 * The most recent occurrence on or before [now], following the rule's own cadence from its start
 * date. Used to start a rule "from today" without generating its history.
 */
fun lastOccurrenceOnOrBefore(startDate: String, frequency: RecurrenceFrequency, now: Instant, interval: Int = 1): Instant? {
    val start = parseDate(startDate)
    if (start == null || isAfter(start, now)) return null
    var last: Instant = start
    for (step in 1..MAX_SCAN_STEPS) {
        val next = occurrenceAt(start, frequency, step, interval)
        if (isAfter(next, now)) return last
        last = next
    }
    return last
}

fun lastOccurrenceOnOrBefore(rule: RecurringTransaction, now: Instant): Instant? =
    lastOccurrenceOnOrBefore(rule.startDate, rule.frequency, now, ruleInterval(rule))

/**
 * Every date this rule will fire strictly after [from] and no later than [to] — a projection,
 * nothing is generated. A paused rule yields nothing; `endDate` / `maxOccurrences` bound the
 * walk; already-due-but-ungenerated occurrences consume the allowance without being returned.
 */
fun futureOccurrences(
    rule: RecurringTransaction,
    from: Instant,
    to: Instant,
    cap: Int = MAX_OCCURRENCES_PER_RULE,
): List<Instant> {
    if (isRulePaused(rule)) return emptyList()
    val start = parseDate(rule.startDate) ?: return emptyList()
    val end = parseDate(rule.endDate)
    val dates = mutableListOf<Instant>()
    var remaining = remainingOccurrences(rule)
    val interval = ruleInterval(rule)
    val first = nextIndex(start, rule.frequency, parseDate(rule.lastRunDate), interval)

    for (step in 0 until MAX_SCAN_STEPS) {
        if (remaining <= 0 || dates.size >= cap) break
        val c = occurrenceAt(start, rule.frequency, first + step, interval)
        if (isAfter(c, to)) break
        if (end != null && isAfter(c, end)) break
        remaining -= 1
        if (isAfter(c, from)) dates += c
    }
    return dates
}

data class PlannedOccurrence(val rule: RecurringTransaction, val date: Instant)

data class RecurringPlan(
    /** Due occurrences, in rule order then chronological order within a rule. */
    val occurrences: List<PlannedOccurrence>,
    /** The rule list with `lastRunDate` and `occurrenceCount` advanced for anything generated. */
    val rules: List<RecurringTransaction>,
    /** Rule ids that hit MAX_OCCURRENCES_PER_RULE and will continue on the next pass. */
    val cappedRuleIds: List<String>,
)

/**
 * Pure planner for `processRecurring`. Rules are skipped when paused, when their account (or a
 * transfer's destination) no longer exists, past their end date, and once their occurrence limit
 * is used up. The per-rule cap stops one long-overdue daily rule starving the others.
 */
fun planRecurring(rules: List<RecurringTransaction>, knownAccountIds: Iterable<String>, now: Instant): RecurringPlan {
    val accountIds = knownAccountIds.toSet()
    val occurrences = mutableListOf<PlannedOccurrence>()
    val cappedRuleIds = mutableListOf<String>()

    val nextRules = rules.map { rule ->
        if (isRulePaused(rule)) return@map rule
        if (rule.accountId !in accountIds) return@map rule
        if (rule.type == TransactionType.Transfer && (rule.toAccountId.isNullOrEmpty() || rule.toAccountId !in accountIds)) {
            return@map rule
        }

        val allowance = min(remainingOccurrences(rule), MAX_OCCURRENCES_PER_RULE.toDouble())
        if (allowance <= 0) return@map rule

        val start = parseDate(rule.startDate) ?: return@map rule
        val interval = ruleInterval(rule)
        var index = nextIndex(start, rule.frequency, parseDate(rule.lastRunDate), interval)
        var next = occurrenceAt(start, rule.frequency, index, interval)

        val end = parseDate(rule.endDate)
        var lastRun: Instant? = null
        var ruleGenerated = 0

        while (!isAfter(next, now) && ruleGenerated < allowance && !(end != null && isAfter(next, end))) {
            occurrences += PlannedOccurrence(rule, next)
            ruleGenerated += 1
            lastRun = next
            index += 1
            next = occurrenceAt(start, rule.frequency, index, interval)
        }

        if (ruleGenerated == MAX_OCCURRENCES_PER_RULE && !isAfter(next, now) && !(end != null && isAfter(next, end))) {
            cappedRuleIds += rule.id
        }

        if (lastRun != null) {
            rule.copy(lastRunDate = lastRun.toIso(), occurrenceCount = rule.occurrenceCount + ruleGenerated)
        } else {
            rule
        }
    }

    return RecurringPlan(occurrences, nextRules, cappedRuleIds)
}

/** What creating (or editing) a rule would immediately generate. */
data class BackfillPreview(
    val count: Int,
    val total: Double,
    val firstDate: Instant?,
    val lastDate: Instant?,
    /** True when the cap was hit and a second pass would generate still more. */
    val capped: Boolean,
)

fun previewBackfill(rule: RecurringTransaction, knownAccountIds: Iterable<String>, now: Instant): BackfillPreview {
    val plan = planRecurring(listOf(rule), knownAccountIds, now)
    val dates = plan.occurrences.map { it.date }
    return BackfillPreview(
        count = dates.size,
        total = dates.size * rule.amount,
        firstDate = dates.firstOrNull(),
        lastDate = dates.lastOrNull(),
        capped = plan.cappedRuleIds.isNotEmpty(),
    )
}

/** A paused rule with its pause lifted. */
fun withoutPause(rule: RecurringTransaction): RecurringTransaction = rule.copy(pausedAt = null)

/**
 * The rule as it should be when it starts again without its missed occurrences: parked on the last
 * one that already passed. [countMissed] also uses them up against `maxOccurrences` — right for a
 * loan, whose schedule moves on by date whether or not Finio posted the EMI.
 */
fun skipMissedOccurrences(rule: RecurringTransaction, now: Instant, countMissed: Boolean = false): RecurringTransaction {
    val missed = futureOccurrences(withoutPause(rule), Instant.EPOCH, now, MAX_SCAN_STEPS)
    if (missed.isEmpty()) return rule
    return rule.copy(
        lastRunDate = missed.last().toIso(),
        occurrenceCount = rule.occurrenceCount + if (countMissed) missed.size else 0,
    )
}

/**
 * What expense rules will still charge up to [until], today included — the money a "safe to spend"
 * figure has to hold back. Counts every occurrence, so a weekly rule is reserved for each week left.
 */
fun upcomingRuleExpenses(rules: List<RecurringTransaction>, now: Instant, until: Instant): Double =
    roundMoney(
        rules.filter { it.type == TransactionType.Expense }
            .fold(0.0) { sum, rule -> sum + futureOccurrences(rule, now, until).size * rule.amount },
    )

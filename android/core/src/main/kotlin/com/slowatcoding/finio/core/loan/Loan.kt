package com.slowatcoding.finio.core.loan

import com.slowatcoding.finio.core.js.addMonths
import com.slowatcoding.finio.core.js.differenceInCalendarMonths
import com.slowatcoding.finio.core.js.fullYear
import com.slowatcoding.finio.core.js.isAfter
import com.slowatcoding.finio.core.js.iso
import com.slowatcoding.finio.core.js.nowInstant
import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.Loan
import com.slowatcoding.finio.core.model.LoanPrepayment
import com.slowatcoding.finio.core.model.LoanRateChange
import com.slowatcoding.finio.core.model.RecurringTransaction
import com.slowatcoding.finio.core.money.roundMoney
import kotlinx.serialization.Serializable
import java.time.Instant
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

// Port of web/src/utils/loan.ts — pure EMI amortization and the "what if I prepay" calculator.
// Nothing here reads or writes real transactions; it is a plan derived from principal / rate /
// tenure plus whatever prepayments actually happened.

@Serializable
data class LoanPrepaymentInput(
    val amount: Double,
    /** ISO date the extra payment landed. */
    val date: String,
)

@Serializable
data class LoanScheduleInput(
    val principal: Double,
    /** Annual interest rate as a percent, e.g. 8.5 for 8.5%. */
    val interestRate: Double,
    /** Number of EMIs at origination. */
    val tenureMonths: Int,
    /** ISO date of the first EMI. */
    val startDate: String,
    val prepayments: List<LoanPrepaymentInput>? = null,
    /** The bank's own EMI, when it isn't the formula's. */
    val emi: Double? = null,
    /** Rate changes of a floating loan, oldest first. */
    val rateChanges: List<LoanRateChange>? = null,
)

/** Longest schedule a loan with its own EMI or rate changes may have: fifty years. */
const val MAX_LOAN_MONTHS = 600

/** A stored loan plus its recorded prepayments, as the schedule input. */
fun Loan.scheduleInput(prepayments: List<LoanPrepayment> = emptyList()): LoanScheduleInput =
    LoanScheduleInput(
        principal, interestRate, tenureMonths, startDate,
        prepayments.map { LoanPrepaymentInput(it.amount, it.date) },
        emi, rateChanges,
    )

@Serializable
data class AmortizationRow(
    /** 1-based installment number. */
    val month: Int,
    /** ISO date this installment is due. */
    val date: String,
    val openingBalance: Double,
    val interest: Double,
    val principal: Double,
    /** `principal + interest` — the EMI in force, except possibly the last row. */
    val emi: Double,
    /** Extra principal applied this month from a dated prepayment, on top of the EMI. */
    val prepayment: Double,
    val closingBalance: Double,
)

@Serializable
data class LoanStatus(
    /** The EMI of the next installment due (or of the last one, once all are). */
    val emi: Double,
    /** Interest over the full schedule, including any prepayments already on record. */
    val totalInterest: Double,
    /**
     * Length of the schedule. Prepayments shorten it; the bank's own EMI or a rate change can move
     * it either way.
     */
    val totalMonths: Int,
    /** Balance right now, i.e. after every installment on or before `now`. */
    val outstandingBalance: Double,
    val paidInstallments: Int,
    val totalInterestPaid: Double,
    val nextDueDate: String?,
    /** Due date of the schedule's last installment. */
    val payoffDate: String?,
    val isPaidOff: Boolean,
)

@Serializable
data class PrepaymentImpact(
    /** How many fewer installments the loan would take. */
    val monthsSaved: Int,
    val interestSaved: Double,
    val newPayoffDate: String?,
)

fun monthlyRate(annualRatePercent: Double): Double = annualRatePercent / 12 / 100

/** Standard EMI formula. Falls back to a flat split when the rate is 0. */
fun calculateEmi(principal: Double, annualRatePercent: Double, tenureMonths: Int): Double {
    if (principal <= 0 || tenureMonths <= 0) return 0.0
    val r = monthlyRate(annualRatePercent)
    if (r == 0.0) return roundMoney(principal / tenureMonths)
    val factor = (1 + r).pow(tenureMonths)
    return roundMoney((principal * r * factor) / (factor - 1))
}

/** The rate, and the EMI, of one installment. */
@Serializable
data class LoanTerms(val interestRate: Double, val emi: Double)

/** The rate, and the EMI, of the installment due on [date]. */
fun loanTermsOn(loan: LoanScheduleInput, date: Instant): LoanTerms {
    var interestRate = loan.interestRate
    var emi = loan.emi ?: calculateEmi(loan.principal, loan.interestRate, loan.tenureMonths)
    for (change in loan.rateChanges.orEmpty()) {
        if (iso(change.date).isAfter(date)) break
        interestRate = change.interestRate
        emi = change.emi ?: emi
    }
    return LoanTerms(interestRate, emi)
}

/**
 * How many installments of [emi] clear [principal], or null when it doesn't even cover the interest.
 * A remainder under half an EMI is added to the last one, as [buildAmortizationSchedule] does.
 */
fun tenureForEmi(principal: Double, annualRatePercent: Double, emi: Double): Int? {
    if (principal <= 0 || emi <= 0) return null
    val r = monthlyRate(annualRatePercent)
    if (emi <= principal * r) return null
    val exact = if (r == 0.0) principal / emi else -ln(1 - (principal * r) / emi) / ln(1 + r)
    val months = max(1L, Math.round(exact))
    return if (months > MAX_LOAN_MONTHS) null else months.toInt()
}

/** Whether every EMI in force really reduces the loan. False means the bank must have raised it. */
fun emiCoversInterest(loan: LoanScheduleInput): Boolean = buildAmortizationSchedule(loan).all { row ->
    val terms = loanTermsOn(loan, iso(row.date))
    terms.emi > row.openingBalance * monthlyRate(terms.interestRate)
}

/** Whole calendar months from [startDate] to [date] — which installment a date falls on. */
private fun monthsBetween(startDate: String, date: String): Int = differenceInCalendarMonths(iso(date), iso(startDate))

/**
 * Month-by-month amortization. The EMI comes from the original principal, rate and tenure, unless
 * the loan has the bank's own. Prepayments are extra principal on the installment they fall on or
 * after; the loan finishes early rather than the EMI shrinking.
 *
 * With the formula's EMI and a fixed rate, `tenureMonths` is the most installments there can be.
 * With the bank's EMI or a rate change the loan runs until it is cleared: a remainder under half an
 * EMI at the planned end joins the last installment, and an EMI that has fallen below the interest
 * is raised to one that still ends the loan on time.
 */
fun buildAmortizationSchedule(loan: LoanScheduleInput): List<AmortizationRow> {
    val ownTerms = loan.emi != null || !loan.rateChanges.isNullOrEmpty()
    val lastMonth = if (ownTerms) max(MAX_LOAN_MONTHS, loan.tenureMonths) else loan.tenureMonths

    val prepaymentsByMonth = HashMap<Int, Double>()
    for (p in loan.prepayments.orEmpty()) {
        if (p.amount <= 0) continue
        val month = max(1, monthsBetween(loan.startDate, p.date) + 1)
        prepaymentsByMonth[month] = roundMoney((prepaymentsByMonth[month] ?: 0.0) + p.amount)
    }

    val rows = mutableListOf<AmortizationRow>()
    var balance = loan.principal
    var month = 0
    val start = iso(loan.startDate)

    while (balance > 0.005 && month < lastMonth) {
        month += 1
        val openingBalance = balance
        val date = addMonths(start, month - 1)
        val terms = loanTermsOn(loan, date)
        val interest = roundMoney(openingBalance * monthlyRate(terms.interestRate))
        var emi = terms.emi
        if (ownTerms && emi <= interest) {
            emi = calculateEmi(openingBalance, terms.interestRate, max(1, loan.tenureMonths - month + 1))
        }
        var principal = roundMoney(min(emi - interest, openingBalance))
        if (ownTerms && month >= loan.tenureMonths) {
            val left = roundMoney(openingBalance - principal)
            if (left < emi / 2 || month == lastMonth) principal = openingBalance
        }
        var closingBalance = roundMoney(openingBalance - principal)

        val extra = min(prepaymentsByMonth[month] ?: 0.0, closingBalance)
        closingBalance = roundMoney(closingBalance - extra)

        rows += AmortizationRow(
            month = month,
            date = date.toIso(),
            openingBalance = openingBalance,
            interest = interest,
            principal = principal,
            emi = roundMoney(principal + interest),
            prepayment = extra,
            closingBalance = closingBalance,
        )
        balance = closingBalance
    }
    return rows
}

/** Where the loan actually stands [now], from its schedule (including any real prepayments). */
fun loanStatus(loan: LoanScheduleInput, now: Instant = nowInstant()): LoanStatus {
    val schedule = buildAmortizationSchedule(loan)
    val totalInterest = roundMoney(schedule.fold(0.0) { sum, row -> sum + row.interest })

    val paidRows = schedule.filter { !isAfter(iso(it.date), now) }
    val remainingRows = schedule.drop(paidRows.size)
    val nextRow = remainingRows.firstOrNull() ?: schedule.lastOrNull()
    val emi = loanTermsOn(loan, nextRow?.let { iso(it.date) } ?: now).emi
    val totalInterestPaid = roundMoney(paidRows.fold(0.0) { sum, row -> sum + row.interest })
    val afterInstallments = if (paidRows.isNotEmpty()) paidRows.last().closingBalance else (schedule.firstOrNull()?.openingBalance ?: 0.0)
    // A prepayment dated on or before `now` has already left the account, but the schedule files
    // it under its installment's row, which may not be due yet — take it off here.
    val pendingPrepaid = loan.prepayments.orEmpty().fold(0.0) { sum, p ->
        if (p.amount <= 0 || isAfter(iso(p.date), now)) return@fold sum
        val month = max(1, monthsBetween(loan.startDate, p.date) + 1)
        if (month > paidRows.size) sum + p.amount else sum
    }
    val outstandingBalance = roundMoney(max(0.0, afterInstallments - pendingPrepaid))

    return LoanStatus(
        emi = emi,
        totalInterest = totalInterest,
        totalMonths = schedule.size,
        outstandingBalance = outstandingBalance,
        paidInstallments = paidRows.size,
        totalInterestPaid = totalInterestPaid,
        nextDueDate = remainingRows.firstOrNull()?.date,
        payoffDate = schedule.lastOrNull()?.date,
        isPaidOff = schedule.isNotEmpty() && remainingRows.isEmpty(),
    )
}

/** The most a new prepayment can be: what is still owed right now. */
fun maxPrepayment(loan: LoanScheduleInput, now: Instant = nowInstant()): Double = loanStatus(loan, now).outstandingBalance

/** "What if I paid an extra ₹X on this date?" — schedule with vs without one more prepayment. */
fun simulatePrepaymentImpact(loan: LoanScheduleInput, extra: LoanPrepaymentInput): PrepaymentImpact {
    val baseline = buildAmortizationSchedule(loan)
    val withExtra = buildAmortizationSchedule(loan.copy(prepayments = loan.prepayments.orEmpty() + extra))
    fun interestOf(schedule: List<AmortizationRow>) = roundMoney(schedule.fold(0.0) { sum, row -> sum + row.interest })
    return PrepaymentImpact(
        monthsSaved = baseline.size - withExtra.size,
        interestSaved = roundMoney(interestOf(baseline) - interestOf(withExtra)),
        newPayoffDate = withExtra.lastOrNull()?.date,
    )
}

@Serializable
data class ScheduleYearGroup(
    /** Calendar year (local time) of the installments' due dates. */
    val year: Int,
    val rows: List<AmortizationRow>,
    /** Sum of every EMI plus any prepayment due in this year. */
    val totalPaid: Double,
    /** Sum of the interest portion of this year's EMIs. */
    val totalInterest: Double,
    /** Sum of the principal portion of this year's EMIs, prepayments included. */
    val totalPrincipal: Double,
)

/** Groups a schedule by the calendar year each installment falls due in, keeping order. */
fun groupScheduleByYear(schedule: List<AmortizationRow>): List<ScheduleYearGroup> {
    data class Acc(val year: Int, val rows: MutableList<AmortizationRow>, var paid: Double, var interest: Double, var principal: Double)
    val groups = mutableListOf<Acc>()
    for (row in schedule) {
        val year = iso(row.date).fullYear
        var group = groups.lastOrNull()
        if (group == null || group.year != year) {
            group = Acc(year, mutableListOf(), 0.0, 0.0, 0.0)
            groups += group
        }
        group.rows += row
        group.paid = roundMoney(group.paid + row.emi + row.prepayment)
        group.interest = roundMoney(group.interest + row.interest)
        group.principal = roundMoney(group.principal + row.principal + row.prepayment)
    }
    return groups.map { ScheduleYearGroup(it.year, it.rows.toList(), it.paid, it.interest, it.principal) }
}

/** A stored loan and the prepayments recorded against it, as schedule input. */
fun loanScheduleInput(loan: Loan, prepayments: List<LoanPrepayment>): LoanScheduleInput =
    loan.scheduleInput(prepayments.filter { it.loanId == loan.id })

/** Every EMI the loan has had. A rule charging anything else was changed by the user. */
private fun loanEmis(loan: Loan): List<Double> =
    listOf(loan.emi ?: calculateEmi(loan.principal, loan.interestRate, loan.tenureMonths)) +
        loan.rateChanges.orEmpty().mapNotNull { it.emi }

/** What the loan's rule should charge for its installment number [number] (1-based). */
fun loanRuleAmount(loan: Loan, number: Int): Double =
    loanTermsOn(loan.scheduleInput(), addMonths(iso(loan.startDate), number - 1)).emi

/**
 * Each open loan's EMI rule, stopped at the end of the loan's *current* schedule and charging the
 * EMI now in force. Prepayments shorten the schedule, and a rule still capped at the original tenure
 * would keep charging after the loan is finished. Returns the same list when nothing changes.
 */
fun syncLoanRules(
    recurring: List<RecurringTransaction>,
    loans: List<Loan>,
    prepayments: List<LoanPrepayment>,
): List<RecurringTransaction> {
    val byRule = HashMap<String, Pair<Loan, Int>>()
    for (loan in loans) {
        val ruleId = loan.recurringId
        if (ruleId.isNullOrEmpty() || !loan.closedAt.isNullOrEmpty()) continue
        byRule[ruleId] = loan to buildAmortizationSchedule(loanScheduleInput(loan, prepayments)).size
    }
    var changed = false
    val next = recurring.map { rule ->
        val (loan, limit) = byRule[rule.id] ?: return@map rule
        if (limit == 0) return@map rule
        val amount = if (rule.amount in loanEmis(loan)) loanRuleAmount(loan, rule.occurrenceCount + 1) else rule.amount
        if (rule.maxOccurrences == limit && rule.amount == amount) return@map rule
        changed = true
        rule.copy(maxOccurrences = limit, amount = amount)
    }
    return if (changed) next else recurring
}

/**
 * What installment [number] (1-based) really costs: the EMI then in force, or for the last one only
 * what is left. A rule amount the user has changed by hand is left alone.
 */
fun loanInstallmentAmount(loan: Loan, prepayments: List<LoanPrepayment>, number: Int, ruleAmount: Double): Double {
    if (ruleAmount !in loanEmis(loan)) return ruleAmount
    val schedule = buildAmortizationSchedule(loanScheduleInput(loan, prepayments))
    return schedule.getOrNull(number - 1)?.emi ?: ruleAmount
}

/**
 * Everything owed across all loans at [asOf], from their schedules. A loan counts from a month
 * before its first EMI (when the money was borrowed) until it is closed.
 */
fun loansOutstandingAt(loans: List<Loan>, prepayments: List<LoanPrepayment>, asOf: Instant): Double {
    val known = prepayments.filter { p -> parseIso(p.date)?.let { !it.isAfter(asOf) } ?: false }
    var total = 0.0
    for (loan in loans) {
        val closedAt = loan.closedAt?.takeIf { it.isNotEmpty() }?.let(::parseIso)
        if (closedAt != null && !closedAt.isAfter(asOf)) continue
        if (asOf.isBefore(addMonths(iso(loan.startDate), -1))) continue
        total += loanStatus(loanScheduleInput(loan, known), asOf).outstandingBalance
    }
    return roundMoney(total)
}

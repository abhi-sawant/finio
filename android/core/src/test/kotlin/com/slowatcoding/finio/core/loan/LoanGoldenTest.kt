package com.slowatcoding.finio.core.loan

import com.slowatcoding.finio.core.golden.Golden
import com.slowatcoding.finio.core.golden.d
import com.slowatcoding.finio.core.golden.i
import com.slowatcoding.finio.core.period.instant
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Test

class LoanGoldenTest {
    private fun loan(c: Golden.Case) = Golden.decode<LoanScheduleInput>(c.arg(0))

    @Test
    fun matchesTypeScript() = Golden.verify("loan") { c ->
        when (c.fn) {
            "monthlyRate" -> JsonPrimitive(monthlyRate(c.arg(0).d))
            "calculateEmi" -> JsonPrimitive(calculateEmi(c.arg(0).d, c.arg(1).d, c.arg(2).i))
            "buildAmortizationSchedule" -> Golden.encode(buildAmortizationSchedule(loan(c)))
            // args = [loan] (the schedule is rebuilt), or [[]] for the empty schedule.
            "groupScheduleByYear" -> Golden.encode(
                if (c.arg(0) is JsonArray) groupScheduleByYear(emptyList()) else groupScheduleByYear(buildAmortizationSchedule(loan(c))),
            )
            "loanStatus" -> Golden.encode(loanStatus(loan(c), c.arg(1).instant))
            "maxPrepayment" -> JsonPrimitive(maxPrepayment(loan(c), c.arg(1).instant))
            "simulatePrepaymentImpact" -> Golden.encode(simulatePrepaymentImpact(loan(c), Golden.decode(c.arg(1))))
            "loanScheduleInput" -> Golden.encode(loanScheduleInput(Golden.decode(c.arg(0)), Golden.decode(c.arg(1))))
            "loanTermsOn" -> Golden.encode(loanTermsOn(loan(c), c.arg(1).instant))
            "emiCoversInterest" -> JsonPrimitive(emiCoversInterest(loan(c)))
            "tenureForEmi" -> tenureForEmi(c.arg(0).d, c.arg(1).d, c.arg(2).d)?.let(::JsonPrimitive) ?: JsonNull
            "loanRuleAmount" -> JsonPrimitive(loanRuleAmount(Golden.decode(c.arg(0)), c.arg(1).i))
            "syncLoanRules" -> Golden.encode(syncLoanRules(Golden.decode(c.arg(0)), Golden.decode(c.arg(1)), Golden.decode(c.arg(2))))
            "loanInstallmentAmount" -> JsonPrimitive(
                loanInstallmentAmount(Golden.decode(c.arg(0)), Golden.decode(c.arg(1)), c.arg(2).i, c.arg(3).d),
            )
            "loansOutstandingAt" -> JsonPrimitive(
                loansOutstandingAt(Golden.decode(c.arg(0)), Golden.decode(c.arg(1)), c.arg(2).instant),
            )
            else -> null
        }
    }
}

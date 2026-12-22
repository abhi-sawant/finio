package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.deposit.accountDisplayValue
import com.slowatcoding.finio.core.golden.Golden
import com.slowatcoding.finio.core.golden.b
import com.slowatcoding.finio.core.golden.d
import com.slowatcoding.finio.core.golden.i
import com.slowatcoding.finio.core.golden.s
import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.Transaction
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import org.junit.Test

private fun rowIds(rows: List<Transaction>) = JsonArray(rows.map { JsonPrimitive(it.id) })

class InvestmentGoldenTest {
    @Test
    fun matchesTypeScript() = Golden.verify("investment") { c ->
        fun account() = Golden.decode<Account>(c.arg(0))
        fun rows() = Golden.decode<List<Transaction>>(c.arg(1))
        when (c.fn) {
            "INVESTMENT_KIND_LABEL" -> JsonObject(INVESTMENT_KIND_LABEL.entries.associate { it.key.wire to JsonPrimitive(it.value) })
            "investmentKindLabel" -> JsonPrimitive(investmentKindLabel(account()))
            "latestValuation" -> latestValuation(account(), c.arg(1).instantArg)?.let { Golden.encode(it) } ?: JsonNull
            "investedAt" -> JsonPrimitive(investedAt(account(), rows(), c.arg(2).instantArg))
            "investmentValueAt" -> JsonPrimitive(investmentValueAt(account(), rows(), c.arg(2).instantArg))
            "accountDisplayValue" -> JsonPrimitive(accountDisplayValue(account(), rows(), c.arg(2).instantArg))
            "investmentSummary" -> investmentSummary(account(), rows(), c.arg(2).instantArg).let {
                buildJsonObject {
                    put("value", it.value); put("invested", it.invested); put("gain", it.gain)
                    put("gainRatio", it.gainRatio); put("valuedAt", it.valuedAt)
                }
            }
            "netWorthAt" -> netWorthAt(Golden.decode(c.arg(0)), rows(), c.arg(2).instantArg).let {
                buildJsonObject { put("assets", it.assets); put("liabilities", it.liabilities); put("netWorth", it.netWorth) }
            }
            "getTotalInvestmentValue" -> JsonPrimitive(getTotalInvestmentValue(Golden.decode(c.arg(0)), rows(), c.arg(2).instantArg))
            "withValuation" -> Golden.encode(withValuation(Golden.decode(c.arg(0)), Golden.decode(c.arg(1))))
            else -> null
        }
    }
}

class RefundsGoldenTest {
    @Test
    fun matchesTypeScript() = Golden.verify("refunds") { c ->
        val rows = Golden.decode<List<Transaction>>(c.arg(0))
        when (c.fn) {
            "applyRefunds" -> Golden.encode(applyRefunds(rows))
            "refundsFor" -> rowIds(refundsFor(rows, c.arg(1).s))
            "refundableAmount" -> c.arg(1).jsonObject.let { e ->
                JsonPrimitive(refundableAmount(rows, e.getValue("id").s, e.getValue("amount").d, c.args.getOrNull(2)?.s))
            }
            "refundCandidates" -> c.arg(1).jsonObject.let { r ->
                rowIds(
                    refundCandidates(
                        rows, r["id"]?.s, parseIso(r.getValue("date").s)!!, r["merchant"]?.s, r.getValue("note").s, c.arg(2).s, c.arg(3).i,
                    ),
                )
            }
            else -> null
        }
    }
}

class BillCalendarGoldenTest {
    @Test
    fun matchesTypeScript() = Golden.verify("billCalendar") { c ->
        val o = c.arg(0).jsonObject
        val calendar = buildBillCalendar(
            BillCalendarInput(
                accounts = Golden.decode(o.getValue("accounts")),
                transactions = Golden.decode(o.getValue("transactions")),
                recurring = Golden.decode(o.getValue("recurring")),
                loans = Golden.decode(o.getValue("loans")),
                loanPrepayments = Golden.decode(o.getValue("loanPrepayments")),
                categories = Golden.decode(o.getValue("categories")),
                now = o.getValue("now").instantArg,
                monthOffset = o["monthOffset"]?.i ?: 0,
                weekStartsOn = o["weekStartsOn"]?.i ?: 1,
                includeCards = o["includeCards"]?.b ?: true,
            ),
        )
        buildJsonObject {
            put("label", calendar.label)
            put("toPay", calendar.toPay)
            put("toReceive", calendar.toReceive)
            put(
                "events",
                JsonArray(
                    calendar.events.map { e ->
                        buildJsonObject {
                            put("id", e.id); put("kind", e.kind.wire); put("day", e.day); put("title", e.title)
                            put("amount", e.amount); put("state", e.state.wire); put("url", e.url)
                            if (e.estimate) put("estimate", true)
                        }
                    },
                ),
            )
            put(
                "weeks",
                JsonArray(
                    calendar.weeks.map { week ->
                        JsonArray(
                            week.map { d ->
                                JsonArray(
                                    listOf(JsonPrimitive(d.key), JsonPrimitive(d.inMonth), JsonPrimitive(d.isToday), JsonArray(d.events.map { JsonPrimitive(it.id) })),
                                )
                            },
                        )
                    },
                ),
            )
        }
    }
}

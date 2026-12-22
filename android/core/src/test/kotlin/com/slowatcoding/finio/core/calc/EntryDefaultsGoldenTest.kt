package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.golden.Golden
import com.slowatcoding.finio.core.golden.d
import com.slowatcoding.finio.core.golden.dOrNull
import com.slowatcoding.finio.core.golden.i
import com.slowatcoding.finio.core.golden.s
import com.slowatcoding.finio.core.model.Transaction
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Test

private fun strings(e: JsonElement) = e.jsonArray.map { it.s }
private fun json(ids: List<String>) = JsonArray(ids.map(::JsonPrimitive))

class EntryDefaultsGoldenTest {
    @Test
    fun matchesTypeScript() = Golden.verify("entryDefaults") { c ->
        fun rows() = Golden.decode<List<Transaction>>(c.arg(0))
        when (c.fn) {
            "lastUsedAccounts" ->
                lastUsedAccounts(rows(), Golden.decode(c.arg(1)), strings(c.arg(2)).toSet())?.let { Golden.encode(it) } ?: JsonNull
            "frequentCategoryIds" -> json(frequentCategoryIds(rows(), Golden.decode(c.arg(1))))
            "frequentLabelIds" -> json(frequentLabelIds(rows()))
            "shortList" -> json(shortList(strings(c.arg(0)), strings(c.arg(1)), strings(c.arg(2)), c.arg(3).i) { it })
            "categorySuggester" ->
                JsonPrimitive(categorySuggester(rows(), Golden.decode(c.arg(1)), strings(c.arg(2)).toSet())(c.arg(3).s))
            "duplicateOf" -> Golden.encode(duplicateOf(Golden.decode(c.arg(0)), c.arg(1).instantArg))
            "templateFieldsOf" -> Golden.encode(templateFieldsOf(Golden.decode(c.arg(0))))
            else -> null
        }
    }
}

class TransactionFiltersGoldenTest {
    private fun sort(e: JsonElement) = TransactionSort.entries.first { it.id == e.s }
    private fun range(e: JsonElement) = QuickRange.entries.first { it.id == e.s }

    @Test
    fun matchesTypeScript() = Golden.verify("transactionFilters") { c ->
        when (c.fn) {
            "sortTransactions" -> json(sortTransactions(Golden.decode(c.arg(0)), sort(c.arg(1))).map { it.id })
            "isAmountSort" -> JsonPrimitive(isAmountSort(sort(c.arg(0))))
            "TRANSACTION_SORT_LABELS" -> JsonPrimitive(sort(c.arg(0)).label)
            "isAmountInRange" -> JsonPrimitive(isAmountInRange(c.arg(0).d, c.arg(1).dOrNull, c.arg(2).dOrNull))
            "QUICK_RANGES" -> JsonPrimitive(range(c.arg(0)).label)
            "quickRangeDays" -> Golden.encode(quickRangeDays(range(c.arg(0)), c.arg(1).instantArg, c.arg(2).i))
            "dateRangeLabel" -> JsonPrimitive(dateRangeLabel(c.arg(0).s, c.arg(1).s))
            else -> null
        }
    }
}

class AccountHistoryGoldenTest {
    @Test
    fun matchesTypeScript() = Golden.verify("accountHistory") { c ->
        val account = c.arg(0).jsonObject
        val rows = accountHistory(account.getValue("id").s, account.getValue("openingBalance").d, Golden.decode(c.arg(1)))
        if (c.fn != "accountHistory") null
        else JsonArray(
            rows.map {
                buildJsonObject {
                    put("id", JsonPrimitive(it.transaction.id))
                    put("delta", JsonPrimitive(it.delta))
                    put("balanceAfter", JsonPrimitive(it.balanceAfter))
                }
            },
        )
    }
}

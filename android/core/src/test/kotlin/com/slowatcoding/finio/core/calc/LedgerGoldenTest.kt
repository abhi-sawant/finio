package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.golden.Golden
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Test

class LedgerGoldenTest {
    @Test
    fun matchesTypeScript() = Golden.verify("ledger") { c ->
        when (c.fn) {
            "isUpcoming" -> JsonPrimitive(isUpcoming(Golden.decode(c.arg(0)), c.arg(1).instantArg))
            "currentAccounts" -> Golden.encode(currentAccounts(Golden.decode(c.arg(0)), Golden.decode(c.arg(1)), c.arg(2).instantArg))
            "reportableTransactions" ->
                Golden.encode(reportableTransactions(Golden.decode(c.arg(0)), Golden.decode(c.arg(1)), c.arg(2).instantArg))
            "upcomingExpenseTotal" -> JsonPrimitive(
                upcomingExpenseTotal(Golden.decode(c.arg(0)), Golden.decode(c.arg(1)), c.arg(2).instantArg, c.arg(3).instantArg),
            )
            else -> null
        }
    }
}

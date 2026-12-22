package com.slowatcoding.finio.core.calc

import com.slowatcoding.finio.core.golden.Golden
import com.slowatcoding.finio.core.golden.s
import com.slowatcoding.finio.core.model.Loan
import com.slowatcoding.finio.core.model.RecurringTransaction
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionTemplate
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Test

class AccountDeletionGoldenTest {
    @Test
    fun matchesTypeScript() = Golden.verify("accountDeletion") { c ->
        when (c.fn) {
            "accountDeletionImpact" -> {
                val data = c.arg(1).jsonObject
                val impact = accountDeletionImpact(
                    c.arg(0).s,
                    Golden.decode<List<Transaction>>(data.getValue("transactions")),
                    Golden.decode<List<RecurringTransaction>>(data.getValue("recurring")),
                    Golden.decode<List<Loan>>(data.getValue("loans")),
                    Golden.decode<List<TransactionTemplate>>(data.getValue("templates")),
                )
                Json.encodeToJsonElement(AccountDeletionImpact.serializer(), impact)
            }
            "describeAccountDeletion" -> JsonPrimitive(describeAccountDeletion(Golden.decode<AccountDeletionImpact>(c.arg(0))))
            else -> null
        }
    }
}

package com.slowatcoding.finio.core.share

import com.slowatcoding.finio.core.golden.Golden
import com.slowatcoding.finio.core.golden.s
import com.slowatcoding.finio.core.golden.sOrNull
import com.slowatcoding.finio.core.model.Account
import com.slowatcoding.finio.core.model.AccountType
import com.slowatcoding.finio.core.period.instant
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ShareTargetGoldenTest {
    private fun account(o: JsonObject) = Account(
        id = o.getValue("id").s, name = o.getValue("name").s, type = AccountType.Savings, color = "", icon = "",
        balance = 0.0, openingBalance = 0.0, createdAt = "",
    )

    @Test
    fun matchesTypeScript() = Golden.verify("shareTarget") { c ->
        when (c.fn) {
            "constants" -> buildJsonObject { put("NOTE_MAX_LENGTH", NOTE_MAX_LENGTH) }
            "extractAmount" -> extractAmount(c.arg(0).s)?.let(::JsonPrimitive) ?: JsonNull
            "inferTransactionType" -> JsonPrimitive(inferTransactionType(c.arg(0).s).wire)
            "parseSharePayload" -> c.arg(0).jsonObject.let { p ->
                val d = parseSharePayload(p["title"]?.sOrNull, p["text"]?.sOrNull, p["url"]?.sOrNull, p["type"]?.sOrNull, c.arg(1).instant)
                buildJsonObject { put("type", d.type.wire); put("amount", d.amount); put("note", d.note); put("date", d.date); put("accountEnding", d.accountEnding) }
            }
            "extractAccountEnding" -> JsonPrimitive(extractAccountEnding(c.arg(0).s))
            "extractDate" -> JsonPrimitive(extractDate(c.arg(0).s, c.arg(1).instant))
            "extractParty" -> JsonPrimitive(extractParty(c.arg(0).s, Golden.decode(c.arg(1))))
            "matchAccountEnding" -> JsonPrimitive(matchAccountEnding(c.arg(0).sOrNull, c.arg(1).jsonArray.map { account(it.jsonObject) })?.id)
            else -> null
        }
    }

    @Test
    fun picksTheMoneyOutOfAPaymentSms() {
        assertEquals(99.0, extractAmount("A/c XX1234 debited by Rs 99.00 at SWIGGY"))
        assertNull(extractAmount("Order 4821 confirmed"))
    }

    @Test
    fun hostnameOfWhatwgEdgeCases() {
        assertEquals("127.0.0.1", whatwgHostname("http://0x7f.1/"))
        assertEquals("[2001:db8::1]", whatwgHostname("http://[2001:DB8:0:0:0:0:0:1]/"))
        assertEquals("xn--mnchen-3ya.de", whatwgHostname("https://münchen.de/"))
        assertNull(whatwgHostname("https://"))
        assertEquals("", whatwgHostname("mailto:a@b.com"))
    }
}

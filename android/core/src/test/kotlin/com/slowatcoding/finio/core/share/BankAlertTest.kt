package com.slowatcoding.finio.core.share

import com.slowatcoding.finio.core.js.localDate
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.model.TransactionType.Expense
import com.slowatcoding.finio.core.model.TransactionType.Income
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test

class BankAlertTest {
    private val now = localDate(2026, 5, 15, 12)
    private fun parse(text: String, title: String? = null) = parsePaymentAlert(title, text, now)

    @Test fun readsBankMessages() {
        assertEquals(
            ParsedAlert(Expense, 450.0, "SWIGGY", "1234", "2026-06-14"),
            parse("Rs.450.00 debited from A/c XX1234 on 14-06-26 to SWIGGY. Not you? Call 1800"),
        )
        assertEquals(
            ParsedAlert(Income, 52000.0, "ACME LTD", "1234", null),
            parse("INR 52,000.00 credited to your a/c XX1234 by ACME LTD. Avl bal INR 61,000"),
        )
    }

    @Test fun readsPaymentApps() {
        assertEquals(ParsedAlert(Income, 500.0, "RAHUL SHARMA", null, null), parse("Tap to view", "RAHUL SHARMA paid you ₹500.00"))
        assertEquals(ParsedAlert(Expense, 250.0, "Blue Tokai", null, null), parse("You paid ₹250 to Blue Tokai"))
        assertEquals(Income, parse("Received ₹99 from Asha")?.type)
        assertEquals(Income, parse("₹300 sent to you by Asha")?.type)
    }

    @Test fun leavesOutWhatDidNotMove() {
        for (text in listOf(
            "123456 is your OTP for a payment of Rs 450 to SWIGGY. Not received? Resend",
            "Asha has requested ₹500",
            "Rs 1,200 will be debited on 5 Jul for NETFLIX",
            "Your payment of ₹90 to Uber failed. Any amount debited will return",
            "You are eligible for a loan of Rs 5,00,000. Already paid?",
            "Your order was sent",
            "Dinner? I paid already",
            "Your bill of Rs 900 is due on 5 Jul",
            "",
        )) assertNull(text, parse(text))
    }

    private fun alert(id: String, app: String, amount: Double, minute: Int, text: String = id) =
        PaymentAlert(id, app, app, text, Expense, amount, day = "2026-06-15", receivedAt = localDate(2026, 5, 15, 12, minute).toIso())

    @Test fun onePaymentIsOneAlert() {
        val inbox = addAlert(emptyList(), alert("a", "bank", 100.0, 0))
        assertSame(inbox, addAlert(inbox, alert("b", "upi", 100.0, 3)))
        assertSame(inbox, addAlert(inbox, alert("c", "bank", 100.0, 30, text = "a")))
        assertEquals(listOf("d", "a"), addAlert(inbox, alert("d", "bank", 100.0, 3)).map { it.id })
        assertEquals(listOf("e", "a"), addAlert(inbox, alert("e", "upi", 100.0, 20)).map { it.id })
    }

    @Test fun oldAlertsGo() {
        val old = alert("old", "bank", 5.0, 0).copy(receivedAt = localDate(2026, 1, 1).toIso())
        assertEquals(listOf("new"), addAlert(listOf(old), alert("new", "bank", 6.0, 0)).map { it.id })
    }
}

package com.slowatcoding.finio.platform.alerts

import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.share.PaymentAlert
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PaymentAlertStoreTest {
    private fun alert(id: String, amount: Double, hour: Int) = PaymentAlert(
        id, "Bank", "com.bank", "Rs $amount debited", TransactionType.Expense, amount, null, null, "2026-10-03",
        "2026-10-03T%02d:00:00.000Z".format(hour),
    )

    @Test
    fun nothingIsCollectedUntilItIsTurnedOn() {
        assertFalse(PaymentAlertStore {}.state.value.enabled)
    }

    @Test
    fun aRepeatIsNotFiledOrWrittenAgain() {
        var writes = 0
        val store = PaymentAlertStore { writes++ }
        store.add(alert("a", 100.0, 6))
        store.add(alert("b", 100.0, 7))
        assertEquals(listOf("a"), store.state.value.alerts.map { it.id })
        assertEquals(1, writes)
    }

    @Test
    fun dismissingCanBeUndoneInPlace() {
        val store = PaymentAlertStore {}
        val old = alert("a", 100.0, 6)
        store.add(old)
        store.add(alert("b", 200.0, 7))
        store.remove("a")
        assertEquals(listOf("b"), store.state.value.alerts.map { it.id })
        store.restore(listOf(old))
        store.restore(listOf(old))
        assertEquals(listOf("b", "a"), store.state.value.alerts.map { it.id })
    }

    @Test
    fun chatsMailsAndFinioItselfAreNeverRead() {
        fun may(pkg: String, category: String? = null, ongoing: Boolean = false, summary: Boolean = false) =
            mayHoldPayment(pkg, "com.slowatcoding.finio", category, ongoing, summary)
        assertTrue(may("com.google.android.apps.messaging", "msg"))
        assertTrue(may("com.phonepe.app"))
        assertFalse(may("com.whatsapp", "msg"))
        assertFalse(may("com.slowatcoding.finio"))
        assertFalse(may("some.mail.app", "email"))
        assertFalse(may("com.phonepe.app", ongoing = true))
        assertFalse(may("com.phonepe.app", summary = true))
    }
}

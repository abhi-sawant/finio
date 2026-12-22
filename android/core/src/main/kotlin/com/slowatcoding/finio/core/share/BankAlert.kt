package com.slowatcoding.finio.core.share

import com.slowatcoding.finio.core.js.isSameDay
import com.slowatcoding.finio.core.js.parseIso
import com.slowatcoding.finio.core.model.Transaction
import com.slowatcoding.finio.core.model.TransactionType
import com.slowatcoding.finio.core.rules.lazyJsRegex
import com.slowatcoding.finio.core.rules.jsTrim
import kotlinx.serialization.Serializable
import java.time.Duration
import java.time.Instant
import kotlin.math.abs

// Payment notifications (Android only — a web page can't read them). A notification becomes an alert
// when its text says money moved; everything else is dropped on the spot and never written down. An
// alert is a suggestion in an inbox: nothing reaches the ledger until the user saves it.

@Serializable
data class PaymentAlert(
    val id: String,
    /** The app that showed the notification, as the launcher names it. */
    val appName: String,
    val packageName: String,
    val text: String,
    val type: TransactionType,
    val amount: Double,
    /** Who was paid, or who paid, when the text says so. */
    val party: String? = null,
    /** The last digits of the account or card the text names. */
    val accountEnding: String? = null,
    /** The day it happened: the one in the text, else the day it arrived. `yyyy-MM-dd`. */
    val day: String,
    /** ISO timestamp. */
    val receivedAt: String,
)

/** What an alert's text says, before it is filed. */
data class ParsedAlert(
    val type: TransactionType,
    val amount: Double,
    val party: String?,
    val accountEnding: String?,
    val date: String?,
)

const val MAX_ALERTS = 100
private const val MAX_ALERT_TEXT = 500
private val KEEP_FOR: Duration = Duration.ofDays(60)
private val SAME_PAYMENT_WINDOW: Duration = Duration.ofMinutes(5)

private val MONEY_MOVED by
    lazyJsRegex("""\b(debited|credited|spent|withdrawn|sent|paid|received|deposited|refunded|transferred|charged)\b""", "i")

/** Codes, requests, reminders, failures and adverts, all of which name an amount that didn't move. */
private val NOT_MOVED by lazyJsRegex(
    """\b(otp|one[- ]time pass\w*|verification code|cvv|declined|failed|unsuccessful|could not|couldn't|not (?:be )?(?:processed|completed)|request(?:ed|ing|s)?|will be|to be (?:debited|paid)|is due|due (?:on|date|by)|overdue|upcoming|scheduled|offers?|eligible|pre-?approved|win|won|up ?to|get (?:rs|₹|inr|flat|a)|apply now|limit (?:is|of|increased))\b""",
    "i",
)

/** "RAHUL paid you ₹500": the one wording where "paid" and "sent" mean money coming in. */
private val PAID_YOU by lazyJsRegex("""(?:^|[.!:]\s*)([a-z][a-z0-9 .&'-]{1,39}?)\s+(?:has\s+)?(?:paid|sent|transferred)\s+you\b""", "i")
private val TO_YOU by lazyJsRegex("""\b(?:paid|sent|transferred)\s+(?:to\s+)?you\b""", "i")

/** The payment a notification describes, or null when it isn't about money that has moved. */
fun parsePaymentAlert(title: String?, text: String?, now: Instant): ParsedAlert? {
    val combined = listOf(title.orEmpty(), text.orEmpty()).map(::jsTrim).filter { it.isNotEmpty() }.distinct().joinToString(" ")
    if (combined.isEmpty() || !MONEY_MOVED.test(combined) || NOT_MOVED.test(combined)) return null
    val amount = extractAmount(combined) ?: return null
    val toYou = TO_YOU.test(combined)
    val type = if (toYou) TransactionType.Income else inferTransactionType(combined)
    return ParsedAlert(
        type = type,
        amount = amount,
        party = (if (toYou) PAID_YOU.exec(combined)?.get(1)?.let(::jsTrim) else null) ?: extractParty(combined, type),
        accountEnding = extractAccountEnding(combined),
        date = extractDate(combined, now),
    )
}

/** The text kept with an alert so the user can check it. */
fun alertText(title: String?, text: String?): String =
    listOf(title.orEmpty(), text.orEmpty()).map(::jsTrim).filter { it.isNotEmpty() }.distinct().joinToString("\n").take(MAX_ALERT_TEXT)

/**
 * The inbox with [alert] at the top. An app that shows the same text again, and the bank's message
 * next to the payment app's for one payment, count once. Old alerts go.
 */
fun addAlert(alerts: List<PaymentAlert>, alert: PaymentAlert): List<PaymentAlert> {
    val at = parseIso(alert.receivedAt) ?: return alerts
    fun gap(other: PaymentAlert): Duration = parseIso(other.receivedAt)?.let { Duration.between(it, at).abs() } ?: Duration.ofDays(9999)
    val known = alerts.any { other ->
        (other.packageName == alert.packageName && other.text == alert.text && gap(other) < Duration.ofDays(1)) ||
            (other.packageName != alert.packageName && other.type == alert.type && other.amount == alert.amount && gap(other) <= SAME_PAYMENT_WINDOW)
    }
    if (known) return alerts
    return (listOf(alert) + alerts.filter { gap(it) <= KEEP_FOR }).take(MAX_ALERTS)
}

/** The transaction that already records an alert: the same direction and amount on that day. */
fun recordedAs(alert: PaymentAlert, transactions: List<Transaction>): Transaction? {
    val day = parseIso(alert.day) ?: return null
    return transactions.find { t ->
        t.type == alert.type && abs(t.amount - alert.amount) < 0.005 && parseIso(t.date)?.let { isSameDay(it, day) } == true
    }
}

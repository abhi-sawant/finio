package com.slowatcoding.finio.platform.alerts

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationManagerCompat
import com.slowatcoding.finio.FinioApp
import com.slowatcoding.finio.core.format.todayKey
import com.slowatcoding.finio.core.id.newId
import com.slowatcoding.finio.core.js.toIso
import com.slowatcoding.finio.core.share.PaymentAlert
import com.slowatcoding.finio.core.share.alertText
import com.slowatcoding.finio.core.share.parsePaymentAlert
import java.time.Instant

/**
 * Reads payment notifications from bank, payment and SMS apps into the payment inbox. Android only
 * starts it after the user grants "Notification access", and it does nothing until the inbox is also
 * turned on in Finio.
 *
 * A notification that doesn't say money moved is dropped where it is read: never kept, logged or sent.
 */
class PaymentNotificationListener : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val alerts = (application as? FinioApp)?.container?.paymentAlerts ?: return
        if (sbn == null || !alerts.state.value.enabled) return
        val n = sbn.notification ?: return
        val allowed = mayHoldPayment(
            packageName = sbn.packageName,
            ownPackage = packageName,
            category = n.category,
            ongoing = sbn.isOngoing,
            groupSummary = n.flags and Notification.FLAG_GROUP_SUMMARY != 0,
        )
        if (!allowed) return

        val title = n.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val text = (n.extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: n.extras.getCharSequence(Notification.EXTRA_TEXT))?.toString()
        val received = Instant.ofEpochMilli(sbn.postTime)
        val parsed = parsePaymentAlert(title, text, received) ?: return
        alerts.add(
            PaymentAlert(
                id = newId(),
                appName = appLabel(sbn.packageName),
                packageName = sbn.packageName,
                text = alertText(title, text),
                type = parsed.type,
                amount = parsed.amount,
                party = parsed.party,
                accountEnding = parsed.accountEnding,
                day = parsed.date ?: todayKey(received),
                receivedAt = received.toIso(),
            ),
        )
    }

    /** The launcher's name for the app, or its package where Android hides other apps from us. */
    private fun appLabel(pkg: String): String =
        runCatching { packageManager.getApplicationInfo(pkg, 0).loadLabel(packageManager).toString() }.getOrDefault(pkg)
}

object NotificationAccess {
    fun isGranted(context: Context): Boolean = context.packageName in NotificationManagerCompat.getEnabledListenerPackages(context)

    /** Finio's own page under "Notification access", or the list of apps before Android 11. */
    fun settingsIntent(context: Context): Intent =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
                Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                ComponentName(context, PaymentNotificationListener::class.java).flattenToString(),
            )
        } else {
            Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        }

    /** App info, where Android 13+ hides "Allow restricted settings" for an app installed from a file. */
    fun appInfoIntent(context: Context): Intent =
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
}

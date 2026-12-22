package com.slowatcoding.finio.platform.alerts

/*
 * Which notifications are never looked at. People talk about money in chats and mails ("paid the
 * plumber 500"), and reading those is not what this is for.
 */

private val CHAT_AND_MAIL = setOf(
    "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram",
    "org.thoughtcrime.securesms", "com.facebook.orca", "com.facebook.katana", "com.instagram.android", "com.snapchat.android",
    "com.discord", "com.Slack", "com.microsoft.teams", "com.google.android.apps.dynamite", "com.google.android.talk",
    "com.google.android.gm", "com.microsoft.office.outlook", "com.yahoo.mobile.client.android.mail", "ch.protonmail.android",
    "com.arattai.messenger", "com.zoho.arattai", "com.linkedin.android", "com.twitter.android", "com.reddit.frontpage",
)

/** Whether a notification may be checked for a payment at all. [category] is Android's own (`email`, `social`…). */
fun mayHoldPayment(packageName: String, ownPackage: String, category: String?, ongoing: Boolean, groupSummary: Boolean): Boolean =
    packageName != ownPackage && !packageName.startsWith("$ownPackage.") &&
        packageName !in CHAT_AND_MAIL && category != "email" && category != "social" && category != "call" &&
        !ongoing && !groupSummary

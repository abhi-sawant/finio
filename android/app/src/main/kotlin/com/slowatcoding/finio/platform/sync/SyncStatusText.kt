package com.slowatcoding.finio.platform.sync

import com.slowatcoding.finio.core.format.formatShortDate
import com.slowatcoding.finio.core.format.formatTime
import com.slowatcoding.finio.core.sync.SyncResult
import java.time.Duration
import java.time.Instant

// The status line of the Sync section (spec/sync-ui.md section 3), as pure text.

/** The button a state has of its own. */
enum class SyncStateButton(val label: String) {
    SignIn("Sign in again"),
    Choose("Choose"),
    Review("Review"),
    EnterPassphrase("Enter passphrase"),
    TurnOnAgain("Turn on again"),
}

data class SyncStatusView(
    val title: String,
    val detail: String? = null,
    val button: SyncStateButton? = null,
    /** Sync now is offered. */
    val syncNow: Boolean = false,
    /** Change passphrase and Reset sync are offered. */
    val passphrase: Boolean = false,
    /** Only "Turn off on this device" besides the status: the server has no sync. */
    val noServer: Boolean = false,
)

/** "{n} change" or "{n} changes". */
fun counted(n: Int, one: String, many: String = "${one}s"): String = "$n ${if (n == 1) one else many}"

fun syncAgo(at: String, now: Instant): String {
    val then = runCatching { Instant.parse(at) }.getOrNull() ?: return formatShortDate(at)
    val age = Duration.between(then, now)
    return when {
        age < Duration.ofMinutes(1) -> "just now"
        age < Duration.ofHours(1) -> "${age.toMinutes()} min ago"
        age < Duration.ofHours(24) -> "${age.toHours()} hr ago"
        else -> "${formatShortDate(at)}, ${formatTime(at)}"
    }
}

fun syncStatusView(s: SyncState, sessionExpired: Boolean, now: Instant): SyncStatusView {
    if (s.noServer) return SyncStatusView("This server doesn't support sync.", noServer = true)
    val view = underlying(s, sessionExpired, now)
    return if (s.running) view.copy(title = "Syncing…", detail = null, button = null, syncNow = false) else view
}

private fun underlying(s: SyncState, sessionExpired: Boolean, now: Instant): SyncStatusView {
    val lastSynced = s.syncedAt?.let { "Last synced ${syncAgo(it, now)}" }
    val normal = SyncStatusView("", syncNow = true, passphrase = true)
    val result = s.result
    return when {
        sessionExpired -> SyncStatusView("Sync paused. Your session expired.", button = SyncStateButton.SignIn)
        result is SyncResult.Join -> SyncStatusView("Choose what to keep on this device", "Nothing is synced until you choose.", SyncStateButton.Choose)
        result is SyncResult.ConfirmDeletions -> SyncStatusView(
            "Waiting for your answer",
            if (result.count == 1) "1 deletion hasn't synced." else "${result.count} deletions haven't synced.",
            SyncStateButton.Review,
        )
        result == SyncResult.Locked -> SyncStatusView("Enter your passphrase to sync", button = SyncStateButton.EnterPassphrase)
        result == SyncResult.KeyChanged ->
            SyncStatusView("Sync was reset on another device", "Enter the new passphrase.", SyncStateButton.EnterPassphrase)
        result == SyncResult.Removed -> SyncStatusView(
            "The synced data was deleted",
            "Sync is paused. Nothing on this device changed.",
            SyncStateButton.TurnOnAgain,
        )
        // No button: the app's own update dialog handles it.
        result == SyncResult.Update -> SyncStatusView("Update Finio to keep syncing", "Your data is safe on this device.")
        result == SyncResult.Storage -> normal.copy(title = "Couldn't save on this device", detail = "Free up some space, then tap Sync now.")
        s.failure == SyncFailure.Full -> normal.copy(title = "Sync storage is full", detail = "${counted(s.pending, "change")} waiting")
        !s.online || s.failure == SyncFailure.Offline -> normal.copy(
            title = if (s.pending > 0) "Offline, ${counted(s.pending, "change")} waiting" else "Offline",
            detail = lastSynced,
        )
        s.failure == SyncFailure.Busy -> normal.copy(title = "Waiting to sync", detail = "The server is busy. Trying again soon.")
        s.failure != null -> normal.copy(
            title = "Couldn't sync",
            detail = if (s.pending > 0) "Trying again soon. ${counted(s.pending, "change")} waiting." else "Trying again soon.",
        )
        s.pending > 0 -> normal.copy(title = "${counted(s.pending, "change")} waiting", detail = lastSynced)
        s.syncedAt != null -> normal.copy(title = "Up to date · ${syncAgo(s.syncedAt, now)}")
        else -> normal.copy(title = "Not synced yet")
    }
}

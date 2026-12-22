# Payment inbox (Android) — removed, may return

Status: **built, then taken out of 4.0.0. Not in the app and not scheduled.** Written 22 December 2026.
The first 4.0.0 release had it for a few hours; that release was deleted and 4.0.0 published again without it.

It read payment notifications from bank, UPI and SMS apps and listed them for the user to add or dismiss.

## Why it was removed

Finio is installed from an APK on GitHub. In India, Play Protect blocks such an install when the app
declares any of a few sensitive permissions, and notification access is almost certainly the one it
objected to in that first build. Declaring it in the manifest is enough; it doesn't matter that the feature was off
by default.

Installing over USB may get around the block, but it needs USB debugging, and some bank apps refuse to run
with that on. So a second APK that keeps the feature was rejected too. Being easy to install comes first.

## If this is picked up again

- **The code is in git, at commit `0340759`:** `platform/alerts/`, `ui/screens/alerts/PaymentInboxScreen.kt` and
  `core/share/BankAlert.kt`, with their tests. It also touched the manifest, `AppContainer`, the routes, Home,
  Add transaction, "Reset all data" and both privacy pages.
- **`AppContainer.start()` deletes `finio-payment-alerts.json`,** which that first build may have left behind. Drop that
  line, or use another file name.
- **It needs an install route Play Protect doesn't block,** most likely Google Play, which reviews sensitive
  permissions itself. Try a signed release APK, downloaded in a browser on a phone in India, before shipping.
- **SMS permissions are no way round it.** They are on the same list.
- **What works today:** sharing a bank message into Finio fills in the form, and needs no permission.

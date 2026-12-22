package com.slowatcoding.finio.platform.widget

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.slowatcoding.finio.MainActivity
import com.slowatcoding.finio.platform.notify.NotificationRunner
import com.slowatcoding.finio.platform.share.DeepLinks

/** Quick Settings tile that opens Add transaction. It shows no figures, so it needs no hiding. */
class AddTransactionTile : TileService() {

    override fun onStartListening() {
        // It is a button, not a switch: "active" would look like something is on.
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            updateTile()
        }
    }

    override fun onClick() {
        if (isLocked) unlockAndRun(::open) else open()
    }

    // The Intent form is the only one before Android 14, and is refused from there on.
    @SuppressLint("StartActivityAndCollapseDeprecated")
    @Suppress("DEPRECATION")
    private fun open() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startActivityAndCollapse(NotificationRunner.contentIntent(this, PATH, REQUEST))
        } else {
            startActivityAndCollapse(
                Intent(Intent.ACTION_VIEW, Uri.parse(DeepLinks.forPath(PATH)))
                    .setClass(this, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            )
        }
    }

    private companion object {
        const val PATH = "/add-transaction"
        const val REQUEST = 7103
    }
}

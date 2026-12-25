package com.slowatcoding.finio.platform.sync

import kotlinx.coroutines.CancellationException

/**
 * The web's `keepBackupChoice`: what becomes of backups when sync turned on but set-up did not finish.
 * With "Also encrypt cloud backups" ticked, [encrypt] them from now on ([set]); otherwise only [move]
 * backups that are already encrypted to the new passphrase. False when the choice couldn't be saved.
 */
suspend fun keepBackupChoice(encrypt: Boolean, set: suspend () -> Unit, move: suspend () -> Unit): Boolean {
    if (!encrypt) {
        move()
        return true
    }
    return try {
        set()
        true
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        false
    }
}

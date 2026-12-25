package com.slowatcoding.finio.platform.sync

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Implemented by the app's `Application`, as [com.slowatcoding.finio.platform.backup.AutoBackupHost] is. */
interface SyncHost {
    /** One sync with the app's engine, after hydration. No notification, no dialog. */
    suspend fun backgroundSync()
}

/** Every 15 minutes with a network, only while sync is on. */
class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        (applicationContext as? SyncHost)?.backgroundSync()
        return Result.success()
    }

    companion object {
        private const val WORK_NAME = "finio-sync"

        fun schedule(context: Context, on: Boolean) {
            val work = WorkManager.getInstance(context.applicationContext)
            if (!on) {
                work.cancelUniqueWork(WORK_NAME)
                return
            }
            work.enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .build(),
            )
        }
    }
}

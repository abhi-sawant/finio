package com.slowatcoding.finio.core.sync

import com.slowatcoding.finio.core.model.SyncLink
import com.slowatcoding.finio.core.store.FinanceStore

// Port of web/src/sync/storeLedger.ts — the engine's ledger port over the finance store. Use it only
// once the store is hydrated.

/**
 * @param keepCopy writes the safety copy that "Undo last import" restores (the backup payload).
 * @param save writes the current state to disk now; false when that failed.
 */
fun storeLedger(store: FinanceStore, keepCopy: suspend () -> Unit, save: suspend () -> Boolean): SyncLedger =
    object : SyncLedger {
        override fun records(): SyncRecords = ledgerToRecords(store.current)

        override fun link(): SyncLink? = store.current.syncLink

        override fun setLink(link: SyncLink?) = store.setSyncLink(link)

        override fun bumpGen() = store.bumpSyncGen()

        override fun apply(pulled: List<PulledRecord>, base: SyncBase, joining: Boolean): SyncApplied =
            store.applySync(pulled, base, joining)

        override fun replace(pulled: List<PulledRecord>, copied: String): SyncApplied? =
            store.replaceWithSync(pulled) { recordsFingerprint(ledgerToRecords(it)) == copied }

        override suspend fun keepCopy() = keepCopy()

        override suspend fun save(): Boolean = save()

        // One process and one file: there are no other windows to read.
        override fun refresh() {}
    }

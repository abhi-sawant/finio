/** The engine's ledger port over the finance store. */
import { useStorageStatus, syncFromOtherWindows } from '@/store/financeStorage';
import { useFinanceStore } from '@/store/useFinanceStore';
import type { SyncLedger } from './engine';
import { ledgerToRecords } from './records';

/**
 * @param keepCopy writes the safety copy that "Undo last import" restores (`writeSafetyCopy` of the
 * backup payload).
 */
export function storeLedger(keepCopy: () => Promise<void>): SyncLedger {
  const store = () => useFinanceStore.getState();
  return {
    records: () => ledgerToRecords(store()),
    link: () => store().syncLink,
    setLink: (link) => store().setSyncLink(link),
    bumpGen: () => store().bumpSyncGen(),
    apply: (pulled, base, joining) => store().applySync(pulled, base, { joining }),
    replace: (pulled) => store().applySync(pulled, {}, { replace: true, joining: true }),
    keepCopy,
    save: () => !useStorageStatus.getState().unsaved,
    refresh: syncFromOtherWindows,
  };
}

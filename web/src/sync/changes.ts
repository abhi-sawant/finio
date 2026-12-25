/** Whether anything sync carries may have changed. Pure. */
import { SYNC_COLLECTIONS, type LedgerData } from './records';

const SHARED = ['monthStartDay', 'weekStartsOn', 'trackingMode'] as const;

export function ledgerChanged(state: LedgerData, previous: LedgerData): boolean {
  return (
    SYNC_COLLECTIONS.some((c) => c !== 'settings' && state[c] !== previous[c]) ||
    SHARED.some((key) => state.settings[key] !== previous.settings[key])
  );
}

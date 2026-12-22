import { create } from 'zustand';

/**
 * Why a cloud upload is waiting for the user:
 *  - `exists`: this device has never synced with the account, which already holds a backup.
 *  - `encrypted`: the account's backups are encrypted but this device would upload readable data.
 */
export type CloudConflictKind = 'exists' | 'encrypted';

interface CloudConflictStore {
  kind: CloudConflictKind | null;
  /** The user already chose to back this device up over the account's existing backup. */
  replaceCloud: boolean;
  close: () => void;
}

/** Transient. Drives `CloudConflictDialog`; opened by `uploadBackup` in `services/backup.ts`. */
export const useCloudConflictStore = create<CloudConflictStore>()((set) => ({
  kind: null,
  replaceCloud: false,
  close: () => set({ kind: null, replaceCloud: false }),
}));

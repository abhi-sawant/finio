/** What the sync screens show. Memory only: nothing about sync goes into `Settings` or a backup. */
import { create } from 'zustand';
import { initialSyncState, type OutcomeStatus, type SyncState } from '@/sync/controller';
import type { JoinPreview } from '@/sync/engine';
import { BASE_URL } from '@/services/api';
import type { Availability } from '@/services/syncTransport';

export type SyncScope = 'device' | 'every' | 'cancel';

export type SyncDialog =
  | { kind: 'setUp' }
  | {
      kind: 'passphrase';
      /** It was changed, or sync was reset elsewhere. */
      renew?: boolean;
      /** Sync is already set up: come here from "Turn on sync". */
      exists?: boolean;
      /** Sync is off here: only check it and set the backup passphrase. */
      checkOnly?: boolean;
    }
  | { kind: 'join'; preview: JoinPreview }
  | { kind: 'deletions' }
  | { kind: 'conflicts' }
  | { kind: 'tooLarge' }
  | { kind: 'change' }
  | { kind: 'reset' }
  | { kind: 'newBackupPassphrase' }
  | { kind: 'scope'; resolve: (scope: SyncScope) => void };

const AVAILABILITY_KEY = 'finio-sync-server';

/** A yes or no is remembered per server address. */
function remembered(): Availability {
  try {
    const saved = JSON.parse(localStorage.getItem(AVAILABILITY_KEY) ?? 'null');
    return saved?.url === BASE_URL ? saved.available : 'unknown';
  } catch {
    return 'unknown';
  }
}

interface SyncStore extends SyncState {
  available: Availability;
  dialog: SyncDialog | null;
  /** A toast still to be shown, once the app lock and onboarding are out of the way. */
  attention: OutcomeStatus | null;
  setAvailable: (available: Availability) => void;
  open: (dialog: SyncDialog) => void;
  close: () => void;
}

/** A question that another dialog takes the place of counts as cancelled. */
function dismiss(dialog: SyncDialog | null) {
  if (dialog?.kind === 'scope') dialog.resolve('cancel');
}

export const useSyncStore = create<SyncStore>()((set, get) => ({
  ...initialSyncState,
  available: remembered(),
  dialog: null,
  attention: null,
  setAvailable: (available) => {
    if (available === 'unknown') return;
    try {
      localStorage.setItem(AVAILABILITY_KEY, JSON.stringify({ url: BASE_URL, available }));
    } catch {
      /* asked again next time */
    }
    set({ available });
  },
  open: (dialog) => {
    dismiss(get().dialog);
    set({ dialog });
  },
  close: () => {
    dismiss(get().dialog);
    set({ dialog: null });
  },
}));

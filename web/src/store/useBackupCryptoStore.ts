import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { BackupCryptoConfig } from '@/types';

interface BackupCryptoStore {
  /** Null when backup encryption has never been set up, or has been disabled. */
  config: BackupCryptoConfig | null;

  /** Transient — excluded by `partialize`, and not JSON-serializable to begin with. Cached for
   *  the lifetime of this tab so automatic background backups can run without a passphrase
   *  prompt; lost on reload by design, per the chosen UX (see `services/backup.ts`). */
  sessionKey: CryptoKey | null;
  /** Which salt `sessionKey` was derived from, so a rotated passphrase (a different salt) is
   *  detected as "locked" rather than silently reused. */
  sessionKeySalt: string | null;

  /** `yyyy-MM-dd` of the last day the daily "unlock cloud backup" prompt was shown, so it greets
   *  the user once per day rather than on every reload. Not secret, and never in `Settings`. */
  lastUnlockPromptDate: string | null;
  /**
   * The user chose readable uploads although the account holds a backup encrypted with this salt:
   * they turned encryption off here, or declined it when asked. Any other salt asks again, since
   * it means another device has set encryption up since.
   */
  plaintextOverSalt: string | null;
  /**
   * The sync passphrase was changed on another device, so `config` belongs to the old one. No
   * backup is uploaded until the new one has been entered (spec/sync-ui.md section 6).
   */
  passphraseStale: boolean;
  /** Transient — whether the daily unlock prompt is on screen. Excluded by `partialize`. */
  unlockPromptOpen: boolean;

  setUnlockPromptOpen: (open: boolean) => void;
  setConfig: (config: BackupCryptoConfig) => void;
  clearConfig: () => void;
  setSessionKey: (key: CryptoKey | null, salt: string | null) => void;
  setLastUnlockPromptDate: (date: string) => void;
  allowPlaintextOver: (salt: string) => void;
  /** Only while encryption is on. */
  markPassphraseStale: () => void;
}

/**
 * Cloud backup encryption state, in its own store under `finio-backup-crypto`.
 *
 * Separate from `finio-storage` and `finio-auth` on purpose — see the note on
 * `BackupCryptoConfig`. The short version: the finance store is what gets exported and uploaded,
 * and encryption key material has no business in a portable payload, doubly so here since it's
 * the very thing protecting that payload.
 */
export const useBackupCryptoStore = create<BackupCryptoStore>()(
  persist(
    (set) => ({
      config: null,
      sessionKey: null,
      sessionKeySalt: null,
      lastUnlockPromptDate: null,
      plaintextOverSalt: null,
      passphraseStale: false,
      unlockPromptOpen: false,

      setUnlockPromptOpen: (open) => set({ unlockPromptOpen: open }),

      // A new configuration is always a passphrase entered now.
      setConfig: (config) => set({ config, plaintextOverSalt: null, passphraseStale: false }),

      clearConfig: () =>
        set((state) => ({
          config: null,
          sessionKey: null,
          sessionKeySalt: null,
          passphraseStale: false,
          plaintextOverSalt: state.config?.salt ?? state.plaintextOverSalt,
        })),

      setSessionKey: (key, salt) => set({ sessionKey: key, sessionKeySalt: salt }),

      setLastUnlockPromptDate: (date) => set({ lastUnlockPromptDate: date }),

      allowPlaintextOver: (salt) => set({ plaintextOverSalt: salt }),

      markPassphraseStale: () => set((s) => (s.config?.enabled ? { passphraseStale: true } : s)),
    }),
    {
      name: 'finio-backup-crypto',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      // Explicit allow-list rather than a rest-spread: a future transient field someone adds and
      // forgets to exclude gets dropped (fail-safe) rather than persisted (fail-open) — same
      // reasoning as `useAppLockStore`. `sessionKey`/`sessionKeySalt` are excluded here, and a
      // `CryptoKey` couldn't be persisted anyway since it isn't JSON-serializable.
      partialize: (state) => ({
        config: state.config,
        lastUnlockPromptDate: state.lastUnlockPromptDate,
        plaintextOverSalt: state.plaintextOverSalt,
        passphraseStale: state.passphraseStale,
      }),
    },
  ),
);

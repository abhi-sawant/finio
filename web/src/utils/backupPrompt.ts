import { todayKey } from './formatters';

export interface BackupPromptInput {
  /** Signed in to a cloud account. */
  hasToken: boolean;
  /** The server already rejected this login — a passphrase can't help until they sign in again. */
  sessionExpired: boolean;
  cryptoEnabled: boolean;
  /** A session key matching the configured salt is already cached. */
  hasSessionKey: boolean;
  /** At least one entity worth backing up (an empty app never uploads). */
  hasData: boolean;
  /** ISO timestamp of the last successful cloud upload, or null if there never was one. */
  lastBackupAt: string | null;
  /** `yyyy-MM-dd` of the last day we showed the prompt, or null. */
  lastPromptDate: string | null;
  now?: Date;
}

/**
 * Whether to greet the user with the "unlock cloud backup" prompt on this app open.
 *
 * The session key is memory-only by design, so after every reload the silent daily upload skips
 * and nothing would ever ask. This is the ask — at most once per calendar day, and only when it
 * would actually lead to a backup (no point asking for the passphrase if today already has one).
 * "Today" is the user's local day, matching `todayKey` and the local auto-backup.
 */
export function shouldPromptForBackupUnlock(input: BackupPromptInput): boolean {
  const now = input.now ?? new Date();
  const today = todayKey(now);

  if (!input.hasToken || input.sessionExpired) return false;
  if (!input.cryptoEnabled || input.hasSessionKey) return false;
  if (!input.hasData) return false;
  if (input.lastPromptDate === today) return false;

  if (input.lastBackupAt) {
    const last = new Date(input.lastBackupAt);
    // An unparseable stamp counts as "never backed up" rather than silencing the prompt forever.
    if (!Number.isNaN(last.getTime()) && todayKey(last) === today) return false;
  }
  return true;
}

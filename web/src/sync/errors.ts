/** What a sync dialog says about a failure (spec/sync-ui.md section 5). Pure. */
import { getErrorMessage } from '@/utils/errors';
import { WrongPassphraseError } from './engine';

export const NO_ANSWER = "Can't reach the Finio server. Check your connection and try again.";

export function syncErrorMessage(error: unknown): string {
  const { name, status } = (error ?? {}) as { name?: string; status?: number };
  if (error instanceof WrongPassphraseError) return 'Incorrect passphrase';
  if (name === 'NoAnswerError') return NO_ANSWER;
  if (status === 429) return 'Too many tries. Wait a little and try again.';
  if (name === 'SafetyCopyError') return getErrorMessage(error, '');
  // A server's own words; anything thrown on this device is not fit to show.
  if (status) return getErrorMessage(error, 'Something went wrong. Please try again.');
  return 'Something went wrong. Please try again.';
}

/** Why a new passphrase can't be used, or null. */
export function newPassphraseError(passphrase: string, confirmation: string): string | null {
  if (passphrase.length < 8) return 'Use at least 8 characters';
  if (passphrase !== confirmation) return "Those didn't match. Try again.";
  return null;
}

import { describe, expect, it } from 'vitest';
import { shouldPromptForBackupUnlock, type BackupPromptInput } from './backupPrompt';

const NOW = new Date(2026, 11, 3, 9, 0, 0); // 3 Dec 2026, 09:00 local

const base: BackupPromptInput = {
  hasToken: true,
  sessionExpired: false,
  cryptoEnabled: true,
  hasSessionKey: false,
  hasData: true,
  lastBackupAt: new Date(2026, 11, 2, 9, 5, 0).toISOString(), // yesterday
  lastPromptDate: '2026-12-02',
  now: NOW,
};

describe('shouldPromptForBackupUnlock', () => {
  it('prompts on the first open of a new day when locked and a backup is due', () => {
    expect(shouldPromptForBackupUnlock(base)).toBe(true);
  });

  it('prompts when there has never been a backup or a prompt', () => {
    expect(shouldPromptForBackupUnlock({ ...base, lastBackupAt: null, lastPromptDate: null })).toBe(
      true,
    );
  });

  it('prompts even when the last backup was under 24h ago but on a previous day', () => {
    // 23h50m ago, yesterday evening — the 24h cadence would skip it, a daily habit must not.
    const lastBackupAt = new Date(2026, 11, 2, 9, 10, 0).toISOString();
    expect(shouldPromptForBackupUnlock({ ...base, lastBackupAt })).toBe(true);
  });

  it('does not prompt twice on the same day', () => {
    expect(shouldPromptForBackupUnlock({ ...base, lastPromptDate: '2026-12-03' })).toBe(false);
  });

  it('does not prompt when today already has a backup', () => {
    const lastBackupAt = new Date(2026, 11, 3, 0, 30, 0).toISOString();
    expect(shouldPromptForBackupUnlock({ ...base, lastBackupAt })).toBe(false);
  });

  it('treats an unparseable lastBackupAt as never backed up', () => {
    expect(shouldPromptForBackupUnlock({ ...base, lastBackupAt: 'garbage' })).toBe(true);
  });

  it('does not prompt when signed out or the session expired', () => {
    expect(shouldPromptForBackupUnlock({ ...base, hasToken: false })).toBe(false);
    expect(shouldPromptForBackupUnlock({ ...base, sessionExpired: true })).toBe(false);
  });

  it('does not prompt when encryption is off or the key is already cached', () => {
    expect(shouldPromptForBackupUnlock({ ...base, cryptoEnabled: false })).toBe(false);
    expect(shouldPromptForBackupUnlock({ ...base, hasSessionKey: true })).toBe(false);
  });

  it('does not prompt for an empty app', () => {
    expect(shouldPromptForBackupUnlock({ ...base, hasData: false })).toBe(false);
  });
});

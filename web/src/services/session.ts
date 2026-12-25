import { api, isSessionExpiredError } from './api';
import {
  duringPasswordChange,
  isSignedInAs,
  rereadStoredSession,
  useAuthStore,
} from '@/store/useAuthStore';
import { shouldRefreshSession } from '@/utils/session';

const TIMEOUT_MS = 30_000;

let inFlight = false;

/**
 * Swaps a token that is more than a day old for a new one, so a session in use never runs out.
 * Never throws and nothing waits for it: the old token stays good until its own expiry.
 */
export async function refreshSessionIfDue(): Promise<void> {
  if (inFlight || navigator.onLine === false) return;
  rereadStoredSession();
  const { token, sessionExpired } = useAuthStore.getState();
  if (!token || !shouldRefreshSession(token, sessionExpired, Date.now())) return;

  inFlight = true;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await api.refreshSession(token, abort.signal);
    // A captive portal's page reads as an empty answer.
    if (typeof res.token !== 'string' || !res.token || !res.user) return;
    rereadStoredSession();
    useAuthStore.getState().renewToken(token, res.token, res.user);
  } catch {
    // Offline, an older server (404) or a server error: the next return tries again. A 401 has
    // already marked the session expired.
  } finally {
    clearTimeout(timer);
    inFlight = false;
  }
}

export async function changePassword(
  token: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  try {
    await duringPasswordChange(async () => {
      const res = await api.updateProfile(token, {
        current_password: currentPassword,
        new_password: newPassword,
      });
      useAuthStore.getState().applyProfileUpdate(token, res.token, res.user, true);
    });
  } catch (err) {
    // The change itself found the session gone, which was ignored while it ran.
    if (isSessionExpiredError(err) && useAuthStore.getState().token === token) {
      useAuthStore.getState().markSessionExpired();
    }
    throw err;
  }
}

/**
 * Deletes the cloud account, then signs out of it. A sign-out or another sign-in that happened while
 * the server was answering is left alone.
 */
export async function deleteCloudAccount(
  token: string,
  userId: number,
  password: string,
  stopSync: () => Promise<void>,
): Promise<void> {
  await api.deleteAccount(token, password);
  if (!isSignedInAs(userId)) return;
  await stopSync();
  if (isSignedInAs(userId)) useAuthStore.getState().clearAuth();
}

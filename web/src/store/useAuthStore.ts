import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { AuthUser } from '@/services/api';

interface AuthStore {
  token: string | null;
  user: AuthUser | null;
  lastBackupAt: string | null;
  /**
   * This device has uploaded to, restored from or merged with the account's cloud backup. Until
   * then an upload could replace a backup the user has not seen, so it asks first.
   */
  cloudLinked: boolean;
  /** The server rejected our token (401) — cloud backups can't run until the user signs in again. */
  sessionExpired: boolean;
  isLoaded: boolean;

  loadAuth: () => void;
  setAuth: (token: string, user: AuthUser) => void;
  clearAuth: () => void;
  /**
   * Stores the token renewed from `sent`. Ignored once that is no longer the session: signed out,
   * expired, another account or a newer token.
   */
  renewToken: (sent: string, token: string, user: AuthUser) => void;
  /**
   * Stores the answer to a name or password change sent with `sent`. Ignored once signed out or
   * signed in to another account. A password change's token replaces any other; a name change's
   * only the one it was sent with.
   */
  applyProfileUpdate: (sent: string, token: string, user: AuthUser, newPassword: boolean) => void;
  markSessionExpired: () => void;
  /** Both take the account the work was for, and do nothing once another or none is signed in. */
  setLastBackupAt: (userId: number | undefined, date: string) => void;
  markCloudLinked: (userId: number | undefined) => void;
}

let passwordChanges = 0;

/** Runs `change` with 401s ignored: the other requests of this window are about to get new tokens. */
export async function duringPasswordChange<T>(change: () => Promise<T>): Promise<T> {
  passwordChanges++;
  try {
    return await change();
  } finally {
    passwordChanges--;
  }
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      lastBackupAt: null,
      cloudLinked: false,
      sessionExpired: false,
      isLoaded: false,

      loadAuth: () => {
        set({ isLoaded: true });
      },

      setAuth: (token, user) => {
        set((state) => ({
          token,
          user,
          sessionExpired: false,
          // An expired session can be followed by signing in as someone else.
          ...(state.user && state.user.id !== user.id
            ? { lastBackupAt: null, cloudLinked: false }
            : {}),
        }));
      },

      clearAuth: () => {
        set({
          token: null,
          user: null,
          lastBackupAt: null,
          cloudLinked: false,
          sessionExpired: false,
        });
      },

      renewToken: (sent, token, user) => {
        const now = useAuthStore.getState();
        if (now.token !== sent || now.sessionExpired || now.user?.id !== user.id) return;
        set({ token, user });
      },

      applyProfileUpdate: (sent, token, user, newPassword) => {
        rereadStoredSession();
        const now = useAuthStore.getState();
        if (!now.token || now.user?.id !== user.id) return;
        if (newPassword) set({ token, user, sessionExpired: false });
        else if (!now.sessionExpired) set(now.token === sent ? { token, user } : { user });
      },

      markSessionExpired: () => {
        // A password change revokes the old token before its answer brings the new one.
        if (passwordChanges > 0) return;
        set({ sessionExpired: true });
      },

      setLastBackupAt: (userId, date) => {
        if (isSignedInAs(userId)) set({ lastBackupAt: date, cloudLinked: true });
      },

      markCloudLinked: (userId) => {
        if (isSignedInAs(userId)) set({ cloudLinked: true });
      },
    }),
    {
      name: 'finio-auth',
      storage: createJSONStorage(() => localStorage),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.loadAuth();
        }
      },
    },
  ),
);

/** True while `userId` is the signed-in account, in this window or any other. */
export function isSignedInAs(userId: number | undefined): boolean {
  rereadStoredSession();
  const { token, user } = useAuthStore.getState();
  return !!token && user?.id === userId;
}

/** The sign-in as another window may have left it. */
export function rereadStoredSession(): void {
  let token: string | null;
  try {
    token = JSON.parse(localStorage.getItem('finio-auth') ?? 'null').state.token ?? null;
  } catch {
    return;
  }
  if (token !== useAuthStore.getState().token) void useAuthStore.persist.rehydrate();
}

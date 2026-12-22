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
  markSessionExpired: () => void;
  setLastBackupAt: (date: string) => void;
  markCloudLinked: () => void;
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

      markSessionExpired: () => {
        set({ sessionExpired: true });
      },

      setLastBackupAt: (date) => {
        set({ lastBackupAt: date, cloudLinked: true });
      },

      markCloudLinked: () => {
        set({ cloudLinked: true });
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

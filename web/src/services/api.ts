import { rereadStoredSession, useAuthStore } from '@/store/useAuthStore';

// `||`, not `??`: CI passes `VITE_API_URL: ${{ vars.VITE_API_URL }}`, which is an empty string
// (not undefined) when the repo variable is unset. `??` would keep "" and send every request to
// the web host's own origin, where the SPA rewrite answers with index.html and a 200.
export const BASE_URL = import.meta.env.VITE_API_URL || 'https://api.finio.slowatcoding.com';

interface ApiFetchOptions extends Omit<RequestInit, 'headers'> {
  token?: string;
  headers?: Record<string, string>;
}

/** An API failure that carries the HTTP status, so callers can tell an expired session (401)
 *  from a flaky connection or a server error. */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** True for a rejected/expired login — the token is no longer accepted by the server. */
export function isSessionExpiredError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

async function apiFetch<T = unknown>(path: string, options?: ApiFetchOptions): Promise<T> {
  const { token, ...fetchOptions } = options ?? {};
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOptions.headers ?? {}),
  };

  const res = await fetch(`${BASE_URL}${path}`, { ...fetchOptions, headers });

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    if (!res.ok) throw new ApiError(`Request failed (${res.status})`, res.status);
    data = {};
  }

  if (!res.ok) {
    const message =
      data &&
      typeof data === 'object' &&
      'error' in data &&
      typeof (data as Record<string, unknown>).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    // A 401 on a request that carried our token means the session is gone (expired, or revoked by
    // a password change elsewhere). Flag it so background backups stop failing silently.
    if (res.status === 401 && token) {
      // Another window may have replaced this sign-in before this one heard of it.
      rereadStoredSession();
      if (useAuthStore.getState().token === token) useAuthStore.getState().markSessionExpired();
    }
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export interface AuthUser {
  id: number;
  name: string;
  email: string;
}

export interface LoginResult {
  token: string;
  user: AuthUser;
}

export const api = {
  register: (name: string, email: string, password: string) =>
    apiFetch('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) }),

  /** The server checks the password too — see `pendingSignup`. */
  verifyOtp: (email: string, otp: string, password: string) =>
    apiFetch<LoginResult>('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ email, otp, password }),
    }),

  resendOtp: (email: string) =>
    apiFetch('/auth/resend-otp', { method: 'POST', body: JSON.stringify({ email }) }),

  login: (email: string, password: string) =>
    apiFetch<LoginResult>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  forgotPassword: (email: string) =>
    apiFetch('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),

  resetPassword: (email: string, otp: string, password: string) =>
    apiFetch('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, otp, password }),
    }),

  /** A new token for a session in use. 404 on a server from before it. */
  refreshSession: (token: string, signal?: AbortSignal) =>
    apiFetch<Partial<LoginResult>>('/auth/refresh', { method: 'POST', token, signal }),

  uploadBackup: (token: string, data: object) =>
    apiFetch('/backup/upload', { method: 'POST', token, body: JSON.stringify(data) }),

  getLatestBackup: (token: string) =>
    apiFetch<Record<string, unknown>>('/backup/latest', { method: 'GET', token }),

  listBackups: (token: string) =>
    apiFetch<{ backups: Array<{ backup_date: string; file_size: number; created_at: string }> }>(
      '/backup/list',
      { method: 'GET', token },
    ),

  getBackup: (token: string, date: string) =>
    apiFetch<Record<string, unknown>>(`/backup/${encodeURIComponent(date)}`, {
      method: 'GET',
      token,
    }),

  deleteBackup: (token: string, date: string) =>
    apiFetch(`/backup/${encodeURIComponent(date)}`, { method: 'DELETE', token }),

  getProfile: (token: string) => apiFetch<{ user: AuthUser }>('/user/me', { method: 'GET', token }),

  updateProfile: (
    token: string,
    data: { name?: string; current_password?: string; new_password?: string },
  ) =>
    apiFetch<{ token: string; user: AuthUser }>('/user/me', {
      method: 'PUT',
      token,
      body: JSON.stringify(data),
    }),

  deleteAccount: (token: string, password: string) =>
    apiFetch('/user/me', { method: 'DELETE', token, body: JSON.stringify({ password }) }),
};

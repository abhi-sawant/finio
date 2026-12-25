/**
 * Keeping a cloud session alive. A token lasts `session_idle_days` on the server (185), and one in
 * use is swapped for a new one through `POST /auth/refresh`. Android: `core/.../util/Session.kt`.
 */

/** A token older than this is renewed when the app is next opened or returned to. */
export const SESSION_REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;

interface TokenClaims {
  iat?: unknown;
  tv?: unknown;
}

/** The claims of a JWT, unverified: only the server can check the signature. */
function tokenClaims(token: string): TokenClaims | null {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims: unknown = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
    return typeof claims === 'object' && claims !== null ? claims : null;
  } catch {
    return null;
  }
}

/** Also true for a token issued "in the future": the device's clock is then no guide to its age. */
export function shouldRefreshSession(
  token: string | null,
  sessionExpired: boolean,
  now: number,
): boolean {
  if (!token || sessionExpired) return false;
  const iat = tokenClaims(token)?.iat;
  if (typeof iat !== 'number') return false;
  const age = now - iat * 1000;
  return age > SESSION_REFRESH_AFTER_MS || age < 0;
}

interface SessionSnapshot {
  token: string | null;
  user: { id: number } | null;
  sessionExpired: boolean;
}

/**
 * True when the token changed but the session did not: not a sign-in, and not a password change
 * (that moves the token's `tv`). Nothing should start over because of it.
 */
export function isRenewedToken(before: SessionSnapshot, after: SessionSnapshot): boolean {
  if (!before.token || !after.token || before.token === after.token) return false;
  if (before.sessionExpired || after.sessionExpired) return false;
  if (before.user?.id !== after.user?.id) return false;
  const version = tokenClaims(before.token)?.tv;
  return version !== undefined && version === tokenClaims(after.token)?.tv;
}

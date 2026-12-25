import { describe, expect, it } from 'vitest';
import { isRenewedToken, shouldRefreshSession } from './session';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 25);

const jwt = (claims: object) =>
  `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const issued = (msAgo: number, extra: object = {}) =>
  jwt({ iat: (NOW - msAgo) / 1000, tv: 0, ...extra });

describe('shouldRefreshSession', () => {
  it('renews a token more than a day old, or one from the future', () => {
    expect(shouldRefreshSession(issued(DAY + 1000), false, NOW)).toBe(true);
    expect(shouldRefreshSession(issued(200 * DAY), false, NOW)).toBe(true);
    expect(shouldRefreshSession(issued(-1000), false, NOW)).toBe(true);
  });

  it('leaves a newer one alone', () => {
    expect(shouldRefreshSession(issued(0), false, NOW)).toBe(false);
    expect(shouldRefreshSession(issued(DAY), false, NOW)).toBe(false);
  });

  it('asks nothing when signed out, expired or unreadable', () => {
    expect(shouldRefreshSession(null, false, NOW)).toBe(false);
    expect(shouldRefreshSession(issued(2 * DAY), true, NOW)).toBe(false);
    expect(shouldRefreshSession('jwt', false, NOW)).toBe(false);
    expect(shouldRefreshSession('a.%%%.c', false, NOW)).toBe(false);
    expect(shouldRefreshSession(jwt({ tv: 0 }), false, NOW)).toBe(false);
  });

  it('reads base64url claims of any length', () => {
    for (const name of ['a', 'ab', 'abc', 'abcd', '~?>ÿ']) {
      expect(shouldRefreshSession(issued(2 * DAY, { name }), false, NOW)).toBe(true);
    }
  });
});

describe('isRenewedToken', () => {
  const session = (token: string | null, id = 1, sessionExpired = false) => ({
    token,
    user: { id },
    sessionExpired,
  });
  const old = issued(2 * DAY);
  const fresh = issued(0);

  it('is the same session with a new token', () => {
    expect(isRenewedToken(session(old), session(fresh))).toBe(true);
  });

  it('is not a sign-in, a password change or another account', () => {
    expect(isRenewedToken(session(old), session(old))).toBe(false);
    expect(isRenewedToken(session(null), session(fresh))).toBe(false);
    expect(isRenewedToken(session(old), session(null))).toBe(false);
    expect(isRenewedToken(session(old, 1, true), session(fresh))).toBe(false);
    expect(isRenewedToken(session(old), session(fresh, 2))).toBe(false);
    expect(isRenewedToken(session(old), session(issued(0, { tv: 1 })))).toBe(false);
    expect(isRenewedToken(session('one'), session('two'))).toBe(false);
  });
});

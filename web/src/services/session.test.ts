import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const backing = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => backing.get(key) ?? null,
  setItem: (key: string, value: string) => void backing.set(key, value),
  removeItem: (key: string) => void backing.delete(key),
} as Storage;

const { useAuthStore } = await import('@/store/useAuthStore');
const { changePassword, deleteCloudAccount, refreshSessionIfDue } = await import('./session');
const { api } = await import('./api');

const jwt = (daysAgo: number, tv = 0) =>
  `h.${Buffer.from(JSON.stringify({ iat: Math.floor(Date.now() / 1000) - daysAgo * 86400, tv })).toString('base64url')}.s`;
const user = { id: 1, name: 'T', email: 't@example.test' };
const old = jwt(2);
const renewed = jwt(0);

const reply = (status: number, body: unknown) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const server = vi.fn<typeof fetch>();
const session = () => useAuthStore.getState();

/** Another window writing the shared store, without this one hearing of it. */
const otherWindow = (patch: object) => {
  const stored = JSON.parse(backing.get('finio-auth')!);
  backing.set('finio-auth', JSON.stringify({ ...stored, state: { ...stored.state, ...patch } }));
};

/** Answers the refresh only after `meanwhile` has happened. */
const answerAfter = (meanwhile: () => void, status = 200, body: unknown = null) =>
  server.mockImplementation(async () => {
    meanwhile();
    return reply(status, body ?? { token: renewed, user });
  });

beforeEach(() => {
  vi.stubGlobal('fetch', server);
  server.mockReset();
  server.mockImplementation(async () => reply(200, { token: renewed, user }));
  session().clearAuth();
  session().setAuth(old, user);
});
afterEach(() => vi.unstubAllGlobals());

describe('refreshSessionIfDue', () => {
  it('swaps an old token for the new one and touches nothing else', async () => {
    session().setLastBackupAt(1, '2026-12-01T00:00:00.000Z');
    await refreshSessionIfDue();
    const [url, init] = server.mock.calls[0];
    expect(String(url)).toContain('/auth/refresh');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ Authorization: `Bearer ${old}` });
    expect(session()).toMatchObject({
      token: renewed,
      cloudLinked: true,
      lastBackupAt: '2026-12-01T00:00:00.000Z',
      sessionExpired: false,
    });
    expect(JSON.parse(backing.get('finio-auth')!).state.token).toBe(renewed);
  });

  it('asks nothing for a new token, an expired session, signed out or offline', async () => {
    session().setAuth(renewed, user);
    await refreshSessionIfDue();
    session().setAuth(old, user);
    session().markSessionExpired();
    await refreshSessionIfDue();
    session().clearAuth();
    await refreshSessionIfDue();
    session().setAuth(old, user);
    vi.stubGlobal('navigator', { onLine: false });
    await refreshSessionIfDue();
    expect(server).not.toHaveBeenCalled();
  });

  it('asks once at a time', async () => {
    await Promise.all([refreshSessionIfDue(), refreshSessionIfDue()]);
    expect(server).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an older server', 404, { error: 'Route not found.' }],
    ['a server error', 500, 'oops'],
    ['a rate limit', 429, { error: 'Too many requests.' }],
    ['a captive portal', 200, '<html></html>'],
  ])('keeps the session on %s', async (_name, status, body) => {
    server.mockImplementation(async () => reply(status, body));
    await refreshSessionIfDue();
    expect(session()).toMatchObject({ token: old, sessionExpired: false });
  });

  it('keeps the session when there is no answer', async () => {
    server.mockRejectedValue(new TypeError('Failed to fetch'));
    await refreshSessionIfDue();
    expect(session()).toMatchObject({ token: old, sessionExpired: false });
  });

  it('marks the session expired on 401', async () => {
    server.mockImplementation(async () => reply(401, { error: 'Session expired.' }));
    await refreshSessionIfDue();
    expect(session()).toMatchObject({ token: old, sessionExpired: true });
  });

  it('never restores an account signed out meanwhile', async () => {
    answerAfter(() => session().clearAuth());
    await refreshSessionIfDue();
    expect(session()).toMatchObject({ token: null, user: null });
  });

  it('nor one another window signed out', async () => {
    answerAfter(() => otherWindow({ token: null, user: null }));
    await refreshSessionIfDue();
    expect(session()).toMatchObject({ token: null, user: null });
    expect(JSON.parse(backing.get('finio-auth')!).state.token).toBeNull();
  });

  it('never overwrites another account or a newer token, a late 401 included', async () => {
    const other = { id: 2, name: 'U', email: 'u@example.test' };
    answerAfter(() => session().setAuth('theirs', other));
    await refreshSessionIfDue();
    expect(session()).toMatchObject({ token: 'theirs', user: other });

    session().setAuth(old, user);
    const changed = jwt(0, 1);
    answerAfter(() => session().setAuth(changed, user), 401, { error: 'Session expired.' });
    await refreshSessionIfDue();
    expect(session()).toMatchObject({ token: changed, sessionExpired: false });
  });

  it('a late name or password answer never signs a signed-out account back in', () => {
    for (const newPassword of [false, true]) {
      session().setAuth(old, user);
      session().clearAuth();
      session().applyProfileUpdate(old, renewed, user, newPassword);
      expect(session()).toMatchObject({ token: null, user: null });

      session().setAuth(old, user);
      otherWindow({ token: null, user: null });
      session().applyProfileUpdate(old, renewed, user, newPassword);
      expect(session()).toMatchObject({ token: null, user: null });

      session().setAuth('theirs', { id: 2, name: 'U', email: 'u@example.test' });
      session().applyProfileUpdate(old, renewed, user, newPassword);
      expect(session()).toMatchObject({ token: 'theirs', user: { id: 2 } });
      session().clearAuth();
    }
  });

  it('a name answer keeps a newer token; a password answer replaces it', () => {
    const renamed = { ...user, name: 'New' };
    session().setAuth(old, user);
    session().applyProfileUpdate(old, 'named', renamed, false);
    expect(session()).toMatchObject({ token: 'named', user: renamed });

    session().applyProfileUpdate(old, 'stale', renamed, false);
    expect(session().token).toBe('named');

    session().markSessionExpired();
    session().applyProfileUpdate('named', 'stale', renamed, false);
    expect(session()).toMatchObject({ token: 'named', sessionExpired: true });
    session().applyProfileUpdate(old, 'changed', renamed, true);
    expect(session()).toMatchObject({ token: 'changed', sessionExpired: false });
  });

  it('takes up a token another window renewed instead of asking again', async () => {
    otherWindow({ token: renewed });
    await refreshSessionIfDue();
    expect(server).not.toHaveBeenCalled();
    expect(session().token).toBe(renewed);
  });
});

describe('deleteCloudAccount', () => {
  const stopSync = vi.fn(async () => {});
  const other = { id: 2, name: 'U', email: 'u@example.test' };
  beforeEach(() => stopSync.mockClear());

  it('stops sync and signs out of the account it deleted', async () => {
    await deleteCloudAccount(old, user.id, 'pw', stopSync);
    expect(stopSync).toHaveBeenCalledOnce();
    expect(session()).toMatchObject({ token: null, user: null });
  });

  it('leaves a sign-in that replaced it, in this window or another', async () => {
    answerAfter(() => session().setAuth('theirs', other));
    await deleteCloudAccount(old, user.id, 'pw', stopSync);
    expect(session()).toMatchObject({ token: 'theirs', user: other });

    session().setAuth(old, user);
    answerAfter(() => otherWindow({ token: 'theirs', user: other }));
    await deleteCloudAccount(old, user.id, 'pw', stopSync);
    expect(session()).toMatchObject({ token: 'theirs', user: other });
    expect(stopSync).not.toHaveBeenCalled();
  });
});

describe('a 401 on any request', () => {
  it('leaves alone a sign-in another window replaced, even before this one has heard of it', async () => {
    const changed = jwt(0, 1);
    answerAfter(() => otherWindow({ token: changed }), 401, { error: 'Session expired.' });
    await expect(api.getProfile(old)).rejects.toMatchObject({ status: 401 });
    expect(session()).toMatchObject({ token: changed, sessionExpired: false });
    expect(JSON.parse(backing.get('finio-auth')!).state).toMatchObject({
      token: changed,
      sessionExpired: false,
    });
  });

  it('still marks the session it was sent with', async () => {
    server.mockImplementation(async () => reply(401, { error: 'Session expired.' }));
    await expect(api.getProfile(old)).rejects.toMatchObject({ status: 401 });
    expect(session()).toMatchObject({ token: old, sessionExpired: true });
  });
});

describe('changePassword', () => {
  const changed = jwt(0, 1);

  it('does not flash "expired" when another request is turned down meanwhile', async () => {
    const seen: boolean[] = [];
    const stop = useAuthStore.subscribe((state) => seen.push(state.sessionExpired));
    server.mockImplementation(async () => {
      session().markSessionExpired();
      return reply(200, { token: changed, user });
    });
    await changePassword(old, 'before', 'after-it');
    stop();
    expect(seen).not.toContain(true);
    expect(session()).toMatchObject({ token: changed, sessionExpired: false });

    session().markSessionExpired();
    expect(session().sessionExpired).toBe(true);
  });

  it('still marks a session the change itself finds gone, and no other failure', async () => {
    server.mockImplementation(async () => reply(403, { error: 'Current password is incorrect.' }));
    await expect(changePassword(old, 'wrong', 'after-it')).rejects.toThrow('incorrect');
    expect(session()).toMatchObject({ token: old, sessionExpired: false });

    server.mockImplementation(async () => reply(401, { error: 'Session expired.' }));
    await expect(changePassword(old, 'before', 'after-it')).rejects.toThrow('expired');
    expect(session()).toMatchObject({ token: old, sessionExpired: true });
  });
});

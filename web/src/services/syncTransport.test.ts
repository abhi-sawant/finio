import { describe, expect, it, vi } from 'vitest';
import { createSyncTransport } from './syncTransport';

const STATE = {
  keyId: 'k',
  wrappedKey: 'w',
  salt: 's',
  iterations: 1,
  version: 1,
  seq: 0,
  purgedSeq: 0,
  minSchema: 1,
};

function setup(status: number, body: string, token: string | null = 'jwt') {
  const fetch = vi.fn(async () => new Response(body, { status }));
  const unauthorized = vi.fn();
  const transport = createSyncTransport({
    baseUrl: 'http://x',
    token: () => token,
    unauthorized,
    fetch,
  });
  return { transport, fetch, unauthorized };
}

describe('sync transport', () => {
  it('sends the token and returns the answer', async () => {
    const { transport, fetch } = setup(200, JSON.stringify(STATE));
    await expect(transport.getState()).resolves.toEqual(STATE);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://x/sync');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer jwt' });
  });

  it('a 404 on the state is no synced data', async () => {
    await expect(setup(404, '{"error":"x"}').transport.getState()).resolves.toBeNull();
  });

  it('carries the status of a refusal and reports a rejected token', async () => {
    const { transport, unauthorized } = setup(401, '{"error":"Expired"}');
    await expect(transport.getState()).rejects.toMatchObject({ status: 401, message: 'Expired' });
    expect(unauthorized).toHaveBeenCalledWith('jwt');
  });

  it('does not ask without a token', async () => {
    const { transport, fetch } = setup(200, '{}', null);
    await expect(transport.getState()).rejects.toMatchObject({ status: 401 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['<html>Sign in to the Wi-Fi</html>', '{}', '[]', '{"rows":[],"head":1}'])(
    'takes %s for no answer',
    async (body) => {
      const { transport } = setup(200, body);
      for (const call of [
        () => transport.getState(),
        () => transport.pull(0, 0, 10),
        () => transport.deleteState(),
      ]) {
        await expect(call()).rejects.toMatchObject({ name: 'NoAnswerError' });
      }
    },
  );

  it('takes a dead network and an aborted request for no answer', async () => {
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_resolve, reject) =>
        init.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as unknown as typeof fetch;
    const transport = createSyncTransport({
      baseUrl: 'http://x',
      token: () => 'jwt',
      unauthorized: vi.fn(),
      fetch: hang,
    });
    const first = transport.getState();
    transport.abort();
    await expect(first).rejects.toMatchObject({ name: 'NoAnswerError' });
    const timed = createSyncTransport({
      baseUrl: 'http://x',
      token: () => 'jwt',
      unauthorized: vi.fn(),
      fetch: hang,
      timeoutMs: 5,
    });
    await expect(timed.getState()).rejects.toMatchObject({ name: 'NoAnswerError' });
  });

  it('tells a server with sync from one without and from no answer', async () => {
    await expect(setup(200, '{"sync":1}', null).transport.capabilities()).resolves.toBe('yes');
    await expect(setup(404, '', null).transport.capabilities()).resolves.toBe('no');
    await expect(setup(200, '<html/>', null).transport.capabilities()).resolves.toBe('unknown');
    await expect(setup(503, '', null).transport.capabilities()).resolves.toBe('unknown');
  });
});

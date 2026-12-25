/**
 * The sync routes over HTTP (spec/sync.md section 7), as the engine wants them: a refused request
 * throws with its `status`, one that got no answer throws `NoAnswerError`, and a 200 that is not
 * Finio's answer (a captive portal, a misrouted host) counts as no answer.
 */
import type { PullPage, PushAnswer, ServerState, SyncTransport } from '@/sync/engine';
import { NoAnswerError } from '@/sync/controller';
import { ApiError } from './api';

export const SYNC_TIMEOUT_MS = 30_000;

export type Availability = 'yes' | 'no' | 'unknown';

export interface TransportOptions {
  baseUrl: string;
  token(): string | null;
  /** The server rejected the token this request carried. */
  unauthorized(token: string): void;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const numbers = (v: Json, names: string) => names.split(' ').every((n) => Number.isFinite(v[n]));
const strings = (v: Json, names: string) => names.split(' ').every((n) => typeof v[n] === 'string');

const isState = (v: Json) =>
  numbers(v, 'seq purgedSeq minSchema iterations version') && strings(v, 'keyId wrappedKey salt');
const isRow = (v: unknown) =>
  isObject(v) &&
  numbers(v, 'seq') &&
  strings(v, 'rowKey iv ciphertext') &&
  typeof v.deleted === 'boolean';
const isRows = (v: unknown) => Array.isArray(v) && v.every(isRow);

export function createSyncTransport(options: TransportOptions) {
  const { baseUrl, timeoutMs = SYNC_TIMEOUT_MS } = options;
  let cancel = new AbortController();

  async function send(path: string, init: RequestInit, signedIn = true) {
    const token = signedIn ? options.token() : null;
    if (signedIn && !token) throw new ApiError('Not signed in', 401);
    let response: Response;
    let body: unknown;
    // Not `AbortSignal.any`, which older iOS lacks.
    const request = new AbortController();
    const stop = () => request.abort();
    const whole = cancel.signal;
    whole.addEventListener('abort', stop);
    const timer = setTimeout(stop, timeoutMs);
    try {
      response = await (options.fetch ?? fetch)(`${baseUrl}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        // Covers reading the answer too.
        signal: request.signal,
      });
      const text = await response.text();
      try {
        body = JSON.parse(text);
      } catch {
        body = undefined;
      }
    } catch {
      throw new NoAnswerError();
    } finally {
      clearTimeout(timer);
      whole.removeEventListener('abort', stop);
    }
    if (!response.ok) {
      if (response.status === 401 && token) options.unauthorized(token);
      const message = isObject(body) && typeof body.error === 'string' ? body.error : '';
      throw new ApiError(message || `Request failed (${response.status})`, response.status);
    }
    return body;
  }

  async function ask<T>(
    valid: (body: Json) => boolean,
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const body = await send(path, init);
    if (!isObject(body) || !valid(body)) throw new NoAnswerError('Unexpected answer.');
    return body as T;
  }

  const transport: SyncTransport = {
    async getState() {
      try {
        return await ask<ServerState>(isState, '/sync');
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    putState: (body) =>
      ask<ServerState>(isState, '/sync', { method: 'PUT', body: JSON.stringify(body) }),
    async deleteState() {
      await ask((b) => b.success === true, '/sync', { method: 'DELETE' });
    },
    pull: (since, from, limit) =>
      ask<PullPage>(
        (b) =>
          isRows(b.rows) &&
          numbers(b, 'head') &&
          strings(b, 'keyId') &&
          typeof b.hasMore === 'boolean',
        `/sync/rows?since=${since}&from=${from}&limit=${limit}`,
      ),
    push: (body) =>
      ask<PushAnswer>(
        (b) =>
          Array.isArray(b.accepted) &&
          b.accepted.every((a) => isObject(a) && numbers(a, 'seq') && strings(a, 'rowKey')) &&
          isRows(b.conflicts) &&
          numbers(b, 'head'),
        '/sync/rows',
        { method: 'POST', body: JSON.stringify(body) },
      ),
  };

  return {
    ...transport,

    /** `GET /capabilities`: an older server answers 404. */
    async capabilities(): Promise<Availability> {
      try {
        const body = await send('/capabilities', {}, false);
        return isObject(body) && body.sync === 1 ? 'yes' : 'unknown';
      } catch (error) {
        return error instanceof ApiError && error.status === 404 ? 'no' : 'unknown';
      }
    },

    /** Cancels whatever is in the air. */
    abort() {
      cancel.abort();
      cancel = new AbortController();
    },
  };
}

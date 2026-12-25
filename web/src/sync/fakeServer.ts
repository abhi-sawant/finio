/** The server of spec/sync.md section 7, in memory, for tests. It never reads a row's contents. */
import type { KeyUpload, PushBody, ServerRow, ServerState, SyncTransport } from './engine';

export class HttpError extends Error {
  status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

const DAY = 86_400_000;
const TOMBSTONE_DAYS = 180;
const MAX_PAGE_BYTES = 900 * 1024;

type Stored = ServerRow & { updatedAt: number };

interface Copy {
  state: Omit<ServerState, 'bytesUsed'>;
  rows: Map<string, Stored>;
}

const check = (ok: boolean, status = 400) => {
  if (!ok) throw new HttpError(status);
};
const present = (row: Stored): ServerRow => ({
  rowKey: row.rowKey,
  seq: row.seq,
  iv: row.iv,
  ciphertext: row.ciphertext,
  deleted: row.deleted,
});

export class FakeServer {
  copy: Copy | null = null;
  /** Every push as it arrived, for tests that look at batching and order. */
  pushes: PushBody[] = [];
  pageRows: number;
  now: () => number;

  constructor(now: () => number = Date.now, pageRows = 500) {
    this.now = now;
    this.pageRows = pageRows;
  }

  private present(): ServerState {
    const { state, rows } = this.copy!;
    const bytesUsed = [...rows.values()].reduce((n, r) => n + r.ciphertext.length, 0);
    return { ...state, bytesUsed };
  }

  readonly transport: SyncTransport = {
    getState: async () => (this.copy ? this.present() : null),

    putState: async ({ expectedVersion, ...key }: KeyUpload) => {
      check(/^[A-Za-z0-9_-]{16,64}$/.test(key.keyId));
      check(/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{1,200}$/.test(key.wrappedKey));
      check(/^[A-Za-z0-9_-]{16,64}$/.test(key.salt));
      if (expectedVersion === 0) {
        check(!this.copy, 409);
        const state = { ...key, seq: 0, purgedSeq: 0, minSchema: 1, version: 1 };
        this.copy = { state, rows: new Map() };
      } else {
        const state = this.copy?.state;
        check(state?.version === expectedVersion && state.keyId === key.keyId, 409);
        Object.assign(state!, key, { version: expectedVersion + 1 });
      }
      return this.present();
    },

    deleteState: async () => {
      this.copy = null;
    },

    pull: async (since, from, limit) => {
      check(!!this.copy, 404);
      const { state, rows } = this.copy!;
      check(!(from > 0 && from < state.purgedSeq), 410);
      const found = [...rows.values()]
        .filter((r) => r.seq > since && r.seq <= state.seq)
        .sort((a, b) => a.seq - b.seq);
      const max = Math.max(1, Math.min(this.pageRows, limit));
      let count = 0;
      let bytes = 0;
      for (const row of found) {
        bytes += row.ciphertext.length + 150;
        if (count === max || (count > 0 && bytes > MAX_PAGE_BYTES)) break;
        count += 1;
      }
      return {
        rows: found.slice(0, count).map(present),
        head: state.seq,
        hasMore: count < found.length,
        keyId: state.keyId,
      };
    },

    push: async (body) => {
      const size = JSON.stringify(body).length;
      check(size <= 1024 * 1024 && body.rows.length <= 500, 413);
      check(new Set(body.rows.map((r) => r.rowKey)).size === body.rows.length);
      for (const row of body.rows) {
        check(/^[A-Za-z0-9_-]{43}$/.test(row.rowKey) && /^[A-Za-z0-9_-]{16}$/.test(row.iv));
        check(row.ciphertext.length <= 700_000, 413);
      }
      check(!!this.copy, 404);
      const { state, rows } = this.copy!;
      check(state.keyId === body.keyId, 409);
      check(body.schema >= state.minSchema, 426);
      this.pushes.push(body);

      for (const [key, row] of rows) {
        if (!row.deleted || row.updatedAt >= this.now() - TOMBSTONE_DAYS * DAY) continue;
        state.purgedSeq = Math.max(state.purgedSeq, row.seq);
        rows.delete(key);
      }
      const accepted: { rowKey: string; seq: number }[] = [];
      const conflicts: ServerRow[] = [];
      for (const { baseSeq, ...row } of body.rows) {
        const current = rows.get(row.rowKey);
        if (current && current.seq !== baseSeq) {
          conflicts.push(present(current));
          continue;
        }
        state.seq += 1;
        rows.set(row.rowKey, { ...row, seq: state.seq, updatedAt: this.now() });
        accepted.push({ rowKey: row.rowKey, seq: state.seq });
      }
      state.minSchema = Math.max(state.minSchema, body.minSchema ?? 0);
      return { accepted, conflicts, head: state.seq };
    },
  };
}

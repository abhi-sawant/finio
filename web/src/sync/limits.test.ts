import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const routes = readFileSync(new URL('../../../backend/public/index.php', import.meta.url), 'utf8');

describe('server limits', () => {
  // A pull that is refused part-way starts again from the beginning, so one window has to be
  // enough for everything the quota holds. A row is well over 200 bytes; a page is 500 rows.
  it('lets a full pull of a full quota through in one rate window', () => {
    const [, max, window] = routes.match(/\$rl\('sync_pull', (\d+), (\d+)/)!.map(Number);
    const rowsAtQuota = (50 * 1024 * 1024) / 200;
    expect(window).toBe(60);
    expect(max * 500).toBeGreaterThanOrEqual(rowsAtQuota);
  });
});

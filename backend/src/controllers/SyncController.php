<?php
declare(strict_types=1);

namespace Finio\Controllers;

use Finio\Config;
use Finio\Database;
use function Finio\json_ok;
use function Finio\json_error;

/**
 * Sync between one person's devices (spec/sync.md, section 7). The server only holds numbered,
 * encrypted rows: it never sees what is in them.
 */
class SyncController
{
    private const MAX_BODY_BYTES       = 1024 * 1024;
    private const MAX_PUSH_ROWS        = 500;
    private const MAX_CIPHERTEXT       = 700000;
    private const MAX_PAGE_ROWS        = 500;
    private const MAX_PAGE_BYTES       = 900 * 1024;
    private const TOMBSTONE_DAYS       = 180;
    // What a row takes besides its ciphertext. Counted in a page and against the quota, so that
    // millions of tiny rows cannot get past either.
    private const ROW_OVERHEAD         = 150;

    // ── GET /capabilities ─────────────────────────────────────────────────────
    public function capabilities(array $params): void
    {
        // A database that has not had the sync tables added must look like an older server.
        if (!$this->hasTables(Database::connect())) {
            json_error('Route not found.', 404);
        }
        json_ok(['sync' => 1]);
    }

    // ── GET /sync ─────────────────────────────────────────────────────────────
    public function state(array $params): void
    {
        $state = $this->findState($this->db(), $params['auth_user_id']);
        if (!$state) {
            json_error('Sync is not set up.', 404);
        }
        json_ok($this->present($state));
    }

    // ── PUT /sync ─────────────────────────────────────────────────────────────
    /** Creates the server copy (expectedVersion 0) or replaces the wrapped key (compare-and-swap). */
    public function save(array $params): void
    {
        $userId = $params['auth_user_id'];
        $body   = $this->body();

        $keyId      = $this->text($body, 'keyId', '/^[A-Za-z0-9_-]{16,64}\z/');
        $wrappedKey = $this->text($body, 'wrappedKey', '/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{1,200}\z/');
        $salt       = $this->text($body, 'salt', '/^[A-Za-z0-9_-]{16,64}\z/');
        $iterations = $this->number($body, 'iterations', 1, 10000000);
        $expected   = $this->number($body, 'expectedVersion', 0, PHP_INT_MAX);

        $pdo = $this->db();
        $pdo->beginTransaction();

        if ($expected === 0) {
            try {
                $pdo->prepare(
                    'INSERT INTO sync_state (user_id, key_id, wrapped_key, salt, iterations) VALUES (?, ?, ?, ?, ?)'
                )->execute([$userId, $keyId, $wrappedKey, $salt, $iterations]);
            } catch (\PDOException $e) {
                if ($e->getCode() !== '23000') {
                    throw $e;
                }
                json_error('Sync is already set up.', 409);
            }
        } else {
            // One statement, so two devices changing the passphrase cannot both win.
            $stmt = $pdo->prepare(
                'UPDATE sync_state SET wrapped_key = ?, salt = ?, iterations = ?, version = version + 1
                 WHERE user_id = ? AND version = ? AND key_id = ?'
            );
            $stmt->execute([$wrappedKey, $salt, $iterations, $userId, $expected, $keyId]);
            if ($stmt->rowCount() !== 1) {
                json_error('The sync key was changed on another device.', 409);
            }
        }

        // Read before the commit, so the answer is this write and not another device's later one.
        $state = $this->findState($pdo, $userId);
        $pdo->commit();
        json_ok($this->present($state));
    }

    // ── DELETE /sync ──────────────────────────────────────────────────────────
    public function delete(array $params): void
    {
        // The rows go with it (ON DELETE CASCADE).
        $this->db()->prepare('DELETE FROM sync_state WHERE user_id = ?')->execute([$params['auth_user_id']]);
        json_ok(['success' => true]);
    }

    // ── GET /sync/rows?since=&from=&limit= ────────────────────────────────────
    public function pull(array $params): void
    {
        $userId = $params['auth_user_id'];
        $since  = $this->queryNumber('since', 0);
        $from   = $this->queryNumber('from', $since);
        $limit  = max(1, min(self::MAX_PAGE_ROWS, $this->queryNumber('limit', self::MAX_PAGE_ROWS)));

        $pdo = $this->db();
        // One snapshot: head, purged_seq and the rows must agree while another device pushes.
        // Said out loud because a host may default to READ COMMITTED.
        $pdo->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $pdo->beginTransaction();

        $state = $this->findState($pdo, $userId);
        if (!$state) {
            json_error('Sync is not set up.', 404);
        }
        $head = (int)$state['seq'];
        if ($from > 0 && $from < (int)$state['purged_seq']) {
            json_error('Too old to continue. Pull everything again.', 410);
        }

        // Sizes first, so that a page of large rows is never loaded just to be cut.
        $stmt = $pdo->prepare(
            'SELECT seq, LENGTH(ciphertext) AS size FROM sync_rows
             WHERE user_id = ? AND seq > ? AND seq <= ? ORDER BY seq LIMIT ' . ($limit + 1)
        );
        $stmt->execute([$userId, $since, $head]);
        $found = $stmt->fetchAll();

        $count = 0;
        $bytes = 0;
        $last  = $since;
        foreach ($found as $row) {
            $bytes += (int)$row['size'] + self::ROW_OVERHEAD;
            if ($count === $limit || ($count > 0 && $bytes > self::MAX_PAGE_BYTES)) {
                break;
            }
            $count++;
            $last = (int)$row['seq'];
        }

        $rows = [];
        if ($count > 0) {
            $stmt = $pdo->prepare(
                'SELECT row_key, seq, iv, ciphertext, deleted FROM sync_rows
                 WHERE user_id = ? AND seq > ? AND seq <= ? ORDER BY seq'
            );
            $stmt->execute([$userId, $since, $last]);
            $rows = array_map($this->presentRow(...), $stmt->fetchAll());
        }
        $pdo->commit();

        json_ok([
            'rows'    => $rows,
            'head'    => $head,
            'hasMore' => $count < count($found),
            'keyId'   => $state['key_id'],
        ]);
    }

    // ── POST /sync/rows ───────────────────────────────────────────────────────
    /**
     * A row is stored only if the sender last saw the version that is there now (baseSeq).
     * The whole push is one transaction. An error before the commit ends the request, which
     * rolls it back.
     */
    public function push(array $params): void
    {
        $userId = $params['auth_user_id'];
        $body   = $this->body();

        $keyId     = $this->text($body, 'keyId', '/^[A-Za-z0-9_-]{16,64}\z/');
        $schema    = $this->number($body, 'schema', 1, 1000000);
        $minSchema = isset($body['minSchema']) ? $this->number($body, 'minSchema', 1, $schema) : 0;
        $rows      = $this->validRows($body['rows'] ?? null);

        $pdo = $this->db();
        $pdo->beginTransaction();

        // The lock makes pushes of one account take turns, so seq has no gaps or repeats.
        $state = $this->findState($pdo, $userId, true);
        if (!$state) {
            json_error('Sync is not set up.', 404);
        }
        if ($state['key_id'] !== $keyId) {
            json_error('The server copy uses another key.', 409);
        }
        if ($schema < (int)$state['min_schema']) {
            json_error('Update Finio to keep syncing.', 426);
        }

        $seq       = (int)$state['seq'];
        $purgedSeq = (int)$state['purged_seq'];
        $bytesUsed = (int)$state['bytes_used'];

        // Old tombstones first, so the space they took is free for this push. They are removed one
        // key at a time: a ranged delete also locks the gap before the next user's rows, and two
        // users pushing at once could then deadlock.
        $stmt = $pdo->prepare(
            'SELECT row_key, seq, LENGTH(ciphertext) AS size FROM sync_rows WHERE user_id = ? AND deleted = 1
             AND updated_at < DATE_SUB(NOW(), INTERVAL ' . self::TOMBSTONE_DAYS . ' DAY)'
        );
        $stmt->execute([$userId]);
        $drop = $pdo->prepare('DELETE FROM sync_rows WHERE user_id = ? AND row_key = ?');
        foreach ($stmt->fetchAll() as $dead) {
            $drop->execute([$userId, $dead['row_key']]);
            $purgedSeq = max($purgedSeq, (int)$dead['seq']);
            $bytesUsed -= (int)$dead['size'] + self::ROW_OVERHEAD;
        }
        $bytesBefore = $bytesUsed;

        $find = $pdo->prepare(
            'SELECT seq, LENGTH(ciphertext) AS size FROM sync_rows WHERE user_id = ? AND row_key = ?'
        );
        $full = $pdo->prepare(
            'SELECT row_key, seq, iv, ciphertext, deleted FROM sync_rows WHERE user_id = ? AND row_key = ?'
        );
        $write = $pdo->prepare(
            'INSERT INTO sync_rows (user_id, row_key, seq, iv, ciphertext, deleted)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE seq = VALUES(seq), iv = VALUES(iv), ciphertext = VALUES(ciphertext),
                                     deleted = VALUES(deleted), updated_at = NOW()'
        );

        $accepted  = [];
        $conflicts = [];
        foreach ($rows as $row) {
            $find->execute([$userId, $row['rowKey']]);
            $current = $find->fetch();

            // Not there at all: new, or its tombstone was purged.
            if ($current && (int)$current['seq'] !== $row['baseSeq']) {
                $full->execute([$userId, $row['rowKey']]);
                $conflicts[] = $this->presentRow($full->fetch());
                continue;
            }

            $seq++;
            $write->execute([$userId, $row['rowKey'], $seq, $row['iv'], $row['ciphertext'], (int)$row['deleted']]);
            $bytesUsed += strlen($row['ciphertext']) - ($current ? (int)$current['size'] : -self::ROW_OVERHEAD);
            $accepted[] = ['rowKey' => $row['rowKey'], 'seq' => $seq];
        }

        // A push that only shrinks the copy still gets through when the quota has been lowered.
        $quotaMb = (int)Config::get('sync_quota_mb', 50);
        if ($bytesUsed > $quotaMb * 1024 * 1024 && $bytesUsed > $bytesBefore) {
            json_error("Sync storage is full ({$quotaMb} MB).", 413);
        }

        $pdo->prepare(
            'UPDATE sync_state SET seq = ?, purged_seq = ?, bytes_used = ?, min_schema = GREATEST(min_schema, ?)
             WHERE user_id = ?'
        )->execute([$seq, $purgedSeq, $bytesUsed, $minSchema, $userId]);
        $pdo->commit();

        json_ok(['accepted' => $accepted, 'conflicts' => $conflicts, 'head' => $seq]);
    }

    // ── Database helpers ──────────────────────────────────────────────────────

    private function hasTables(\PDO $pdo): bool
    {
        try {
            $pdo->query('SELECT 1 FROM sync_state, sync_rows LIMIT 0');
            return true;
        } catch (\PDOException) {
            return false;
        }
    }

    private function db(): \PDO
    {
        $pdo = Database::connect();
        if (!$this->hasTables($pdo)) {
            json_error('Sync is not available on this server.', 503);
        }
        return $pdo;
    }

    private function findState(\PDO $pdo, int $userId, bool $lock = false): array|false
    {
        $stmt = $pdo->prepare('SELECT * FROM sync_state WHERE user_id = ?' . ($lock ? ' FOR UPDATE' : ''));
        $stmt->execute([$userId]);
        return $stmt->fetch();
    }

    private function present(array $state): array
    {
        return [
            'seq'        => (int)$state['seq'],
            'purgedSeq'  => (int)$state['purged_seq'],
            'minSchema'  => (int)$state['min_schema'],
            'bytesUsed'  => (int)$state['bytes_used'],
            'keyId'      => $state['key_id'],
            'wrappedKey' => $state['wrapped_key'],
            'salt'       => $state['salt'],
            'iterations' => (int)$state['iterations'],
            'version'    => (int)$state['version'],
        ];
    }

    private function presentRow(array $row): array
    {
        return [
            'rowKey'     => $row['row_key'],
            'seq'        => (int)$row['seq'],
            'iv'         => $row['iv'],
            'ciphertext' => $row['ciphertext'],
            'deleted'    => (bool)$row['deleted'],
        ];
    }

    // ── Input helpers ─────────────────────────────────────────────────────────

    /** The JSON body, refused above 1 MB by its header and again by what was actually read. */
    private function body(): array
    {
        if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > self::MAX_BODY_BYTES) {
            json_error('Request is too large.', 413);
        }
        $raw = (string)file_get_contents('php://input', false, null, 0, self::MAX_BODY_BYTES + 1);
        if (strlen($raw) > self::MAX_BODY_BYTES) {
            json_error('Request is too large.', 413);
        }
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            json_error('Invalid JSON body.');
        }
        return $data;
    }

    private function text(array $body, string $key, string $pattern): string
    {
        $value = $body[$key] ?? null;
        if (!is_string($value) || !preg_match($pattern, $value)) {
            json_error("Invalid {$key}.");
        }
        return $value;
    }

    private function number(array $body, string $key, int $min, int $max): int
    {
        $value = $body[$key] ?? null;
        if (!is_int($value) || $value < $min || $value > $max) {
            json_error("Invalid {$key}.");
        }
        return $value;
    }

    private function queryNumber(string $key, int $default): int
    {
        $value = $_GET[$key] ?? null;
        if ($value === null) {
            return $default;
        }
        if (!is_string($value) || !preg_match('/^\d{1,18}\z/', $value)) {
            json_error("Invalid {$key}.");
        }
        return (int)$value;
    }

    /** Checks every row before any is written. */
    private function validRows(mixed $rows): array
    {
        if (!is_array($rows) || !array_is_list($rows)) {
            json_error('Invalid rows.');
        }
        if (count($rows) > self::MAX_PUSH_ROWS) {
            json_error('Too many rows in one push.', 413);
        }

        $seen = [];
        foreach ($rows as $row) {
            if (!is_array($row) || !is_bool($row['deleted'] ?? null)) {
                json_error('Invalid rows.');
            }
            $key = $this->text($row, 'rowKey', '/^[A-Za-z0-9_-]{43}\z/');
            $this->number($row, 'baseSeq', 0, PHP_INT_MAX);
            $this->text($row, 'iv', '/^[A-Za-z0-9_-]{16}\z/');
            if (is_string($row['ciphertext'] ?? null) && strlen($row['ciphertext']) > self::MAX_CIPHERTEXT) {
                json_error('A row is too large to sync.', 413);
            }
            $this->text($row, 'ciphertext', '/^[A-Za-z0-9_-]+\z/');
            if (isset($seen[$key])) {
                json_error('The same row is in the push twice.');
            }
            $seen[$key] = true;
        }
        return $rows;
    }
}

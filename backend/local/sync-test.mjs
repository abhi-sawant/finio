// Exercises the sync routes (spec/sync.md, section 7) against the local backend.
//
//   node backend/local/sync-test.mjs
//
// Needs setup.ps1 to have been run, with Apache and MySQL up. It makes throwaway users and deletes
// them, and reaches into the local database and rate-limit folder to set up cases that would
// otherwise take days (old tombstones, a full quota). It refuses any server that is not this machine.
// FINIO_API_URL and FINIO_XAMPP override the defaults.
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = (process.env.FINIO_API_URL ?? 'http://localhost/finio-api').replace(/\/$/, '')
const XAMPP = process.env.FINIO_XAMPP ?? 'C:/xampp'
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
if (!LOCAL_HOSTS.includes(new URL(BASE).hostname)) {
  console.error(`Refusing to run against ${BASE}: this test only ever talks to localhost.`)
  process.exit(2)
}

const backend = fileURLToPath(new URL('..', import.meta.url))
const data = join(XAMPP, 'finio-local')
const mysqlExe = join(XAMPP, 'mysql/bin/mysql.exe')
const sql = (query, db = 'finio_local') =>
  execFileSync(mysqlExe, ['-uroot', '-N', '-B', ...(db ? [db] : [])], { input: query }).toString().trim()

let passed = 0
const failures = []
function check(name, ok, detail) {
  if (ok) passed++
  else failures.push(name)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` -> ${JSON.stringify(detail).slice(0, 300)}`}`)
}
const section = (name) => console.log(`\n# ${name}`)

// ── Rate-limit counters ──────────────────────────────────────────────────────
// Named as RateLimiter.php names them. Only this run's users, and this machine's address.
const limitFile = (bucket, client) =>
  join(data, 'ratelimit', `${bucket}_${createHash('sha256').update(client).digest('hex')}.json`)
const clear = (buckets, client) => buckets.forEach((b) => rmSync(limitFile(b, client), { force: true }))
const SYNC_BUCKETS = ['sync_get', 'sync_put', 'sync_delete', 'sync_pull', 'sync_push']
function clearIp() {
  for (const ip of ['ip:127.0.0.1', 'ip:::1']) clear(['auth_register', 'auth_verify_otp', 'sync_capabilities'], ip)
}

// ── HTTP ─────────────────────────────────────────────────────────────────────
async function call(method, path, { user, body, raw, base = BASE, keepLimits = false } = {}) {
  if (user && !keepLimits && base === BASE) clear(SYNC_BUCKETS, `user:${user.id}`)
  const headers = { 'Content-Type': 'application/json' }
  if (user) headers.Authorization = `Bearer ${user.token}`
  const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body))
  const res = await fetch(base + path, { method, headers, body: payload, redirect: 'error', duplex: 'half' })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* left null: every answer should be JSON, and the checks will show it */
  }
  return { status: res.status, json, text, headers: res.headers }
}

async function createUser(label, { base = BASE, mailLog = join(data, 'mail.log') } = {}) {
  clearIp()
  const email = `sync-test-${label}-${Date.now()}-${randomBytes(3).toString('hex')}@example.test`
  const password = randomBytes(12).toString('hex')
  const reg = await call('POST', '/auth/register', { base, body: { name: `Sync ${label}`, email, password } })
  if (reg.status !== 201) throw new Error(`register failed: ${reg.status} ${reg.text}`)
  const entry = readFileSync(mailLog, 'utf8').split(`<${email}>`).pop()
  const otp = entry.match(/^\s*(\d{6})\s*$/m)?.[1]
  const ver = await call('POST', '/auth/verify-otp', { base, body: { email, otp, password } })
  if (ver.status !== 200) throw new Error(`verify failed: ${ver.status} ${ver.text}`)
  return { id: ver.json.user.id, token: ver.json.token, password, base }
}

// ── Sync helpers ─────────────────────────────────────────────────────────────
const b64 = (bytes) => randomBytes(bytes).toString('base64url')
const rowKey = () => b64(32)
const makeRow = (over = {}) => ({ rowKey: rowKey(), baseSeq: 0, iv: b64(12), ciphertext: b64(60), deleted: false, ...over })
const big = (length) => 'A'.repeat(length)
const newKey = () => ({ keyId: b64(16), wrappedKey: `${b64(12)}.${b64(48)}`, salt: b64(16), iterations: 600000 })

const getState = (user) => call('GET', '/sync', { user, base: user.base })
const put = (user, key, expectedVersion) => call('PUT', '/sync', { user, base: user.base, body: { ...key, expectedVersion } })
const push = (user, keyId, rows, extra = {}) =>
  call('POST', '/sync/rows', { user, base: user.base, body: { keyId, schema: 1, rows, ...extra } })
const pull = (user, query) => call('GET', `/sync/rows?${query}`, { user, base: user.base })

async function pullAll(user, limit = 500) {
  const rows = []
  const pages = []
  let since = 0
  for (;;) {
    const res = await pull(user, `since=${since}&from=0&limit=${limit}`)
    if (res.status !== 200) throw new Error(`pull failed: ${res.status} ${res.text}`)
    pages.push(res.json)
    rows.push(...res.json.rows)
    if (!res.json.hasMore) return { rows, pages, head: res.json.head }
    since = res.json.rows.at(-1).seq
  }
}
const storedBytes = (user) => Number(sql(`SELECT COALESCE(SUM(LENGTH(ciphertext)),0) FROM sync_rows WHERE user_id=${user.id}`))
const charged = (user) => storedBytes(user) + 150 * count('sync_rows', user)
const count = (table, user) => Number(sql(`SELECT COUNT(*) FROM ${table} WHERE user_id=${user.id}`))

// ─────────────────────────────────────────────────────────────────────────────
async function mainTests() {
  console.log(`API ${BASE}, max_allowed_packet ${sql('SELECT @@max_allowed_packet')}`)

  section('capabilities and sign-in')
  clearIp()
  const caps = await call('GET', '/capabilities')
  check('GET /capabilities is public and says sync 1', caps.status === 200 && caps.json?.sync === 1, caps.text)
  for (const [method, path] of [['GET', '/sync'], ['PUT', '/sync'], ['DELETE', '/sync'], ['GET', '/sync/rows'], ['POST', '/sync/rows']]) {
    const res = await call(method, path)
    check(`${method} ${path} without a token is 401`, res.status === 401, res.text)
  }
  const a = await createUser('a')
  const b = await createUser('b')

  section('set-up and compare-and-swap')
  const key = newKey()
  check('GET /sync before set-up is 404', (await getState(a)).status === 404)
  check('pull before set-up is 404', (await pull(a, 'since=0')).status === 404)
  check('push before set-up is 404', (await push(a, key.keyId, [makeRow()])).status === 404)
  check('PUT expectedVersion 1 with nothing there is 409', (await put(a, key, 1)).status === 409)
  for (const [name, bad] of [
    ['keyId', { keyId: 'short' }],
    ['wrappedKey', { wrappedKey: 'nodot' }],
    ['salt', { salt: 5 }],
    ['iterations', { iterations: '600000' }],
  ]) {
    check(`PUT with a bad ${name} is 400`, (await put(a, { ...key, ...bad }, 0)).status === 400)
  }
  const created = await put(a, key, 0)
  check(
    'PUT expectedVersion 0 creates version 1',
    created.status === 200 && created.json.version === 1 && created.json.seq === 0 && created.json.purgedSeq === 0 &&
      created.json.bytesUsed === 0 && created.json.minSchema === 1 && created.json.keyId === key.keyId &&
      created.json.wrappedKey === key.wrappedKey && created.json.salt === key.salt && created.json.iterations === 600000,
    created.json,
  )
  check('GET /sync returns the same state', (await getState(a)).text === created.text)
  check('creating again is 409', (await put(a, newKey(), 0)).status === 409)
  const rewrapped = { ...newKey(), keyId: key.keyId }
  const changed = await put(a, rewrapped, 1)
  check('PUT with the current version rewraps the key', changed.status === 200 && changed.json.version === 2 && changed.json.wrappedKey === rewrapped.wrappedKey, changed.text)
  check('PUT with a stale version is 409', (await put(a, rewrapped, 1)).status === 409)
  check('PUT with another keyId is 409', (await put(a, newKey(), 2)).status === 409)
  const swapped = key.keyId.replace(/[a-z]/gi, (ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()))
  check('a keyId differing only in case is another key', (await put(a, { ...rewrapped, keyId: swapped }, 2)).status === 409)
  const racing = await Promise.all(Array.from({ length: 6 }, () => put(a, { ...newKey(), keyId: key.keyId }, 2)))
  check('of 6 concurrent rewraps exactly one wins', racing.filter((r) => r.status === 200).length === 1 && racing.filter((r) => r.status === 409).length === 5, racing.map((r) => r.status))
  check('version moved once', (await getState(a)).json.version === 3)

  section('push, conflicts')
  const first = [makeRow(), makeRow(), makeRow()]
  const p1 = await push(a, key.keyId, first)
  check('new rows are accepted with seq 1..3', p1.status === 200 && p1.json.accepted.map((r) => r.seq).join() === '1,2,3' && p1.json.head === 3 && p1.json.conflicts.length === 0, p1.text)
  const stale = await push(a, key.keyId, [{ ...first[0], baseSeq: 0, ciphertext: b64(30) }, makeRow()])
  const c = stale.json.conflicts[0]
  check('a stale baseSeq conflicts and the rest of the push is accepted', stale.status === 200 && stale.json.accepted.length === 1 && stale.json.accepted[0].seq === 4, stale.text)
  check(
    'the conflict carries the current row',
    stale.json.conflicts.length === 1 && c.rowKey === first[0].rowKey && c.seq === 1 && c.iv === first[0].iv && c.ciphertext === first[0].ciphertext && c.deleted === false,
    c,
  )
  const updated = await push(a, key.keyId, [{ ...first[0], baseSeq: 1, ciphertext: b64(90) }])
  check('the right baseSeq updates the row', updated.json.accepted[0]?.seq === 5, updated.text)
  const removed = await push(a, key.keyId, [{ ...first[1], baseSeq: 2, deleted: true }])
  check('a tombstone is accepted', removed.json.accepted[0]?.seq === 6, removed.text)
  const overDeleted = await push(a, key.keyId, [{ ...first[1], baseSeq: 2 }])
  check('a conflict with a tombstone says deleted', overDeleted.json.conflicts[0]?.deleted === true && overDeleted.json.accepted.length === 0, overDeleted.text)
  const absent = await push(a, key.keyId, [makeRow({ baseSeq: 999 })])
  check('a row that is not there is accepted whatever its baseSeq', absent.json.accepted[0]?.seq === 7, absent.text)
  check('another keyId is 409', (await push(a, b64(16), [makeRow()])).status === 409)
  check('an empty push changes nothing', (await push(a, key.keyId, [])).json.head === 7)
  check('bytesUsed is the ciphertext plus 150 a row', (await getState(a)).json.bytesUsed === charged(a))

  section('bad input and size caps')
  const before = (await getState(a)).text
  for (const [name, rows] of [
    ['a short rowKey', [makeRow(), makeRow({ rowKey: 'abc' })]],
    ['a rowKey with a trailing newline', [makeRow({ rowKey: `${rowKey()}\n` })]],
    ['a negative baseSeq', [makeRow({ baseSeq: -1 })]],
    ['a bad iv', [makeRow({ iv: 'x' })]],
    ['an empty ciphertext', [makeRow({ ciphertext: '' })]],
    ['deleted as a number', [makeRow({ deleted: 1 })]],
    ['a row twice', ((r) => [r, r])(makeRow())],
    ['rows that are not a list', { a: makeRow() }],
  ]) {
    const res = await push(a, key.keyId, rows)
    check(`${name} is 400`, res.status === 400, res.text)
  }
  check('schema missing is 400', (await call('POST', '/sync/rows', { user: a, body: { keyId: key.keyId, rows: [] } })).status === 400)
  check('invalid JSON is 400', (await call('POST', '/sync/rows', { user: a, raw: '{nope' })).status === 400)
  check('a scalar body is 400', (await call('POST', '/sync/rows', { user: a, raw: '5' })).status === 400)
  check('501 rows is 413', (await push(a, key.keyId, Array.from({ length: 501 }, () => makeRow()))).status === 413)
  check('700,001 characters of ciphertext is 413', (await push(a, key.keyId, [makeRow({ ciphertext: big(700001) })])).status === 413)
  const huge = JSON.stringify({ keyId: key.keyId, schema: 1, rows: [makeRow({ ciphertext: big(600000) }), makeRow({ ciphertext: big(600000) })] })
  check('a body over 1 MB is 413', (await call('POST', '/sync/rows', { user: a, raw: huge })).status === 413)
  const chunked = await call('POST', '/sync/rows', { user: a, raw: new Blob([huge]).stream() })
  check('a chunked body over 1 MB (no Content-Length) is 413', chunked.status === 413, chunked.text.slice(0, 200))
  check('PUT with a body over 1 MB is 413', (await call('PUT', '/sync', { user: a, raw: huge })).status === 413)
  check('none of that changed anything', (await getState(a)).text === before)

  const largest = makeRow({ ciphertext: big(700000) })
  const l = await push(a, key.keyId, [largest])
  check('a 700,000 character row is stored (1 MB max_allowed_packet)', l.status === 200 && l.json.accepted.length === 1, l.text.slice(0, 300))
  const readBack = await pull(a, `since=${l.json.head - 1}`)
  check('and read back whole', readBack.json?.rows[0]?.ciphertext === largest.ciphertext, readBack.text.slice(0, 200))
  const many = await push(a, key.keyId, Array.from({ length: 500 }, () => makeRow()))
  check('500 rows in one push are accepted', many.status === 200 && many.json.accepted.length === 500, many.text.slice(0, 200))

  section('paging')
  const all = await pullAll(a, 100)
  const seqs = all.rows.map((r) => r.seq)
  check('pages ascend with no row twice', seqs.every((s, i) => i === 0 || s > seqs[i - 1]))
  check('every stored row arrives', all.rows.length === count('sync_rows', a), [all.rows.length, count('sync_rows', a)])
  check('no page is over the limit', all.pages.every((p) => p.rows.length <= 100) && all.pages.length >= 6)
  check('every page has head and keyId', all.pages.every((p) => p.head === all.head && p.keyId === key.keyId))
  const clamped = await pull(a, 'since=0&limit=100000')
  check('limit is capped at 500', clamped.json.rows.length <= 500 && clamped.json.hasMore === true, clamped.json.rows.length)
  const exact = await pull(a, `since=${all.head - 3}&limit=3`)
  check('exactly limit rows left means hasMore false', exact.json.rows.length === 3 && exact.json.hasMore === false, exact.json.hasMore)
  const none = await pull(a, `since=${all.head}`)
  check('since = head returns nothing', none.json.rows.length === 0 && none.json.hasMore === false && none.json.head === all.head)
  for (const q of ['since=-1', 'since=abc', 'from=1.5', 'limit[]=1']) {
    check(`?${q} is 400`, (await pull(a, q)).status === 400)
  }
  const half = [makeRow({ ciphertext: big(500000) }), makeRow({ ciphertext: big(500000) })]
  await push(a, key.keyId, [half[0]])
  const h = await push(a, key.keyId, [half[1]])
  const page = await pull(a, `since=${h.json.head - 2}`)
  check('a page stops near 900 KB', page.json.rows.length === 1 && page.json.hasMore === true, [page.json.rows.length, page.json.hasMore])
  const rest = await pull(a, `since=${page.json.rows[0].seq}&from=0`)
  check('and the next page has the rest', rest.json.rows.length === 1 && rest.json.rows[0].rowKey === half[1].rowKey && rest.json.hasMore === false)

  const p = await pull(a, 'since=0&limit=2')
  const moved = p.json.rows[0]
  await push(a, key.keyId, [{ rowKey: moved.rowKey, baseSeq: moved.seq, iv: b64(12), ciphertext: b64(40), deleted: false }])
  const after = await pull(a, `since=${p.json.head}&from=0`)
  check('a row changed during a paged pull comes again at its new seq', after.json.rows.length === 1 && after.json.rows[0].rowKey === moved.rowKey && after.json.rows[0].seq === after.json.head)

  section('schema gate')
  const raise = await push(a, key.keyId, [], { schema: 3, minSchema: 3 })
  check('minSchema raises the minimum', raise.status === 200 && (await getState(a)).json.minSchema === 3, raise.text)
  check('an older schema push is 426', (await push(a, key.keyId, [makeRow()])).status === 426)
  await push(a, key.keyId, [], { schema: 3, minSchema: 2 })
  check('minSchema never goes down', (await getState(a)).json.minSchema === 3)
  check('minSchema above the sender schema is 400', (await push(a, key.keyId, [], { schema: 3, minSchema: 4 })).status === 400)
  sql(`UPDATE sync_state SET min_schema=1 WHERE user_id=${a.id}`)

  section('tombstone purge and 410')
  const [oldDead, youngDead, oldLive] = [makeRow({ deleted: true }), makeRow({ deleted: true }), makeRow()]
  const t = await push(a, key.keyId, [oldDead, youngDead, oldLive])
  const [deadSeq, youngSeq, liveSeq] = t.json.accepted.map((r) => r.seq)
  const age = (seq, days) => sql(`UPDATE sync_rows SET updated_at=DATE_SUB(NOW(), INTERVAL ${days} DAY) WHERE user_id=${a.id} AND seq=${seq}`)
  age(deadSeq, 181)
  age(youngSeq, 179)
  age(liveSeq, 400)
  check('nothing is purged before a push', (await getState(a)).json.purgedSeq === 0)
  await push(a, key.keyId, [makeRow()])
  const purged = (await getState(a)).json
  check('a push purges the 181-day tombstone and raises purgedSeq', purged.purgedSeq === deadSeq, [purged.purgedSeq, deadSeq])
  const left = (await pullAll(a)).rows.map((r) => r.seq)
  check('the younger tombstone and the old live row stay', !left.includes(deadSeq) && left.includes(youngSeq) && left.includes(liveSeq))
  check('bytesUsed drops with the purge', purged.bytesUsed === charged(a), [purged.bytesUsed, charged(a)])
  check('from below purgedSeq is 410', (await pull(a, `since=${deadSeq - 1}&from=${deadSeq - 1}`)).status === 410)
  check('later pages of that pull are 410 too', (await pull(a, `since=${youngSeq}&from=${deadSeq - 1}`)).status === 410)
  check('without from, since counts as from', (await pull(a, `since=${deadSeq - 1}`)).status === 410)
  check('from = purgedSeq is served', (await pull(a, `since=${deadSeq}&from=${deadSeq}`)).status === 200)
  check('a pull that began at 0 is never 410', (await pull(a, 'since=1&from=0')).status === 200)
  const revived = await push(a, key.keyId, [{ ...oldDead, baseSeq: deadSeq, deleted: false }])
  check('a row whose tombstone was purged is accepted', revived.json.accepted.length === 1, revived.text)

  section('concurrent pushes')
  const startSeq = (await getState(a)).json.seq
  const batches = await Promise.all(Array.from({ length: 10 }, () => push(a, key.keyId, Array.from({ length: 25 }, () => makeRow()))))
  const got = batches.flatMap((r) => r.json?.accepted?.map((x) => x.seq) ?? []).sort((x, y) => x - y)
  check('10 pushes at once all succeed', batches.every((r) => r.status === 200), batches.map((r) => r.status))
  check('their seqs are 250 numbers with no gap or repeat', got.length === 250 && got.every((s, i) => s === startSeq + 1 + i), got.length)
  check('head is the last of them', (await getState(a)).json.seq === startSeq + 250)
  const shared = makeRow()
  const s1 = await push(a, key.keyId, [shared])
  const base = s1.json.accepted[0].seq
  const fight = await Promise.all(Array.from({ length: 8 }, () => push(a, key.keyId, [{ ...shared, baseSeq: base, ciphertext: b64(50) }])))
  check(
    'of 8 writes to one row exactly one is accepted and 7 conflict',
    fight.every((r) => r.status === 200) && fight.filter((r) => r.json.accepted.length === 1).length === 1 && fight.filter((r) => r.json.conflicts.length === 1).length === 7,
    fight.map((r) => r.status),
  )
  check('bytesUsed is still exact', (await getState(a)).json.bytesUsed === charged(a))

  section('quota (default 50 MB)')
  const real = storedBytes(a)
  const fill = (bytes) => sql(`UPDATE sync_state SET bytes_used=${bytes} WHERE user_id=${a.id}`)
  const quota = 50 * 1024 * 1024
  fill(quota - 100)
  const full = (await getState(a)).text
  const over = await push(a, key.keyId, [makeRow({ ciphertext: big(1) })])
  check('a tiny row is charged its overhead', over.status === 413, over.text)
  const two = await push(a, key.keyId, [makeRow({ ciphertext: big(1) }), makeRow({ ciphertext: big(1) })])
  check('a push past the quota is 413', two.status === 413, two.text)
  check('and none of it is stored', (await getState(a)).text === full && storedBytes(a) === real)
  fill(quota - 250)
  check('a push that exactly fits is accepted', (await push(a, key.keyId, [makeRow({ ciphertext: big(100) })])).status === 200)
  fill(quota + 1000)
  const shrink = await push(a, key.keyId, [{ ...shared, baseSeq: (await pullAll(a)).rows.find((r) => r.rowKey === shared.rowKey).seq, ciphertext: big(20), deleted: true }])
  check('over quota, a push that shrinks still gets through', shrink.status === 200 && shrink.json.accepted.length === 1, shrink.text)
  fill(charged(a))

  section('first upload of 20,000 rows, on the real limits')
  const big20 = await createUser('first-upload')
  const k20 = newKey()
  await put(big20, k20, 0)
  clear(SYNC_BUCKETS, `user:${big20.id}`)
  const upload = Array.from({ length: 20000 }, () => makeRow({ ciphertext: b64(360) }))
  const answers = []
  // Batched as the web engine does it: at most 500 rows and 900 KB of body.
  for (let start = 0; start < upload.length; ) {
    let end = start
    let bytes = 200
    while (end < upload.length && end - start < 500) {
      bytes += JSON.stringify(upload[end]).length + 1
      if (bytes > 900 * 1024 && end > start) break
      end++
    }
    const res = await call('POST', '/sync/rows', { user: big20, keepLimits: true, body: { keyId: k20.keyId, schema: 1, rows: upload.slice(start, end) } })
    answers.push(res)
    if (res.status !== 200) break
    start = end
  }
  check('every batch is accepted without a 429', answers.every((r) => r.status === 200), [answers.length, answers.at(-1).status, answers.at(-1).text.slice(0, 100)])
  check('20,000 rows are stored', count('sync_rows', big20) === 20000)
  let since = 0
  let got20 = 0
  let pages = 0
  let status = 200
  for (let more = true; more; pages++) {
    const res = await call('GET', `/sync/rows?since=${since}&from=0`, { user: big20, keepLimits: true })
    status = res.status
    if (status !== 200) break
    got20 += res.json.rows.length
    since = res.json.rows.at(-1).seq
    more = res.json.hasMore
  }
  check('and pulled back on the real limits', status === 200 && got20 === 20000, [status, got20, pages])

  section('two users purging at once')
  const c2 = await createUser('neighbour')
  const k2 = newKey()
  await put(c2, k2, 0)
  const neighbours = [[big20, k20], [c2, k2]]
  const results = []
  for (let round = 0; round < 15; round++) {
    for (const [user, k] of neighbours) await push(user, k.keyId, Array.from({ length: 40 }, () => makeRow({ deleted: true })))
    sql(`UPDATE sync_rows SET updated_at=DATE_SUB(NOW(), INTERVAL 181 DAY) WHERE deleted=1 AND user_id IN (${big20.id},${c2.id})`)
    results.push(...(await Promise.all(neighbours.map(([user, k]) => push(user, k.keyId, Array.from({ length: 200 }, () => makeRow()))))))
  }
  check('no push deadlocks', results.every((r) => r.status === 200), results.find((r) => r.status !== 200)?.text)
  check('the purged space is given back', (await getState(c2)).json.bytesUsed === charged(c2))
  for (const [user] of neighbours) {
    await call('DELETE', '/user/me', { user, body: { password: user.password } })
    clear([...SYNC_BUCKETS, 'user_delete'], `user:${user.id}`)
  }

  section('tenant isolation')
  const bKey = newKey()
  check("another user does not see A's state", (await getState(b)).status === 404)
  check("another user cannot push with A's keyId before set-up", (await push(b, key.keyId, [makeRow()])).status === 404)
  const creates = await Promise.all(Array.from({ length: 6 }, () => put(b, bKey, 0)))
  check('of 6 concurrent creates exactly one wins', creates.filter((r) => r.status === 200).length === 1 && creates.filter((r) => r.status === 409).length === 5, creates.map((r) => r.status))
  check("A's keyId is 409 for B", (await push(b, key.keyId, [makeRow()])).status === 409)
  check("B pulls none of A's rows", (await pull(b, 'since=0')).json.rows.length === 0)
  const aBefore = (await getState(a)).text
  const aRow = (await pull(a, 'since=0&limit=1')).json.rows[0]
  const same = await push(b, bKey.keyId, [makeRow({ rowKey: aRow.rowKey })])
  check("the same rowKey is B's own row", same.json.accepted[0]?.seq === 1 && same.json.conflicts.length === 0, same.text)
  check("and leaves A's untouched", (await pull(a, 'since=0&limit=1')).json.rows[0].ciphertext === aRow.ciphertext && (await getState(a)).text === aBefore)

  section('delete the server copy')
  const del = await call('DELETE', '/sync', { user: b })
  check('DELETE /sync answers success', del.status === 200 && del.json.success === true, del.text)
  check('state and rows are gone', (await getState(b)).status === 404 && count('sync_state', b) === 0 && count('sync_rows', b) === 0)
  check('deleting again is still success', (await call('DELETE', '/sync', { user: b })).status === 200)
  check("A's copy is untouched", (await getState(a)).text === aBefore)
  const again = await put(b, newKey(), 0)
  check('it can be set up again from scratch', again.status === 200 && again.json.version === 1 && again.json.seq === 0, again.text)

  section('rate limits')
  const limited = async (name, max, method, path, user) => {
    clear(SYNC_BUCKETS, `user:${user.id}`)
    const statuses = []
    let last
    for (let i = 0; i <= max; i++) {
      last = await call(method, path, { user, keepLimits: true, body: method === 'GET' || method === 'DELETE' ? undefined : {} })
      statuses.push(last.status)
    }
    check(`${name}: request ${max + 1} is 429 with Retry-After`, statuses.slice(0, max).every((s) => s !== 429) && last.status === 429 && Number(last.headers.get('retry-after')) > 0, statuses.slice(-3))
  }
  await limited('GET /sync (30)', 30, 'GET', '/sync', b)
  await limited('PUT /sync (30)', 30, 'PUT', '/sync', b)
  await limited('DELETE /sync (5 an hour)', 5, 'DELETE', '/sync', b)
  await limited('GET /sync/rows (600)', 600, 'GET', '/sync/rows', b)
  await limited('POST /sync/rows (60)', 60, 'POST', '/sync/rows', b)
  clearIp()
  const capStatuses = []
  for (let i = 0; i <= 60; i++) capStatuses.push((await call('GET', '/capabilities')).status)
  check('GET /capabilities (60 per IP): request 61 is 429', capStatuses[59] === 200 && capStatuses[60] === 429, capStatuses.slice(-3))
  clearIp()

  section('account deletion')
  check('A has sync data', count('sync_state', a) === 1 && count('sync_rows', a) > 0)
  const gone = await call('DELETE', '/user/me', { user: a, body: { password: a.password } })
  check('DELETE /user/me succeeds', gone.status === 200, gone.text)
  check('state and rows are cascaded away', count('sync_state', a) === 0 && count('sync_rows', a) === 0)
  check('the old token is refused', (await getState(a)).status === 401)
  await call('DELETE', '/user/me', { user: b, body: { password: b.password } })
  for (const user of [a, b]) clear([...SYNC_BUCKETS, 'user_delete'], `user:${user.id}`)
}

// ─────────────────────────────────────────────────────────────────────────────
// A database without the sync tables, and a configured quota. Both run on a private PHP server with
// its own config and database, so the shared local setup is not touched.
async function privateServerTests() {
  section('database without the sync tables (private server)')
  const dir = mkdtempSync(join(tmpdir(), 'finio-sync-test-')).replaceAll('\\', '/')
  const db = `finio_synctest_${randomBytes(4).toString('hex')}`
  const port = 8700 + Math.floor(Math.random() * 200)
  const base = `http://127.0.0.1:${port}`
  const schema = readFileSync(join(backend, 'schema.sql'), 'utf8')
  const split = schema.indexOf("-- Sync between one person's devices")
  let server
  try {
    mkdirSync(join(dir, 'finio-config'))
    writeFileSync(
      join(dir, 'finio-config/config.php'),
      `<?php return [
        'db' => ['host' => '127.0.0.1', 'name' => '${db}', 'user' => 'root', 'password' => ''],
        'jwt' => ['secret' => '${randomBytes(32).toString('hex')}'],
        'mail' => ['log_file' => '${dir}/mail.log'],
        'backup_dir' => '${dir}/backups', 'rate_limit_dir' => '${dir}/ratelimit',
        'app_url' => '${base}', 'sync_quota_mb' => 1,
      ];`,
    )
    sql(`CREATE DATABASE ${db}`, null)
    sql(schema.slice(0, split), db)
    server = spawn(join(XAMPP, 'php/php.exe'), ['-S', `127.0.0.1:${port}`, join(backend, 'public/index.php')], {
      env: { ...process.env, HOME: dir },
      stdio: 'ignore',
    })
    for (let i = 0; i < 50; i++) {
      if (await fetch(`${base}/nothing`).then(() => true, () => false)) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }

    const user = await createUser('old-db', { base, mailLog: `${dir}/mail.log` })
    const caps = await call('GET', '/capabilities', { base })
    check('/capabilities is 404, as on an older server', caps.status === 404 && caps.json?.error, caps.text)
    for (const [method, path] of [['GET', '/sync'], ['PUT', '/sync'], ['DELETE', '/sync'], ['GET', '/sync/rows'], ['POST', '/sync/rows']]) {
      const body = method === 'PUT' ? { ...newKey(), expectedVersion: 0 } : method === 'POST' ? { keyId: b64(16), schema: 1, rows: [] } : undefined
      const res = await call(method, path, { user, base, body })
      check(`${method} ${path} is a clean 503`, res.status === 503 && res.json?.error, res.text)
    }
    const up = await call('POST', '/backup/upload', { user, base, body: { test: true } })
    check('backups still upload', up.status === 200, up.text)
    const latest = await call('GET', '/backup/latest', { user, base })
    check('and download', latest.status === 200 && latest.json?.test === true, latest.text)

    section('after running the upgrade SQL (sync_quota_mb = 1)')
    sql(schema.slice(split), db)
    check('/capabilities turns on', (await call('GET', '/capabilities', { base })).json?.sync === 1)
    const key = newKey()
    check('sync can be set up', (await put(user, key, 0)).status === 200)
    check('700,000 bytes fit in 1 MB', (await push(user, key.keyId, [makeRow({ ciphertext: big(700000) })])).status === 200)
    const over = await push(user, key.keyId, [makeRow({ ciphertext: big(400000) })])
    check('another 400,000 are 413', over.status === 413, over.text)
    const del = await call('DELETE', '/user/me', { user, base, body: { password: user.password } })
    check('account deletion still works', del.status === 200 && sql('SELECT COUNT(*) FROM sync_rows', db) === '0', del.text)
  } finally {
    server?.kill()
    sql(`DROP DATABASE IF EXISTS ${db}`, null)
    rmSync(dir, { recursive: true, force: true })
  }
}

try {
  await mainTests()
  await privateServerTests()
} catch (error) {
  console.error(error)
  failures.push('the run stopped early')
}
console.log(`\n${passed} passed, ${failures.length} failed${failures.length ? `: ${failures.join('; ')}` : ''}`)
process.exit(failures.length ? 1 : 0)

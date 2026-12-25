// Exercises session renewal (POST /auth/refresh) against the local backend: what it hands out, what
// revokes it, expiry and its rate limit.
//
//   node backend/local/session-test.mjs
//
// Needs setup.ps1 to have been run, with Apache and MySQL up. It makes throwaway users and deletes
// them, and clears its own rate-limit counters. It refuses any server that is not this machine.
// FINIO_API_URL and FINIO_XAMPP override the defaults.
import { execFileSync, spawn } from 'node:child_process'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = (process.env.FINIO_API_URL ?? 'http://localhost/finio-api').replace(/\/$/, '')
const XAMPP = process.env.FINIO_XAMPP ?? 'C:/xampp'
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(BASE).hostname)) {
  console.error(`Refusing to run against ${BASE}: this test only ever talks to localhost.`)
  process.exit(2)
}

const backend = fileURLToPath(new URL('..', import.meta.url))
const data = join(XAMPP, 'finio-local')
const sql = (query, db = 'finio_local') =>
  execFileSync(join(XAMPP, 'mysql/bin/mysql.exe'), ['-uroot', '-N', '-B', ...(db ? [db] : [])], { input: query })
    .toString()
    .trim()

const DAY = 86_400
let passed = 0
const failures = []
function check(name, ok, detail) {
  if (ok) passed++
  else failures.push(name)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || detail === undefined ? '' : ` -> ${JSON.stringify(detail).slice(0, 300)}`}`)
}
const section = (name) => console.log(`\n# ${name}`)

/** Named as RateLimiter.php names them. */
const clear = (bucket, client) =>
  rmSync(join(data, 'ratelimit', `${bucket}_${createHash('sha256').update(client).digest('hex')}.json`), { force: true })
function clearIp() {
  for (const ip of ['ip:127.0.0.1', 'ip:::1']) {
    for (const bucket of ['auth_register', 'auth_verify_otp', 'auth_login', 'auth_forgot_password', 'auth_reset_password']) clear(bucket, ip)
  }
}
const clearUser = (user) => ['auth_refresh', 'user_read', 'user_update', 'user_delete'].forEach((b) => clear(b, `user:${user.id}`))

async function call(method, path, { token, body, base = BASE } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body), redirect: 'error' })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* left null: every answer should be JSON, and the checks will show it */
  }
  return { status: res.status, json, text, headers: res.headers }
}
const refresh = (token, base = BASE) => call('POST', '/auth/refresh', { token, base })
const me = (token, base = BASE) => call('GET', '/user/me', { token, base })

const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url'))
const sign = (payload, secret) => {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const head = `${part({ typ: 'JWT', alg: 'HS256' })}.${part(payload)}`
  return `${head}.${createHmac('sha256', secret).update(head).digest('base64url')}`
}
const lifetimeDays = (token) => (claims(token).exp - claims(token).iat) / DAY
const otpFor = (email, log) => readFileSync(log, 'utf8').split(`<${email}>`).pop().match(/^\s*(\d{6})\s*$/m)?.[1]

async function createUser(label, { base = BASE, mailLog = join(data, 'mail.log') } = {}) {
  clearIp()
  const email = `session-test-${label}-${Date.now()}-${randomBytes(3).toString('hex')}@example.test`
  const password = randomBytes(12).toString('hex')
  const reg = await call('POST', '/auth/register', { base, body: { name: `Session ${label}`, email, password } })
  if (reg.status !== 201) throw new Error(`register failed: ${reg.status} ${reg.text}`)
  const ver = await call('POST', '/auth/verify-otp', { base, body: { email, otp: otpFor(email, mailLog), password } })
  if (ver.status !== 200) throw new Error(`verify failed: ${ver.status} ${ver.json?.error}`)
  return { id: ver.json.user.id, token: ver.json.token, email, password }
}

async function mainTests() {
  console.log(`API ${BASE}`)
  const a = await createUser('a')
  const b = await createUser('b')

  section('renewal')
  check('a sign-in lasts 185 days', lifetimeDays(a.token) === 185, lifetimeDays(a.token))
  await new Promise((resolve) => setTimeout(resolve, 1100))
  const r = await refresh(a.token)
  check('POST /auth/refresh returns a token and the user', r.status === 200 && r.json.user.id === a.id && r.json.user.email === a.email && r.json.user.name === 'Session a', r.status)
  check('the new token is newer, lasts 185 days and keeps tv', claims(r.json.token).iat > claims(a.token).iat && lifetimeDays(r.json.token) === 185 && claims(r.json.token).tv === claims(a.token).tv)
  check('the new token works', (await me(r.json.token)).status === 200)
  check('and the old one still does', (await me(a.token)).status === 200)
  sql(`UPDATE users SET name='Renamed' WHERE id=${a.id}`)
  const renamed = await refresh(a.token)
  check('the answer is built from the database row', renamed.json.user.name === 'Renamed' && claims(renamed.json.token).name === 'Renamed', renamed.json.user)

  section('what cannot be renewed')
  check('no token is 401', (await refresh()).status === 401)
  check('a malformed token is 401', (await refresh('nonsense')).status === 401)
  check('a token signed with another key is 401', (await refresh(sign(claims(a.token), randomBytes(32).toString('hex')))).status === 401)
  check('GET is not a route', (await call('GET', '/auth/refresh', { token: a.token })).status === 404)

  section('password change')
  const newPassword = randomBytes(12).toString('hex')
  const changed = await call('PUT', '/user/me', { token: a.token, body: { current_password: a.password, new_password: newPassword } })
  check('the change succeeds', changed.status === 200, changed.status)
  check('the earlier token cannot be renewed', (await refresh(a.token)).status === 401)
  check('nor the renewed one', (await refresh(r.json.token)).status === 401)
  check("the change's own token can", (await refresh(changed.json.token)).status === 200)

  section('password reset')
  clearIp()
  await call('POST', '/auth/forgot-password', { body: { email: a.email } })
  const reset = await call('POST', '/auth/reset-password', {
    body: { email: a.email, otp: otpFor(a.email, join(data, 'mail.log')), password: randomBytes(12).toString('hex') },
  })
  check('the reset succeeds', reset.status === 200, reset.status)
  check('the token from before it cannot be renewed', (await refresh(changed.json.token)).status === 401)

  section('rate limit (30 an hour per user)')
  clearUser(b)
  const statuses = []
  let last
  for (let i = 0; i <= 30; i++) {
    last = await refresh(b.token)
    statuses.push(last.status)
  }
  check('30 are served', statuses.slice(0, 30).every((s) => s === 200), statuses)
  check('the 31st is 429 with Retry-After', last.status === 429 && Number(last.headers.get('retry-after')) > 0, last.status)
  check('and the session is still good', (await me(b.token)).status === 200)
  const c = await createUser('c')
  check('another user is not limited', (await refresh(c.token)).status === 200)

  section('account deletion')
  clearUser(b)
  for (const user of [b, c]) {
    const gone = await call('DELETE', '/user/me', { token: user.token, body: { password: user.password } })
    check('DELETE /user/me succeeds', gone.status === 200, gone.status)
    check("a deleted account's token cannot be renewed", (await refresh(user.token)).status === 401)
  }
  sql(`DELETE FROM users WHERE id=${a.id}`)
  for (const user of [a, b, c]) clearUser(user)
  clearIp()
}

// Expiry and the config need a secret and settings of their own, so they run on a private PHP server
// with its own database; the shared local setup is not touched.
async function privateServer(config, run) {
  const dir = mkdtempSync(join(tmpdir(), 'finio-session-test-')).replaceAll('\\', '/')
  const db = `finio_sessiontest_${randomBytes(4).toString('hex')}`
  const port = 8900 + Math.floor(Math.random() * 90)
  const base = `http://127.0.0.1:${port}`
  const secret = randomBytes(32).toString('hex')
  let server
  try {
    mkdirSync(join(dir, 'finio-config'))
    writeFileSync(
      join(dir, 'finio-config/config.php'),
      `<?php return [
        'db' => ['host' => '127.0.0.1', 'name' => '${db}', 'user' => 'root', 'password' => ''],
        'jwt' => ['secret' => '${secret}', 'access_expiry' => 60],
        'mail' => ['log_file' => '${dir}/mail.log'],
        'backup_dir' => '${dir}/backups', 'rate_limit_dir' => '${dir}/ratelimit',
        'app_url' => '${base}', ${config}
      ];`,
    )
    sql(`CREATE DATABASE ${db}`, null)
    sql(readFileSync(join(backend, 'schema.sql'), 'utf8'), db)
    server = spawn(join(XAMPP, 'php/php.exe'), ['-S', `127.0.0.1:${port}`, join(backend, 'public/index.php')], {
      env: { ...process.env, HOME: dir },
      stdio: 'ignore',
    })
    for (let i = 0; i < 50; i++) {
      if (await fetch(`${base}/nothing`).then(() => true, () => false)) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    await run(await createUser('private', { base, mailLog: `${dir}/mail.log` }), base, secret)
  } finally {
    server?.kill()
    sql(`DROP DATABASE IF EXISTS ${db}`, null)
    rmSync(dir, { recursive: true, force: true })
  }
}

async function expiryTests() {
  await privateServer('', async (user, base, secret) => {
    section('expiry (private server, its config still has access_expiry = 60)')
    check('access_expiry is no longer read', lifetimeDays(user.token) === 185, lifetimeDays(user.token))
    const now = Math.floor(Date.now() / 1000)
    const at = (iat, exp) => sign({ ...claims(user.token), iat, exp }, secret)
    const expired = at(now - 186 * DAY, now - DAY)
    check('an expired token is refused', (await me(expired, base)).status === 401)
    check('and cannot be renewed', (await refresh(expired, base)).status === 401)
    const nearly = await refresh(at(now - 184 * DAY, now + DAY), base)
    check('one about to expire gets the full 185 days', nearly.status === 200 && claims(nearly.json.token).exp >= now + 185 * DAY, nearly.status)
  })
  await privateServer("'session_idle_days' => 2,", async (user, base) => {
    section('session_idle_days = 2 (private server)')
    check('sets how long a sign-in lasts', lifetimeDays(user.token) === 2, lifetimeDays(user.token))
    const r = await refresh(user.token, base)
    check('and a renewed one', r.status === 200 && lifetimeDays(r.json.token) === 2, r.status)
  })
}

try {
  await mainTests()
  await expiryTests()
} catch (error) {
  console.error(error)
  failures.push('the run stopped early')
}
console.log(`\n${passed} passed, ${failures.length} failed${failures.length ? `: ${failures.join('; ')}` : ''}`)
process.exit(failures.length ? 1 : 0)

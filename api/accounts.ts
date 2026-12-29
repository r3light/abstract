import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const DATA_DIR = path.resolve(process.env.ACCOUNTS_DATA_DIR || '.data')
const DB_PATH = path.join(DATA_DIR, 'accounts.sqlite')
const SECRET_PATH = path.join(DATA_DIR, 'accounts.secret')
const SESSION_COOKIE = 'abs_acct'
const SESSION_TTL_MS = 30 * 24 * 3600_000

export type AccountRole = 'owner' | 'admin' | 'mod' | 'member'
export const STAFF_ROLES: readonly AccountRole[] = ['owner', 'admin']

export function isAdminUser(account: { username: string; role: AccountRole } | null | undefined): boolean {
  return Boolean(account && (account.username.toLowerCase() === 'abstract' || account.role === 'owner' || account.role === 'admin'))
}

export interface AccountRow {
  id: string
  username: string
  displayName: string
  role: AccountRole
  banned: boolean
  createdAt: number
}

let db: DatabaseSync | null = null
let hashSecret: Buffer | null = null

function getSecret(): Buffer {
  if (hashSecret) return hashSecret
  if (process.env.ACCOUNTS_SECRET) {
    hashSecret = Buffer.from(process.env.ACCOUNTS_SECRET)
    return hashSecret
  }
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
  if (!existsSync(SECRET_PATH)) {
    try {
      writeFileSync(SECRET_PATH, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
  }
  hashSecret = Buffer.from(readFileSync(SECRET_PATH, 'utf8').trim(), 'hex')
  return hashSecret
}

export function getAccountsDb(): DatabaseSync {
  if (db) return db
  mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
  db = new DatabaseSync(DB_PATH)
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      banned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS roblox_links (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      account_hash TEXT NOT NULL,
      label_hint TEXT NOT NULL,
      linked_at INTEGER NOT NULL,
      UNIQUE(account_id, account_hash),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS roblox_history (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      place_id TEXT NOT NULL,
      name TEXT NOT NULL,
      creator_name TEXT NOT NULL DEFAULT '',
      icon_url TEXT NOT NULL DEFAULT '',
      played_at INTEGER NOT NULL,
      UNIQUE(account_id, place_id),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS admin_audit (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mod_actions (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      kind TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      expires_at INTEGER,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS ip_bans (
      ip TEXT PRIMARY KEY,
      reason TEXT NOT NULL DEFAULT '',
      actor_name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS site_notices (
      id TEXT PRIMARY KEY,
      message TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `)
  // Safely migrate pre-existing accounts tables that lacked role/banned columns.
  const cols = db.prepare('PRAGMA table_info(accounts)').all() as Array<{ name: string }>
  const names = new Set(cols.map((c) => c.name))
  if (!names.has('role')) db.exec("ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'member'")
  if (!names.has('banned')) db.exec('ALTER TABLE accounts ADD COLUMN banned INTEGER NOT NULL DEFAULT 0')
  if (!names.has('ban_reason')) db.exec("ALTER TABLE accounts ADD COLUMN ban_reason TEXT NOT NULL DEFAULT ''")
  if (!names.has('ban_expires_at')) db.exec('ALTER TABLE accounts ADD COLUMN ban_expires_at INTEGER')
  return db
}

const getDb = getAccountsDb

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders?: Record<string, string>) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  res.end(JSON.stringify(body))
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 8192) throw new Error('Body too large')
    chunks.push(Buffer.from(chunk))
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 32).toString('hex')
  return `${salt}:${derived}`
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hex] = stored.split(':')
  if (!salt || !hex) return false
  const derived = scryptSync(password, salt, 32)
  const expected = Buffer.from(hex, 'hex')
  return derived.length === expected.length && timingSafeEqual(derived, expected)
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function hashRobloxIdentifier(identifier: string): string {
  return createHmac('sha256', getSecret()).update(identifier.trim().toLowerCase()).digest('hex')
}

function maskLabel(raw: string): string {
  const clean = raw.trim()
  if (clean.length <= 3) return `${clean[0] ?? '*'}**`
  return `${clean.slice(0, 2)}${'*'.repeat(Math.min(5, clean.length - 3))}${clean.slice(-1)}`
}

function parseSessionToken(req: IncomingMessage): string | null {
  const match = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([a-f0-9]{64})`).exec(req.headers.cookie || '')
  return match?.[1] ?? null
}

function sessionCookieHeader(token: string, maxAgeSec: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax`
}

export function getSignedInAccount(req: IncomingMessage): AccountRow | null {
  const token = parseSessionToken(req)
  if (!token) return null
  const conn = getDb()
  const row = conn.prepare(`
    SELECT a.id, a.username, a.display_name, a.role, a.banned, a.created_at, s.expires_at
    FROM sessions s JOIN accounts a ON a.id = s.account_id
    WHERE s.token_hash = ?
  `).get(sha256(token)) as { id: string; username: string; display_name: string; role: string; banned: number; created_at: number; expires_at: number } | undefined
  if (!row) return null
  if (row.expires_at < Date.now() || row.banned) {
    conn.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
    return null
  }
  const role = (['owner', 'admin', 'mod', 'member'].includes(row.role) ? row.role : 'member') as AccountRole
  return { id: row.id, username: row.username, displayName: row.display_name, role, banned: Boolean(row.banned), createdAt: row.created_at }
}

function serializeAccount(account: AccountRow) {
  const conn = getDb()
  const links = conn.prepare(`
    SELECT id, account_hash, label_hint, linked_at
    FROM roblox_links WHERE account_id = ? ORDER BY linked_at DESC
  `).all(account.id) as Array<{ id: string; account_hash: string; label_hint: string; linked_at: number }>

  const history = conn.prepare(`
    SELECT place_id, name, creator_name, icon_url, played_at
    FROM roblox_history WHERE account_id = ? ORDER BY played_at DESC LIMIT 30
  `).all(account.id) as Array<{ place_id: string; name: string; creator_name: string; icon_url: string; played_at: number }>

  return {
    account,
    robloxLinks: links.map((l) => ({
      id: l.id,
      hash: l.account_hash,
      hint: l.label_hint,
      linkedAt: l.linked_at,
    })),
    robloxHistory: history.map((h) => ({
      id: h.place_id,
      name: h.name,
      creatorName: h.creator_name,
      iconUrl: h.icon_url,
      playedAt: h.played_at,
    })),
  }
}

export async function handleAccounts(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const pathname = (req.url ?? '/').split('?')[0]
  if (!pathname.startsWith('/api/accounts/')) return false

  try {
    if (pathname === '/api/accounts/me' && req.method === 'GET') {
      const account = getSignedInAccount(req)
      if (!account) {
        sendJson(res, 200, { account: null, robloxLinks: [], robloxHistory: [] })
        return true
      }
      sendJson(res, 200, serializeAccount(account))
      return true
    }

    if (pathname === '/api/accounts/register' && req.method === 'POST') {
      const body = await readBody(req)
      const username = String(body.username ?? '').trim()
      const password = String(body.password ?? '')
      const displayName = String(body.displayName ?? username).trim() || username
      if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) {
        sendJson(res, 400, { error: 'Username must be 3–24 characters (letters, numbers, _.-).' })
        return true
      }
      if (password.length < 6 || password.length > 128) {
        sendJson(res, 400, { error: 'Password must be at least 6 characters.' })
        return true
      }
      const conn = getDb()
      const exists = conn.prepare('SELECT id FROM accounts WHERE username = ?').get(username)
      if (exists) {
        sendJson(res, 409, { error: 'That username is already taken.' })
        return true
      }
      const id = randomBytes(12).toString('hex')
      const now = Date.now()
      const total = (conn.prepare('SELECT COUNT(*) as c FROM accounts').get() as { c: number }).c
      const ownerName = (process.env.OWNER_USERNAME || 'abstract').trim().toLowerCase()
      const role: AccountRole = username.toLowerCase() === ownerName || total === 0 ? 'owner' : 'member'
      conn.prepare('INSERT INTO accounts (id, username, display_name, password_hash, role, banned, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)').run(
        id, username, displayName.slice(0, 32), hashPassword(password), role, now,
      )
      const token = randomBytes(32).toString('hex')
      conn.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(
        sha256(token), id, now + SESSION_TTL_MS,
      )
      sendJson(
        res,
        201,
        serializeAccount({ id, username, displayName: displayName.slice(0, 32), role, banned: false, createdAt: now }),
        { 'Set-Cookie': sessionCookieHeader(token, SESSION_TTL_MS / 1000) },
      )
      return true
    }

    if (pathname === '/api/accounts/login' && req.method === 'POST') {
      const body = await readBody(req)
      const username = String(body.username ?? '').trim()
      const password = String(body.password ?? '')
      const conn = getDb()
      const row = conn.prepare('SELECT id, username, display_name, password_hash, role, banned, created_at FROM accounts WHERE username = ?').get(username) as
        | { id: string; username: string; display_name: string; password_hash: string; role: string; banned: number; created_at: number }
        | undefined
      if (!row || !verifyPassword(password, row.password_hash)) {
        sendJson(res, 401, { error: 'Invalid username or password.' })
        return true
      }
      if (row.banned) {
        sendJson(res, 403, { error: 'This account is banned.' })
        return true
      }
      const token = randomBytes(32).toString('hex')
      conn.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(
        sha256(token), row.id, Date.now() + SESSION_TTL_MS,
      )
      const role = (['owner', 'admin', 'mod', 'member'].includes(row.role) ? row.role : 'member') as AccountRole
      sendJson(
        res,
        200,
        serializeAccount({ id: row.id, username: row.username, displayName: row.display_name, role, banned: false, createdAt: row.created_at }),
        { 'Set-Cookie': sessionCookieHeader(token, SESSION_TTL_MS / 1000) },
      )
      return true
    }

    if (pathname === '/api/accounts/logout' && req.method === 'POST') {
      const token = parseSessionToken(req)
      if (token) getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token))
      sendJson(res, 200, { ok: true }, { 'Set-Cookie': sessionCookieHeader('', 0) })
      return true
    }

    const account = getSignedInAccount(req)
    if (!account) {
      sendJson(res, 401, { error: 'Sign in first.' })
      return true
    }

    if (pathname === '/api/accounts/roblox/link' && req.method === 'POST') {
      const body = await readBody(req)
      const identifier = String(body.identifier ?? '').trim()
      if (!identifier || identifier.length > 64) {
        sendJson(res, 400, { error: 'Enter a Roblox username or user ID.' })
        return true
      }
      if (/WARNING:-DO-NOT-SHARE|\.ROBLOSECURITY/i.test(identifier)) {
        sendJson(res, 400, { error: 'Do not paste cookies or secrets here — only a username or user ID.' })
        return true
      }
      const accountHash = hashRobloxIdentifier(identifier)
      const hint = maskLabel(String(body.label ?? identifier))
      const now = Date.now()
      const conn = getDb()
      conn.prepare(`
        INSERT INTO roblox_links (id, account_id, account_hash, label_hint, linked_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(account_id, account_hash) DO UPDATE SET label_hint = excluded.label_hint, linked_at = excluded.linked_at
      `).run(randomBytes(10).toString('hex'), account.id, accountHash, hint, now)
      sendJson(res, 200, serializeAccount(account))
      return true
    }

    if (pathname.startsWith('/api/accounts/roblox/link/') && req.method === 'DELETE') {
      const linkId = pathname.slice('/api/accounts/roblox/link/'.length).trim()
      if (/^[a-f0-9]{1,32}$/.test(linkId)) {
        getDb().prepare('DELETE FROM roblox_links WHERE id = ? AND account_id = ?').run(linkId, account.id)
      }
      sendJson(res, 200, serializeAccount(account))
      return true
    }

    if (pathname === '/api/accounts/roblox/played' && req.method === 'POST') {
      const body = await readBody(req)
      const placeId = String(body.placeId ?? '').trim()
      const name = String(body.name ?? '').trim().slice(0, 120)
      const creatorName = String(body.creatorName ?? '').trim().slice(0, 80)
      const iconUrl = String(body.iconUrl ?? '').trim()
      const safeIcon = /^https:\/\/[^/]*\.rbxcdn\.com\//i.test(iconUrl) ? iconUrl : ''
      if (!/^[1-9]\d{0,18}$/.test(placeId) || !name) {
        sendJson(res, 400, { error: 'Invalid Roblox game payload.' })
        return true
      }
      const conn = getDb()
      conn.prepare(`
        INSERT INTO roblox_history (id, account_id, place_id, name, creator_name, icon_url, played_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(account_id, place_id) DO UPDATE SET
          name = excluded.name,
          creator_name = excluded.creator_name,
          icon_url = CASE WHEN excluded.icon_url != '' THEN excluded.icon_url ELSE roblox_history.icon_url END,
          played_at = excluded.played_at
      `).run(randomBytes(10).toString('hex'), account.id, placeId, name, creatorName, safeIcon, Date.now())
      conn.prepare(`
        DELETE FROM roblox_history WHERE account_id = ? AND id NOT IN (
          SELECT id FROM roblox_history WHERE account_id = ? ORDER BY played_at DESC LIMIT 50
        )
      `).run(account.id, account.id)
      sendJson(res, 200, serializeAccount(account))
      return true
    }

    sendJson(res, 404, { error: 'Unknown accounts endpoint.' })
    return true
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Account service error.' })
    return true
  }
}

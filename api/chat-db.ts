import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { IncomingMessage, ServerResponse } from 'node:http'

export const SESSION_COOKIE = 'abs_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

export type UserRole = 'owner' | 'admin' | 'mod' | 'user'
export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'invisible'

export interface EquippedCosmetics {
  avatar_decoration: string | null
  profile_effect: string | null
  username_color: string | null
  name_tag: string[]
}

export interface DbUserRow {
  id: string
  username: string
  display_name: string
  password_hash: string
  role: UserRole
  avatar_url: string
  banner_url: string
  bio: string
  pronouns: string
  location: string
  website: string
  status: PresenceStatus
  custom_status: string
  coins: number
  last_daily: string
  created_at: string
  last_seen_at: string
  muted_until: string | null
  banned_reason: string | null
}

let db: DatabaseSync | undefined

export function getChatDb(): DatabaseSync {
  if (db) return db
  const dir = process.env.ABSTRACT_DATA_DIR || path.join(process.cwd(), '.data')
  mkdirSync(dir, { recursive: true })
  const dbPath = process.env.ABSTRACT_DB_PATH || path.join(dir, 'abstract.sqlite')
  const conn = new DatabaseSync(dbPath)
  conn.exec('PRAGMA journal_mode = WAL;')
  conn.exec('PRAGMA foreign_keys = ON;')
  conn.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      avatar_url TEXT NOT NULL DEFAULT '',
      banner_url TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      pronouns TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'online',
      custom_status TEXT NOT NULL DEFAULT '',
      coins INTEGER NOT NULL DEFAULT 500,
      last_daily TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      muted_until TEXT,
      banned_reason TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS channels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      topic TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Chat',
      slowmode_sec INTEGER NOT NULL DEFAULT 0,
      locked INTEGER NOT NULL DEFAULT 0,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      reply_to_id INTEGER,
      edited_at TEXT,
      deleted_at TEXT,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_channel ON messages(channel_id, id DESC);

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS direct_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      second_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      reply_to_id INTEGER,
      edited_at TEXT,
      deleted_at TEXT,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_dm_pair ON direct_messages(first_id, second_id, id DESC);

    CREATE TABLE IF NOT EXISTS dm_reactions (
      message_id INTEGER NOT NULL REFERENCES direct_messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS chat_contacts (
      first_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      second_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      requested_by TEXT NOT NULL,
      accepted INTEGER NOT NULL DEFAULT 0,
      first_blocked INTEGER NOT NULL DEFAULT 0,
      second_blocked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      PRIMARY KEY (first_id, second_id)
    );

    CREATE TABLE IF NOT EXISTS polls (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      options_json TEXT NOT NULL,
      closed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_polls_channel ON polls(channel_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS poll_votes (
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      option_index INTEGER NOT NULL,
      PRIMARY KEY (poll_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS shop_owned (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      purchased_at TEXT NOT NULL,
      PRIMARY KEY (user_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS shop_equipped (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      avatar_decoration TEXT,
      profile_effect TEXT,
      username_color TEXT,
      name_tags_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS opendesk_machines (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      machine_id TEXT NOT NULL,
      host_key TEXT NOT NULL,
      name TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT 'unknown',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_opendesk_user ON opendesk_machines(user_id);
  `)

  const now = new Date().toISOString()
  const seed = conn.prepare(`
    INSERT OR IGNORE INTO channels (id, name, topic, category, slowmode_sec, locked, position, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `)
  seed.run('general', 'general', 'Hang out and chat with everyone', 'Chat', 0, 0, 0, now)
  seed.run('off-topic', 'off-topic', 'Memes, random thoughts, anything goes', 'Chat', 0, 0, 1, now)
  seed.run('projects', 'projects', 'Share what you are building', 'Community', 0, 0, 2, now)
  seed.run('announcements', 'announcements', 'Updates and news from staff', 'Community', 0, 1, 3, now)

  db = conn
  return conn
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${derived}`
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hex] = stored.split(':')
  if (!salt || !hex) return false
  try {
    const derived = scryptSync(password, salt, 64)
    const expected = Buffer.from(hex, 'hex')
    return derived.length === expected.length && timingSafeEqual(derived, expected)
  } catch {
    return false
  }
}

export function newId(): string {
  return randomUUID()
}

export function isStaff(role: string): boolean {
  return role === 'owner' || role === 'admin' || role === 'mod'
}

export function getEquipped(conn: DatabaseSync, userId: string): EquippedCosmetics {
  const row = conn.prepare(
    'SELECT avatar_decoration, profile_effect, username_color, name_tags_json FROM shop_equipped WHERE user_id = ?',
  ).get(userId) as {
    avatar_decoration: string | null
    profile_effect: string | null
    username_color: string | null
    name_tags_json: string
  } | undefined
  if (!row) {
    return { avatar_decoration: null, profile_effect: null, username_color: null, name_tag: [] }
  }
  let nameTag: string[] = []
  try {
    const parsed = JSON.parse(row.name_tags_json)
    if (Array.isArray(parsed)) nameTag = parsed.filter((x): x is string => typeof x === 'string')
  } catch {}
  return {
    avatar_decoration: row.avatar_decoration,
    profile_effect: row.profile_effect,
    username_color: row.username_color,
    name_tag: nameTag,
  }
}

export function parseCookie(req: IncomingMessage, name: string): string | null {
  const raw = req.headers.cookie
  if (!raw) return null
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim())
  }
  return null
}

export function createSession(conn: DatabaseSync, userId: string): string {
  const token = randomBytes(32).toString('hex')
  const now = new Date()
  conn.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now.toISOString(),
    now.getTime() + SESSION_TTL_MS,
  )
  return token
}

export function setSessionCookie(res: ServerResponse, token: string, maxAgeSec = SESSION_TTL_MS / 1000) {
  res.setHeader(
    'set-cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeSec)}`,
  )
}

export function clearSessionCookie(res: ServerResponse) {
  res.setHeader('set-cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`)
}

export function getAuthUser(req: IncomingMessage): DbUserRow | null {
  const token = parseCookie(req, SESSION_COOKIE)
  if (!token) return null
  const conn = getChatDb()
  const row = conn.prepare(`
    SELECT u.*, s.expires_at AS session_expires
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token) as (DbUserRow & { session_expires: number }) | undefined
  if (!row) return null
  if (row.session_expires < Date.now()) {
    conn.prepare('DELETE FROM sessions WHERE token = ?').run(token)
    return null
  }
  if (row.banned_reason) return null
  conn.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), row.id)
  return row
}

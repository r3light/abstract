import type { IncomingMessage, ServerResponse } from 'node:http'
import { MESSAGE_REWARD_COINS } from './chat-catalog.ts'
import {
  clearSessionCookie,
  createSession,
  getAuthUser,
  getChatDb,
  getEquipped,
  hashPassword,
  isStaff,
  newId,
  parseCookie,
  SESSION_COOKIE,
  setSessionCookie,
  verifyPassword,
  type DbUserRow,
} from './chat-db.ts'
import { attachSseClient, broadcast, isUserOnline, sendToUsers, shouldBroadcastTyping } from './chat-events.ts'
import { handleChatExtras } from './chat-extras.ts'
import { fail, json, readJson, safeUrl, samePair, slugifyChannel, str } from './chat-http.ts'
import { serializeChannelMessage, serializeDirectMessage, serializeMe } from './chat-serialize.ts'

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/
const slowmodeTracker = new Map<string, number>()

export async function handleChatApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const pathname = url.pathname
  const method = (req.method ?? 'GET').toUpperCase()
  if (!pathname.startsWith('/chat-api/')) return false

  const conn = getChatDb()

  // Health
  if (pathname === '/chat-api/health' && method === 'GET') {
    const users = (conn.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
    const messages = (conn.prepare('SELECT COUNT(*) AS n FROM messages WHERE deleted_at IS NULL').get() as { n: number }).n
    json(res, 200, { ok: true, engine: 'sqlite', users, messages })
    return true
  }

  // Register
  if (pathname === '/chat-api/register' && method === 'POST') {
    const body = await readJson<{ username?: unknown; password?: unknown; displayName?: unknown }>(req)
    const username = str(body?.username, 32)
    const password = typeof body?.password === 'string' ? body.password : ''
    const displayName = str(body?.displayName, 40) || username
    if (!USERNAME_RE.test(username)) { fail(res, 400, 'Username must be 3–32 chars (letters, numbers, _ . -).'); return true }
    if (password.length < 8 || password.length > 128) { fail(res, 400, 'Password must be 8–128 characters.'); return true }
    if (conn.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE').get(username)) {
      fail(res, 409, 'That username is already taken.'); return true
    }
    const count = (conn.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n
    const role = count === 0 ? 'owner' : 'user'
    const id = newId()
    const now = new Date().toISOString()
    conn.prepare(`
      INSERT INTO users (id, username, display_name, password_hash, role, created_at, last_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, username, displayName, hashPassword(password), role, now, now)
    setSessionCookie(res, createSession(conn, id))
    const user = conn.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as DbUserRow
    json(res, 201, serializeMe(conn, user))
    return true
  }

  // Login
  if (pathname === '/chat-api/login' && method === 'POST') {
    const body = await readJson<{ username?: unknown; password?: unknown }>(req)
    const username = str(body?.username, 32)
    const password = typeof body?.password === 'string' ? body.password : ''
    const user = conn.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username) as DbUserRow | undefined
    if (!user || !verifyPassword(password, user.password_hash)) {
      fail(res, 401, 'Invalid username or password.'); return true
    }
    if (user.banned_reason) {
      fail(res, 403, `Account banned: ${user.banned_reason}`); return true
    }
    conn.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(new Date().toISOString(), user.id)
    setSessionCookie(res, createSession(conn, user.id))
    json(res, 200, serializeMe(conn, user))
    return true
  }

  // Logout
  if (pathname === '/chat-api/logout' && method === 'POST') {
    const token = parseCookie(req, SESSION_COOKIE)
    if (token) conn.prepare('DELETE FROM sessions WHERE token = ?').run(token)
    clearSessionCookie(res)
    json(res, 200, { ok: true })
    return true
  }

  // Require auth for all remaining routes
  const me = getAuthUser(req)
  if (!me) { fail(res, 401, 'Sign in required.'); return true }

  // Profile / Account management
  if (pathname === '/chat-api/me') {
    if (method === 'GET') { json(res, 200, serializeMe(conn, me)); return true }
    if (method === 'PATCH') {
      const b = await readJson<Record<string, unknown>>(req)
      if (!b) { fail(res, 400, 'Invalid request.'); return true }
      const displayName = b.displayName !== undefined ? str(b.displayName, 60) || me.username : me.display_name
      const avatarUrl = b.avatarUrl !== undefined ? safeUrl(b.avatarUrl) : me.avatar_url
      const bannerUrl = b.bannerUrl !== undefined ? safeUrl(b.bannerUrl) : me.banner_url
      const bio = b.bio !== undefined ? str(b.bio, 300) : me.bio
      const pronouns = b.pronouns !== undefined ? str(b.pronouns, 40) : me.pronouns
      const location = b.location !== undefined ? str(b.location, 80) : me.location
      const website = b.website !== undefined ? safeUrl(b.website, 250) : me.website
      const status = b.status !== undefined && ['online', 'idle', 'dnd', 'invisible'].includes(String(b.status))
        ? String(b.status) : me.status
      const customStatus = b.customStatus !== undefined ? str(b.customStatus, 100) : me.custom_status
      conn.prepare(`
        UPDATE users SET display_name = ?, avatar_url = ?, banner_url = ?, bio = ?,
          pronouns = ?, location = ?, website = ?, status = ?, custom_status = ?
        WHERE id = ?
      `).run(displayName, avatarUrl, bannerUrl, bio, pronouns, location, website, status, customStatus, me.id)
      const updated = conn.prepare('SELECT * FROM users WHERE id = ?').get(me.id) as unknown as DbUserRow
      broadcast('profile_update', { userId: me.id, status, customStatus, displayName, avatarUrl })
      json(res, 200, serializeMe(conn, updated))
      return true
    }
    if (method === 'DELETE') {
      conn.prepare('DELETE FROM users WHERE id = ?').run(me.id)
      clearSessionCookie(res)
      json(res, 200, { ok: true })
      return true
    }
  }

  if (pathname === '/chat-api/me/password' && method === 'POST') {
    const body = await readJson<{ currentPassword?: unknown; newPassword?: unknown }>(req)
    const cur = typeof body?.currentPassword === 'string' ? body.currentPassword : ''
    const next = typeof body?.newPassword === 'string' ? body.newPassword : ''
    if (!verifyPassword(cur, me.password_hash)) { fail(res, 403, 'Current password is incorrect.'); return true }
    if (next.length < 8 || next.length > 128) { fail(res, 400, 'New password must be 8–128 characters.'); return true }
    conn.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), me.id)
    json(res, 200, { ok: true })
    return true
  }

  // Real-time SSE events
  if (pathname === '/chat-api/events' && method === 'GET') {
    attachSseClient(me.id, me.username, res)
    return true
  }

  // Channels
  if (pathname === '/chat-api/channels') {
    if (method === 'GET') {
      const rows = conn.prepare(
        'SELECT id, name, topic, category, slowmode_sec, locked FROM channels ORDER BY position ASC, name ASC',
      ).all() as Array<{ id: string; name: string; topic: string; category: string; slowmode_sec: number; locked: number }>
      json(res, 200, rows.map((c) => ({
        id: c.id, name: c.name, topic: c.topic, category: c.category,
        slowmodeSec: c.slowmode_sec, locked: Boolean(c.locked),
      })))
      return true
    }
    if (method === 'POST') {
      if (!isStaff(me.role)) { fail(res, 403, 'Staff permission required.'); return true }
      const body = await readJson<{ name?: unknown; topic?: unknown; category?: unknown; slowmodeSec?: unknown; locked?: unknown }>(req)
      const slug = slugifyChannel(str(body?.name, 32))
      if (slug.length < 2) { fail(res, 400, 'Channel name must be at least 2 letters or numbers.'); return true }
      if (conn.prepare('SELECT 1 FROM channels WHERE id = ?').get(slug)) { fail(res, 409, 'Channel already exists.'); return true }
      const topic = str(body?.topic, 160)
      const category = str(body?.category, 32) || 'Chat'
      const slowmode = Math.max(0, Math.min(300, Number(body?.slowmodeSec) || 0))
      const locked = body?.locked ? 1 : 0
      const pos = (conn.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM channels').get() as { p: number }).p
      conn.prepare('INSERT INTO channels (id, name, topic, category, slowmode_sec, locked, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(slug, slug, topic, category, slowmode, locked, pos, new Date().toISOString())
      const ch = { id: slug, name: slug, topic, category, slowmodeSec: slowmode, locked: Boolean(locked) }
      broadcast('channel_update', ch)
      json(res, 201, ch)
      return true
    }
  }

  // Channel messages, search, pins, typing
  const chMsgMatch = pathname.match(/^\/chat-api\/channels\/([^/]+)\/(messages|pins|typing)$/)
  if (chMsgMatch) {
    const channelId = decodeURIComponent(chMsgMatch[1])
    const sub = chMsgMatch[2]
    const channel = conn.prepare('SELECT * FROM channels WHERE id = ?').get(channelId) as
      | { id: string; name: string; slowmode_sec: number; locked: number } | undefined
    if (!channel) { fail(res, 404, 'Channel not found.'); return true }

    if (sub === 'typing' && method === 'POST') {
      if (shouldBroadcastTyping(`ch:${channelId}:${me.id}`)) {
        broadcast('typing', { channelId, userId: me.id, username: me.username })
      }
      json(res, 200, { ok: true })
      return true
    }

    if (sub === 'pins' && method === 'GET') {
      const rows = conn.prepare(`
        SELECT m.*, u.username, u.display_name, u.role, u.avatar_url
        FROM messages m JOIN users u ON u.id = m.user_id
        WHERE m.channel_id = ? AND m.deleted_at IS NULL AND m.pinned = 1
        ORDER BY m.id DESC LIMIT 50
      `).all(channelId) as any[]
      json(res, 200, rows.map((r) => serializeChannelMessage(conn, r, me.id)))
      return true
    }

    if (sub === 'messages' && method === 'GET') {
      const before = url.searchParams.get('before')
      const q = (url.searchParams.get('q') ?? '').trim()
      const clauses = ['m.channel_id = ?', 'm.deleted_at IS NULL']
      const params: Array<string | number> = [channelId]
      if (before && /^\d+$/.test(before)) { clauses.push('m.id < ?'); params.push(Number(before)) }
      if (q) { clauses.push('(m.text LIKE ? OR u.username LIKE ?)'); params.push(`%${q}%`, `%${q}%`) }
      const rows = conn.prepare(`
        SELECT m.*, u.username, u.display_name, u.role, u.avatar_url
        FROM messages m JOIN users u ON u.id = m.user_id
        WHERE ${clauses.join(' AND ')}
        ORDER BY m.id DESC LIMIT 50
      `).all(...params) as any[]
      rows.reverse()
      json(res, 200, rows.map((r) => serializeChannelMessage(conn, r, me.id)))
      return true
    }

    if (sub === 'messages' && method === 'POST') {
      if (channel.locked && !isStaff(me.role)) { fail(res, 403, 'This channel is locked.'); return true }
      if (me.muted_until && Date.parse(me.muted_until) > Date.now()) {
        fail(res, 403, 'You are currently muted.'); return true
      }
      if (channel.slowmode_sec > 0 && !isStaff(me.role)) {
        const key = `${channelId}:${me.id}`
        const last = slowmodeTracker.get(key) ?? 0
        if (Date.now() - last < channel.slowmode_sec * 1000) {
          fail(res, 429, `Slowmode active — wait ${channel.slowmode_sec}s between messages.`); return true
        }
        slowmodeTracker.set(key, Date.now())
      }
      const body = await readJson<{ text?: unknown; replyToId?: unknown }>(req)
      const text = str(body?.text, 4000)
      if (!text) { fail(res, 400, 'Message cannot be empty.'); return true }
      const replyToId = body?.replyToId && /^\d+$/.test(String(body.replyToId)) ? Number(body.replyToId) : null
      const now = new Date().toISOString()
      const info = conn.prepare(
        'INSERT INTO messages (channel_id, user_id, text, reply_to_id, created_at) VALUES (?, ?, ?, ?, ?)',
      ).run(channelId, me.id, text, replyToId, now)
      conn.prepare('UPDATE users SET coins = coins + ? WHERE id = ?').run(MESSAGE_REWARD_COINS, me.id)
      const dto = serializeChannelMessage(conn, {
        id: Number(info.lastInsertRowid), channel_id: channelId, user_id: me.id,
        text, reply_to_id: replyToId, edited_at: null, pinned: 0, created_at: now,
        username: me.username, display_name: me.display_name, role: me.role, avatar_url: me.avatar_url,
      }, me.id)
      broadcast('message', dto)
      json(res, 201, dto)
      return true
    }
  }

  // Channel message edit / delete / react / pin
  const chItemMatch = pathname.match(/^\/chat-api\/channels\/([^/]+)\/messages\/(\d+)(?:\/(react|pin))?$/)
  if (chItemMatch) {
    const channelId = decodeURIComponent(chItemMatch[1])
    const msgId = Number(chItemMatch[2])
    const action = chItemMatch[3]
    const row = conn.prepare(`
      SELECT m.*, u.username, u.display_name, u.role, u.avatar_url
      FROM messages m JOIN users u ON u.id = m.user_id
      WHERE m.id = ? AND m.channel_id = ? AND m.deleted_at IS NULL
    `).get(msgId, channelId) as any
    if (!row) { fail(res, 404, 'Message not found.'); return true }

    if (!action && method === 'PATCH') {
      if (row.user_id !== me.id) { fail(res, 403, 'You can only edit your own messages.'); return true }
      const body = await readJson<{ text?: unknown }>(req)
      const text = str(body?.text, 4000)
      if (!text) { fail(res, 400, 'Message cannot be empty.'); return true }
      const editedAt = new Date().toISOString()
      conn.prepare('UPDATE messages SET text = ?, edited_at = ? WHERE id = ?').run(text, editedAt, msgId)
      const dto = serializeChannelMessage(conn, { ...row, text, edited_at: editedAt }, me.id)
      broadcast('message_edit', dto)
      json(res, 200, dto)
      return true
    }
    if (!action && method === 'DELETE') {
      if (row.user_id !== me.id && !isStaff(me.role)) { fail(res, 403, 'Not allowed to delete this message.'); return true }
      conn.prepare('UPDATE messages SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), msgId)
      broadcast('message_delete', { channelId, id: String(msgId) })
      json(res, 200, { ok: true })
      return true
    }
    if (action === 'react' && method === 'POST') {
      const body = await readJson<{ emoji?: unknown }>(req)
      const emoji = str(body?.emoji, 16)
      if (!emoji) { fail(res, 400, 'Emoji required.'); return true }
      const exists = conn.prepare('SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').get(msgId, me.id, emoji)
      if (exists) conn.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(msgId, me.id, emoji)
      else conn.prepare('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(msgId, me.id, emoji)
      const dto = serializeChannelMessage(conn, row, me.id)
      broadcast('reaction', { channelId, id: String(msgId), reactions: dto.reactions.map((r) => ({ ...r, me: false })) })
      json(res, 200, { id: String(msgId), reactions: dto.reactions })
      return true
    }
    if (action === 'pin' && method === 'POST') {
      const next = row.pinned ? 0 : 1
      conn.prepare('UPDATE messages SET pinned = ? WHERE id = ?').run(next, msgId)
      broadcast('pin', { channelId, id: String(msgId), pinned: Boolean(next) })
      json(res, 200, { id: String(msgId), pinned: Boolean(next) })
      return true
    }
  }

  // Contacts & Direct Messages
  if (pathname === '/chat-api/contacts') {
    if (method === 'GET') {
      const rows = conn.prepare(`
        SELECT c.*, u.id AS peer_id, u.username, u.display_name, u.avatar_url, u.status AS presence_status, u.custom_status
        FROM chat_contacts c
        JOIN users u ON u.id = CASE WHEN c.first_id = ? THEN c.second_id ELSE c.first_id END
        WHERE c.first_id = ? OR c.second_id = ?
        ORDER BY u.username COLLATE NOCASE ASC
      `).all(me.id, me.id, me.id) as any[]
      json(res, 200, rows.map((r) => {
        const iAmFirst = r.first_id === me.id
        const blocked = iAmFirst ? Boolean(r.first_blocked) : Boolean(r.second_blocked)
        const status = blocked ? 'blocked' : r.accepted ? 'friend' : r.requested_by === me.id ? 'outgoing' : 'incoming'
        return {
          id: r.peer_id, username: r.username, displayName: r.display_name || r.username,
          avatarUrl: r.avatar_url, customStatus: r.custom_status, status,
          online: isUserOnline(r.peer_id) && r.presence_status !== 'invisible',
          equipped: getEquipped(conn, r.peer_id),
        }
      }))
      return true
    }
    if (method === 'POST') {
      const body = await readJson<{ username?: unknown; action?: unknown }>(req)
      const action = str(body?.action, 16) || 'request'
      const username = str(body?.username, 32)
      const peer = conn.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE OR id = ?').get(username, username) as DbUserRow | undefined
      if (!peer) { fail(res, 404, 'User not found.'); return true }
      if (peer.id === me.id) { fail(res, 400, 'You cannot add yourself.'); return true }
      const [first, second] = samePair(me.id, peer.id)
      const iAmFirst = first === me.id
      if (action === 'remove' || action === 'unblock') {
        conn.prepare('DELETE FROM chat_contacts WHERE first_id = ? AND second_id = ?').run(first, second)
      } else if (action === 'block') {
        const col = iAmFirst ? 'first_blocked' : 'second_blocked'
        conn.prepare(`
          INSERT INTO chat_contacts (first_id, second_id, requested_by, accepted, ${col}, created_at)
          VALUES (?, ?, ?, 0, 1, ?)
          ON CONFLICT(first_id, second_id) DO UPDATE SET accepted = 0, ${col} = 1
        `).run(first, second, me.id, new Date().toISOString())
      } else if (action === 'accept') {
        conn.prepare('UPDATE chat_contacts SET accepted = 1 WHERE first_id = ? AND second_id = ?').run(first, second)
      } else {
        conn.prepare(`
          INSERT OR IGNORE INTO chat_contacts (first_id, second_id, requested_by, accepted, created_at)
          VALUES (?, ?, ?, 0, ?)
        `).run(first, second, me.id, new Date().toISOString())
      }
      sendToUsers([me.id, peer.id], 'contacts_update', { ok: true })
      json(res, 200, { ok: true })
      return true
    }
  }

  const dmMatch = pathname.match(/^\/chat-api\/direct\/([^/]+)\/(messages|pins|typing)$/)
  if (dmMatch) {
    const peerId = decodeURIComponent(dmMatch[1])
    const sub = dmMatch[2]
    const [first, second] = samePair(me.id, peerId)
    const rel = conn.prepare('SELECT * FROM chat_contacts WHERE first_id = ? AND second_id = ?').get(first, second) as any
    if (!rel || !rel.accepted) { fail(res, 403, 'You must be friends to send direct messages.'); return true }

    if (sub === 'typing' && method === 'POST') {
      if (shouldBroadcastTyping(`dm:${first}:${second}:${me.id}`)) {
        sendToUsers([peerId], 'typing', { channelId: me.id, userId: me.id, username: me.username, direct: true })
      }
      json(res, 200, { ok: true })
      return true
    }
    if (sub === 'messages' && method === 'GET') {
      const before = url.searchParams.get('before')
      const clauses = ['m.first_id = ?', 'm.second_id = ?', 'm.deleted_at IS NULL']
      const params: Array<string | number> = [first, second]
      if (before && /^\d+$/.test(before)) { clauses.push('m.id < ?'); params.push(Number(before)) }
      const rows = conn.prepare(`
        SELECT m.*, u.username, u.display_name, u.role, u.avatar_url
        FROM direct_messages m JOIN users u ON u.id = m.sender_id
        WHERE ${clauses.join(' AND ')} ORDER BY m.id DESC LIMIT 50
      `).all(...params) as any[]
      rows.reverse()
      json(res, 200, rows.map((r) => serializeDirectMessage(conn, r, peerId, me.id)))
      return true
    }
    if (sub === 'messages' && method === 'POST') {
      const body = await readJson<{ text?: unknown; replyToId?: unknown }>(req)
      const text = str(body?.text, 4000)
      if (!text) { fail(res, 400, 'Message cannot be empty.'); return true }
      const replyToId = body?.replyToId && /^\d+$/.test(String(body.replyToId)) ? Number(body.replyToId) : null
      const now = new Date().toISOString()
      const info = conn.prepare(
        'INSERT INTO direct_messages (first_id, second_id, sender_id, text, reply_to_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(first, second, me.id, text, replyToId, now)
      const dto = serializeDirectMessage(conn, {
        id: Number(info.lastInsertRowid), sender_id: me.id, text, reply_to_id: replyToId,
        edited_at: null, pinned: 0, created_at: now, username: me.username,
        display_name: me.display_name, role: me.role, avatar_url: me.avatar_url,
      }, peerId, me.id)
      sendToUsers([peerId], 'message', { ...dto, channelId: me.id, direct: true })
      json(res, 201, dto)
      return true
    }
  }

  return handleChatExtras(pathname, method, req, res, me)
}

import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  DAILY_REWARD_COINS,
  findCatalogItem,
  MAX_EQUIPPED_TAGS,
} from './chat-catalog.ts'
import {
  getChatDb,
  getEquipped,
  isStaff,
  newId,
  type DbUserRow,
} from './chat-db.ts'
import { broadcast } from './chat-events.ts'
import { fail, json, readJson, str } from './chat-http.ts'
import { serializePoll, serializePublicUser } from './chat-serialize.ts'

export async function handleChatExtras(
  pathname: string,
  method: string,
  req: IncomingMessage,
  res: ServerResponse,
  me: DbUserRow,
): Promise<boolean> {
  const conn = getChatDb()

  // --- Shop & Cosmetics (DB-backed) ---
  if (pathname === '/chat-api/shop' && method === 'GET') {
    const owned = (conn.prepare('SELECT item_id FROM shop_owned WHERE user_id = ?').all(me.id) as Array<{ item_id: string }>)
      .map((r) => r.item_id)
    json(res, 200, {
      coins: me.coins,
      owned,
      equipped: getEquipped(conn, me.id),
      lastDaily: me.last_daily,
    })
    return true
  }

  if (pathname === '/chat-api/shop/buy' && method === 'POST') {
    const body = await readJson<{ itemId?: unknown }>(req)
    const itemId = str(body?.itemId, 64)
    const item = findCatalogItem(itemId)
    if (!item) { fail(res, 404, 'Item not found.'); return true }
    const existing = conn.prepare('SELECT 1 FROM shop_owned WHERE user_id = ? AND item_id = ?').get(me.id, item.id)
    if (existing) { fail(res, 409, 'You already own this item.'); return true }
    const fresh = conn.prepare('SELECT coins FROM users WHERE id = ?').get(me.id) as { coins: number }
    if (fresh.coins < item.price) { fail(res, 400, 'Not enough coins.'); return true }
    conn.prepare('UPDATE users SET coins = coins - ? WHERE id = ?').run(item.price, me.id)
    conn.prepare('INSERT INTO shop_owned (user_id, item_id, purchased_at) VALUES (?, ?, ?)').run(
      me.id, item.id, new Date().toISOString(),
    )
    const updated = conn.prepare('SELECT coins FROM users WHERE id = ?').get(me.id) as { coins: number }
    const owned = (conn.prepare('SELECT item_id FROM shop_owned WHERE user_id = ?').all(me.id) as Array<{ item_id: string }>)
      .map((r) => r.item_id)
    json(res, 200, { coins: updated.coins, owned, equipped: getEquipped(conn, me.id) })
    return true
  }

  if (pathname === '/chat-api/shop/equip' && method === 'POST') {
    const body = await readJson<{ itemId?: unknown }>(req)
    const itemId = str(body?.itemId, 64)
    const item = findCatalogItem(itemId)
    if (!item) { fail(res, 404, 'Item not found.'); return true }
    const owned = conn.prepare('SELECT 1 FROM shop_owned WHERE user_id = ? AND item_id = ?').get(me.id, item.id)
    if (!owned) { fail(res, 403, 'Buy this item before equipping it.'); return true }
    const eq = getEquipped(conn, me.id)
    if (item.kind === 'name_tag') {
      eq.name_tag = eq.name_tag.includes(item.id)
        ? eq.name_tag.filter((x) => x !== item.id)
        : [...eq.name_tag, item.id].slice(-MAX_EQUIPPED_TAGS)
    } else if (item.kind === 'avatar_decoration') {
      eq.avatar_decoration = eq.avatar_decoration === item.id ? null : item.id
    } else if (item.kind === 'profile_effect') {
      eq.profile_effect = eq.profile_effect === item.id ? null : item.id
    } else if (item.kind === 'username_color') {
      eq.username_color = eq.username_color === item.id ? null : item.id
    }
    conn.prepare(`
      INSERT INTO shop_equipped (user_id, avatar_decoration, profile_effect, username_color, name_tags_json)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        avatar_decoration = excluded.avatar_decoration,
        profile_effect = excluded.profile_effect,
        username_color = excluded.username_color,
        name_tags_json = excluded.name_tags_json
    `).run(me.id, eq.avatar_decoration, eq.profile_effect, eq.username_color, JSON.stringify(eq.name_tag))
    broadcast('profile_update', { userId: me.id, equipped: eq })
    json(res, 200, { equipped: eq })
    return true
  }

  if (pathname === '/chat-api/shop/daily' && method === 'POST') {
    const today = new Date().toISOString().slice(0, 10)
    if (me.last_daily === today) {
      fail(res, 409, 'Daily reward already claimed today.')
      return true
    }
    conn.prepare('UPDATE users SET coins = coins + ?, last_daily = ? WHERE id = ?').run(
      DAILY_REWARD_COINS, today, me.id,
    )
    const updated = conn.prepare('SELECT coins FROM users WHERE id = ?').get(me.id) as { coins: number }
    json(res, 200, { coins: updated.coins, lastDaily: today, awarded: DAILY_REWARD_COINS })
    return true
  }

  // --- Polls ---
  const chPollsMatch = pathname.match(/^\/chat-api\/channels\/([^/]+)\/polls$/)
  if (chPollsMatch) {
    const channelId = decodeURIComponent(chPollsMatch[1])
    if (method === 'GET') {
      const rows = conn.prepare(`
        SELECT p.*, u.username FROM polls p JOIN users u ON u.id = p.user_id
        WHERE p.channel_id = ? ORDER BY p.created_at DESC LIMIT 20
      `).all(channelId) as Array<{
        id: string; channel_id: string; user_id: string; question: string
        options_json: string; closed: number; created_at: string; username: string
      }>
      json(res, 200, rows.map((r) => serializePoll(conn, r, me.id)))
      return true
    }
    if (method === 'POST') {
      const ch = conn.prepare('SELECT id FROM channels WHERE id = ?').get(channelId)
      if (!ch) { fail(res, 404, 'Channel not found.'); return true }
      const body = await readJson<{ question?: unknown; options?: unknown }>(req)
      const question = str(body?.question, 200)
      const rawOpts = Array.isArray(body?.options) ? body.options : []
      const options = rawOpts.map((o) => str(o, 80)).filter(Boolean).slice(0, 8)
      if (!question || options.length < 2) {
        fail(res, 400, 'Polls need a question and at least 2 options.')
        return true
      }
      const id = newId()
      const now = new Date().toISOString()
      conn.prepare(`
        INSERT INTO polls (id, channel_id, user_id, question, options_json, closed, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
      `).run(id, channelId, me.id, question, JSON.stringify(options), now)
      const poll = serializePoll(conn, {
        id, channel_id: channelId, user_id: me.id, question,
        options_json: JSON.stringify(options), closed: 0, created_at: now, username: me.username,
      }, me.id)
      broadcast('poll_update', poll)
      json(res, 201, poll)
      return true
    }
  }

  const voteMatch = pathname.match(/^\/chat-api\/polls\/([^/]+)\/vote$/)
  if (voteMatch && method === 'POST') {
    const pollId = decodeURIComponent(voteMatch[1])
    const row = conn.prepare('SELECT p.*, u.username FROM polls p JOIN users u ON u.id = p.user_id WHERE p.id = ?').get(pollId) as {
      id: string; channel_id: string; user_id: string; question: string
      options_json: string; closed: number; created_at: string; username: string
    } | undefined
    if (!row) { fail(res, 404, 'Poll not found.'); return true }
    if (row.closed) { fail(res, 400, 'This poll is closed.'); return true }
    const body = await readJson<{ optionIndex?: unknown }>(req)
    const idx = Number(body?.optionIndex)
    const opts = JSON.parse(row.options_json) as string[]
    if (!Number.isInteger(idx) || idx < 0 || idx >= opts.length) {
      fail(res, 400, 'Invalid poll option.')
      return true
    }
    conn.prepare(`
      INSERT INTO poll_votes (poll_id, user_id, option_index) VALUES (?, ?, ?)
      ON CONFLICT(poll_id, user_id) DO UPDATE SET option_index = excluded.option_index
    `).run(pollId, me.id, idx)
    const poll = serializePoll(conn, row, me.id)
    broadcast('poll_update', { ...poll, myVote: null })
    json(res, 200, poll)
    return true
  }

  const closeMatch = pathname.match(/^\/chat-api\/polls\/([^/]+)\/close$/)
  if (closeMatch && method === 'POST') {
    const pollId = decodeURIComponent(closeMatch[1])
    const row = conn.prepare('SELECT p.*, u.username FROM polls p JOIN users u ON u.id = p.user_id WHERE p.id = ?').get(pollId) as {
      id: string; channel_id: string; user_id: string; question: string
      options_json: string; closed: number; created_at: string; username: string
    } | undefined
    if (!row) { fail(res, 404, 'Poll not found.'); return true }
    if (row.user_id !== me.id && !isStaff(me.role)) { fail(res, 403, 'Not allowed to close this poll.'); return true }
    conn.prepare('UPDATE polls SET closed = 1 WHERE id = ?').run(pollId)
    const poll = serializePoll(conn, { ...row, closed: 1 }, me.id)
    broadcast('poll_update', { ...poll, myVote: null })
    json(res, 200, poll)
    return true
  }

  // --- Members & Profiles ---
  if (pathname === '/chat-api/members' && method === 'GET') {
    const rows = conn.prepare('SELECT * FROM users WHERE banned_reason IS NULL ORDER BY username COLLATE NOCASE ASC LIMIT 200').all() as unknown as DbUserRow[]
    json(res, 200, rows.map((r) => serializePublicUser(conn, r)))
    return true
  }

  const userProfileMatch = pathname.match(/^\/chat-api\/users\/([^/]+)$/)
  if (userProfileMatch && method === 'GET') {
    const username = decodeURIComponent(userProfileMatch[1])
    const row = conn.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE OR id = ?').get(username, username) as DbUserRow | undefined
    if (!row) { fail(res, 404, 'User not found.'); return true }
    json(res, 200, serializePublicUser(conn, row))
    return true
  }

  // --- Moderation (staff) ---
  const modMatch = pathname.match(/^\/chat-api\/mod\/users\/([^/]+)\/(mute|ban|role)$/)
  if (modMatch && method === 'POST') {
    if (!isStaff(me.role)) { fail(res, 403, 'Staff permission required.'); return true }
    const targetId = decodeURIComponent(modMatch[1])
    const action = modMatch[2]
    const target = conn.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as DbUserRow | undefined
    if (!target) { fail(res, 404, 'User not found.'); return true }
    if (target.id === me.id) { fail(res, 400, 'You cannot moderate yourself.'); return true }
    const body = await readJson<{ minutes?: unknown; reason?: unknown; role?: unknown }>(req)
    if (action === 'mute') {
      const mins = Math.max(0, Math.min(10_080, Number(body?.minutes) || 0))
      const until = mins > 0 ? new Date(Date.now() + mins * 60_000).toISOString() : null
      conn.prepare('UPDATE users SET muted_until = ? WHERE id = ?').run(until, target.id)
      json(res, 200, { ok: true, mutedUntil: until })
      return true
    }
    if (action === 'ban') {
      if (target.role === 'owner') { fail(res, 403, 'Cannot ban the owner.'); return true }
      const reason = body?.reason === null ? null : str(body?.reason, 200) || null
      conn.prepare('UPDATE users SET banned_reason = ? WHERE id = ?').run(reason, target.id)
      if (reason) conn.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id)
      json(res, 200, { ok: true, bannedReason: reason })
      return true
    }
    if (action === 'role') {
      if (me.role !== 'owner') { fail(res, 403, 'Only the owner can change roles.'); return true }
      const role = str(body?.role, 16)
      if (!['user', 'mod', 'admin'].includes(role)) { fail(res, 400, 'Invalid role.'); return true }
      conn.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, target.id)
      json(res, 200, { ok: true, role })
      return true
    }
  }

  return false
}

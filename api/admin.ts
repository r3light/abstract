import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getAccountsDb, getSignedInAccount, isAdminUser, STAFF_ROLES, type AccountRole } from './accounts.ts'
import { recentAlerts } from './waf-alerts.ts'

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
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

function logAudit(actorId: string, actorName: string, action: string, target: string, detail = '') {
  getAccountsDb()
    .prepare('INSERT INTO admin_audit (id, actor_id, actor_name, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(randomBytes(8).toString('hex'), actorId, actorName, action, target, detail, Date.now())
}

function buildOverview() {
  const conn = getAccountsDb()
  const members = conn.prepare(`
    SELECT
      a.id,
      a.username,
      a.display_name,
      a.role,
      a.banned,
      a.ban_reason,
      a.ban_expires_at,
      a.created_at,
      (SELECT COUNT(*) FROM roblox_history h WHERE h.account_id = a.id) AS roblox_games,
      (SELECT COUNT(*) FROM roblox_links l WHERE l.account_id = a.id) AS roblox_links,
      (SELECT COUNT(*) FROM mod_actions m WHERE m.account_id = a.id AND m.kind = 'warn') AS warnings,
      (SELECT MAX(s.expires_at) FROM sessions s WHERE s.account_id = a.id) AS active_session
    FROM accounts a
    ORDER BY a.created_at DESC
    LIMIT 300
  `).all() as Array<{
    id: string
    username: string
    display_name: string
    role: string
    banned: number
    ban_reason: string
    ban_expires_at: number | null
    created_at: number
    roblox_games: number
    roblox_links: number
    warnings: number
    active_session: number | null
  }>

  const audit = conn.prepare(`
    SELECT id, actor_name, action, target, detail, created_at
    FROM admin_audit ORDER BY created_at DESC LIMIT 120
  `).all() as Array<{
    id: string
    actor_name: string
    action: string
    target: string
    detail: string
    created_at: number
  }>

  const ipBans = conn.prepare(`
    SELECT ip, reason, actor_name, created_at
    FROM ip_bans ORDER BY created_at DESC LIMIT 100
  `).all() as Array<{ ip: string; reason: string; actor_name: string; created_at: number }>

  const notices = conn.prepare(`
    SELECT id, message, actor_name, created_at
    FROM site_notices ORDER BY created_at DESC LIMIT 20
  `).all() as Array<{ id: string; message: string; actor_name: string; created_at: number }>

  let securityAlerts: unknown[] = []
  try {
    securityAlerts = recentAlerts().slice(0, 60)
  } catch {}

  const now = Date.now()
  return {
    stats: {
      members: members.length,
      online: members.filter((m) => (m.active_session ?? 0) > now).length,
      banned: members.filter((m) => Boolean(m.banned)).length,
      staff: members.filter((m) => STAFF_ROLES.includes(m.role as AccountRole)).length,
      ipBans: ipBans.length,
    },
    members: members.map((m) => ({
      id: m.id,
      username: m.username,
      displayName: m.display_name,
      role: (['owner', 'admin', 'mod', 'member'].includes(m.role) ? m.role : 'member') as AccountRole,
      banned: Boolean(m.banned),
      banReason: m.ban_reason || '',
      banExpiresAt: m.ban_expires_at,
      createdAt: m.created_at,
      online: (m.active_session ?? 0) > now,
      robloxGames: Number(m.roblox_games) || 0,
      robloxLinks: Number(m.roblox_links) || 0,
      warnings: Number(m.warnings) || 0,
    })),
    audit: audit.map((a) => ({
      id: a.id,
      actor: a.actor_name,
      action: a.action,
      target: a.target,
      detail: a.detail,
      createdAt: a.created_at,
    })),
    ipBans: ipBans.map((b) => ({ ip: b.ip, reason: b.reason, actor: b.actor_name, createdAt: b.created_at })),
    notices: notices.map((n) => ({ id: n.id, message: n.message, actor: n.actor_name, createdAt: n.created_at })),
    securityAlerts,
  }
}

export async function handleAdmin(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const pathname = (req.url ?? '/').split('?')[0]
  if (!pathname.startsWith('/api/admin/')) return false

  const actor = getSignedInAccount(req)
  if (!actor || !isAdminUser(actor)) {
    sendJson(res, 403, { error: 'Admin access required (@abstract or admin role).' })
    return true
  }

  try {
    if (pathname === '/api/admin/overview' && req.method === 'GET') {
      sendJson(res, 200, buildOverview())
      return true
    }

    if (pathname === '/api/admin/role' && req.method === 'POST') {
      const body = await readBody(req)
      const userId = String(body.userId ?? '').trim()
      const role = String(body.role ?? '').trim() as AccountRole
      if (!userId || !['owner', 'admin', 'mod', 'member'].includes(role)) {
        sendJson(res, 400, { error: 'Invalid role request.' })
        return true
      }
      if ((role === 'owner' || role === 'admin') && actor.role !== 'owner' && actor.username.toLowerCase() !== 'abstract') {
        sendJson(res, 403, { error: 'Only @abstract or @owner can assign owner/admin roles.' })
        return true
      }
      const conn = getAccountsDb()
      const target = conn.prepare('SELECT id, username, role FROM accounts WHERE id = ?').get(userId) as
        | { id: string; username: string; role: string }
        | undefined
      if (!target) {
        sendJson(res, 404, { error: 'Account not found.' })
        return true
      }
      conn.prepare('UPDATE accounts SET role = ? WHERE id = ?').run(role, target.id)
      logAudit(actor.id, actor.username, 'role.change', `@${target.username}`, `${target.role} -> ${role}`)
      sendJson(res, 200, buildOverview())
      return true
    }

    if (pathname === '/api/admin/ban' && req.method === 'POST') {
      const body = await readBody(req)
      const userId = String(body.userId ?? '').trim()
      const banned = Boolean(body.banned)
      const reason = String(body.reason ?? '').trim().slice(0, 200)
      const durationHours = Number(body.durationHours) || 0
      const expiresAt = banned && durationHours > 0 ? Date.now() + durationHours * 3600_000 : null
      const conn = getAccountsDb()
      const target = conn.prepare('SELECT id, username, role FROM accounts WHERE id = ?').get(userId) as
        | { id: string; username: string; role: string }
        | undefined
      if (!target) {
        sendJson(res, 404, { error: 'Account not found.' })
        return true
      }
      if (target.id === actor.id) {
        sendJson(res, 400, { error: 'You cannot ban yourself.' })
        return true
      }
      if (target.role === 'owner' || target.username.toLowerCase() === 'abstract') {
        sendJson(res, 403, { error: 'Cannot ban @abstract or @owner.' })
        return true
      }
      conn.prepare('UPDATE accounts SET banned = ?, ban_reason = ?, ban_expires_at = ? WHERE id = ?').run(
        banned ? 1 : 0,
        banned ? reason : '',
        expiresAt,
        target.id,
      )
      if (banned) conn.prepare('DELETE FROM sessions WHERE account_id = ?').run(target.id)
      conn.prepare('INSERT INTO mod_actions (id, account_id, actor_name, kind, reason, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        randomBytes(8).toString('hex'),
        target.id,
        actor.username,
        banned ? 'ban' : 'unban',
        reason,
        expiresAt,
        Date.now(),
      )
      logAudit(actor.id, actor.username, banned ? 'member.ban' : 'member.unban', `@${target.username}`, reason || (durationHours > 0 ? `${durationHours}h` : ''))
      sendJson(res, 200, buildOverview())
      return true
    }

    if (pathname === '/api/admin/warn' && req.method === 'POST') {
      const body = await readBody(req)
      const userId = String(body.userId ?? '').trim()
      const reason = String(body.reason ?? '').trim().slice(0, 240)
      if (!userId || !reason) {
        sendJson(res, 400, { error: 'Provide a warning reason.' })
        return true
      }
      const conn = getAccountsDb()
      const target = conn.prepare('SELECT id, username FROM accounts WHERE id = ?').get(userId) as
        | { id: string; username: string }
        | undefined
      if (!target) {
        sendJson(res, 404, { error: 'Account not found.' })
        return true
      }
      conn.prepare('INSERT INTO mod_actions (id, account_id, actor_name, kind, reason, expires_at, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?)').run(
        randomBytes(8).toString('hex'),
        target.id,
        actor.username,
        'warn',
        reason,
        Date.now(),
      )
      logAudit(actor.id, actor.username, 'member.warn', `@${target.username}`, reason)
      sendJson(res, 200, buildOverview())
      return true
    }

    if (pathname === '/api/admin/kick' && req.method === 'POST') {
      const body = await readBody(req)
      const userId = String(body.userId ?? '').trim()
      const conn = getAccountsDb()
      const target = conn.prepare('SELECT id, username FROM accounts WHERE id = ?').get(userId) as
        | { id: string; username: string }
        | undefined
      if (!target) {
        sendJson(res, 404, { error: 'Account not found.' })
        return true
      }
      conn.prepare('DELETE FROM sessions WHERE account_id = ?').run(target.id)
      logAudit(actor.id, actor.username, 'member.kick', `@${target.username}`, 'Revoked all sessions')
      sendJson(res, 200, buildOverview())
      return true
    }

    if (pathname === '/api/admin/ip-ban' && req.method === 'POST') {
      const body = await readBody(req)
      const ip = String(body.ip ?? '').trim().slice(0, 64)
      const reason = String(body.reason ?? '').trim().slice(0, 180)
      if (!ip) {
        sendJson(res, 400, { error: 'Enter an IP address.' })
        return true
      }
      getAccountsDb()
        .prepare('INSERT INTO ip_bans (ip, reason, actor_name, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(ip) DO UPDATE SET reason = excluded.reason, actor_name = excluded.actor_name, created_at = excluded.created_at')
        .run(ip, reason, actor.username, Date.now())
      logAudit(actor.id, actor.username, 'ip.ban', ip, reason)
      sendJson(res, 200, buildOverview())
      return true
    }

    if (pathname === '/api/admin/ip-ban/remove' && req.method === 'POST') {
      const body = await readBody(req)
      const ip = String(body.ip ?? '').trim()
      getAccountsDb().prepare('DELETE FROM ip_bans WHERE ip = ?').run(ip)
      logAudit(actor.id, actor.username, 'ip.unban', ip)
      sendJson(res, 200, buildOverview())
      return true
    }

    if (pathname === '/api/admin/notice' && req.method === 'POST') {
      const body = await readBody(req)
      const message = String(body.message ?? '').trim().slice(0, 300)
      if (!message) {
        sendJson(res, 400, { error: 'Enter a notice message.' })
        return true
      }
      getAccountsDb()
        .prepare('INSERT INTO site_notices (id, message, actor_name, created_at) VALUES (?, ?, ?, ?)')
        .run(randomBytes(8).toString('hex'), message, actor.username, Date.now())
      logAudit(actor.id, actor.username, 'notice.post', 'site', message)
      sendJson(res, 200, buildOverview())
      return true
    }

    if (pathname === '/api/admin/notice/remove' && req.method === 'POST') {
      const body = await readBody(req)
      const id = String(body.id ?? '').trim()
      getAccountsDb().prepare('DELETE FROM site_notices WHERE id = ?').run(id)
      logAudit(actor.id, actor.username, 'notice.remove', id)
      sendJson(res, 200, buildOverview())
      return true
    }

    sendJson(res, 404, { error: 'Unknown admin endpoint.' })
    return true
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Admin error.' })
    return true
  }
}

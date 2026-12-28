import { createPrivateKey, createPublicKey, sign as edSign } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getAuthUser, getChatDb, newId } from './chat-db.ts'
import { fail, json, readJson, str } from './chat-http.ts'

/**
 * OpenDesk embedded-mode backend integration (https://github.com/lucideproxy/opendesk).
 * Stores paired machines per real DB account and signs short-lived Ed25519 grants
 * when OPENDESK_URL and OPENDESK_PROJECT_KEY are configured.
 */

interface OpenDeskConfig {
  serverUrl: string
  projectKey: string
  configured: boolean
}

function getOpenDeskConfig(): OpenDeskConfig {
  const serverUrl = (process.env.OPENDESK_URL ?? '').trim().replace(/\/+$/, '')
  const projectKey = (process.env.OPENDESK_PROJECT_KEY ?? '').trim()
  return { serverUrl, projectKey, configured: Boolean(serverUrl && projectKey) }
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

function parseProjectKey(raw: string): { privateKey: ReturnType<typeof createPrivateKey>; publicKeyB64: string } | null {
  try {
    // Accepts PEM PKCS8 or raw base64url 32-byte Ed25519 seed (OpenDesk format)
    if (raw.includes('BEGIN PRIVATE KEY')) {
      const privateKey = createPrivateKey(raw)
      const pubDer = createPublicKey(privateKey).export({ type: 'spki', format: 'der' })
      return { privateKey, publicKeyB64: b64url(pubDer.subarray(-32)) }
    }
    const seed = Buffer.from(raw, 'base64url')
    if (seed.length !== 32) return null
    const pkcs8Prefix = Buffer.from('302e020100300506032b657004220420', 'hex')
    const privateKey = createPrivateKey({
      key: Buffer.concat([pkcs8Prefix, seed]),
      format: 'der',
      type: 'pkcs8',
    })
    const pubDer = createPublicKey(privateKey).export({ type: 'spki', format: 'der' })
    return { privateKey, publicKeyB64: b64url(pubDer.subarray(-32)) }
  } catch {
    return null
  }
}

function signEdToken(rawKey: string, payload: Record<string, unknown>): string | null {
  const parsed = parseProjectKey(rawKey)
  if (!parsed) return null
  const header = b64url(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' }))
  const body = b64url(JSON.stringify(payload))
  const sig = edSign(null, Buffer.from(`${header}.${body}`), parsed.privateKey)
  return `${header}.${body}.${b64url(sig)}`
}

export async function handleOpenDesk(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const pathname = url.pathname
  const method = (req.method ?? 'GET').toUpperCase()
  if (!pathname.startsWith('/api/desk/opendesk')) return false

  const cfg = getOpenDeskConfig()

  if (pathname === '/api/desk/opendesk/config' && method === 'GET') {
    json(res, 200, {
      configured: cfg.configured,
      serverUrl: cfg.configured ? cfg.serverUrl : null,
      repo: 'https://github.com/lucideproxy/opendesk',
    })
    return true
  }

  const me = getAuthUser(req)
  if (!me) {
    fail(res, 401, 'Sign in to an Abstract account to manage OpenDesk machines.')
    return true
  }

  const conn = getChatDb()

  if (pathname === '/api/desk/opendesk/machines' && method === 'GET') {
    const rows = conn.prepare(`
      SELECT id, machine_id, host_key, name, platform, created_at
      FROM opendesk_machines WHERE user_id = ? ORDER BY created_at DESC
    `).all(me.id) as Array<{
      id: string; machine_id: string; host_key: string; name: string; platform: string; created_at: string
    }>
    json(res, 200, rows.map((r) => ({
      id: r.id,
      machineId: r.machine_id,
      hostKey: r.host_key,
      name: r.name,
      platform: r.platform,
      createdAt: r.created_at,
    })))
    return true
  }

  if (pathname === '/api/desk/opendesk/pair' && method === 'POST') {
    const body = await readJson<{ code?: unknown; name?: unknown; platform?: unknown }>(req)
    const code = str(body?.code, 64)
    if (!code) { fail(res, 400, 'Pairing code is required.'); return true }

    if (cfg.configured) {
      const nowSec = Math.floor(Date.now() / 1000)
      const projectToken = signEdToken(cfg.projectKey, {
        aud: cfg.serverUrl,
        sub: me.id,
        iat: nowSec,
        exp: nowSec + 120,
      })
      if (!projectToken) { fail(res, 500, 'Invalid OPENDESK_PROJECT_KEY configuration.'); return true }
      const parsed = parseProjectKey(cfg.projectKey)
      try {
        const resp = await fetch(`${cfg.serverUrl}/api/pairings/claim`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${projectToken}`,
          },
          body: JSON.stringify({
            code,
            issuer: { key: parsed?.publicKeyB64, kind: 'project' },
          }),
          signal: AbortSignal.timeout(10_000),
        })
        const data = await resp.json().catch(() => ({})) as Record<string, unknown>
        if (!resp.ok) {
          fail(res, resp.status, typeof data.error === 'string' ? data.error : 'OpenDesk pairing failed.')
          return true
        }
        const id = newId()
        const machineId = String(data.machineId ?? '')
        const hostKey = String(data.hostKey ?? '')
        const name = str(data.name ?? body?.name, 80) || 'OpenDesk Host'
        const platform = str(data.platform ?? body?.platform, 32) || 'unknown'
        const createdAt = new Date().toISOString()
        conn.prepare(`
          INSERT INTO opendesk_machines (id, user_id, machine_id, host_key, name, platform, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(id, me.id, machineId, hostKey, name, platform, createdAt)
        json(res, 201, { id, machineId, hostKey, name, platform, createdAt })
        return true
      } catch {
        fail(res, 502, 'Could not reach the configured OpenDesk server.')
        return true
      }
    }

    fail(res, 503, 'Set OPENDESK_URL and OPENDESK_PROJECT_KEY on the server to pair OpenDesk hosts, or use browser screen sharing.')
    return true
  }

  const delMatch = pathname.match(/^\/api\/desk\/opendesk\/machines\/([^/]+)$/)
  if (delMatch && method === 'DELETE') {
    const id = decodeURIComponent(delMatch[1])
    conn.prepare('DELETE FROM opendesk_machines WHERE (id = ? OR machine_id = ?) AND user_id = ?').run(id, id, me.id)
    json(res, 200, { ok: true })
    return true
  }

  if (pathname === '/api/desk/opendesk/grant' && method === 'POST') {
    if (!cfg.configured) {
      fail(res, 503, 'OpenDesk server is not configured.')
      return true
    }
    const body = await readJson<{ machineId?: unknown; viewerKey?: unknown; access?: unknown }>(req)
    const machineId = str(body?.machineId, 128)
    const viewerKey = str(body?.viewerKey, 256)
    const access = body?.access === 'view' ? 'view' : 'control'
    if (!machineId || !viewerKey) {
      fail(res, 400, 'machineId and viewerKey are required.')
      return true
    }
    const owned = conn.prepare(
      'SELECT machine_id, host_key FROM opendesk_machines WHERE machine_id = ? AND user_id = ?',
    ).get(machineId, me.id) as { machine_id: string; host_key: string } | undefined
    if (!owned) {
      fail(res, 404, 'Machine not found on your account.')
      return true
    }
    const nowSec = Math.floor(Date.now() / 1000)
    const grant = signEdToken(cfg.projectKey, {
      sub: me.id,
      aud: owned.machine_id,
      vk: viewerKey,
      perm: access === 'control' ? ['view', 'control'] : ['view'],
      iat: nowSec,
      exp: nowSec + 120,
    })
    if (!grant) { fail(res, 500, 'Failed to sign OpenDesk grant.'); return true }
    json(res, 200, { grant, serverUrl: cfg.serverUrl, hostKey: owned.host_key })
    return true
  }

  return false
}

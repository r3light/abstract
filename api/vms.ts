import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getSignedInAccount, isAdminUser } from './accounts.ts'
import { getXcloudConfig, XcloudError, xcloudJson } from './xcloud.ts'

const OWNER_COOKIE = 'abs_vm_owner'
const CONTAINER_RE = /^[A-Za-z0-9_.:-]{4,128}$/

export interface VmOsType {
  id: string
  name: string
  description?: string
  available: boolean
  default?: boolean
  locations?: string[]
  reason?: string | null
}

export interface VmLocation {
  id: string
  region?: string
  gpu?: boolean
  available?: boolean
  running_vms?: number
  max_vms?: number
  premium_only?: boolean
}

export interface VmSummary {
  containerId: string
  name: string
  os: string
  location: string
  status: string
  url: string | null
  connectCode: string | null
  port: number | null
  gpuEnabled: boolean
  ownerId: string | null
  expiresAt: number | null
}

let metaCache: { at: number; osTypes: VmOsType[]; locations: VmLocation[] } | null = null
const META_TTL_MS = 15_000
// Remember container -> owner mapping in-process in case upstream /api/list omits owner_id
const knownOwners = new Map<string, string>()
const cachedUrls = new Map<string, { url: string | null; connectCode: string | null }>()

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim())
  }
  return out
}

function resolveCallerOwner(req: IncomingMessage, res: ServerResponse): { ownerId: string; isAdmin: boolean } {
  const account = getSignedInAccount(req)
  if (account) {
    return {
      ownerId: `acc_${account.id}`,
      isAdmin: isAdminUser(account),
    }
  }
  const cookies = parseCookies(req.headers.cookie)
  let anon = cookies[OWNER_COOKIE]
  if (!anon || !/^[A-Za-z0-9_-]{12,64}$/.test(anon)) {
    anon = `guest_${randomBytes(12).toString('base64url')}`
    res.setHeader(
      'Set-Cookie',
      `${OWNER_COOKIE}=${anon}; Path=/; Max-Age=${30 * 86400}; HttpOnly; SameSite=Lax`,
    )
  }
  return { ownerId: anon, isAdmin: false }
}

function normalizeUrl(raw: unknown, connectCode: string | null): string | null {
  const { baseUrl } = getXcloudConfig()
  if (typeof raw === 'string' && raw.trim()) {
    const s = raw.trim()
    if (/^https?:\/\//i.test(s)) return s
    if (s.startsWith('/')) return `${baseUrl}${s}`
  }
  if (connectCode) {
    return `${baseUrl}/?code=${encodeURIComponent(connectCode)}`
  }
  return null
}

function normalizeVm(raw: Record<string, unknown>): VmSummary | null {
  const containerId = String(raw.container_id ?? raw.id ?? '').trim()
  if (!containerId) return null
  const remembered = cachedUrls.get(containerId)
  const connectCode =
    (typeof raw.connect_code === 'string' && raw.connect_code.trim()) ||
    remembered?.connectCode ||
    null
  const url = normalizeUrl(raw.url, connectCode) || remembered?.url || null
  if (url || connectCode) {
    cachedUrls.set(containerId, { url, connectCode })
  }
  const ownerRaw = typeof raw.owner_id === 'string' && raw.owner_id ? raw.owner_id : null
  const ownerId = ownerRaw || knownOwners.get(containerId) || null
  if (ownerRaw) knownOwners.set(containerId, ownerRaw)

  const expiresRaw = raw.expires_at ?? raw.delete_at ?? null
  const expiresAt = typeof expiresRaw === 'number' ? expiresRaw : null

  return {
    containerId,
    name: String(raw.name || raw.hostname || `vm-${containerId.slice(0, 8)}`),
    os: String(raw.os || raw.os_type || 'linux'),
    location: String(raw.location || raw.node || 'local'),
    status: String(raw.status || raw.state || 'running'),
    url,
    connectCode,
    port: typeof raw.port === 'number' ? raw.port : null,
    gpuEnabled: Boolean(raw.gpu_enabled ?? raw.gpu ?? false),
    ownerId,
    expiresAt,
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > 32 * 1024) throw new XcloudError(413, 'Request body too large')
    chunks.push(buf)
  }
  if (!chunks.length) return {}
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    throw new XcloudError(400, 'Invalid JSON body')
  }
}

async function loadMetadata(): Promise<{ osTypes: VmOsType[]; locations: VmLocation[] }> {
  if (metaCache && Date.now() - metaCache.at < META_TTL_MS) {
    return { osTypes: metaCache.osTypes, locations: metaCache.locations }
  }
  const [osRes, locRes] = await Promise.all([
    xcloudJson<{ os_types?: VmOsType[] }>('/api/vm/os-types', { auth: false }).catch(() => ({ os_types: undefined })),
    xcloudJson<{ locations?: VmLocation[] }>('/api/locations').catch(() => ({ locations: undefined })),
  ])
  const osTypes: VmOsType[] = osRes.os_types?.length
    ? osRes.os_types
    : [
        {
          id: 'linux',
          name: 'Linux desktop',
          description: 'Debian XFCE desktop with browser & app store.',
          available: true,
          default: true,
          locations: ['local', 'overflow'],
        },
        {
          id: 'android',
          name: 'Android 14',
          description: 'Android 14 AOSP under KVM with F-Droid & Aptoide.',
          available: true,
          default: false,
          locations: ['local'],
        },
      ]
  const locations: VmLocation[] = locRes.locations ?? []
  if (osRes.os_types?.length || locations.length) {
    metaCache = { at: Date.now(), osTypes, locations }
  }
  return { osTypes, locations }
}

export async function handleVms(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost')
  const { apiKey } = getXcloudConfig()
  const caller = resolveCallerOwner(req, res)

  try {
    // GET /api/vms/status?owned=id1,id2
    if (req.method === 'GET' && pathname === '/api/vms/status') {
      if (!apiKey) {
        return sendJson(res, 200, {
          configured: false,
          osTypes: [],
          locations: [],
          systemCpu: null,
          vms: [],
        })
      }

      const clientIds = new Set(
        (searchParams.get('owned') ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter((s) => CONTAINER_RE.test(s)),
      )

      const [meta, list] = await Promise.all([
        loadMetadata(),
        xcloudJson<{ vms?: Record<string, unknown>[]; system_cpu?: number }>('/api/list', {
          queryKey: true,
        }),
      ])

      const allVms = (list.vms ?? [])
        .map((v) => (v && typeof v === 'object' ? normalizeVm(v) : null))
        .filter((v): v is VmSummary => Boolean(v))

      const visibleVms = caller.isAdmin
        ? allVms
        : allVms.filter(
            (vm) =>
              vm.ownerId === caller.ownerId ||
              clientIds.has(vm.containerId) ||
              (!vm.ownerId && knownOwners.get(vm.containerId) === caller.ownerId),
          )

      return sendJson(res, 200, {
        configured: true,
        isAdmin: caller.isAdmin,
        osTypes: meta.osTypes,
        locations: meta.locations,
        systemCpu: typeof list.system_cpu === 'number' ? Math.round(list.system_cpu) : null,
        vms: visibleVms,
      })
    }

    // POST /api/vms/create  { os?: 'linux' | 'android', gpu?: boolean, location?: string }
    if (req.method === 'POST' && pathname === '/api/vms/create') {
      const body = await readJsonBody(req)
      const os = body.os === 'android' ? 'android' : 'linux'
      const gpu = body.gpu === undefined ? true : Boolean(body.gpu)
      const rawLoc = typeof body.location === 'string' ? body.location.trim() : ''
      const location = rawLoc && rawLoc !== 'auto' ? rawLoc : undefined

      let created: Record<string, unknown>
      try {
        created = await xcloudJson<Record<string, unknown>>('/api/create', {
          method: 'GET',
          queryKey: true,
          timeoutMs: 45_000,
          query: {
            os,
            gpu,
            ...(location ? { location } : {}),
            owner_id: caller.ownerId,
          },
        })
      } catch (err) {
        // Automatically retry without `location` if the API key does not have premium location pinning
        if (location && err instanceof XcloudError && /location.*premium|premium.*location/i.test(err.message)) {
          created = await xcloudJson<Record<string, unknown>>('/api/create', {
            method: 'GET',
            queryKey: true,
            timeoutMs: 45_000,
            query: {
              os,
              gpu,
              owner_id: caller.ownerId,
            },
          })
        } else {
          throw err
        }
      }

      if (created.token && (created.status === 'queued' || !created.container_id)) {
        return sendJson(res, 200, {
          queued: true,
          token: String(created.token),
          position: typeof created.position === 'number' ? created.position : null,
          status: String(created.status || 'queued'),
        })
      }

      const vm = normalizeVm({ ...created, os, location: location ?? 'local', owner_id: caller.ownerId })
      if (vm) knownOwners.set(vm.containerId, caller.ownerId)
      return sendJson(res, 200, { queued: false, vm, message: typeof created.message === 'string' ? created.message : undefined })
    }

    // GET /api/vms/queue?token=...
    if (req.method === 'GET' && pathname === '/api/vms/queue') {
      const token = (searchParams.get('token') ?? '').trim()
      if (!token) return sendJson(res, 400, { error: 'Missing queue token' })
      const q = await xcloudJson<Record<string, unknown>>('/api/queue_status', {
        query: { token },
        queryKey: false,
      })
      if (q.container_id) {
        const vm = normalizeVm({ ...q, owner_id: caller.ownerId })
        if (vm) knownOwners.set(vm.containerId, caller.ownerId)
        return sendJson(res, 200, { queued: false, vm, status: String(q.status || 'ready') })
      }
      return sendJson(res, 200, {
        queued: q.status !== 'cancelled' && q.status !== 'failed',
        token,
        position: typeof q.position === 'number' ? q.position : null,
        status: String(q.status || 'queued'),
      })
    }

    // POST /api/vms/queue/cancel  { token }
    if (req.method === 'POST' && pathname === '/api/vms/queue/cancel') {
      const body = await readJsonBody(req)
      const token = String(body.token ?? '').trim()
      if (!token) return sendJson(res, 400, { error: 'Missing queue token' })
      const out = await xcloudJson<Record<string, unknown>>('/api/queue_cancel', {
        method: 'POST',
        query: { token },
      })
      return sendJson(res, 200, out)
    }

    // POST /api/vms/:action/:containerId  (start | stop | restart | delete | extend)
    const actionMatch = /^\/api\/vms\/(start|stop|restart|delete|extend)\/([A-Za-z0-9_.:-]{4,128})$/.exec(pathname)
    if (req.method === 'POST' && actionMatch) {
      const [, action, containerId] = actionMatch
      if (!caller.isAdmin) {
        const recorded = knownOwners.get(containerId)
        if (recorded && recorded !== caller.ownerId) {
          return sendJson(res, 403, { error: 'You do not own this VM.' })
        }
      }

      if (action === 'extend') {
        const body = await readJsonBody(req)
        const code = String(body.code ?? '').trim()
        if (!code) return sendJson(res, 400, { error: 'Extension code is required.' })
        const out = await xcloudJson('/api/extend_vm', {
          method: 'POST',
          queryKey: true,
          query: { container_id: containerId },
          body: { code },
        })
        return sendJson(res, 200, out)
      }

      const out = await xcloudJson<Record<string, unknown>>(`/api/${action}/${encodeURIComponent(containerId)}`, {
        method: 'GET',
        queryKey: true,
      })
      if (action === 'delete') {
        knownOwners.delete(containerId)
        cachedUrls.delete(containerId)
      }
      return sendJson(res, 200, out)
    }

    sendJson(res, 404, { error: 'Unknown VM endpoint' })
  } catch (err) {
    if (err instanceof XcloudError) {
      return sendJson(res, err.status, { error: err.message, code: err.code })
    }
    sendJson(res, 502, { error: err instanceof Error ? err.message : 'Xcloud VM request failed' })
  }
}

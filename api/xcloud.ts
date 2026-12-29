import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const DEFAULT_XCLOUD_BASE = 'https://xcloud.inknetworks.site'
const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

let cachedFileEnv: Record<string, string> | null = null
let cachedFileMtime = 0

function readDotEnvLocal(): Record<string, string> {
  const file = resolve(process.cwd(), '.env.local')
  if (!existsSync(file)) return {}
  try {
    const now = Date.now()
    if (cachedFileEnv && now - cachedFileMtime < 5000) return cachedFileEnv
    const raw = readFileSync(file, 'utf8')
    const out: Record<string, string> = {}
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq <= 0) continue
      const key = trimmed.slice(0, eq).trim()
      let val = trimmed.slice(eq + 1).trim()
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1)
      }
      out[key] = val
    }
    cachedFileEnv = out
    cachedFileMtime = now
    return out
  } catch {
    return {}
  }
}

export function getXcloudConfig(): { baseUrl: string; apiKey: string } {
  const fileEnv = readDotEnvLocal()
  const baseUrl = (process.env.XCLOUD_BASE_URL || fileEnv.XCLOUD_BASE_URL || DEFAULT_XCLOUD_BASE).replace(/\/+$/, '')
  const apiKey = (process.env.XCLOUD_API_KEY || fileEnv.XCLOUD_API_KEY || '').trim()
  return { baseUrl, apiKey }
}

export class XcloudError extends Error {
  status: number
  code: string
  constructor(status: number, message: string, code = 'xcloud_error') {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface XcloudRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  query?: Record<string, string | number | boolean | undefined | null>
  body?: unknown
  auth?: boolean
  queryKey?: boolean
  timeoutMs?: number
}

export async function xcloudJson<T = unknown>(path: string, opts: XcloudRequestOptions = {}): Promise<T> {
  const { baseUrl, apiKey } = getXcloudConfig()
  const url = new URL(path.startsWith('http') ? path : `${baseUrl}${path.startsWith('/') ? '' : '/'}${path}`)

  if (opts.query) {
    for (const [k, v] of Object.entries(opts.query)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v))
      }
    }
  }

  if (opts.queryKey) {
    if (!apiKey) throw new XcloudError(500, 'XCLOUD_API_KEY is not configured in .env.local', 'missing_api_key')
    url.searchParams.set('key', apiKey)
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': BROWSER_UA,
  }
  if ((opts.auth ?? true) && apiKey) {
    headers['X-API-Key'] = apiKey
  }
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const res = await fetch(url, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
  })

  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get('location') || ''
    await res.body?.cancel().catch(() => {})
    if (loc.includes('/blocked')) {
      throw new XcloudError(503, 'Xcloud network security temporarily rate-limited or blocked this IP.', 'xcloud_blocked')
    }
    throw new XcloudError(502, `Unexpected Xcloud redirect (${res.status} -> ${loc})`, 'xcloud_redirect')
  }

  const contentType = res.headers.get('content-type') || ''
  const text = await res.text()
  if (contentType.includes('text/html') || text.trimStart().startsWith('<!DOCTYPE html')) {
    if (text.includes('Blocked by Network Security')) {
      throw new XcloudError(503, 'Xcloud network security temporarily blocked this request.', 'xcloud_blocked')
    }
    throw new XcloudError(res.status || 502, 'Xcloud returned an unexpected HTML response.', 'xcloud_html')
  }

  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    throw new XcloudError(res.status || 502, 'Invalid JSON returned by Xcloud.', 'xcloud_bad_json')
  }

  if (!res.ok) {
    const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
    const msg =
      (typeof obj.message === 'string' && obj.message) ||
      (typeof obj.detail === 'string' && obj.detail) ||
      (typeof obj.error === 'string' && obj.error) ||
      `Xcloud HTTP ${res.status}`
    throw new XcloudError(res.status, msg)
  }

  return data as T
}

import type { IncomingMessage, ServerResponse } from 'node:http'
import { ROBLOX_FEATURED, validatedWebbloxUrl } from '../src/lib/roblox.ts'

const ICONS_URL = new URL('https://thumbnails.roblox.com/v1/places/gameicons')
const PLACE_IDS = new Set(ROBLOX_FEATURED.map(({ id }) => id))
ICONS_URL.search = new URLSearchParams({
  placeIds: [...PLACE_IDS].join(','),
  returnPolicy: 'PlaceHolder',
  size: '256x256',
  format: 'Png',
  isCircular: 'false',
}).toString()

const ROBLOX_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'

export interface RobloxCatalogGame {
  id: string
  universeId: string
  name: string
  description: string
  creatorName: string
  playerCount: number
  upVotes: number
  downVotes: number
  iconUrl: string
  bannerUrl: string
}

export interface RobloxCatalogSort {
  id: string
  title: string
  games: RobloxCatalogGame[]
}

export interface RobloxCatalogPayload {
  featured: RobloxCatalogGame | null
  sorts: RobloxCatalogSort[]
  query?: string
}

type Covers = Record<string, string>
let coverCache: { data: Covers; expires: number } | undefined
let coverRequest: Promise<Covers> | undefined

let sortsCache: { data: RobloxCatalogPayload; expires: number } | undefined
const searchCache = new Map<string, { data: RobloxCatalogPayload; expires: number }>()

function sendJson(res: ServerResponse, payload: unknown, cacheControl = 'no-store') {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cacheControl })
  res.end(JSON.stringify(payload))
}

function approvedImage(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && url.hostname.endsWith('.rbxcdn.com') ? url.href : null
  } catch {
    return null
  }
}

async function readCovers(): Promise<Covers> {
  if (coverCache && coverCache.expires > Date.now()) return coverCache.data
  coverRequest ??= (async () => {
    try {
      const response = await fetch(ICONS_URL, { signal: AbortSignal.timeout(3500), redirect: 'error' })
      if (!response.ok) throw new Error('Roblox covers are unavailable.')
      const payload = await response.json() as { data?: unknown }
      const covers: Covers = {}
      for (const cover of Array.isArray(payload.data) ? payload.data : []) {
        const id = String(cover?.targetId)
        const image = approvedImage(cover?.imageUrl)
        if (PLACE_IDS.has(id) && image && cover?.state === 'Completed') covers[id] = image
      }
      coverCache = { data: covers, expires: Date.now() + (Object.keys(covers).length ? 3_600_000 : 60_000) }
      return covers
    } catch {
      const data = coverCache?.data ?? {}
      coverCache = { data, expires: Date.now() + 60_000 }
      return data
    } finally {
      coverRequest = undefined
    }
  })()
  return coverRequest
}

async function fetchUniverseIcons(universeIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const unique = [...new Set(universeIds.filter((id) => /^\d+$/.test(id)))]
  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80)
    try {
      const u = new URL('https://thumbnails.roblox.com/v1/games/icons')
      u.search = new URLSearchParams({
        universeIds: chunk.join(','),
        returnPolicy: 'PlaceHolder',
        size: '256x256',
        format: 'Png',
        isCircular: 'false',
      }).toString()
      const res = await fetch(u, { headers: { 'User-Agent': ROBLOX_UA }, signal: AbortSignal.timeout(5000) })
      if (!res.ok) continue
      const json = (await res.json()) as { data?: Array<{ targetId?: number; state?: string; imageUrl?: string }> }
      for (const row of json.data ?? []) {
        const img = approvedImage(row.imageUrl)
        if (row.targetId && row.state === 'Completed' && img) map.set(String(row.targetId), img)
      }
    } catch {}
  }
  return map
}

async function fetchHeroBanner(universeId: string): Promise<string> {
  if (!/^\d+$/.test(universeId)) return ''
  try {
    const u = new URL('https://thumbnails.roblox.com/v1/games/multiget/thumbnails')
    u.search = new URLSearchParams({
      universeIds: universeId,
      countPerUniverse: '1',
      defaults: 'true',
      size: '768x432',
      format: 'Png',
      isCircular: 'false',
    }).toString()
    const res = await fetch(u, { headers: { 'User-Agent': ROBLOX_UA }, signal: AbortSignal.timeout(5000) })
    if (!res.ok) return ''
    const json = (await res.json()) as { data?: Array<{ thumbnails?: Array<{ state?: string; imageUrl?: string }> }> }
    const thumb = json.data?.[0]?.thumbnails?.[0]
    return thumb?.state === 'Completed' ? approvedImage(thumb.imageUrl) ?? '' : ''
  } catch {
    return ''
  }
}

interface RawExploreGame {
  universeId?: number | string
  rootPlaceId?: number | string
  name?: string
  description?: string
  creatorName?: string
  playerCount?: number
  totalUpVotes?: number
  totalDownVotes?: number
}

function normalizeGame(g: RawExploreGame): RobloxCatalogGame | null {
  const id = String(g.rootPlaceId ?? '')
  const universeId = String(g.universeId ?? '')
  if (!/^\d+$/.test(id) || !g.name) return null
  return {
    id,
    universeId,
    name: g.name,
    description: typeof g.description === 'string' ? g.description : '',
    creatorName: typeof g.creatorName === 'string' ? g.creatorName : '',
    playerCount: Number(g.playerCount) || 0,
    upVotes: Number(g.totalUpVotes) || 0,
    downVotes: Number(g.totalDownVotes) || 0,
    iconUrl: '',
    bannerUrl: '',
  }
}

async function fetchExploreCatalog(): Promise<RobloxCatalogPayload> {
  if (sortsCache && sortsCache.expires > Date.now()) return sortsCache.data

  const u = new URL('https://apis.roblox.com/explore-api/v1/get-sorts')
  u.search = new URLSearchParams({
    sessionId: `abstract-${Date.now()}`,
    device: 'computer',
    country: 'all',
  }).toString()

  const res = await fetch(u, { headers: { 'User-Agent': ROBLOX_UA }, signal: AbortSignal.timeout(6500) })
  if (!res.ok) throw new Error(`Roblox explore HTTP ${res.status}`)
  const json = (await res.json()) as {
    sorts?: Array<{ sortId?: string; sortDisplayName?: string; games?: RawExploreGame[] }>
  }

  const rawSorts = (json.sorts ?? [])
    .filter((s) => s.sortDisplayName && Array.isArray(s.games) && s.games.length > 0)
    .slice(0, 4)

  const sorts: RobloxCatalogSort[] = []
  const allUniverseIds: string[] = []
  for (const s of rawSorts) {
    const games = (s.games ?? [])
      .map(normalizeGame)
      .filter((g): g is RobloxCatalogGame => g !== null)
      .slice(0, 24)
    if (!games.length) continue
    for (const g of games) allUniverseIds.push(g.universeId)
    sorts.push({ id: String(s.sortId ?? s.sortDisplayName), title: String(s.sortDisplayName), games })
  }

  const featured = sorts[0]?.games[0] ?? null
  const [icons, bannerUrl] = await Promise.all([
    fetchUniverseIcons(allUniverseIds),
    featured ? fetchHeroBanner(featured.universeId) : Promise.resolve(''),
  ])

  for (const sort of sorts) {
    for (const g of sort.games) g.iconUrl = icons.get(g.universeId) ?? ''
  }
  if (featured) featured.bannerUrl = bannerUrl || featured.iconUrl

  const payload: RobloxCatalogPayload = { featured, sorts }
  sortsCache = { data: payload, expires: Date.now() + 5 * 60_000 }
  return payload
}

async function fetchSearchCatalog(query: string): Promise<RobloxCatalogPayload> {
  const key = query.toLowerCase()
  const hit = searchCache.get(key)
  if (hit && hit.expires > Date.now()) return hit.data

  const u = new URL('https://apis.roblox.com/search-api/omni-search')
  u.search = new URLSearchParams({
    searchQuery: query,
    sessionId: `abstract-${Date.now()}`,
    pageType: 'all',
  }).toString()

  const res = await fetch(u, { headers: { 'User-Agent': ROBLOX_UA }, signal: AbortSignal.timeout(6500) })
  if (!res.ok) throw new Error(`Roblox search HTTP ${res.status}`)
  const json = (await res.json()) as {
    searchResults?: Array<{ contentGroupType?: string; contents?: RawExploreGame[] }>
  }

  const games: RobloxCatalogGame[] = []
  for (const group of json.searchResults ?? []) {
    if (group.contentGroupType && group.contentGroupType !== 'Game') continue
    for (const raw of group.contents ?? []) {
      const g = normalizeGame(raw)
      if (g) games.push(g)
    }
  }

  const top = games.slice(0, 36)
  const featured = top[0] ?? null
  const [icons, bannerUrl] = await Promise.all([
    fetchUniverseIcons(top.map((g) => g.universeId)),
    featured ? fetchHeroBanner(featured.universeId) : Promise.resolve(''),
  ])
  for (const g of top) g.iconUrl = icons.get(g.universeId) ?? ''
  if (featured) featured.bannerUrl = bannerUrl || featured.iconUrl

  const payload: RobloxCatalogPayload = {
    featured,
    sorts: top.length ? [{ id: 'search', title: `Results for "${query}"`, games: top }] : [],
    query,
  }
  if (searchCache.size > 60) searchCache.clear()
  searchCache.set(key, { data: payload, expires: Date.now() + 2 * 60_000 })
  return payload
}

let probedLauncher: { ok: boolean; expires: number } | null = null

async function isLocalWebbloxUp(): Promise<boolean> {
  if (probedLauncher && probedLauncher.expires > Date.now()) return probedLauncher.ok
  const port = process.env.WEBBLOX_PORT ?? '8080'
  let ok = false
  try {
    const res = await fetch(`http://127.0.0.1:${port}/abstractblox/`, {
      method: 'HEAD',
      signal: AbortSignal.timeout(1200),
    })
    ok = res.ok
  } catch {
    ok = false
  }
  probedLauncher = { ok, expires: Date.now() + 15_000 }
  return ok
}

function sameOriginLauncherUrl(req?: IncomingMessage): string | null {
  const reqHost = req?.headers.host
  if (!reqHost) return null
  const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(reqHost)
  const proto = req?.headers['x-forwarded-proto'] === 'https' || reqHost.endsWith('.trycloudflare.com')
    ? 'https'
    : (localHost ? 'http' : 'https')
  return `${proto}://${reqHost}/abstractblox/`
}

export async function sendRobloxLauncher(res: ServerResponse, req?: IncomingMessage) {
  const configured = validatedWebbloxUrl(process.env.WEBBLOX_URL)
  if (!configured) {
    if (await isLocalWebbloxUp()) {
      sendJson(res, { launcherUrl: sameOriginLauncherUrl(req) })
      return
    }
    sendJson(res, { launcherUrl: null })
    return
  }
  const reqHost = req?.headers.host
  const localConfigured = ['localhost', '127.0.0.1', '[::1]'].includes(configured.hostname)
  if (reqHost && localConfigured && !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(reqHost)) {
    sendJson(res, { launcherUrl: sameOriginLauncherUrl(req) })
    return
  }
  sendJson(res, { launcherUrl: configured.href })
}

export async function sendRobloxCovers(res: ServerResponse) {
  sendJson(res, { covers: await readCovers() }, 'public, max-age=60')
}

export async function sendRobloxGames(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/api/roblox/games', 'http://localhost')
  const q = (url.searchParams.get('q') ?? '').trim()
  try {
    const payload = q ? await fetchSearchCatalog(q) : await fetchExploreCatalog()
    sendJson(res, payload, 'public, max-age=60')
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify({
      error: err instanceof Error ? err.message : 'Roblox catalog unavailable',
      featured: null,
      sorts: [],
    }))
  }
}

export async function receiveRobloxLog(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = []
  let size = 0
  try {
    for await (const chunk of req) {
      size += chunk.length
      if (size > 4096) break
      chunks.push(Buffer.from(chunk))
    }
    const raw = Buffer.concat(chunks).toString('utf8')
    const data = JSON.parse(raw) as { step?: unknown; detail?: unknown }
    const step = String(data.step ?? 'event').slice(0, 80)
    const detail = String(data.detail ?? '').replace(/WARNING:-DO-NOT-SHARE[^\s"']*/gi, '[redacted]').slice(0, 300)
    console.log(`[webblox:client] ${new Date().toISOString()} ${step}${detail ? ` — ${detail}` : ''}`)
  } catch {}
  res.writeHead(204, { 'Cache-Control': 'no-store' })
  res.end()
}

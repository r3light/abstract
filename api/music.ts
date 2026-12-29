import type { IncomingMessage, ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { deezerSearch } from './deezer.ts'
import { jiosaavnSearch } from './music-jiosaavn.ts'
import { musicLibraryStatus, serveLibraryTrack } from './music-library.ts'
import { soundcloudSearch } from './music-soundcloud.ts'
import { evictMusicStream, proxyUpstreamRanged, resolveMusicStream, serveLocalAudioFile } from './music-stream.ts'
import { xcloudMusicBrowse, xcloudMusicSearch } from './music-xcloud.ts'
import {
  BROWSE_PLAYLISTS,
  tidalPlaylistTracks,
  tidalRecommendations,
  tidalSearchTracks,
  type ClientTrack,
  type MusicSource,
} from './music-tidal.ts'

type BrowseRows = { tracks: ClientTrack[]; featured: ClientTrack[] }

const TTL = 15 * 60_000
const searchCache = new Map<string, { at: number; items: ClientTrack[] }>()
const browseCache = new Map<string, { at: number; rows: BrowseRows }>()

const GENRE_QUERIES: Record<string, string> = {
  hits: 'top hits',
  pop: 'pop',
  hiphop: 'hip hop rap',
  indie: 'indie',
  rock: 'rock',
  rnb: 'rnb soul',
  latin: 'latin',
  electronic: 'electronic house',
  kpop: 'kpop',
  chill: 'lofi chill',
}

const ALLOWED_ART_HOSTS = new Set([
  'resources.tidal.com',
  'cdn-images.dzcdn.net',
  'i.ytimg.com',
  'static.qobuz.com',
  'i1.sndcdn.com',
  'i2.sndcdn.com',
  'i3.sndcdn.com',
  'i4.sndcdn.com',
])

const ALLOWED_ART_SUFFIXES = [
  '.tidal.com',
  '.sndcdn.com',
  '.googleusercontent.com',
  '.ggpht.com',
  '.ytimg.com',
  '.scdn.co',
]

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

async function searchTracks(query: string, limit: number, preferredSource?: string): Promise<ClientTrack[]> {
  if (!query) return []
  const key = `${preferredSource || 'auto'}:${query.toLowerCase()}:${limit}`
  const hit = searchCache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.items

  const order: MusicSource[] =
    preferredSource === 'soundcloud'
      ? ['soundcloud', 'tidal', 'deezer']
      : preferredSource === 'deezer'
        ? ['deezer', 'tidal', 'soundcloud']
        : ['tidal', 'soundcloud', 'deezer']

  let items: ClientTrack[] = []
  for (const src of order) {
    try {
      if (src === 'tidal') items = await tidalSearchTracks(query, limit)
      else if (src === 'soundcloud') items = await soundcloudSearch(query, limit)
      else items = await deezerSearch(query, limit)
      if (items.length > 0) break
    } catch {
      continue
    }
  }
  if (!items.length) throw new Error('All music search sources failed')

  if (searchCache.size > 200) searchCache.clear()
  searchCache.set(key, { at: Date.now(), items })
  return items
}

async function browse(genre: string): Promise<BrowseRows> {
  const key = genre in BROWSE_PLAYLISTS ? genre : 'hits'
  const hit = browseCache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.rows

  let tracks: ClientTrack[] = []
  try {
    tracks = await tidalPlaylistTracks(BROWSE_PLAYLISTS[key], 30)
  } catch {
    // Fall back to search if Tidal editorial playlist fails.
  }
  if (!tracks.length) {
    try {
      tracks = await xcloudMusicBrowse(key, 30)
    } catch {}
  }
  if (!tracks.length) {
    tracks = await searchTracks(GENRE_QUERIES[key] || 'top hits', 30)
  }

  const rows: BrowseRows = { tracks, featured: tracks.slice(0, 12) }
  browseCache.set(key, { at: Date.now(), rows })
  return rows
}

function artworkUrl(raw: string, base?: URL): URL | null {
  try {
    const url = new URL(raw, base)
    if (url.protocol !== 'https:' || url.username || url.password) return null
    const host = url.hostname.toLowerCase()
    if (ALLOWED_ART_HOSTS.has(host) || ALLOWED_ART_SUFFIXES.some((s) => host.endsWith(s))) {
      return url
    }
  } catch {}
  return null
}

function pipeArtwork(url: URL, req: IncomingMessage, res: ServerResponse, redirects = 0) {
  const out = httpsRequest(
    url,
    {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      signal: AbortSignal.timeout(10_000),
    },
    (upstream) => {
      const status = upstream.statusCode ?? 502
      if (status >= 300 && status < 400 && upstream.headers.location) {
        upstream.resume()
        const next = artworkUrl(upstream.headers.location, url)
        if (!next || redirects >= 5) return sendJson(res, 502, { error: 'Artwork redirect failed' })
        pipeArtwork(next, req, res, redirects + 1)
        return
      }

      const type = upstream.headers['content-type']
      if (status !== 200 || !type?.startsWith('image/')) {
        upstream.resume()
        return sendJson(res, 502, { error: 'Artwork unavailable' })
      }

      res.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': 'public, max-age=3600',
        'Access-Control-Allow-Origin': '*',
        ...(upstream.headers['content-length'] && { 'Content-Length': upstream.headers['content-length'] }),
      })
      upstream.pipe(res)
    },
  )
  out.on('error', () => {
    if (res.headersSent) res.destroy()
    else sendJson(res, 502, { error: 'Artwork unavailable' })
  })
  res.once('close', () => out.destroy())
  out.end()
}

function parseSourceParam(raw: string | null): MusicSource | undefined {
  const s = raw?.toLowerCase()
  if (s === 'tidal' || s === 'monochrome' || s === 'soundcloud' || s === 'deezer' || s === 'jiosaavn' || s === 'xcloud') return s
  return undefined
}

const X8_MUSIC_BASE = (process.env.X8_MUSIC_URL || 'http://127.0.0.1:2010').replace(/\/+$/, '')
let x8DownUntil = 0

async function proxyToX8Music(req: IncomingMessage, res: ServerResponse, fullUrl: string): Promise<boolean> {
  if (Date.now() < x8DownUntil) return false
  try {
    const upstream = await fetch(`${X8_MUSIC_BASE}${fullUrl}`, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: {
        ...(req.headers.range ? { range: String(req.headers.range) } : {}),
        ...(req.headers.accept ? { accept: String(req.headers.accept) } : {}),
      },
      signal: AbortSignal.timeout(fullUrl.startsWith('/api/music/stream') ? 45_000 : 12_000),
    })
    if (!upstream.ok && upstream.status !== 206 && upstream.status !== 416) {
      await upstream.body?.cancel().catch(() => {})
      return false
    }
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' }
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      const v = upstream.headers.get(h)
      if (v) headers[h] = v
    }
    if (fullUrl.startsWith('/api/music/stream')) {
      headers['X-Abstract-Stream-Source'] = 'x8rr-music'
      headers['X-Abstract-Preview'] = '0'
    }
    res.writeHead(upstream.status, headers)
    if (req.method === 'HEAD' || !upstream.body) {
      res.end()
      return true
    }
    const reader = upstream.body.getReader()
    res.once('close', () => { void reader.cancel().catch(() => {}) })
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!res.destroyed && value?.byteLength) res.write(value)
    }
    if (!res.destroyed) res.end()
    return true
  } catch {
    x8DownUntil = Date.now() + 10_000
    return false
  }
}

export async function handleMusic(req: IncomingMessage, res: ServerResponse) {
  const { pathname, searchParams, search } = new URL(req.url ?? '/', 'http://localhost')

  // Route search through Xcloud first (unless JioSaavn is explicitly selected), with JioSaavn backup
  if (pathname === '/api/music/search') {
    const q = (searchParams.get('q') ?? '').trim()
    const provider = (searchParams.get('provider') ?? 'auto').toLowerCase()
    const limit = Math.min(30, Math.max(1, Number(searchParams.get('limit')) || 15))
    if (!q) return sendJson(res, 200, { items: [] })
    if (provider === 'xcloud' || provider === 'auto') {
      try {
        const items = await xcloudMusicSearch(q, limit)
        if (items.length > 0) return sendJson(res, 200, { items, source: 'xcloud' })
      } catch {}
    }
    try {
      const items = await jiosaavnSearch(q, limit)
      if (items.length > 0) return sendJson(res, 200, { items, source: 'jiosaavn' })
    } catch {}
  }

  // Forward remaining album & artist routes to x8rr/music only if JioSaavn didn't handle it
  if (
    pathname !== '/api/music/lyrics' &&
    pathname !== '/api/music/library' &&
    pathname !== '/api/music/stream-info' &&
    pathname !== '/api/music/stream' &&
    pathname !== '/api/music/search' &&
    pathname !== '/api/music/browse' &&
    (await proxyToX8Music(req, res, `${pathname}${search}`))
  ) {
    return
  }

  if (pathname === '/api/music/stream-info') {
    const id = (searchParams.get('id') ?? '').trim()
    if (!id) return sendJson(res, 400, { error: 'Missing track ID' })
    try {
      const resolved = await resolveMusicStream({
        id,
        source: parseSourceParam(searchParams.get('source')),
        title: searchParams.get('title') ?? undefined,
        artist: searchParams.get('artist') ?? undefined,
        isrc: searchParams.get('isrc') ?? undefined,
        duration: Number(searchParams.get('duration')) || undefined,
        quality: searchParams.get('quality') ?? undefined,
      })
      return sendJson(res, 200, {
        source: resolved.source,
        isPreview: Boolean(resolved.isPreview),
      })
    } catch {
      return sendJson(res, 200, { source: 'unknown', isPreview: false })
    }
  }

  if (pathname === '/api/music/library' || pathname === '/api/music/source') {
    const local = await musicLibraryStatus()
    return sendJson(res, 200, {
      configured: true,
      status: 'ready',
      source: 'tidal',
      localLibrary: local,
    })
  }

  if (pathname === '/api/music/art') {
    const url = artworkUrl(searchParams.get('u') ?? '')
    if (!url) return sendJson(res, 400, { error: 'Invalid artwork URL' })
    pipeArtwork(url, req, res)
    return
  }

  if (pathname === '/api/music/browse') {
    try {
      const rows = await browse((searchParams.get('genre') ?? 'hits').toLowerCase())
      return sendJson(res, 200, { rows })
    } catch {
      return sendJson(res, 502, { error: 'Music browse failed' })
    }
  }

  if (pathname === '/api/music/search') {
    try {
      const q = (searchParams.get('q') ?? '').trim()
      const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit')) || 28))
      const items = await searchTracks(q, limit, searchParams.get('source') ?? undefined)
      return sendJson(res, 200, { items })
    } catch {
      return sendJson(res, 502, { error: 'Music search failed' })
    }
  }

  if (pathname === '/api/music/recommendations') {
    const id = searchParams.get('id') ?? ''
    if (!id) return sendJson(res, 400, { error: 'Missing track ID' })
    try {
      const items = await tidalRecommendations(id)
      return sendJson(res, 200, { items })
    } catch {
      return sendJson(res, 502, { error: 'Recommendations unavailable' })
    }
  }

  if (pathname === '/api/music/track') {
    const id = searchParams.get('id') ?? ''
    if (!id) return sendJson(res, 400, { error: 'Missing track ID' })
    try {
      const resolved = await resolveMusicStream({
        id,
        source: parseSourceParam(searchParams.get('source')),
        title: searchParams.get('title') ?? undefined,
        artist: searchParams.get('artist') ?? undefined,
        isrc: searchParams.get('isrc') ?? undefined,
        duration: Number(searchParams.get('duration')) || undefined,
        quality: searchParams.get('quality') ?? undefined,
      })
      return sendJson(res, 200, {
        url: resolved.url ?? `/api/music/stream?${searchParams.toString()}`,
        mimeType: resolved.mimeType,
        source: resolved.source,
        quality: resolved.quality,
      })
    } catch (err) {
      return sendJson(res, 502, {
        error: 'Could not resolve audio stream',
        detail: err instanceof Error ? err.message : String(err),
      })
    }
  }

  if (pathname === '/api/music/stream') {
    const id = searchParams.get('id') ?? ''
    if (!id) return sendJson(res, 400, { error: 'Missing track ID' })

    const params = {
      id,
      source: parseSourceParam(searchParams.get('source')),
      provider: searchParams.get('provider') ?? undefined,
      title: searchParams.get('title') ?? undefined,
      artist: searchParams.get('artist') ?? undefined,
      isrc: searchParams.get('isrc') ?? undefined,
      duration: Number(searchParams.get('duration')) || undefined,
      quality: searchParams.get('quality') ?? undefined,
    }

    try {
      const resolved = await resolveMusicStream(params)
      res.setHeader('X-Abstract-Stream-Source', resolved.source)
      res.setHeader('X-Abstract-Preview', resolved.isPreview ? '1' : '0')
      if (resolved.file) {
        const outcome = await serveLocalAudioFile(req, res, resolved.file, resolved.mimeType)
        if (outcome === 'upstream-error') evictMusicStream(params)
        return
      }
      if (!resolved.url) throw new Error('Resolved stream missing URL')
      const outcome = await proxyUpstreamRanged(req, res, resolved.url, resolved.mimeType)
      if (outcome === 'upstream-error') evictMusicStream(params)
      return
    } catch (err) {
      if ((await musicLibraryStatus()) === 'ready' && /^\d{1,15}$/.test(id)) {
        return serveLibraryTrack(id, req, res)
      }
      return sendJson(res, 502, {
        error: 'Audio stream unavailable',
        detail: err instanceof Error ? err.message : String(err),
      })
    }
  }

  if (pathname === '/api/music/lyrics') {
    const title = (searchParams.get('title') ?? '').trim()
    const artist = (searchParams.get('artist') ?? '').trim()
    const album = (searchParams.get('album') ?? '').trim()
    const duration = Math.round(Number(searchParams.get('duration')) || 0)
    if (!title) return sendJson(res, 400, { error: 'Missing track title' })
    try {
      const qs = new URLSearchParams({
        track_name: title,
        ...(artist ? { artist_name: artist } : {}),
        ...(album ? { album_name: album } : {}),
        ...(duration > 0 ? { duration: String(duration) } : {}),
      })
      let r = await fetch(`https://lrclib.net/api/get?${qs.toString()}`, {
        headers: { 'user-agent': 'AbstractV4/4.0 (https://github.com/Fracital/abstract)' },
        signal: AbortSignal.timeout(5000),
      })
      let data: { syncedLyrics?: string | null; plainLyrics?: string | null; instrumental?: boolean } | null = null
      if (r.ok) {
        data = (await r.json()) as typeof data
      } else {
        const searchQs = new URLSearchParams({ q: `${title} ${artist}`.trim() })
        r = await fetch(`https://lrclib.net/api/search?${searchQs.toString()}`, {
          headers: { 'user-agent': 'AbstractV4/4.0 (https://github.com/Fracital/abstract)' },
          signal: AbortSignal.timeout(5000),
        })
        if (r.ok) {
          const arr = (await r.json()) as Array<{ syncedLyrics?: string | null; plainLyrics?: string | null; instrumental?: boolean; duration?: number }>
          data = arr.find((x) => x.syncedLyrics && (!duration || Math.abs((x.duration ?? duration) - duration) <= 5))
            ?? arr.find((x) => x.syncedLyrics)
            ?? arr.find((x) => x.plainLyrics)
            ?? arr[0]
            ?? null
        }
      }
      return sendJson(res, 200, {
        synced: data?.syncedLyrics ?? null,
        plain: data?.plainLyrics ?? null,
        instrumental: Boolean(data?.instrumental),
      })
    } catch {
      return sendJson(res, 200, { synced: null, plain: null, instrumental: false })
    }
  }

  sendJson(res, 404, { error: 'Unknown music endpoint' })
}

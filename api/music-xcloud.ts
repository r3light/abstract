import { execFile } from 'node:child_process'
import { existsSync, promises as fsp } from 'node:fs'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import type { ResolvedStream } from './music-stream.ts'
import type { ClientTrack } from './music-tidal.ts'
import { getXcloudConfig, xcloudJson } from './xcloud.ts'

const execFileAsync = promisify(execFile)

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/
const CACHE_DIR = resolve(process.cwd(), '.data/xcloud-audio')
const FFMPEG_CANDIDATES = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg', 'ffmpeg']
const inFlightRemux = new Map<string, Promise<string>>()

interface InkTubeVideo {
  id: string
  title: string
  channel?: string
  thumbnail: string
  duration?: string
  durationSec?: number | null
  live?: boolean
}

interface InkTubeSearchResponse {
  items?: InkTubeVideo[]
}

interface InkTubeStreamItem {
  url?: string
  type?: string
  provider?: string
  quality?: string
}

interface InkTubeStreamResponse {
  videoId: string
  title?: string
  durationSec?: number | null
  live?: boolean
  hlsUrl?: string
  streams?: InkTubeStreamItem[]
}

function findFfmpeg(): string {
  for (const bin of FFMPEG_CANDIDATES) {
    if (bin === 'ffmpeg' || existsSync(bin)) return bin
  }
  return 'ffmpeg'
}

function parseDurationText(raw?: string): number {
  if (!raw) return 0
  const parts = raw.split(':').map((n) => Number(n))
  if (parts.some((n) => !Number.isFinite(n))) return 0
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return 0
}

function cleanTrackTitle(title: string, artist: string): { title: string; artist: string } {
  let cleanTitle = title.replace(/\s*\((?:Official\s*(?:Music\s*)?(?:Video|Audio|Lyric\s*Video)|Visualizer|HD|4K)\)\s*/gi, ' ').replace(/\s*\[(?:Official[^\]]*|4K|HD|Lyrics?)\]\s*/gi, ' ').replace(/\s+/g, ' ').trim()
  let cleanArtist = (artist || 'Unknown Artist').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim() || 'Unknown Artist'

  const dashIdx = cleanTitle.indexOf(' - ')
  if (dashIdx > 1 && cleanTitle.slice(0, dashIdx).toLowerCase() === cleanArtist.toLowerCase()) {
    cleanTitle = cleanTitle.slice(dashIdx + 3).trim()
  }
  return { title: cleanTitle || title, artist: cleanArtist }
}

function toClientTrack(v: InkTubeVideo): ClientTrack {
  const meta = cleanTrackTitle(v.title, v.channel || '')
  return {
    id: v.id,
    title: meta.title,
    artist: meta.artist,
    album: 'Xcloud Music',
    artwork: v.thumbnail || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
    duration: typeof v.durationSec === 'number' && v.durationSec > 0 ? v.durationSec : parseDurationText(v.duration),
    source: 'xcloud',
  }
}

export async function xcloudMusicSearch(query: string, limit = 20): Promise<ClientTrack[]> {
  const q = query.trim()
  if (!q) return []
  const data = await xcloudJson<InkTubeSearchResponse>('/api/entertain/youtube/search', {
    query: { q, sort: 'relevance' },
    auth: false,
    timeoutMs: 10_000,
  })
  const items = (data.items ?? []).filter((v) => v && YT_ID_RE.test(v.id) && !v.live)
  return items.slice(0, limit).map(toClientTrack)
}

export async function xcloudMusicBrowse(genre: string, limit = 30): Promise<ClientTrack[]> {
  if (!genre || genre === 'hits') {
    const data = await xcloudJson<InkTubeSearchResponse>('/api/entertain/youtube/browse', {
      query: { category: 'music' },
      auth: false,
      timeoutMs: 10_000,
    })
    const items = (data.items ?? []).filter((v) => v && YT_ID_RE.test(v.id) && !v.live)
    if (items.length > 0) return items.slice(0, limit).map(toClientTrack)
  }
  const genreQueries: Record<string, string> = {
    hits: 'top hits official audio',
    pop: 'pop hits official audio',
    hiphop: 'hip hop rap official audio',
    indie: 'indie music official audio',
    rock: 'rock classics official audio',
    rnb: 'rnb soul official audio',
    latin: 'latin hits official audio',
    electronic: 'electronic house official audio',
    kpop: 'kpop hits official audio',
    chill: 'lofi chill beats music',
  }
  return xcloudMusicSearch(genreQueries[genre] || `${genre} music`, limit)
}

function normalize(s?: string): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function pickBestVideo(items: InkTubeVideo[], title?: string, artist?: string, duration?: number): InkTubeVideo | null {
  const candidates = items.filter((v) => v && YT_ID_RE.test(v.id) && !v.live)
  if (!candidates.length) return null
  const wantTitle = normalize(title)
  const wantArtist = normalize(artist)
  let best = candidates[0]
  let bestScore = -1e9
  for (const v of candidates) {
    let score = 0
    const gotTitle = normalize(v.title)
    const gotChannel = normalize(v.channel)
    if (wantTitle && gotTitle.includes(wantTitle)) score += 6
    if (wantArtist && (gotChannel.includes(wantArtist) || gotTitle.includes(wantArtist))) score += 5
    if (/audio|topic|lyric/i.test(`${v.title} ${v.channel ?? ''}`)) score += 2
    if (/live|concert|cover|karaoke|reaction|hour loop/i.test(v.title) && !/live/i.test(title ?? '')) score -= 5
    const dur = typeof v.durationSec === 'number' && v.durationSec > 0 ? v.durationSec : parseDurationText(v.duration)
    if (duration && dur > 0) {
      const diff = Math.abs(dur - duration)
      if (diff <= 6) score += 5
      else if (diff <= 20) score += 2
      else if (diff > 90) score -= 6
    }
    if (score > bestScore) {
      bestScore = score
      best = v
    }
  }
  return best
}

function absoluteXcloudUrl(raw: string): string {
  if (/^https?:\/\//i.test(raw)) return raw
  const { baseUrl } = getXcloudConfig()
  return `${baseUrl}${raw.startsWith('/') ? '' : '/'}${raw}`
}

const HLS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

async function fetchText(url: string, timeoutMs = 12_000): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': HLS_UA, Accept: '*/*' },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`Xcloud HLS playlist HTTP ${res.status}`)
  return res.text()
}

async function fetchBytes(url: string, timeoutMs = 15_000): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { 'User-Agent': HLS_UA, Accept: '*/*' },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) throw new Error(`Xcloud HLS segment HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

function resolvePlaylistUri(uri: string, parentUrl: string): string {
  const clean = uri.trim()
  if (/^https?:\/\//i.test(clean)) return clean
  if (clean.startsWith('/')) return absoluteXcloudUrl(clean)
  return new URL(clean, parentUrl).href
}

function pickMediaPlaylistUrl(masterM3u8: string, masterUrl: string): string {
  const lines = masterM3u8.split(/\r?\n/).map((l) => l.trim())
  // 1. Prefer dedicated #EXT-X-MEDIA:TYPE=AUDIO rendition so we only download audio bytes!
  let defaultAudio: string | null = null
  let firstAudio: string | null = null
  for (const line of lines) {
    if (!line.startsWith('#EXT-X-MEDIA:') || !/TYPE=AUDIO/i.test(line)) continue
    const uriMatch = /URI="([^"]+)"/i.exec(line)
    if (!uriMatch) continue
    const resolved = resolvePlaylistUri(uriMatch[1], masterUrl)
    firstAudio ??= resolved
    if (/DEFAULT=YES/i.test(line)) defaultAudio = resolved
  }
  if (defaultAudio || firstAudio) return (defaultAudio || firstAudio)!

  // 2. Otherwise pick the lowest-bandwidth #EXT-X-STREAM-INF variant (fastest audio extraction)
  let lowestBw = Infinity
  let bestVariant: string | null = null
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF:')) continue
    const bwMatch = /BANDWIDTH=(\d+)/i.exec(lines[i])
    const bw = bwMatch ? Number(bwMatch[1]) : 1e9
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j]) continue
      if (lines[j].startsWith('#')) break
      if (bw < lowestBw) {
        lowestBw = bw
        bestVariant = resolvePlaylistUri(lines[j], masterUrl)
      }
      break
    }
  }
  return bestVariant || masterUrl
}

function extractSegmentUrls(mediaM3u8: string, playlistUrl: string): { initUrl: string | null; segments: string[] } {
  let initUrl: string | null = null
  const segments: string[] = []
  for (const raw of mediaM3u8.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('#EXT-X-MAP:')) {
      const m = /URI="([^"]+)"/i.exec(line)
      if (m) initUrl = resolvePlaylistUri(m[1], playlistUrl)
      continue
    }
    if (line.startsWith('#')) continue
    segments.push(resolvePlaylistUri(line, playlistUrl))
  }
  return { initUrl, segments }
}

async function downloadSegmentsParallel(urls: string[], concurrency = 6): Promise<Buffer[]> {
  const results = new Array<Buffer>(urls.length)
  let nextIdx = 0
  const workers = Array.from({ length: Math.min(concurrency, urls.length) }, async () => {
    for (;;) {
      const idx = nextIdx++
      if (idx >= urls.length) break
      results[idx] = await fetchBytes(urls[idx])
    }
  })
  await Promise.all(workers)
  return results
}

async function remuxHlsToM4a(videoId: string, hlsUrl: string): Promise<string> {
  await fsp.mkdir(CACHE_DIR, { recursive: true })
  const outFile = resolve(CACHE_DIR, `${videoId}.m4a`)
  const existing = await fsp.stat(outFile).catch(() => null)
  if (existing && existing.size > 16_384) return outFile

  let job = inFlightRemux.get(videoId)
  if (!job) {
    job = (async () => {
      const masterText = await fetchText(hlsUrl)
      const isMaster = masterText.includes('#EXT-X-STREAM-INF') || masterText.includes('#EXT-X-MEDIA:')
      const mediaUrl = isMaster ? pickMediaPlaylistUrl(masterText, hlsUrl) : hlsUrl
      const mediaText = mediaUrl === hlsUrl ? masterText : await fetchText(mediaUrl)
      const { initUrl, segments } = extractSegmentUrls(mediaText, mediaUrl)
      if (!segments.length) throw new Error('Xcloud HLS playlist contained no media segments')

      const allUrls = initUrl ? [initUrl, ...segments] : segments
      const buffers = await downloadSegmentsParallel(allUrls, 6)
      const stamp = `${process.pid}.${Date.now()}`
      const tmpIn = resolve(CACHE_DIR, `${videoId}.${stamp}.tmp.ts`)
      const tmpOut = resolve(CACHE_DIR, `${videoId}.${stamp}.tmp.m4a`)
      await fsp.writeFile(tmpIn, Buffer.concat(buffers))

      const ffmpeg = findFfmpeg()
      try {
        try {
          await execFileAsync(
            ffmpeg,
            [
              '-hide_banner',
              '-loglevel',
              'error',
              '-y',
              '-i',
              tmpIn,
              '-vn',
              '-c:a',
              'copy',
              '-bsf:a',
              'aac_adtstoasc',
              '-movflags',
              '+faststart',
              tmpOut,
            ],
            { timeout: 20_000 },
          )
        } catch {
          await execFileAsync(
            ffmpeg,
            [
              '-hide_banner',
              '-loglevel',
              'error',
              '-y',
              '-i',
              tmpIn,
              '-vn',
              '-c:a',
              'aac',
              '-b:a',
              '192k',
              '-movflags',
              '+faststart',
              tmpOut,
            ],
            { timeout: 30_000 },
          )
        }
      } finally {
        await fsp.rm(tmpIn, { force: true }).catch(() => {})
      }

      const st = await fsp.stat(tmpOut).catch(() => null)
      if (!st || st.size < 4096) {
        await fsp.rm(tmpOut, { force: true }).catch(() => {})
        throw new Error('Xcloud HLS audio remux produced an empty file')
      }
      await fsp.rename(tmpOut, outFile)
      return outFile
    })().finally(() => {
      inFlightRemux.delete(videoId)
    })
    inFlightRemux.set(videoId, job)
  }
  return job
}

export async function resolveXcloudStream(params: {
  id?: string
  source?: string
  title?: string
  artist?: string
  duration?: number
}): Promise<ResolvedStream | null> {
  let videoId = params.source === 'xcloud' && params.id && YT_ID_RE.test(params.id) ? params.id : null

  if (!videoId) {
    const q = [params.artist, params.title].filter(Boolean).join(' ').trim()
    if (!q) return null
    const search = await xcloudJson<InkTubeSearchResponse>('/api/entertain/youtube/search', {
      query: { q: `${q} audio`, sort: 'relevance' },
      auth: false,
      timeoutMs: 10_000,
    })
    const best = pickBestVideo(search.items ?? [], params.title, params.artist, params.duration)
    videoId = best?.id ?? null
  }
  if (!videoId) return null

  const streamInfo = await xcloudJson<InkTubeStreamResponse>(`/api/entertain/youtube/stream/${encodeURIComponent(videoId)}`, {
    auth: false,
    timeoutMs: 14_000,
  })

  // Prefer any direct progressive audio/mp4 stream if Xcloud exposes one
  const directAudio = (streamInfo.streams ?? []).find(
    (s) => s.url && s.type && (s.type.startsWith('audio/') || s.type === 'video/mp4') && !s.url.includes('.m3u8'),
  )
  if (directAudio?.url) {
    return {
      url: absoluteXcloudUrl(directAudio.url),
      mimeType: directAudio.type?.startsWith('audio/') ? directAudio.type : 'audio/mp4',
      source: 'xcloud',
      quality: directAudio.quality,
      isPreview: false,
    }
  }

  if (!streamInfo.hlsUrl) return null
  const hlsAbsUrl = absoluteXcloudUrl(streamInfo.hlsUrl)
  const file = await remuxHlsToM4a(videoId, hlsAbsUrl)
  return {
    file,
    mimeType: 'audio/mp4',
    source: 'xcloud',
    isPreview: false,
  }
}

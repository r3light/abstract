import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface YtdlpAudioResult {
  file?: string
  url?: string
  mimeType: string
  source: 'scdlp' | 'ytm'
  isPreview: boolean
}

const CACHE_DIR = path.join(os.tmpdir(), 'abstract-music-ytdlp-cache')
const MAX_CACHE_BYTES = 512 * 1024 * 1024
const TIMEOUT_MS = 25_000
const inFlight = new Map<string, Promise<YtdlpAudioResult | null>>()

function mimeForExt(file: string): string {
  const ext = path.extname(file).toLowerCase()
  if (ext === '.mp3') return 'audio/mpeg'
  if (ext === '.webm') return 'audio/webm'
  if (ext === '.ogg' || ext === '.opus') return 'audio/ogg'
  return 'audio/mp4'
}

function hashKey(artist: string, title: string): string {
  return crypto
    .createHash('sha1')
    .update(`${artist.trim().toLowerCase()}|${title.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 16)
}

async function pruneCache(): Promise<void> {
  try {
    const names = await fsp.readdir(CACHE_DIR)
    const entries: Array<{ file: string; size: number; mtime: number }> = []
    let total = 0
    for (const name of names) {
      if (name.includes('.part')) continue
      const file = path.join(CACHE_DIR, name)
      const st = await fsp.stat(file).catch(() => null)
      if (!st?.isFile()) continue
      total += st.size
      entries.push({ file, size: st.size, mtime: st.mtimeMs })
    }
    if (total <= MAX_CACHE_BYTES) return
    entries.sort((a, b) => a.mtime - b.mtime)
    for (const e of entries) {
      if (total <= MAX_CACHE_BYTES * 0.75) break
      await fsp.rm(e.file, { force: true }).catch(() => {})
      total -= e.size
    }
  } catch {}
}

async function findCachedFile(key: string): Promise<string | null> {
  try {
    const names = await fsp.readdir(CACHE_DIR)
    for (const name of names) {
      if (!name.startsWith(`dl-${key}.`) || name.endsWith('.part') || name.endsWith('.ytdl')) continue
      const full = path.join(CACHE_DIR, name)
      const st = await fsp.stat(full).catch(() => null)
      if (st?.isFile() && st.size > 64 * 1024) return full
    }
  } catch {}
  return null
}

function runYtdlp(query: string, outTemplate: string): Promise<boolean> {
  return new Promise((resolve) => {
    const bin = process.env.YTDLP_BIN?.trim() || 'yt-dlp'
    const args = [
      '--no-playlist',
      '--no-warnings',
      '--quiet',
      '--match-filter', 'duration >= 45 & duration <= 600 & !is_live',
      '-f', 'bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio/best',
      '--max-filesize', '25M',
      '-o', outTemplate,
      query,
    ]
    const proc = spawn(bin, args, { stdio: 'ignore' })
    const timer = setTimeout(() => {
      try { proc.kill('SIGKILL') } catch {}
      resolve(false)
    }, TIMEOUT_MS)
    proc.on('error', () => {
      clearTimeout(timer)
      resolve(false)
    })
    proc.on('close', (code) => {
      clearTimeout(timer)
      resolve(code === 0)
    })
  })
}

async function tryScdlpService(artist: string, title: string): Promise<YtdlpAudioResult | null> {
  const raw = process.env.SC_DLP_BASES?.trim()
  if (!raw) return null
  const bases = raw.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean)
  const q = `${title} ${artist}`.trim()
  for (const base of bases) {
    try {
      const searchRes = await fetch(`${base}/api/music/search?q=${encodeURIComponent(q)}&limit=3`, {
        signal: AbortSignal.timeout(6000),
      })
      if (!searchRes.ok) continue
      const text = await searchRes.text()
      const line = text.split('\n').find((l) => l.startsWith('data: '))
      if (!line) continue
      const parsed = JSON.parse(line.slice(6)) as { permalink_url?: string; url?: string }
      const target = parsed.permalink_url || parsed.url
      if (!target) continue
      return {
        url: `${base}/api/sc/stream?url=${encodeURIComponent(target)}`,
        mimeType: 'audio/mp4',
        source: 'scdlp',
        isPreview: false,
      }
    } catch {}
  }
  return null
}

/**
 * Full-length audio resolver mirroring x8rr/cherri-v3's `scdlp` + `ytm` pipeline:
 * 1) Optional standalone `SC_DLP_BASES` service (cherri-v3's services/soundcloud-backend)
 * 2) Local `yt-dlp` download to disk cache (`scsearch1:` then `ytsearch1:`) with HTTP Range seeking
 */
export async function resolveCherriYtdlpAudio(artist?: string, title?: string): Promise<YtdlpAudioResult | null> {
  const cleanTitle = (title ?? '').trim()
  const cleanArtist = (artist ?? '').trim()
  if (!cleanTitle) return null

  const svc = await tryScdlpService(cleanArtist, cleanTitle)
  if (svc) return svc

  const key = hashKey(cleanArtist, cleanTitle)
  const cached = await findCachedFile(key)
  if (cached) {
    return { file: cached, mimeType: mimeForExt(cached), source: 'ytm', isPreview: false }
  }

  const running = inFlight.get(key)
  if (running) return running

  const job = (async (): Promise<YtdlpAudioResult | null> => {
    await fsp.mkdir(CACHE_DIR, { recursive: true })
    const outTemplate = path.join(CACHE_DIR, `dl-${key}.%(ext)s`)
    const q = `${cleanTitle} ${cleanArtist}`.trim()

    // Try YouTube Music-style official audio search first, then SoundCloud full search
    const attempts: Array<{ query: string; source: 'ytm' | 'scdlp' }> = [
      { query: `ytsearch1:${q} audio`, source: 'ytm' },
      { query: `scsearch1:${q}`, source: 'scdlp' },
    ]
    for (const attempt of attempts) {
      const ok = await runYtdlp(attempt.query, outTemplate)
      if (!ok) continue
      const file = await findCachedFile(key)
      if (file) {
        void pruneCache()
        return { file, mimeType: mimeForExt(file), source: attempt.source, isPreview: false }
      }
    }
    return null
  })()

  inFlight.set(key, job)
  job.finally(() => inFlight.delete(key)).catch(() => {})
  return job
}

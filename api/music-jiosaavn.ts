export interface JioSaavnStreamResult {
  url: string
  mimeType: string
  source: 'jiosaavn'
  quality: string
  isPreview: false
}

export interface JioSaavnTrack {
  id: string
  title: string
  artist: string
  album: string
  artwork: string
  duration: number
  explicit: boolean
  source: 'jiosaavn'
}

const SAAVN_API = 'https://www.jiosaavn.com/api.php'
const SAAVN_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'

interface RawSaavnSong {
  id?: string
  title?: string
  song?: string
  subtitle?: string
  image?: string
  explicit_content?: string | number
  more_info?: {
    duration?: string | number
    album?: string
    encrypted_media_url?: string
    '320kbps'?: string
    artistMap?: {
      primary_artists?: Array<{ name?: string }>
    }
  }
}

function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

function highResArt(url?: string): string {
  if (!url) return ''
  return url.replace(/50x50|150x150/g, '500x500')
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function primaryArtist(song: RawSaavnSong): string {
  const list = song.more_info?.artistMap?.primary_artists?.map((a) => a.name).filter(Boolean)
  if (list?.length) return decodeHtml(list.join(', '))
  if (song.subtitle) return decodeHtml(song.subtitle.split(' - ')[0])
  return 'Unknown Artist'
}

async function saavnGet<T>(call: string, params: Record<string, string>): Promise<T | null> {
  const u = new URL(SAAVN_API)
  u.searchParams.set('__call', call)
  u.searchParams.set('_format', 'json')
  u.searchParams.set('_marker', '0')
  u.searchParams.set('api_version', '4')
  u.searchParams.set('ctx', 'web6dot0')
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)

  const res = await fetch(u.toString(), {
    headers: { 'User-Agent': SAAVN_UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(7000),
  })
  if (!res.ok) return null
  return (await res.json()) as T
}

export async function jiosaavnSearch(query: string, limit = 15): Promise<JioSaavnTrack[]> {
  const data = await saavnGet<{ results?: RawSaavnSong[] }>('search.getResults', {
    q: query,
    n: String(limit),
    p: '1',
  })
  return (data?.results ?? [])
    .filter((s) => s.id && s.more_info?.encrypted_media_url)
    .map((s) => ({
      id: String(s.id),
      title: decodeHtml(String(s.title || s.song || 'Untitled')),
      artist: primaryArtist(s),
      album: decodeHtml(String(s.more_info?.album || 'Single')),
      artwork: highResArt(s.image),
      duration: Number(s.more_info?.duration) || 0,
      explicit: String(s.explicit_content) === '1',
      source: 'jiosaavn' as const,
    }))
}

async function fetchSongById(id: string): Promise<RawSaavnSong | null> {
  const data = await saavnGet<{ songs?: RawSaavnSong[] } & Record<string, RawSaavnSong>>('song.getDetails', {
    pids: id,
  })
  if (!data) return null
  return data.songs?.[0] ?? data[id] ?? null
}

async function generateAuthStreamUrl(encrypted: string, prefer320: boolean): Promise<{ url: string; quality: string } | null> {
  const bitrates = prefer320 ? ['320', '160', '96'] : ['160', '96']
  for (const bitrate of bitrates) {
    try {
      const data = await saavnGet<{ auth_url?: string; status?: string }>('song.generateAuthToken', {
        url: encrypted,
        bitrate,
      })
      if (data?.status === 'success' && data.auth_url?.startsWith('http')) {
        return { url: data.auth_url, quality: `${bitrate}kbps` }
      }
    } catch {}
  }
  return null
}

function scoreSong(song: RawSaavnSong, wantTitle: string, wantArtist: string, wantDuration?: number): number {
  const title = norm(decodeHtml(song.title || song.song || ''))
  const artist = norm(primaryArtist(song))
  const dur = Number(song.more_info?.duration) || 0
  if (dur > 0 && dur < 45) return -100

  let score = 0
  const wt = norm(wantTitle)
  const wa = norm(wantArtist).split(/\s+/)[0] || ''

  if (wt && title === wt) score += 60
  else if (wt && (title.includes(wt) || wt.includes(title))) score += 35
  if (wa && (artist.includes(wa) || title.includes(wa))) score += 30
  if (dur >= 60) score += 20
  if (wantDuration && dur > 0) {
    const diff = Math.abs(wantDuration - dur)
    if (diff <= 5) score += 35
    else if (diff <= 15) score += 18
    else if (diff > 60) score -= 30
  }
  return score
}

/**
 * Resolves a signed full-length 320kbps/160kbps JioSaavn MP4/AAC stream using song.generateAuthToken.
 */
export async function resolveJioSaavnStream(opts: {
  id?: string
  title?: string
  artist?: string
  duration?: number
}): Promise<JioSaavnStreamResult | null> {
  let song: RawSaavnSong | null = null

  if (opts.id && /^[A-Za-z0-9_-]{6,14}$/.test(opts.id)) {
    song = await fetchSongById(opts.id)
  }

  if (!song?.more_info?.encrypted_media_url) {
    const q = [opts.title, opts.artist].filter(Boolean).join(' ').trim()
    if (!q) return null
    const data = await saavnGet<{ results?: RawSaavnSong[] }>('search.getResults', {
      q,
      n: '6',
      p: '1',
    })
    const candidates = (data?.results ?? []).filter((s) => s.more_info?.encrypted_media_url)
    if (!candidates.length) return null

    let best = candidates[0]
    let bestScore = -Infinity
    for (const c of candidates) {
      const sc = scoreSong(c, opts.title ?? '', opts.artist ?? '', opts.duration)
      if (sc > bestScore) {
        bestScore = sc
        best = c
      }
    }
    if (bestScore < 20) return null
    song = best
  }

  const encrypted = song?.more_info?.encrypted_media_url
  if (!encrypted) return null
  const auth = await generateAuthStreamUrl(encrypted, String(song.more_info?.['320kbps']) === 'true')
  if (!auth) return null

  return {
    url: auth.url,
    mimeType: 'audio/mp4',
    source: 'jiosaavn',
    quality: auth.quality,
    isPreview: false,
  }
}

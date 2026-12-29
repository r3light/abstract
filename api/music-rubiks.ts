import type { ResolvedStream } from './music-stream.ts'

const MUSICAPI_BASE = () =>
  (process.env.MUSICAPI_URL ?? `http://127.0.0.1:${process.env.MUSICAPI_PORT ?? '9981'}`).replace(/\/+$/, '')

interface MusicApiTrack {
  id?: string
  source?: string
  title?: string
  artist?: string
  duration?: number
}

interface MusicApiSearchResponse {
  tracks?: MusicApiTrack[]
}

function normalize(s?: string): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function pickBest(tracks: MusicApiTrack[], title?: string, artist?: string): MusicApiTrack | null {
  const playable = tracks.filter((t) => t.id && t.source && ['soundcloud', 'sc', 'youtube', 'yt'].includes(t.source))
  if (playable.length === 0) return null
  const wantTitle = normalize(title)
  const wantArtist = normalize(artist)
  let best = playable[0]
  let bestScore = -1
  for (const t of playable) {
    let score = 0
    const gotTitle = normalize(t.title)
    const gotArtist = normalize(t.artist)
    if (wantTitle && gotTitle === wantTitle) score += 4
    else if (wantTitle && (gotTitle.includes(wantTitle) || wantTitle.includes(gotTitle))) score += 2
    if (wantArtist && gotArtist.includes(wantArtist)) score += 3
    if (t.source === 'soundcloud' || t.source === 'sc') score += 1
    if (score > bestScore) {
      best = t
      bestScore = score
    }
  }
  return best
}

export async function resolveMusicApiStream(params: {
  id?: string
  source?: string
  provider?: string
  title?: string
  artist?: string
  duration?: number
}): Promise<ResolvedStream | null> {
  const base = MUSICAPI_BASE()
  const q = [params.artist, params.title].filter(Boolean).join(' ').trim()
  if (!q) return null

  const specific = params.provider && params.provider !== 'auto'
    ? encodeURIComponent(params.provider)
    : ''
  const path = specific ? `/v1/search/${specific}` : '/v1/search'
  const res = await fetch(`${base}${path}?q=${encodeURIComponent(q)}&limit=6`, {
    signal: AbortSignal.timeout(7000),
  })
  if (!res.ok) return null
  const data = (await res.json()) as MusicApiSearchResponse
  const match = pickBest(data.tracks ?? [], params.title, params.artist)
  if (!match?.id || !match.source) return null

  const src = match.source === 'sc' ? 'soundcloud' : match.source === 'yt' ? 'youtube' : match.source
  return {
    url: `${base}/v1/stream/${encodeURIComponent(src)}/${encodeURIComponent(match.id)}`,
    mimeType: 'audio/mpeg',
    source: `musicapi:${src}`,
    isPreview: false,
  }
}

import { Mic2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getAudioCurrentTime, musicActions, type MusicTrack } from '../store/music'
import { TrackArt } from './MusicPlayerBar'
import './MusicLyrics.css'

interface TimedWord {
  text: string
  start: number
  end: number
}

interface SyncedLine {
  time: number
  endTime: number
  text: string
  words: TimedWord[]
  exactWords: boolean
}

interface LyricsPayload {
  synced: string | null
  plain: string | null
  instrumental: boolean
}

const WORD_TAG_RE = /<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>\s*([^<]*)/g
const LINE_TAG_RE = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/

function toSeconds(min: string, sec: string, frac?: string): number {
  const ms = frac ? Number(frac.padEnd(3, '0').slice(0, 3)) : 0
  return Number(min) * 60 + Number(sec) + ms / 1000
}

function wordWeight(word: string): number {
  const clean = word.replace(/[^\p{L}\p{N}]/gu, '')
  const vowelGroups = clean.match(/[aeiouyAEIOUY]+/g)?.length ?? 0
  const base = Math.max(1.2, clean.length * 0.55 + vowelGroups * 0.85)
  const pause = /[,;:.!?—-]$/.test(word) ? 0.55 : 0
  return base + pause
}

function parseLrc(lrc: string, trackDuration: number): SyncedLine[] {
  const rawLines: Array<{ time: number; body: string }> = []
  for (const raw of lrc.split('\n')) {
    const m = LINE_TAG_RE.exec(raw.trim())
    if (!m) continue
    const body = m[4].trim()
    if (!body) continue
    rawLines.push({ time: toSeconds(m[1], m[2], m[3]), body })
  }

  rawLines.sort((a, b) => a.time - b.time)

  return rawLines.map((entry, idx) => {
    const nextStart = rawLines[idx + 1]?.time
    const fallbackEnd = trackDuration > entry.time ? Math.min(trackDuration, entry.time + 4.5) : entry.time + 4
    const maxWindow = nextStart !== undefined ? Math.max(0.45, nextStart - entry.time) : Math.max(0.8, fallbackEnd - entry.time)

    // Enhanced LRC with explicit per-word timestamps: <mm:ss.xx>word
    const tagMatches = [...entry.body.matchAll(WORD_TAG_RE)]
    if (tagMatches.length > 0) {
      const words: TimedWord[] = []
      const plainParts: string[] = []
      for (let i = 0; i < tagMatches.length; i++) {
        const m = tagMatches[i]
        const start = toSeconds(m[1], m[2], m[3])
        const nextTag = tagMatches[i + 1]
        const end = nextTag ? toSeconds(nextTag[1], nextTag[2], nextTag[3]) : entry.time + maxWindow
        const tokens = m[4].trim().split(/\s+/).filter(Boolean)
        if (!tokens.length) continue
        const span = Math.max(0.08, end - start)
        const step = span / tokens.length
        tokens.forEach((tok, tIdx) => {
          plainParts.push(tok)
          words.push({ text: tok, start: start + tIdx * step, end: start + (tIdx + 1) * step })
        })
      }
      if (words.length > 0) {
        return {
          time: entry.time,
          endTime: nextStart ?? words[words.length - 1].end,
          text: plainParts.join(' '),
          words,
          exactWords: true,
        }
      }
    }

    // Standard line-synced LRC: distribute word timings smoothly across the line's active span
    const tokens = entry.body.split(/\s+/).filter(Boolean)
    const naturalCap = Math.min(maxWindow, Math.max(1.2, tokens.length * 0.58 + 0.5))
    const activeSpan = Math.max(0.35, nextStart !== undefined ? Math.min(Math.max(0.35, maxWindow - 0.12), naturalCap) : naturalCap)
    const weights = tokens.map(wordWeight)
    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1

    let cursor = entry.time
    const words: TimedWord[] = tokens.map((tok, i) => {
      const slice = (weights[i] / totalWeight) * activeSpan
      const start = cursor
      const end = cursor + Math.max(0.06, slice)
      cursor = end
      return { text: tok, start, end }
    })

    return {
      time: entry.time,
      endTime: nextStart ?? entry.time + activeSpan,
      text: entry.body,
      words,
      exactWords: false,
    }
  })
}

export function MusicLyrics({
  track,
  currentTime,
  playing,
  duration,
}: {
  track: MusicTrack | null
  currentTime: number
  playing: boolean
  duration: number
}) {
  const [data, setData] = useState<LyricsPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [liveTime, setLiveTime] = useState(currentTime)
  const [userScrolled, setUserScrolled] = useState(false)
  const activeRef = useRef<HTMLButtonElement>(null)
  const manualScrollTimer = useRef<number | null>(null)
  const lastTrackKey = useRef('')

  useEffect(() => {
    if (!track) {
      setData(null)
      return
    }
    const key = `${track.source}:${track.id}:${track.title}`
    if (lastTrackKey.current !== key) {
      lastTrackKey.current = key
      setUserScrolled(false)
    }
    let alive = true
    setLoading(true)
    const qs = new URLSearchParams({
      title: track.title,
      artist: track.artist,
      ...(track.album ? { album: track.album } : {}),
      ...(track.duration ? { duration: String(Math.round(track.duration)) } : {}),
    })
    void fetch(`/api/music/lyrics?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: LyricsPayload | null) => {
        if (alive) setData(payload)
      })
      .catch(() => {
        if (alive) setData(null)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => { alive = false }
  }, [track?.id, track?.source, track?.title, track?.artist, track?.album, track?.duration])

  // Smooth 60fps clock interpolation for fluid word-by-word fill
  useEffect(() => {
    setLiveTime(getAudioCurrentTime() || currentTime)
    if (!playing || !track) return
    let raf = 0
    const tick = () => {
      setLiveTime(getAudioCurrentTime())
      raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [playing, track, currentTime])

  const syncedLines = useMemo(
    () => (data?.synced ? parseLrc(data.synced, duration || track?.duration || 0) : []),
    [data?.synced, duration, track?.duration],
  )

  const hasExactWords = useMemo(() => syncedLines.some((l) => l.exactWords), [syncedLines])

  const activeIndex = useMemo(() => {
    if (!syncedLines.length) return -1
    let idx = -1
    for (let i = 0; i < syncedLines.length; i++) {
      if (liveTime >= syncedLines[i].time - 0.04) idx = i
      else break
    }
    return idx
  }, [syncedLines, liveTime])

  useEffect(() => {
    if (userScrolled || !activeRef.current) return
    activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [activeIndex, userScrolled])

  // Pause auto-scroll briefly when user scrolls manually
  useEffect(() => {
    const onWheelOrTouch = () => {
      if (!syncedLines.length) return
      setUserScrolled(true)
      if (manualScrollTimer.current) window.clearTimeout(manualScrollTimer.current)
      manualScrollTimer.current = window.setTimeout(() => setUserScrolled(false), 4500)
    }
    window.addEventListener('wheel', onWheelOrTouch, { passive: true })
    window.addEventListener('touchmove', onWheelOrTouch, { passive: true })
    return () => {
      window.removeEventListener('wheel', onWheelOrTouch)
      window.removeEventListener('touchmove', onWheelOrTouch)
      if (manualScrollTimer.current) window.clearTimeout(manualScrollTimer.current)
    }
  }, [syncedLines.length])

  if (!track) {
    return (
      <div className="ml-empty">
        <Mic2 size={28} />
        <p>Play any song to view live word-by-word lyrics.</p>
      </div>
    )
  }

  const introGap = syncedLines.length > 0 && syncedLines[0].time >= 4 && liveTime < syncedLines[0].time
  const introProgress = introGap ? Math.min(1, liveTime / syncedLines[0].time) : 0

  return (
    <div className="ml-shell">
      <header className="ml-head">
        <div className="ml-head__track">
          <TrackArt src={track.artwork} className="ml-head__art" />
          <div className="ml-head__meta">
            <span className="ml-head__title">{track.title}</span>
            <span className="ml-head__artist">{track.artist}{track.album ? ` · ${track.album}` : ''}</span>
          </div>
        </div>
        {!loading && syncedLines.length > 0 && (
          <span className="ml-badge">{hasExactWords ? 'Word-synced' : 'Word by word'}</span>
        )}
        {!loading && syncedLines.length === 0 && data?.plain && (
          <span className="ml-badge ml-badge--plain">Plain lyrics</span>
        )}
      </header>

      {loading ? (
        <div className="ml-shimmer" aria-label="Finding lyrics">
          <span style={{ width: '62%' }} />
          <span style={{ width: '80%' }} />
          <span style={{ width: '48%' }} />
          <span style={{ width: '74%' }} />
          <span style={{ width: '56%' }} />
        </div>
      ) : data?.instrumental ? (
        <div className="ml-empty">
          <Mic2 size={26} />
          <p>Instrumental track</p>
        </div>
      ) : syncedLines.length > 0 ? (
        <>
          <div className="ml-list" role="list" aria-label="Synced lyrics">
            {introGap && (
              <div className="ml-interlude" aria-label="Intro">
                {[0.25, 0.55, 0.85].map((threshold, i) => (
                  <span key={i} className={`ml-dot${introProgress >= threshold ? ' ml-dot--on' : ''}`} />
                ))}
              </div>
            )}
            {syncedLines.map((line, idx) => {
              const isActive = idx === activeIndex
              const isPast = idx < activeIndex
              const dist = Math.abs(idx - activeIndex)
              const cls = [
                'ml-line',
                isActive ? 'ml-line--active' : isPast ? 'ml-line--past' : dist <= 2 ? 'ml-line--near' : 'ml-line--far',
              ].join(' ')

              return (
                <button
                  key={`${line.time}-${idx}`}
                  ref={isActive ? activeRef : undefined}
                  type="button"
                  role="listitem"
                  className={cls}
                  onClick={() => {
                    musicActions.seek(line.time)
                    setLiveTime(line.time)
                    setUserScrolled(false)
                  }}
                >
                  {line.words.map((w, wi) => {
                    if (!isActive) {
                      return (
                        <span key={wi} className="ml-word">
                          {w.text}
                        </span>
                      )
                    }
                    const span = Math.max(0.05, w.end - w.start)
                    const progress = Math.max(0, Math.min(1, (liveTime - w.start) / span))
                    const singing = progress > 0 && progress < 1
                    const done = progress >= 1
                    return (
                      <span
                        key={wi}
                        className={`ml-word${singing ? ' ml-word--singing' : ''}${done ? ' ml-word--done' : ''}`}
                        style={{ '--p': progress } as React.CSSProperties}
                      >
                        {w.text}
                      </span>
                    )
                  })}
                </button>
              )
            })}
          </div>

          {userScrolled && (
            <button
              type="button"
              className="ml-follow"
              onClick={() => {
                setUserScrolled(false)
                activeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }}
            >
              Follow lyrics
            </button>
          )}
        </>
      ) : data?.plain ? (
        <div className="ml-plain">
          {data.plain.split('\n').map((line, i) =>
            line.trim() ? <p key={i}>{line}</p> : <div key={i} className="ml-plain__spacer" />,
          )}
        </div>
      ) : (
        <div className="ml-empty">
          <Mic2 size={26} />
          <p>No lyrics found for this track.</p>
        </div>
      )}
    </div>
  )
}

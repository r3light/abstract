import { useEffect, useMemo, useRef, useState } from 'react'
import { getAudioCurrentTime, musicActions, type MusicTrack } from '../store/music'
import './MusicLyrics.css'

export interface LyricLine {
  time: number
  text: string
}

export interface LyricsPayload {
  synced: string | null
  plain: string | null
  instrumental: boolean
}

const WORD_TAG_RE = /<\d{1,2}:\d{2}(?:\.\d{1,3})?>\s*/g
const STAMP_RE = /\[(\d+):(\d+(?:\.\d+)?)\]/g
const OFFSET_RE = /\[offset:\s*([+-]?\d+)\s*\]/i

export function parseLrc(lrc: string): LyricLine[] {
  const offsetMatch = OFFSET_RE.exec(lrc)
  const offsetSec = offsetMatch ? Number(offsetMatch[1]) / 1000 : 0
  const lines: LyricLine[] = []
  for (const row of lrc.split(/\r?\n/)) {
    const stamps = [...row.matchAll(STAMP_RE)]
    if (stamps.length === 0) continue
    const text = row.replace(STAMP_RE, '').replace(WORD_TAG_RE, '').replace(/\s+/g, ' ').trim()
    for (const stamp of stamps) {
      if (text) {
        const time = Math.max(0, Number(stamp[1]) * 60 + Number(stamp[2]) + offsetSec)
        lines.push({ time, text })
      }
    }
  }
  return lines.sort((a, b) => a.time - b.time)
}

function activeLine(lines: LyricLine[], time: number): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].time <= time + 0.05) return i
  }
  return -1
}

export function MusicLyrics({
  track,
  currentTime,
  playing,
}: {
  track: MusicTrack | null
  currentTime: number
  playing: boolean
  duration: number
}) {
  const [data, setData] = useState<LyricsPayload | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  const listRef = useRef<HTMLDivElement>(null)
  const holdRef = useRef(0)

  useEffect(() => {
    if (!track) {
      setData(undefined)
      setError(null)
      setActive(-1)
      return
    }
    let alive = true
    setData(undefined)
    setError(null)
    setActive(-1)
    holdRef.current = 0
    const qs = new URLSearchParams({
      title: track.title,
      artist: track.artist,
      ...(track.album ? { album: track.album } : {}),
      ...(track.duration ? { duration: String(Math.round(track.duration)) } : {}),
    })
    void fetch(`/api/music/lyrics?${qs.toString()}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.json()
      })
      .then((payload: LyricsPayload | null) => {
        if (!alive) return
        if (!payload || (!payload.synced && !payload.plain && !payload.instrumental)) setData(null)
        else setData(payload)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setError(err instanceof Error ? err.message : 'network error')
      })
    return () => { alive = false }
  }, [track?.id, track?.source, track?.title, track?.artist, track?.album, track?.duration])

  const lines = useMemo(
    () => (data?.synced ? parseLrc(data.synced) : null),
    [data?.synced],
  )

  // Sample audio.currentTime directly every animation frame for tight sentence syncing
  // (only re-renders when the active line index actually changes).
  useEffect(() => {
    if (!lines?.length) {
      setActive(-1)
      return
    }
    const sync = () => {
      const idx = activeLine(lines, getAudioCurrentTime() || currentTime)
      setActive((prev) => (prev === idx ? prev : idx))
    }
    sync()
    if (!playing) return
    let raf = 0
    const tick = () => {
      sync()
      raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [lines, playing, currentTime])

  // Keep the active line centered strictly inside the lyrics scroll container
  useEffect(() => {
    if (active < 0 || Date.now() < holdRef.current) return
    const scroller = listRef.current
    const row = scroller?.querySelector<HTMLElement>(`[data-line="${active}"]`)
    if (!scroller || !row) return
    const targetTop = row.offsetTop - scroller.clientHeight / 2 + row.offsetHeight / 2
    scroller.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' })
  }, [active])

  const hold = () => {
    holdRef.current = Date.now() + 4500
  }

  if (!track) {
    return (
      <div className="music-lyrics">
        <div className="music-lyrics_empty">
          <p>play a song to see its lyrics</p>
        </div>
      </div>
    )
  }

  return (
    <div className="music-lyrics">
      <div ref={listRef} className="music-lyrics_scroll" onWheel={hold} onTouchMove={hold}>
        {data === undefined && !error && <p className="music-lyrics_note">finding lyrics…</p>}
        {error && <p className="music-lyrics_note">couldn't load lyrics: {error}</p>}
        {data === null && <p className="music-lyrics_note">no lyrics found for this song</p>}
        {data?.instrumental && !lines?.length && <p className="music-lyrics_note">♪ instrumental ♪</p>}

        {lines?.map((line, index) => (
          <button
            key={`${line.time}-${index}`}
            type="button"
            data-line={index}
            className={`music-lyric${index === active ? ' music-lyric--now' : index < active ? ' music-lyric--past' : ''}`}
            onClick={() => {
              holdRef.current = 0
              musicActions.seek(line.time)
              setActive(index)
            }}
          >
            {line.text}
          </button>
        ))}

        {!lines?.length && data?.plain && (
          <>
            <p className="music-lyrics_note">these lyrics aren't synced to the song</p>
            <p className="music-lyrics_plain">{data.plain}</p>
          </>
        )}

        {data && <p className="music-lyrics_credit">lyrics from LRCLIB</p>}
      </div>
    </div>
  )
}

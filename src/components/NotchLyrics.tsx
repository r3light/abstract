import { useEffect, useMemo, useRef, useState } from 'react'
import { getAudioCurrentTime, musicActions, type MusicTrack } from '../store/music'
import { parseLrc, type LyricLine, type LyricsPayload } from './MusicLyrics'

function findActiveLine(lines: LyricLine[], time: number): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].time <= time + 0.05) return i
  }
  return -1
}

export function NotchLyrics({ track }: { track: MusicTrack | null }) {
  const [data, setData] = useState<LyricsPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(-1)
  const listRef = useRef<HTMLDivElement>(null)
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (!track) {
      setData(null)
      setLoading(false)
      setActive(-1)
      return
    }
    let alive = true
    setLoading(true)
    setActive(-1)
    const qs = new URLSearchParams({
      title: track.title,
      artist: track.artist,
      ...(track.album ? { album: track.album } : {}),
      ...(track.duration ? { duration: String(Math.round(track.duration)) } : {}),
    })
    fetch(`/api/music/lyrics?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: LyricsPayload | null) => {
        if (!alive) return
        if (!payload || (!payload.synced && !payload.plain && !payload.instrumental)) setData(null)
        else setData(payload)
      })
      .catch(() => { if (alive) setData(null) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [track?.id, track?.source, track?.title, track?.artist, track?.album, track?.duration])

  const lines = useMemo(
    () => (data?.synced ? parseLrc(data.synced) : null),
    [data?.synced],
  )

  useEffect(() => {
    if (!lines?.length) {
      setActive(-1)
      return
    }
    let raf = 0
    let lastIdx = -2
    const tick = () => {
      const idx = findActiveLine(lines, getAudioCurrentTime())
      if (idx !== lastIdx) {
        lastIdx = idx
        setActive(idx)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [lines])

  useEffect(() => {
    if (active < 0) return
    const el = rowRefs.current[active]
    const box = listRef.current
    if (!el || !box) return
    const top = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }, [active])

  if (!track) return <p className="notch-island__lyrics-empty">Play a song to see lyrics</p>
  if (loading) return <p className="notch-island__lyrics-empty">Loading lyrics...</p>
  if (data?.instrumental) return <p className="notch-island__lyrics-empty">Instrumental track</p>

  if (lines?.length) {
    return (
      <div className="notch-island__lyrics" ref={listRef} role="list" aria-label="Synced lyrics">
        {lines.map((line, i) => (
          <button
            key={`${line.time}-${i}`}
            ref={(el) => { rowRefs.current[i] = el }}
            type="button"
            className={`notch-island__lyric-line${i === active ? ' notch-island__lyric-line--on' : i < active ? ' notch-island__lyric-line--past' : ''}`}
            onClick={() => musicActions.seek(line.time)}
          >
            {line.text}
          </button>
        ))}
      </div>
    )
  }

  if (data?.plain) {
    return (
      <div className="notch-island__lyrics notch-island__lyrics--plain" ref={listRef}>
        {data.plain.split(/\r?\n/).filter(Boolean).map((line, i) => (
          <p key={i} className="notch-island__lyric-plain">{line}</p>
        ))}
      </div>
    )
  }

  return <p className="notch-island__lyrics-empty">No lyrics found</p>
}

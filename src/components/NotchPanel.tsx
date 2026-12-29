import { ChevronUp, Gamepad2, Globe, ListMusic, Music2, Pause, Play, SkipBack, SkipForward, Sparkles } from 'lucide-react'
import { type MouseEvent } from 'react'
import { artUrl, formatTime, getCurrentTrack, musicActions, useMusicStore } from '../store/music'
import { NotchLyrics } from './NotchLyrics'
import type { NavId } from './Sidebar'
import './NotchPanel.css'

const SHORTCUTS: { id: NavId; label: string }[] = [
  { id: 'ai', label: 'AI' },
  { id: 'games', label: 'Games' },
  { id: 'browser', label: 'Web' },
  { id: 'music', label: 'Music' },
  { id: 'roblox', label: 'Roblox' },
]

function ShortcutIcon({ id }: { id: NavId }) {
  switch (id) {
    case 'ai':
      return <Sparkles size={19} strokeWidth={1.75} />
    case 'games':
      return <Gamepad2 size={19} strokeWidth={1.75} />
    case 'browser':
      return <Globe size={19} strokeWidth={1.75} />
    case 'music':
      return <Music2 size={19} strokeWidth={1.75} />
    case 'roblox':
      return (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M5.5 2.5L21.5 6.8L18.5 21.5L2.5 17.2L5.5 2.5ZM10.4 9.7L9.3 13.9L13.5 15L14.6 10.8L10.4 9.7Z" />
        </svg>
      )
    default:
      return null
  }
}

export function NotchPanel({
  showLyrics,
  onToggleLyrics,
  onClose,
  onNavigate,
}: {
  showLyrics: boolean
  onToggleLyrics: () => void
  onClose: () => void
  onNavigate: (page: NavId) => void
}) {
  const music = useMusicStore()
  const activeTrack = getCurrentTrack(music)
  const displayTrack = activeTrack ?? music.recent[0] ?? null
  const isPlaying = Boolean(activeTrack && music.playing)
  const duration = activeTrack ? music.duration : (displayTrack?.duration ?? 0)
  const currentTime = activeTrack ? music.currentTime : 0
  const pct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0

  function handleToggle() {
    if (activeTrack) {
      musicActions.toggle()
    } else if (displayTrack) {
      musicActions.playList([displayTrack], 0)
    } else {
      onClose()
      onNavigate('music')
    }
  }

  function handleSeek(ev: MouseEvent<HTMLDivElement>) {
    if (!activeTrack || duration <= 0) return
    const rect = ev.currentTarget.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width))
    musicActions.seek(ratio * duration)
  }

  return (
    <div className="notch-island__body">
      <div className="notch-island__media">
        {displayTrack?.artwork ? (
          <img src={artUrl(displayTrack.artwork)} alt="" className="notch-island__art" />
        ) : (
          <span className="notch-island__art notch-island__art--empty" aria-hidden="true">
            <Music2 size={20} />
          </span>
        )}
        <div className="notch-island__track">
          <strong>{displayTrack ? displayTrack.title : 'Nothing playing'}</strong>
          <span>{displayTrack ? displayTrack.artist : 'Open Music to start listening'}</span>
        </div>
        <div className={`notch-island__dots${isPlaying ? ' notch-island__dots--live' : ''}`} aria-hidden="true">
          <i /><i /><i /><i />
        </div>
      </div>

      {showLyrics ? (
        <NotchLyrics track={activeTrack ?? displayTrack} />
      ) : null}

      <div className="notch-island__progress-wrap">
        <div
          className="notch-island__bar"
          role="slider"
          aria-label="Track progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={activeTrack ? 0 : -1}
          onClick={handleSeek}
        >
          <span className="notch-island__bar-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="notch-island__times">
          <span>{formatTime(currentTime)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      <div className="notch-island__controls">
        <button
          type="button"
          className={`notch-island__ctrl${showLyrics ? ' notch-island__ctrl--active' : ''}`}
          onClick={onToggleLyrics}
          aria-pressed={showLyrics}
          aria-label={showLyrics ? 'Hide lyrics' : 'Show lyrics'}
          title={showLyrics ? 'Hide lyrics' : 'Lyrics'}
        >
          <ListMusic size={18} strokeWidth={1.75} />
        </button>

        <div className="notch-island__transport">
          <button
            type="button"
            className="notch-island__ctrl"
            onClick={() => musicActions.prev()}
            disabled={!activeTrack}
            aria-label="Previous track"
            title="Previous"
          >
            <SkipBack size={18} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            className="notch-island__play"
            onClick={handleToggle}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying
              ? <Pause size={19} strokeWidth={2} />
              : <Play size={19} strokeWidth={2} className="notch-island__play-icon" />}
          </button>
          <button
            type="button"
            className="notch-island__ctrl"
            onClick={() => musicActions.next()}
            disabled={!activeTrack}
            aria-label="Next track"
            title="Next"
          >
            <SkipForward size={18} strokeWidth={1.75} />
          </button>
        </div>

        <button
          type="button"
          className="notch-island__ctrl"
          onClick={onClose}
          aria-label="Collapse"
          title="Collapse"
        >
          <ChevronUp size={18} strokeWidth={1.75} />
        </button>
      </div>

      {!showLyrics && (
        <div className="notch-island__shortcuts">
          <span className="notch-island__shortcuts-label">Shortcuts</span>
          <div className="notch-island__shortcut-row">
            {SHORTCUTS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="notch-island__shortcut"
                onClick={() => { onClose(); onNavigate(item.id) }}
              >
                <span className="notch-island__shortcut-icon">
                  <ShortcutIcon id={item.id} />
                </span>
                <span className="notch-island__shortcut-label">{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

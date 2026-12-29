import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  Maximize2,
  Monitor,
  Pause,
  Play,
  RotateCw,
  Settings,
  SkipBack,
  SkipForward,
  Smartphone,
  Trash2,
  User,
} from 'lucide-react'
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { activityActions, useActivityStore } from '../store/activity'
import { useAuthStore } from '../store/auth'
import { getCurrentTrack, musicActions, useMusicStore } from '../store/music'
import { useV3Settings } from '../store/settings'
import { BrowserBar } from './BrowserBar'
import { MusicSearch } from './MusicSearch'
import { NotchPanel } from './NotchPanel'
import type { NavId } from './Sidebar'
import type { SettingsTab } from './SettingsPage'
import './TopBar.css'

const QUOTES = ['discord.gg/wasm', 'abstract v3, now here']

function greetingOf(hour: number) {
  if (hour < 5) return 'late night'
  if (hour < 12) return 'good morning'
  if (hour < 18) return 'good afternoon'
  return 'good evening'
}

export function TopBar({ hidden, onToggleHidden, onOpenModal, onNavigate, onOpenBrowser, browserMode = false, vmPage = false, musicSearch }: {
  hidden: boolean
  onToggleHidden: () => void
  onOpenModal: (tab: SettingsTab) => void
  onNavigate: (page: NavId) => void
  onOpenBrowser: (url: string) => void
  browserMode?: boolean
  vmPage?: boolean
  musicSearch?: ComponentProps<typeof MusicSearch>
}) {
  const settings = useV3Settings()
  const auth = useAuthStore()
  const { activeVm } = useActivityStore()
  const music = useMusicStore()
  const currentTrack = getCurrentTrack(music)
  const [now, setNow] = useState(() => new Date())
  const [quoteIndex, setQuoteIndex] = useState(0)
  const [notchOpen, setNotchOpen] = useState(false)
  const [notchLyrics, setNotchLyrics] = useState(false)
  const notchRef = useRef<HTMLDivElement>(null)
  const vmControlMode = Boolean(vmPage && activeVm) && !browserMode && !musicSearch
  const musicMode = Boolean(currentTrack) && !browserMode && !musicSearch && !vmControlMode
  const mode = hidden || browserMode || musicSearch || vmControlMode || musicMode ? 'hidden' : settings.widgetMode

  useEffect(() => {
    if (hidden || browserMode || musicSearch) {
      setNotchOpen(false)
      setNotchLyrics(false)
    }
  }, [hidden, browserMode, musicSearch])

  useEffect(() => {
    if (!notchOpen) return
    const onPointerDown = (ev: MouseEvent) => {
      if (notchRef.current && !notchRef.current.contains(ev.target as Node)) {
        setNotchOpen(false)
      }
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setNotchOpen(false)
    }
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [notchOpen])

  useEffect(() => {
    if (mode === 'hidden' || mode === 'status') return
    setNow(new Date())
    const id = window.setInterval(() => {
      setNow(new Date())
      if (mode === 'quotes') setQuoteIndex((index) => (index + 1) % (QUOTES.length + 1))
    }, mode === 'quotes' ? 8000 : 1000)
    return () => window.clearInterval(id)
  }, [mode])

  const time = now.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    second: settings.showSeconds ? '2-digit' : undefined,
    hour12: !settings.clock24h,
  })
  const greeting = greetingOf(now.getHours())
  const label = {
    clock: time,
    greeting,
    quotes: QUOTES[quoteIndex] ?? greeting,
    status: settings.customStatus || 'abstract',
    hidden: '',
  }[mode]
  const detail = mode === 'clock' && settings.showDate
    ? now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
    : mode === 'greeting' ? time : undefined
  const account = auth.account?.displayName || settings.account?.displayName || 'Account'

  if (hidden) {
    return (
      <button type="button" className="topbar__reveal" onClick={onToggleHidden} aria-label="Show top bar" title="Show top bar">
        <ChevronDown size={16} />
      </button>
    )
  }

  return (
    <>
      {browserMode ? (
        <div className="topbar__clock topbar__clock--url"><BrowserBar /></div>
      ) : musicSearch ? (
        <div className="topbar__clock topbar__clock--search"><MusicSearch {...musicSearch} /></div>
      ) : vmControlMode && activeVm ? (
        <div
          ref={notchRef}
          className={`notch-island notch-island--music${notchOpen ? ' notch-island--open' : ''}${notchOpen && notchLyrics ? ' notch-island--lyrics' : ''}`}
          role={notchOpen ? 'dialog' : 'toolbar'}
          aria-label={`${activeVm.name} VM controls`}
        >
          {notchOpen ? (
            <NotchPanel
              showLyrics={notchLyrics}
              onToggleLyrics={() => setNotchLyrics((v) => !v)}
              onClose={() => { setNotchOpen(false); setNotchLyrics(false) }}
              onNavigate={onNavigate}
            />
          ) : (
            <div className="topbar__clock--music-inner">
              <button
                type="button"
                className="topbar__game-btn"
                onClick={() => activityActions.stopVm()}
                aria-label="Back to VMs"
                title="Back to VMs"
              >
                <ArrowLeft size={13} />
              </button>
              <button
                type="button"
                className="topbar__music-title-btn"
                onClick={() => setNotchOpen(true)}
                title="Open Dynamic Island"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                {activeVm.os.toLowerCase().includes('android') ? <Smartphone size={13} /> : <Monitor size={13} />}
                <span>{activeVm.name}</span>
              </button>
              <span className="topbar__game-sep" aria-hidden="true" />
              <button
                type="button"
                className="topbar__game-btn"
                onClick={() => activityActions.reloadVm()}
                aria-label="Reload VM stream"
                title="Reload stream"
              >
                <RotateCw size={13} />
              </button>
              <button
                type="button"
                className="topbar__game-btn"
                onClick={() => onOpenBrowser(activeVm.url)}
                aria-label="Open VM in proxy browser"
                title="Open in proxy browser"
              >
                <Globe size={13} />
              </button>
              <a
                href={activeVm.url}
                target="_blank"
                rel="noopener noreferrer"
                className="topbar__game-btn"
                aria-label="Open VM in new tab"
                title="Open in new tab"
              >
                <ExternalLink size={13} />
              </a>
              <button
                type="button"
                className="topbar__game-btn"
                onClick={() => activityActions.requestVmFullscreen()}
                aria-label="Fullscreen VM"
                title="Fullscreen"
              >
                <Maximize2 size={13} />
              </button>
              <button
                type="button"
                className="topbar__game-btn topbar__game-btn--exit"
                onClick={() => activityActions.terminateVm()}
                aria-label="Terminate VM"
                title="Terminate VM"
              >
                <Trash2 size={13} />
              </button>
            </div>
          )}
        </div>
      ) : musicMode && currentTrack ? (
        <div
          ref={notchRef}
          className={`notch-island notch-island--music${notchOpen ? ' notch-island--open' : ''}${notchOpen && notchLyrics ? ' notch-island--lyrics' : ''}`}
          role={notchOpen ? 'dialog' : 'region'}
          aria-label={`${currentTrack.title} player`}
        >
          {notchOpen ? (
            <NotchPanel
              showLyrics={notchLyrics}
              onToggleLyrics={() => setNotchLyrics((v) => !v)}
              onClose={() => { setNotchOpen(false); setNotchLyrics(false) }}
              onNavigate={onNavigate}
            />
          ) : (
            <div className="topbar__clock--music-inner">
              {currentTrack.artwork && <img src={currentTrack.artwork} alt="" className="topbar__game-art" />}
              <button
                type="button"
                className="topbar__music-title-btn"
                onClick={() => setNotchOpen(true)}
                title="Expand player"
              >
                {currentTrack.title}
              </button>
              <span className="topbar__game-sep" aria-hidden="true" />
              <button
                type="button"
                className="topbar__game-btn"
                onClick={() => musicActions.prev()}
                aria-label="Previous track"
                title="Previous"
              >
                <SkipBack size={13} />
              </button>
              <button
                type="button"
                className="topbar__game-btn topbar__music-play"
                onClick={() => musicActions.toggle()}
                aria-label={music.playing ? 'Pause' : 'Play'}
                title={music.playing ? 'Pause' : 'Play'}
              >
                {music.playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
              </button>
              <button
                type="button"
                className="topbar__game-btn"
                onClick={() => musicActions.next()}
                aria-label="Next track"
                title="Next"
              >
                <SkipForward size={13} />
              </button>
              <span className="topbar__music-progress" aria-hidden="true">
                <i style={{ width: `${music.duration > 0 ? Math.min(100, (music.currentTime / music.duration) * 100) : 0}%` }} />
              </span>
            </div>
          )}
        </div>
      ) : mode !== 'hidden' && (
        <div
          ref={notchRef}
          className={`notch-island${notchOpen ? ' notch-island--open' : ''}${notchOpen && notchLyrics ? ' notch-island--lyrics' : ''}`}
          role={notchOpen ? 'dialog' : undefined}
          aria-label={notchOpen ? 'Player and shortcuts' : undefined}
        >
          {notchOpen ? (
            <NotchPanel
              showLyrics={notchLyrics}
              onToggleLyrics={() => setNotchLyrics((v) => !v)}
              onClose={() => { setNotchOpen(false); setNotchLyrics(false) }}
              onNavigate={onNavigate}
            />
          ) : (
            <button
              type="button"
              className="notch-island__trigger"
              onClick={() => setNotchOpen(true)}
              aria-expanded={false}
              aria-haspopup="dialog"
              title="Open island"
            >
              <span className={`topbar__time${mode === 'quotes' ? ' topbar__quote' : ''}`} key={mode === 'quotes' ? quoteIndex : mode}>{label}</span>
              {detail && <span className="topbar__date">{detail}</span>}
            </button>
          )}
        </div>
      )}
      <div className={`topbar__actions${browserMode ? ' topbar__actions--browser' : ''}`}>
        <button type="button" className="topbar__icon topbar__hide" onClick={onToggleHidden} aria-label="Hide top bar" title="Hide top bar">
          <ChevronUp size={16} />
        </button>
        <button type="button" className="topbar__pill" onClick={() => onOpenModal('general')} aria-label="Settings">
          <Settings size={18} aria-hidden="true" /><span>Settings</span>
        </button>
        <button type="button" className="topbar__pill" onClick={() => onOpenModal('account')} aria-label={account}>
          <User size={18} aria-hidden="true" /><span>{account}</span>
        </button>
      </div>
    </>
  )
}

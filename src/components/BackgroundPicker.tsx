import { useEffect, useRef, useState } from 'react'
import { ACCENTS, useV3Settings, type BackgroundId } from '../store/settings'
import { REAL_REACTBITS_BGS, RealReactBitsBg } from './RealReactBitsBg'
import './Backgrounds.css'

const SNAP_KEY = 'abstract-v4:bg-snaps:v2'
const snapshotCache = new Map<string, string>()

try {
  const saved = JSON.parse(localStorage.getItem(SNAP_KEY) ?? '{}') as Record<string, string>
  for (const [k, v] of Object.entries(saved)) {
    if (typeof v === 'string' && v.startsWith('data:image/')) snapshotCache.set(k, v)
  }
} catch {}

let persistTimer: number | null = null
function persistSnapshots() {
  if (persistTimer) return
  persistTimer = window.setTimeout(() => {
    persistTimer = null
    try {
      const obj: Record<string, string> = {}
      let count = 0
      for (const [k, v] of snapshotCache) {
        if (++count > 80) break
        obj[k] = v
      }
      localStorage.setItem(SNAP_KEY, JSON.stringify(obj))
    } catch {}
  }, 600)
}

// Keep WebGL preview canvases readable for instant snapshot caching while animating
let patchInstalled = false
let captureDepth = 0
function ensurePreserveDrawingBufferPatch() {
  if (patchInstalled || typeof HTMLCanvasElement === 'undefined') return
  patchInstalled = true
  const orig = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (
    this: HTMLCanvasElement,
    type: string,
    attrs?: unknown,
  ) {
    if (captureDepth > 0 && (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl')) {
      const merged = { ...(attrs && typeof attrs === 'object' ? attrs : {}), preserveDrawingBuffer: true }
      return orig.call(this, type as 'webgl', merged)
    }
    return orig.call(this, type as never, attrs as never)
  } as typeof HTMLCanvasElement.prototype.getContext
}

// Track active live WebGL contexts so we never exceed browser limits (~10–12)
let liveCount = 0
const MAX_LIVE = 8

function BgPreviewTile({
  id,
  label,
  active,
  colors,
  lightMode,
  cacheKey,
  onSelect,
}: {
  id: string
  label: string
  active: boolean
  colors: readonly [string, string, string]
  lightMode: boolean
  cacheKey: string
  onSelect: () => void
}) {
  const tileRef = useRef<HTMLButtonElement>(null)
  const thumbRef = useRef<HTMLDivElement>(null)
  const [imgUrl, setImgUrl] = useState<string | null>(() => snapshotCache.get(cacheKey) ?? null)
  const [inView, setInView] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [live, setLive] = useState(false)

  useEffect(() => {
    const el = tileRef.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => setInView(entries.some((e) => e.isIntersecting)),
      { rootMargin: '60px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // Run live animated preview when hovered, active, or visible (up to MAX_LIVE contexts)
  useEffect(() => {
    const wantsLive = hovered || active || inView
    if (!wantsLive) {
      setLive(false)
      return
    }
    if (!hovered && !active && liveCount >= MAX_LIVE) return
    ensurePreserveDrawingBufferPatch()
    liveCount++
    captureDepth++
    setLive(true)
    return () => {
      liveCount = Math.max(0, liveCount - 1)
      captureDepth = Math.max(0, captureDepth - 1)
      setLive(false)
    }
  }, [hovered, active, inView])

  // Cache a frame silently while live so scrolling away keeps the visual instant
  useEffect(() => {
    if (!live || imgUrl) return
    const timer = window.setTimeout(() => {
      const canvas = thumbRef.current?.querySelector('canvas')
      if (!canvas || !canvas.width || !canvas.height) return
      try {
        const url = canvas.toDataURL('image/jpeg', 0.65)
        if (url && url.length > 250) {
          snapshotCache.set(cacheKey, url)
          persistSnapshots()
          setImgUrl(url)
        }
      } catch {}
    }, 320)
    return () => window.clearTimeout(timer)
  }, [live, imgUrl, cacheKey])

  return (
    <button
      ref={tileRef}
      type="button"
      role="radio"
      aria-checked={active}
      className={`bp-card${active ? ' bp-card--on' : ''}`}
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="bp-thumb" ref={thumbRef}>
        {live ? (
          <RealReactBitsBg id={id} compact colors={colors} lightMode={lightMode} interactive={hovered} />
        ) : imgUrl ? (
          <img src={imgUrl} alt="" className="bp-snap" />
        ) : (
          <div className="rb-prev rb-prev--skeleton" />
        )}
      </div>
      <span className="bp-label">{label}</span>
    </button>
  )
}

export function BackgroundPicker({
  value,
  onChange,
}: {
  value: BackgroundId
  onChange: (next: BackgroundId) => void
}) {
  const settings = useV3Settings()
  const colors = ACCENTS[settings.accent]?.aurora ?? ACCENTS.default.aurora
  const lightMode = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'
  const [query, setQuery] = useState('')

  const q = query.trim().toLowerCase()
  const list = q
    ? REAL_REACTBITS_BGS.filter((b) => b.label.toLowerCase().includes(q) || b.id.includes(q))
    : REAL_REACTBITS_BGS

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
      <input
        className="sm-field"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Search ${REAL_REACTBITS_BGS.length} React Bits shaders…`}
        aria-label="Search backgrounds"
      />
      <div className="bp-grid" role="radiogroup" aria-label="React Bits background presets">
        <button
          type="button"
          role="radio"
          aria-checked={value === 'none'}
          className={`bp-card${value === 'none' ? ' bp-card--on' : ''}`}
          onClick={() => onChange('none')}
        >
          <div className="bp-thumb">
            <div className="rb-prev rb-prev--none" />
          </div>
          <span className="bp-label">Solid</span>
        </button>

        {list.map((opt) => {
          const cacheKey = `${opt.id}:${settings.accent}:${lightMode ? 'l' : 'd'}`
          return (
            <BgPreviewTile
              key={cacheKey}
              id={opt.id}
              label={opt.label}
              active={value === opt.id}
              colors={colors}
              lightMode={lightMode}
              cacheKey={cacheKey}
              onSelect={() => onChange(opt.id)}
            />
          )
        })}
      </div>
    </div>
  )
}

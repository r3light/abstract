import { useEffect, useState } from 'react'
import './StatsOverlay.css'

interface MemoryInfo {
  usedJSHeapSize: number
  jsHeapSizeLimit: number
}

interface NetworkInfo {
  effectiveType?: string
  rtt?: number
}

interface StatsSnapshot {
  fps: number
  frameMs: number
  heapMb: string | null
  viewport: string
  network: string | null
}

function readMemory(): string | null {
  const mem = (performance as Performance & { memory?: MemoryInfo }).memory
  if (!mem || !mem.usedJSHeapSize) return null
  const used = Math.round(mem.usedJSHeapSize / (1024 * 1024))
  const limit = Math.round(mem.jsHeapSizeLimit / (1024 * 1024))
  return `${used} / ${limit} MB`
}

function readNetwork(): string | null {
  const conn = (navigator as Navigator & { connection?: NetworkInfo }).connection
  if (!conn) return null
  const parts: string[] = []
  if (conn.effectiveType) parts.push(conn.effectiveType.toUpperCase())
  if (typeof conn.rtt === 'number' && conn.rtt > 0) parts.push(`${conn.rtt}ms`)
  return parts.length ? parts.join(' · ') : null
}

export function StatsOverlay() {
  const [stats, setStats] = useState<StatsSnapshot>({
    fps: 0,
    frameMs: 0,
    heapMb: readMemory(),
    viewport: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio.toFixed(1)}x`,
    network: readNetwork(),
  })

  useEffect(() => {
    let raf = 0
    let frames = 0
    let lastSample = performance.now()
    let lastFrame = lastSample

    const tick = (now: number) => {
      frames += 1
      const delta = now - lastSample
      const frameDelta = now - lastFrame
      lastFrame = now
      if (delta >= 500) {
        const fps = Math.round((frames * 1000) / delta)
        setStats({
          fps,
          frameMs: Number(frameDelta.toFixed(1)),
          heapMb: readMemory(),
          viewport: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio.toFixed(1)}x`,
          network: readNetwork(),
        })
        frames = 0
        lastSample = now
      }
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <aside className="stats-overlay" aria-label="Stats for nerds">
      <div className="stats-overlay__row">
        <span>FPS</span>
        <strong>{stats.fps}</strong>
      </div>
      <div className="stats-overlay__row">
        <span>Frame</span>
        <strong>{stats.frameMs} ms</strong>
      </div>
      {stats.heapMb && (
        <div className="stats-overlay__row">
          <span>Heap</span>
          <strong>{stats.heapMb}</strong>
        </div>
      )}
      <div className="stats-overlay__row">
        <span>View</span>
        <strong>{stats.viewport}</strong>
      </div>
      {stats.network && (
        <div className="stats-overlay__row">
          <span>Net</span>
          <strong>{stats.network}</strong>
        </div>
      )}
    </aside>
  )
}

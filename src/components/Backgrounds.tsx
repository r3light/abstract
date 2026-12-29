import { useEffect, useRef } from 'react'
import type { BackgroundId } from '../store/settings'
import { RealReactBitsBg } from './RealReactBitsBg'
import { SilkBackground } from './SilkBackground'
import './Backgrounds.css'

export function CursorSpotlight({ enabled }: { enabled: boolean }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!enabled) return
    const onMove = (e: PointerEvent) => {
      if (!ref.current) return
      ref.current.style.setProperty('--spot-x', `${e.clientX}px`)
      ref.current.style.setProperty('--spot-y', `${e.clientY}px`)
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [enabled])

  if (!enabled) return null
  return <div ref={ref} className="rb-spotlight" aria-hidden="true" />
}

export function AppBackground({
  kind,
  colors,
  lightMode,
  paused,
  blur = 0,
  interactive = true,
}: {
  kind: BackgroundId
  colors: readonly [string, string, string]
  lightMode: boolean
  paused: boolean
  blur?: number
  interactive?: boolean
}) {
  const blurPx = Math.max(0, Math.min(40, blur))
  const style = blurPx > 0
    ? {
        position: 'fixed' as const,
        inset: -blurPx * 1.5,
        zIndex: 0,
        pointerEvents: 'none' as const,
        filter: `blur(${blurPx}px)`,
        transform: 'translateZ(0)',
      }
    : undefined

  const inner = kind === 'none'
    ? <div className="rb-bg" aria-hidden="true" />
    : kind === 'silk'
      ? <SilkBackground colors={colors} lightMode={lightMode} paused={paused} />
      : <RealReactBitsBg id={kind} colors={colors} lightMode={lightMode} interactive={interactive} />

  if (!style) return inner
  return <div style={style} aria-hidden="true">{inner}</div>
}

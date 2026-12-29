import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react'

export interface RealBgEntry {
  id: string
  label: string
  loader: () => Promise<{ default: ComponentType<Record<string, unknown>> }>
  props?: Record<string, unknown>
}

export const REAL_REACTBITS_BGS: RealBgEntry[] = [
  { id: 'acidsquares', label: 'Acid Squares', loader: () => import('../backgrounds/reactbits/AcidSquares/AcidSquares.jsx') },
  { id: 'antigravity', label: 'Antigravity', loader: () => import('../backgrounds/reactbits/Antigravity/Antigravity.jsx') },
  { id: 'aurora', label: 'Aurora', loader: () => import('../backgrounds/reactbits/Aurora/Aurora.jsx') },
  { id: 'balatro', label: 'Balatro', loader: () => import('../backgrounds/reactbits/Balatro/Balatro.jsx') },
  { id: 'ballpit', label: 'Ballpit', loader: () => import('../backgrounds/reactbits/Ballpit/Ballpit.jsx') },
  { id: 'beams', label: 'Beams', loader: () => import('../backgrounds/reactbits/Beams/Beams.jsx') },
  { id: 'crtwarp', label: 'CRT Warp', loader: () => import('../backgrounds/reactbits/CRTWarp/CRTWarp.jsx') },
  { id: 'darkveil', label: 'Dark Veil', loader: () => import('../backgrounds/reactbits/DarkVeil/DarkVeil.jsx') },
  { id: 'dither', label: 'Dither', loader: () => import('../backgrounds/reactbits/Dither/Dither.jsx') },
  { id: 'dotfield', label: 'Dot Field', loader: () => import('../backgrounds/reactbits/DotField/DotField.jsx') },
  { id: 'dotgrid', label: 'Dot Grid', loader: () => import('../backgrounds/reactbits/DotGrid/DotGrid.jsx') },
  { id: 'faultyterminal', label: 'Faulty Terminal', loader: () => import('../backgrounds/reactbits/FaultyTerminal/FaultyTerminal.jsx') },
  { id: 'ferrofluid', label: 'Ferrofluid', loader: () => import('../backgrounds/reactbits/Ferrofluid/Ferrofluid.jsx') },
  { id: 'floatinglines', label: 'Floating Lines', loader: () => import('../backgrounds/reactbits/FloatingLines/FloatingLines.jsx') },
  { id: 'fluxlines', label: 'Flux Lines', loader: () => import('../backgrounds/reactbits/FluxLines/FluxLines.jsx') },
  { id: 'galaxy', label: 'Galaxy', loader: () => import('../backgrounds/reactbits/Galaxy/Galaxy.jsx') },
  { id: 'ghostfibers', label: 'Ghost Fibers', loader: () => import('../backgrounds/reactbits/GhostFibers/GhostFibers.jsx') },
  { id: 'gradientascii', label: 'Gradient ASCII', loader: () => import('../backgrounds/reactbits/GradientASCII/GradientASCII.jsx') },
  { id: 'gradientblinds', label: 'Gradient Blinds', loader: () => import('../backgrounds/reactbits/GradientBlinds/GradientBlinds.jsx') },
  { id: 'gradientwaves', label: 'Gradient Waves', loader: () => import('../backgrounds/reactbits/GradientWaves/GradientWaves.jsx') },
  { id: 'grainient', label: 'Grainient', loader: () => import('../backgrounds/reactbits/Grainient/Grainient.jsx') },
  { id: 'griddistortion', label: 'Grid Distortion', loader: () => import('../backgrounds/reactbits/GridDistortion/GridDistortion.jsx') },
  { id: 'gridmotion', label: 'Grid Motion', loader: () => import('../backgrounds/reactbits/GridMotion/GridMotion.jsx') },
  { id: 'gridscan', label: 'Grid Scan', loader: () => import('../backgrounds/reactbits/GridScan/GridScan.jsx') },
  { id: 'heatwave', label: 'Heatwave', loader: () => import('../backgrounds/reactbits/Heatwave/Heatwave.jsx') },
  { id: 'holomosaic', label: 'Holo Mosaic', loader: () => import('../backgrounds/reactbits/HoloMosaic/HoloMosaic.jsx') },
  { id: 'iridescence', label: 'Iridescence', loader: () => import('../backgrounds/reactbits/Iridescence/Iridescence.jsx') },
  { id: 'letterglitch', label: 'Letter Glitch', loader: () => import('../backgrounds/reactbits/LetterGlitch/LetterGlitch.jsx') },
  { id: 'lightfall', label: 'Lightfall', loader: () => import('../backgrounds/reactbits/Lightfall/Lightfall.jsx') },
  { id: 'lightning', label: 'Lightning', loader: () => import('../backgrounds/reactbits/Lightning/Lightning.jsx') },
  { id: 'lightpillar', label: 'Light Pillar', loader: () => import('../backgrounds/reactbits/LightPillar/LightPillar.jsx') },
  { id: 'lightrays', label: 'Light Rays', loader: () => import('../backgrounds/reactbits/LightRays/LightRays.jsx') },
  { id: 'lighttunnel', label: 'Light Tunnel', loader: () => import('../backgrounds/reactbits/LightTunnel/LightTunnel.jsx') },
  { id: 'linespiral', label: 'Line Spiral', loader: () => import('../backgrounds/reactbits/LineSpiral/LineSpiral.jsx') },
  { id: 'linewaves', label: 'Line Waves', loader: () => import('../backgrounds/reactbits/LineWaves/LineWaves.jsx') },
  { id: 'liquidchrome', label: 'Liquid Chrome', loader: () => import('../backgrounds/reactbits/LiquidChrome/LiquidChrome.jsx') },
  { id: 'liquidether', label: 'Liquid Ether', loader: () => import('../backgrounds/reactbits/LiquidEther/LiquidEther.jsx') },
  { id: 'magicrings', label: 'Magic Rings', loader: () => import('../backgrounds/reactbits/MagicRings/MagicRings.jsx') },
  { id: 'magnetlines', label: 'Magnet Lines', loader: () => import('../backgrounds/reactbits/MagnetLines/MagnetLines.jsx') },
  { id: 'moltenmetal', label: 'Molten Metal', loader: () => import('../backgrounds/reactbits/MoltenMetal/MoltenMetal.jsx') },
  { id: 'neonglyphs', label: 'Neon Glyphs', loader: () => import('../backgrounds/reactbits/NeonGlyphs/NeonGlyphs.jsx') },
  { id: 'orb', label: 'Orb', loader: () => import('../backgrounds/reactbits/Orb/Orb.jsx') },
  { id: 'particlerays', label: 'Particle Rays', loader: () => import('../backgrounds/reactbits/ParticleRays/ParticleRays.jsx') },
  { id: 'particles', label: 'Particles', loader: () => import('../backgrounds/reactbits/Particles/Particles.jsx') },
  { id: 'pixelblast', label: 'Pixel Blast', loader: () => import('../backgrounds/reactbits/PixelBlast/PixelBlast.jsx') },
  { id: 'pixelsnow', label: 'Pixel Snow', loader: () => import('../backgrounds/reactbits/PixelSnow/PixelSnow.jsx') },
  { id: 'plasma', label: 'Plasma', loader: () => import('../backgrounds/reactbits/Plasma/Plasma.jsx') },
  { id: 'plasmawave', label: 'Plasma Wave', loader: () => import('../backgrounds/reactbits/PlasmaWave/PlasmaWave.jsx') },
  { id: 'prism', label: 'Prism', loader: () => import('../backgrounds/reactbits/Prism/Prism.jsx') },
  { id: 'prismaticburst', label: 'Prismatic Burst', loader: () => import('../backgrounds/reactbits/PrismaticBurst/PrismaticBurst.jsx') },
  { id: 'radar', label: 'Radar', loader: () => import('../backgrounds/reactbits/Radar/Radar.jsx') },
  { id: 'ripplegrid', label: 'Ripple Grid', loader: () => import('../backgrounds/reactbits/RippleGrid/RippleGrid.jsx') },
  { id: 'scanner', label: 'Scanner', loader: () => import('../backgrounds/reactbits/Scanner/Scanner.jsx') },
  { id: 'shapegrid', label: 'Shape Grid', loader: () => import('../backgrounds/reactbits/ShapeGrid/ShapeGrid.jsx') },
  { id: 'siderays', label: 'Side Rays', loader: () => import('../backgrounds/reactbits/SideRays/SideRays.jsx') },
  { id: 'silk', label: 'Silk', loader: () => import('../backgrounds/reactbits/Silk/Silk.jsx') },
  { id: 'slicedwaves', label: 'Sliced Waves', loader: () => import('../backgrounds/reactbits/SlicedWaves/SlicedWaves.jsx') },
  { id: 'softaurora', label: 'Soft Aurora', loader: () => import('../backgrounds/reactbits/SoftAurora/SoftAurora.jsx') },
  { id: 'threads', label: 'Threads', loader: () => import('../backgrounds/reactbits/Threads/Threads.jsx') },
  { id: 'topography', label: 'Topography', loader: () => import('../backgrounds/reactbits/Topography/Topography.jsx') },
  { id: 'waves', label: 'Waves', loader: () => import('../backgrounds/reactbits/Waves/Waves.jsx') },
  { id: 'webthreads', label: 'Web Threads', loader: () => import('../backgrounds/reactbits/WebThreads/WebThreads.jsx') },
]

const lazyCache = new Map<string, ComponentType<Record<string, unknown>>>()

function getLazyComponent(entry: RealBgEntry) {
  let Comp = lazyCache.get(entry.id)
  if (!Comp) {
    Comp = lazy(entry.loader)
    lazyCache.set(entry.id, Comp)
  }
  return Comp
}

class BgErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false }
  static getDerivedStateFromError() { return { hasError: true } }
  componentDidUpdate(prev: { children: ReactNode }) {
    if (prev.children !== this.props.children && this.state.hasError) {
      this.setState({ hasError: false })
    }
  }
  render() {
    return this.state.hasError ? this.props.fallback : this.props.children
  }
}

export function RealReactBitsBg({
  id,
  compact = false,
  colors,
  lightMode = false,
  interactive = true,
}: {
  id: string
  compact?: boolean
  colors?: readonly [string, string, string]
  lightMode?: boolean
  interactive?: boolean
}) {
  const entry = REAL_REACTBITS_BGS.find((b) => b.id === id)
  if (!entry) return null
  const Comp = getLazyComponent(entry)
  const paletteProps = colors ? buildThemeProps(id, colors, lightMode) : {}
  const interactProps = !interactive
    ? {
        mouseInteraction: false,
        enableMouseInteraction: false,
        interactive: false,
        followMouse: false,
        mouseReact: false,
        hoverEffect: false,
        disableMouse: true,
      }
    : {}
  const isMono = colors && colors[1].toLowerCase() === '#898996'
  return (
    <div
      className={compact ? 'rb-real-preview' : 'rb-real-stage'}
      style={{
        position: compact ? 'relative' : 'fixed',
        inset: compact ? undefined : 0,
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        zIndex: compact ? undefined : 0,
        pointerEvents: 'none',
        background: lightMode ? 'var(--bg)' : '#050508',
        filter: isMono
          ? lightMode ? 'grayscale(0.9) invert(0.92)' : 'grayscale(0.85)'
          : lightMode ? 'invert(0.9) hue-rotate(180deg)' : undefined,
      }}
      aria-hidden="true"
    >
      <BgErrorBoundary fallback={<div style={{ width: '100%', height: '100%', background: 'var(--bg)' }} />}>
        <Suspense fallback={<div style={{ width: '100%', height: '100%', background: 'var(--bg)' }} />}>
          <Comp {...(entry.props ?? {})} {...paletteProps} {...interactProps} />
        </Suspense>
      </BgErrorBoundary>
      {colors && !isMono && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: colors[1],
            mixBlendMode: 'color',
            opacity: compact ? 0.65 : 0.72,
            pointerEvents: 'none',
          }}
        />
      )}
      {!compact && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: lightMode
              ? 'rgba(255, 255, 255, 0.35)'
              : 'radial-gradient(ellipse 90% 85% at 50% 48%, rgba(8, 8, 12, 0.32), rgba(5, 5, 8, 0.56))',
            pointerEvents: 'none',
          }}
        />
      )}
    </div>
  )
}

function buildThemeProps(
  id: string,
  colors: readonly [string, string, string],
  lightMode: boolean,
): Record<string, unknown> {
  const [deep, mid, light] = colors
  const bg = lightMode ? '#f7f7fa' : '#060609'
  const toRgb = (hex: string) => {
    const v = Number.parseInt(hex.slice(1), 16)
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
  }
  switch (id) {
    case 'aurora': return { colorStops: [deep, mid, light] }
    case 'softaurora': return { color1: deep, color2: mid }
    case 'silk': return { color: mid }
    case 'particles': return { particleColors: [light, mid, deep] }
    case 'dotgrid': return { baseColor: deep, activeColor: light }
    case 'dotfield': return { color: mid }
    case 'threads':
    case 'iridescence': return { color: toRgb(mid) }
    case 'waves':
    case 'linespiral':
    case 'topography': return { lineColor: mid, backgroundColor: bg }
    case 'lightrays':
    case 'siderays': return { raysColor: light }
    case 'particlerays': return { color: mid, rayColor: light }
    case 'ripplegrid': return { gridColor: mid }
    case 'shapegrid': return { borderColor: deep, hoverFillColor: mid }
    case 'pixelsnow': return { color: light }
    case 'grainient': return { color1: deep, color2: mid, color3: light }
    case 'balatro': return { color1: deep, color2: mid, color3: bg }
    case 'gradientascii':
    case 'gradientwaves':
    case 'gradientblinds': return { colors: [deep, mid, light] }
    case 'plasma':
    case 'plasmawave':
    case 'fluxlines':
    case 'acidsquares':
    case 'lighttunnel':
    case 'scanner': return { color: mid }
    case 'faultyterminal': return { tint: mid }
    case 'letterglitch': return { glitchColors: [deep, mid, light] }
    default: return {}
  }
}

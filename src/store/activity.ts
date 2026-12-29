import { useSyncExternalStore } from 'react'
import type { LuminGame } from '../lib/lumin'

export interface ActiveGameSession {
  game: LuminGame
  url: string
  coverUrl?: string
  startedAt: number
}

export interface ActiveVmSession {
  containerId: string
  name: string
  os: string
  url: string
}

interface ActivityState {
  activeGame: ActiveGameSession | null
  gameReloadKey: number
  activeVm: ActiveVmSession | null
  vmReloadKey: number
}

let state: ActivityState = {
  activeGame: null,
  gameReloadKey: 0,
  activeVm: null,
  vmReloadKey: 0,
}

let gameFullscreenFn: (() => void) | null = null
let vmFullscreenFn: (() => void) | null = null
let vmTerminateFn: ((containerId: string) => void) | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())

export const activityActions = {
  startGame(game: LuminGame, url: string, coverUrl?: string) {
    state = { ...state, activeGame: { game, url, coverUrl, startedAt: Date.now() }, gameReloadKey: 0 }
    emit()
  },
  stopGame() {
    if (!state.activeGame) return
    state = { ...state, activeGame: null, gameReloadKey: 0 }
    gameFullscreenFn = null
    emit()
  },
  reloadGame() {
    if (!state.activeGame) return
    state = { ...state, gameReloadKey: state.gameReloadKey + 1 }
    emit()
  },
  setGameFullscreenHandler(fn: (() => void) | null) {
    gameFullscreenFn = fn
  },
  requestGameFullscreen() {
    gameFullscreenFn?.()
  },
  startVm(vm: ActiveVmSession) {
    state = { ...state, activeVm: vm, vmReloadKey: 0 }
    emit()
  },
  stopVm() {
    if (!state.activeVm) return
    state = { ...state, activeVm: null, vmReloadKey: 0 }
    vmFullscreenFn = null
    emit()
  },
  reloadVm() {
    if (!state.activeVm) return
    state = { ...state, vmReloadKey: state.vmReloadKey + 1 }
    emit()
  },
  setVmHandlers(handlers: { fullscreen?: (() => void) | null; terminate?: ((containerId: string) => void) | null }) {
    if ('fullscreen' in handlers) vmFullscreenFn = handlers.fullscreen ?? null
    if ('terminate' in handlers) vmTerminateFn = handlers.terminate ?? null
  },
  requestVmFullscreen() {
    vmFullscreenFn?.()
  },
  terminateVm() {
    const id = state.activeVm?.containerId
    if (id) vmTerminateFn?.(id)
  },
  async downloadGameHtml() {
    const active = state.activeGame
    if (!active) return
    const safeName = active.game.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'game'
    let html: string
    try {
      const res = await fetch(active.url, { credentials: 'same-origin' })
      if (!res.ok) throw new Error('fetch failed')
      html = await res.text()
      // Make relative asset URLs resolve cleanly when opened standalone
      if (!/<base\b/i.test(html)) {
        const baseTag = `<base href="${active.url.replace(/"/g, '&quot;')}">`
        html = /<head[^>]*>/i.test(html)
          ? html.replace(/<head[^>]*>/i, (m) => `${m}${baseTag}`)
          : `<!doctype html><html><head>${baseTag}</head><body>${html}</body></html>`
      }
    } catch {
      html = `<!doctype html><html><head><meta charset="utf-8"><title>${active.game.name}</title><style>html,body,iframe{margin:0;padding:0;width:100%;height:100%;border:0;background:#000}</style></head><body><iframe src="${active.url.replace(/"/g, '&quot;')}" allowfullscreen></iframe></body></html>`
    }
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
    const href = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = href
    a.download = `${safeName}.html`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(href), 1500)
  },
}

export function useActivityStore(): ActivityState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}

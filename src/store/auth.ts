import { useSyncExternalStore } from 'react'

export type AccountRole = 'owner' | 'admin' | 'mod' | 'member'

export interface AccountProfile {
  id: string
  username: string
  displayName: string
  role: AccountRole
  banned?: boolean
  createdAt: number
}

export const isStaffRole = (role?: AccountRole): boolean =>
  role === 'owner' || role === 'admin'

export const isAdminAccount = (account?: AccountProfile | null): boolean =>
  Boolean(account && (account.username.toLowerCase() === 'abstract' || account.role === 'owner' || account.role === 'admin'))

export interface HashedRobloxLink {
  id: string
  hash: string
  hint: string
  linkedAt: number
}

export interface RobloxPlayedGame {
  id: string
  name: string
  creatorName: string
  iconUrl: string
  playedAt: number
}

export interface AuthState {
  loaded: boolean
  account: AccountProfile | null
  robloxLinks: HashedRobloxLink[]
  robloxHistory: RobloxPlayedGame[]
}

let state: AuthState = {
  loaded: false,
  account: null,
  robloxLinks: [],
  robloxHistory: [],
}

const listeners = new Set<() => void>()
function setState(next: AuthState) {
  state = next
  for (const fn of listeners) fn()
}

async function applyResponse(res: Response): Promise<{ ok: boolean; error?: string }> {
  const data = (await res.json().catch(() => ({}))) as Partial<AuthState> & { error?: string }
  if (!res.ok) return { ok: false, error: data.error || `HTTP ${res.status}` }
  setState({
    loaded: true,
    account: data.account ?? null,
    robloxLinks: Array.isArray(data.robloxLinks) ? data.robloxLinks : [],
    robloxHistory: Array.isArray(data.robloxHistory) ? data.robloxHistory : [],
  })
  return { ok: true }
}

export const authActions = {
  async refresh() {
    try {
      const res = await fetch('/api/accounts/me', { credentials: 'same-origin' })
      await applyResponse(res)
    } catch {
      setState({ ...state, loaded: true })
    }
  },
  async login(username: string, password: string) {
    const res = await fetch('/api/accounts/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username, password }),
    })
    return applyResponse(res)
  },
  async register(username: string, password: string, displayName?: string) {
    const res = await fetch('/api/accounts/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username, password, displayName }),
    })
    return applyResponse(res)
  },
  async logout() {
    await fetch('/api/accounts/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {})
    setState({ loaded: true, account: null, robloxLinks: [], robloxHistory: [] })
  },
  async linkRobloxAccount(identifier: string, label?: string) {
    const res = await fetch('/api/accounts/roblox/link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ identifier, label }),
    })
    return applyResponse(res)
  },
  async unlinkRobloxAccount(id: string) {
    const res = await fetch(`/api/accounts/roblox/link/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    })
    return applyResponse(res)
  },
  async recordRobloxGame(game: { id: string; name: string; creatorName?: string; iconUrl?: string }) {
    if (!state.account) return
    const res = await fetch('/api/accounts/roblox/played', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        placeId: game.id,
        name: game.name,
        creatorName: game.creatorName ?? '',
        iconUrl: game.iconUrl ?? '',
      }),
    }).catch(() => null)
    if (res?.ok) await applyResponse(res)
  },
}

let started = false
export function useAuthStore(): AuthState {
  if (!started && typeof window !== 'undefined') {
    started = true
    void authActions.refresh()
  }
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}

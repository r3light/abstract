import { useSyncExternalStore } from 'react'
import { chatApi, type EquippedCosmetics } from './api'

export type ItemKind = 'avatar_decoration' | 'profile_effect' | 'username_color' | 'name_tag'

export interface ShopItem {
  id: string
  kind: ItemKind
  name: string
  sub: string
  price: number
  value: string
  gradient?: string
}

export const KIND_ORDER: ItemKind[] = [
  'avatar_decoration',
  'profile_effect',
  'username_color',
  'name_tag',
]

export const KIND_LABELS: Record<ItemKind, string> = {
  avatar_decoration: 'Avatar decorations',
  profile_effect: 'Profile effects',
  username_color: 'Username colors',
  name_tag: 'Name tags',
}

export const MAX_EQUIPPED_TAGS = 2

export const SHOP_CATALOG: ShopItem[] = [
  { id: 'dec-aurora', kind: 'avatar_decoration', name: 'Aurora Ring', sub: 'Soft violet-cyan halo', price: 150, value: 'aurora' },
  { id: 'dec-ember', kind: 'avatar_decoration', name: 'Solar Flare', sub: 'Warm rotating ember ring', price: 200, value: 'ember' },
  { id: 'dec-cherry', kind: 'avatar_decoration', name: 'Blossom Ring', sub: 'Rose petal glow (cherri tribute)', price: 180, value: 'blossom' },
  { id: 'dec-pulse', kind: 'avatar_decoration', name: 'Neon Pulse', sub: 'Electric breathing ring', price: 240, value: 'pulse' },
  { id: 'fx-stars', kind: 'profile_effect', name: 'Starfield', sub: 'Subtle twinkling overlay', price: 220, value: 'starfield' },
  { id: 'fx-mesh', kind: 'profile_effect', name: 'Silk Mesh', sub: 'Flowing ambient gradient', price: 260, value: 'mesh' },
  { id: 'fx-sakura', kind: 'profile_effect', name: 'Blossom Mist', sub: 'Soft rose atmospheric drift', price: 240, value: 'sakura' },
  { id: 'col-violet', kind: 'username_color', name: 'Lavender', sub: 'Classic soft violet', price: 90, value: '#c4b5fd' },
  { id: 'col-rose', kind: 'username_color', name: 'Sakura', sub: 'Warm cherry pink', price: 90, value: '#f9a8d4' },
  { id: 'col-mint', kind: 'username_color', name: 'Matcha', sub: 'Fresh pastel mint', price: 90, value: '#86efac' },
  { id: 'col-aurora', kind: 'username_color', name: 'Prism', sub: 'Animated pastel gradient', price: 180, value: '#93c5fd', gradient: 'linear-gradient(90deg, #93c5fd, #c4b5fd, #f9a8d4)' },
  { id: 'col-gold', kind: 'username_color', name: 'Sunset', sub: 'Warm amber-gold gradient', price: 180, value: '#fcd34d', gradient: 'linear-gradient(90deg, #fcd34d, #fb923c, #f472b6)' },
  { id: 'tag-og', kind: 'name_tag', name: 'OG', sub: 'Early Abstract member badge', price: 120, value: 'OG' },
  { id: 'tag-dev', kind: 'name_tag', name: 'DEV', sub: 'Builder tag', price: 140, value: 'DEV' },
  { id: 'tag-dj', kind: 'name_tag', name: 'DJ', sub: 'Music enthusiast tag', price: 110, value: 'DJ' },
  { id: 'tag-vip', kind: 'name_tag', name: 'VIP', sub: 'Supporter tag', price: 160, value: 'VIP' },
]

export interface ShopState {
  coins: number
  owned: string[]
  equipped: EquippedCosmetics
  lastDaily: string
  synced: boolean
}

const DEFAULT_STATE: ShopState = {
  coins: 0,
  owned: [],
  equipped: {
    avatar_decoration: null,
    profile_effect: null,
    username_color: null,
    name_tag: [],
  },
  lastDaily: '',
  synced: false,
}

let state: ShopState = DEFAULT_STATE
const listeners = new Set<() => void>()

function emit(next: ShopState) {
  state = next
  listeners.forEach((fn) => fn())
}

export function useShopStore(): ShopState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
  )
}

export function canClaimDaily(s: ShopState = state): boolean {
  return s.synced && s.lastDaily !== new Date().toISOString().slice(0, 10)
}

export const shopActions = {
  reset() {
    emit(DEFAULT_STATE)
  },
  async syncFromServer(): Promise<void> {
    try {
      const data = await chatApi<{
        coins: number
        owned: string[]
        equipped: EquippedCosmetics
        lastDaily: string
      }>('/shop')
      emit({
        coins: data.coins,
        owned: data.owned,
        equipped: data.equipped,
        lastDaily: data.lastDaily,
        synced: true,
      })
    } catch {
      emit(DEFAULT_STATE)
    }
  },
  awardCoins(amount: number) {
    if (!state.synced || amount <= 0) return
    emit({ ...state, coins: state.coins + amount })
  },
  async claimDaily(): Promise<{ ok: boolean; error?: string; awarded?: number }> {
    try {
      const res = await chatApi<{ coins: number; lastDaily: string; awarded: number }>('/shop/daily', {})
      emit({ ...state, coins: res.coins, lastDaily: res.lastDaily })
      return { ok: true, awarded: res.awarded }
    } catch (e) {
      return { ok: false, error: (e as Error).message }
    }
  },
  async buy(itemId: string): Promise<string | null> {
    try {
      const res = await chatApi<{ coins: number; owned: string[]; equipped: EquippedCosmetics }>('/shop/buy', { itemId })
      emit({ ...state, coins: res.coins, owned: res.owned, equipped: res.equipped })
      return null
    } catch (e) {
      return (e as Error).message
    }
  },
  async toggleEquip(itemId: string): Promise<string | null> {
    try {
      const res = await chatApi<{ equipped: EquippedCosmetics }>('/shop/equip', { itemId })
      emit({ ...state, equipped: res.equipped })
      return null
    } catch (e) {
      return (e as Error).message
    }
  },
}

export function findItem(id: string | null | undefined): ShopItem | undefined {
  return id ? SHOP_CATALOG.find((i) => i.id === id) : undefined
}

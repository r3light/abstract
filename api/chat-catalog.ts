export type ShopItemKind = 'avatar_decoration' | 'profile_effect' | 'username_color' | 'name_tag'

export interface ServerShopItem {
  id: string
  kind: ShopItemKind
  price: number
}

export const MAX_EQUIPPED_TAGS = 2

/** Authoritative server-side catalog used to validate purchases and equipping. */
export const SERVER_SHOP_CATALOG: readonly ServerShopItem[] = [
  { id: 'dec-aurora', kind: 'avatar_decoration', price: 150 },
  { id: 'dec-ember', kind: 'avatar_decoration', price: 200 },
  { id: 'dec-cherry', kind: 'avatar_decoration', price: 180 },
  { id: 'dec-pulse', kind: 'avatar_decoration', price: 240 },
  { id: 'fx-stars', kind: 'profile_effect', price: 220 },
  { id: 'fx-mesh', kind: 'profile_effect', price: 260 },
  { id: 'fx-sakura', kind: 'profile_effect', price: 240 },
  { id: 'col-violet', kind: 'username_color', price: 90 },
  { id: 'col-rose', kind: 'username_color', price: 90 },
  { id: 'col-mint', kind: 'username_color', price: 90 },
  { id: 'col-aurora', kind: 'username_color', price: 180 },
  { id: 'col-gold', kind: 'username_color', price: 180 },
  { id: 'tag-og', kind: 'name_tag', price: 120 },
  { id: 'tag-dev', kind: 'name_tag', price: 140 },
  { id: 'tag-dj', kind: 'name_tag', price: 110 },
  { id: 'tag-vip', kind: 'name_tag', price: 160 },
]

export function findCatalogItem(id: string): ServerShopItem | undefined {
  return SERVER_SHOP_CATALOG.find((item) => item.id === id)
}

export const DAILY_REWARD_COINS = 120
export const MESSAGE_REWARD_COINS = 5

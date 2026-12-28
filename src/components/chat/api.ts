export interface EquippedCosmetics {
  avatar_decoration: string | null
  profile_effect: string | null
  username_color: string | null
  name_tag: string[]
}

export interface ChatUser {
  id: string
  username: string
  displayName?: string
  role?: string
  avatarUrl?: string
  bannerUrl?: string
  bio?: string
  pronouns?: string
  location?: string
  website?: string
  status?: 'online' | 'idle' | 'dnd' | 'invisible' | string
  customStatus?: string
  online?: boolean
  equipped?: EquippedCosmetics
  coins?: number
  lastDaily?: string
  createdAt?: string
  mutedUntil?: string | null
  bannedReason?: string | null
}

export interface Channel {
  id: string
  name: string
  topic?: string
  category?: string
  slowmodeSec?: number
  locked?: boolean
}

export type Contact = ChatUser & {
  status: 'friend' | 'incoming' | 'outgoing' | 'blocked'
  online: boolean
}

export interface Reaction {
  emoji: string
  count: number
  me: boolean
}

export interface ReplySnippet {
  id: string
  username: string
  text: string
}

export interface Message {
  id: string
  channelId: string
  text: string
  createdAt: string
  editedAt?: string | null
  pinned?: boolean
  replyTo?: ReplySnippet | null
  reactions?: Reaction[]
  user: ChatUser
}

export interface Poll {
  id: string
  channelId: string
  question: string
  options: Array<{ text: string; votes: number }>
  totalVotes: number
  myVote: number | null
  closed: boolean
  createdBy: { id: string; username: string }
  createdAt: string
}

export class ChatError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function chatApi<T>(
  path: string,
  body?: unknown,
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE',
): Promise<T> {
  const verb = method ?? (body === undefined ? 'GET' : 'POST')
  const response = await fetch('/chat-api' + path, {
    method: verb,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new ChatError(503, 'Chat is temporarily unavailable.')
  }
  const data = await response.json()
  if (!response.ok) throw new ChatError(response.status, data.error || 'Chat request failed.')
  return data as T
}

export function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  return [...new Map([...current, ...incoming].map((m) => [m.id, m])).values()].sort((a, b) =>
    BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0,
  )
}

export function isStaffRole(role?: string): boolean {
  return role === 'owner' || role === 'admin' || role === 'mod'
}

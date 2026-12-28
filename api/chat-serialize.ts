import type { DatabaseSync } from 'node:sqlite'
import { getEquipped, type DbUserRow, type EquippedCosmetics } from './chat-db.ts'
import { isUserOnline } from './chat-events.ts'

export interface PublicUserDto {
  id: string
  username: string
  displayName: string
  role: string
  avatarUrl: string
  bannerUrl: string
  bio: string
  pronouns: string
  location: string
  website: string
  status: string
  customStatus: string
  online: boolean
  equipped: EquippedCosmetics
  createdAt: string
  mutedUntil?: string | null
  bannedReason?: string | null
}

export interface MeDto extends PublicUserDto {
  coins: number
  lastDaily: string
}

export interface ReactionDto {
  emoji: string
  count: number
  me: boolean
}

export interface ReplySnippetDto {
  id: string
  username: string
  text: string
}

export interface MessageDto {
  id: string
  channelId: string
  text: string
  createdAt: string
  editedAt: string | null
  pinned: boolean
  replyTo: ReplySnippetDto | null
  reactions: ReactionDto[]
  user: {
    id: string
    username: string
    displayName: string
    role: string
    avatarUrl: string
    equipped: EquippedCosmetics
  }
}

export interface PollDto {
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

export function serializePublicUser(conn: DatabaseSync, row: DbUserRow): PublicUserDto {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    role: row.role,
    avatarUrl: row.avatar_url,
    bannerUrl: row.banner_url,
    bio: row.bio,
    pronouns: row.pronouns,
    location: row.location,
    website: row.website,
    status: row.status,
    customStatus: row.custom_status,
    online: isUserOnline(row.id) && row.status !== 'invisible',
    equipped: getEquipped(conn, row.id),
    createdAt: row.created_at,
    mutedUntil: row.muted_until,
    bannedReason: row.banned_reason,
  }
}

export function serializeMe(conn: DatabaseSync, row: DbUserRow): MeDto {
  return {
    ...serializePublicUser(conn, row),
    coins: row.coins,
    lastDaily: row.last_daily,
  }
}

export function loadReactions(
  conn: DatabaseSync,
  table: 'message_reactions' | 'dm_reactions',
  messageId: number,
  viewerId: string,
): ReactionDto[] {
  const rows = conn.prepare(`
    SELECT emoji, COUNT(*) AS count,
           MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS me
    FROM ${table}
    WHERE message_id = ?
    GROUP BY emoji
    ORDER BY count DESC, emoji ASC
  `).all(viewerId, messageId) as Array<{ emoji: string; count: number; me: number }>
  return rows.map((r) => ({ emoji: r.emoji, count: Number(r.count), me: Boolean(r.me) }))
}

export function serializeChannelMessage(
  conn: DatabaseSync,
  row: {
    id: number
    channel_id: string
    user_id: string
    text: string
    reply_to_id: number | null
    edited_at: string | null
    pinned: number
    created_at: string
    username: string
    display_name: string
    role: string
    avatar_url: string
  },
  viewerId: string,
): MessageDto {
  let replyTo: ReplySnippetDto | null = null
  if (row.reply_to_id) {
    const parent = conn.prepare(`
      SELECT m.id, m.text, m.deleted_at, u.username
      FROM messages m JOIN users u ON u.id = m.user_id
      WHERE m.id = ?
    `).get(row.reply_to_id) as { id: number; text: string; deleted_at: string | null; username: string } | undefined
    if (parent && !parent.deleted_at) {
      replyTo = { id: String(parent.id), username: parent.username, text: parent.text.slice(0, 120) }
    }
  }
  return {
    id: String(row.id),
    channelId: row.channel_id,
    text: row.text,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    pinned: Boolean(row.pinned),
    replyTo,
    reactions: loadReactions(conn, 'message_reactions', row.id, viewerId),
    user: {
      id: row.user_id,
      username: row.username,
      displayName: row.display_name || row.username,
      role: row.role,
      avatarUrl: row.avatar_url,
      equipped: getEquipped(conn, row.user_id),
    },
  }
}

export function serializeDirectMessage(
  conn: DatabaseSync,
  row: {
    id: number
    sender_id: string
    text: string
    reply_to_id: number | null
    edited_at: string | null
    pinned: number
    created_at: string
    username: string
    display_name: string
    role: string
    avatar_url: string
  },
  peerId: string,
  viewerId: string,
): MessageDto {
  let replyTo: ReplySnippetDto | null = null
  if (row.reply_to_id) {
    const parent = conn.prepare(`
      SELECT m.id, m.text, m.deleted_at, u.username
      FROM direct_messages m JOIN users u ON u.id = m.user_id
      WHERE m.id = ?
    `.replace('m.user_id', 'm.sender_id')).get(row.reply_to_id) as
      | { id: number; text: string; deleted_at: string | null; username: string }
      | undefined
    if (parent && !parent.deleted_at) {
      replyTo = { id: String(parent.id), username: parent.username, text: parent.text.slice(0, 120) }
    }
  }
  return {
    id: String(row.id),
    channelId: peerId,
    text: row.text,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    pinned: Boolean(row.pinned),
    replyTo,
    reactions: loadReactions(conn, 'dm_reactions', row.id, viewerId),
    user: {
      id: row.sender_id,
      username: row.username,
      displayName: row.display_name || row.username,
      role: row.role,
      avatarUrl: row.avatar_url,
      equipped: getEquipped(conn, row.sender_id),
    },
  }
}

export function serializePoll(
  conn: DatabaseSync,
  pollRow: {
    id: string
    channel_id: string
    user_id: string
    question: string
    options_json: string
    closed: number
    created_at: string
    username: string
  },
  viewerId: string,
): PollDto {
  let optionTexts: string[] = []
  try {
    const parsed = JSON.parse(pollRow.options_json)
    if (Array.isArray(parsed)) optionTexts = parsed.map(String)
  } catch {}
  const votes = conn.prepare('SELECT option_index, user_id FROM poll_votes WHERE poll_id = ?').all(
    pollRow.id,
  ) as Array<{ option_index: number; user_id: string }>
  const counts = optionTexts.map(() => 0)
  let myVote: number | null = null
  for (const v of votes) {
    if (v.option_index >= 0 && v.option_index < counts.length) counts[v.option_index]++
    if (v.user_id === viewerId) myVote = v.option_index
  }
  return {
    id: pollRow.id,
    channelId: pollRow.channel_id,
    question: pollRow.question,
    options: optionTexts.map((text, idx) => ({ text, votes: counts[idx] })),
    totalVotes: votes.length,
    myVote,
    closed: Boolean(pollRow.closed),
    createdBy: { id: pollRow.user_id, username: pollRow.username },
    createdAt: pollRow.created_at,
  }
}

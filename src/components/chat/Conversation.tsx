import { ArrowUp, BarChart3, Check, Copy, Hash, Lock, MessageCircle, Pencil, Pin, Reply, Search, Smile, Trash2, Users, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { chatApi, ChatError, isStaffRole, mergeMessages, type ChatUser, type Message, type Poll } from './api'
import { EMOJI_GROUPS, expandSlashCommand, formatChatText, QUICK_REACTIONS } from './chatFormat'
import { PollsPanel } from './PollsPanel'
import { findItem, shopActions, type ShopItem } from './shopData'

function friendlyTime(iso: string): string {
  const d = new Date(iso)
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const today = new Date()
  const yesterday = new Date(Date.now() - 86_400_000)
  if (d.toDateString() === today.toDateString()) return `today at ${t}`
  if (d.toDateString() === yesterday.toDateString()) return `yesterday at ${t}`
  return `${d.toLocaleDateString()} ${t}`
}

function shortClock(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })
}

function nameStyleFor(u: ChatUser): CSSProperties | undefined {
  const col = findItem(u.equipped?.username_color)
  if (!col) return undefined
  return col.gradient ? { backgroundImage: col.gradient, WebkitBackgroundClip: 'text', color: 'transparent' } : { color: col.value }
}

export function Conversation({ user, direct, id, title, topic, locked, onAccount, onExpired }: {
  user: ChatUser | null; direct: boolean; id: string; title: string; topic?: string; locked?: boolean
  onAccount: () => void; onExpired: () => void
}) {
  const [messages, setMessages] = useState<Message[]>([])
  const [polls, setPolls] = useState<Poll[]>([])
  const [members, setMembers] = useState<ChatUser[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [older, setOlder] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [people, setPeople] = useState(true)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [replyTo, setReplyTo] = useState<Message | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [pinsOpen, setPinsOpen] = useState(false)
  const [pollsOpen, setPollsOpen] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [typers, setTypers] = useState<Record<string, { name: string; until: number }>>({})
  const lastTypeSent = useRef(0)
  const log = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const endpoint = '/' + (direct ? 'direct' : 'channels') + '/' + encodeURIComponent(id) + '/messages'
  const typingEndpoint = '/' + (direct ? 'direct' : 'channels') + '/' + encodeURIComponent(id) + '/typing'

  const report = useCallback((e: unknown) => {
    if (e instanceof ChatError && e.status === 401) onExpired()
    else setError((e as Error).message)
  }, [onExpired])

  useEffect(() => {
    if (!user) return
    let active = true
    let pending = false
    let first = true
    const refresh = async () => {
      if (pending || document.hidden) return
      pending = true
      try {
        const list = await chatApi<Message[]>(endpoint)
        if (!active) return
        setMessages((old) => mergeMessages(old, list))
        if (first) { setOlder(list.length === 50); first = false }
        setError('')
      } catch (e) {
        if (active) {
          if (e instanceof ChatError && e.status === 403) setMessages([])
          report(e)
        }
      } finally { pending = false; if (active) setLoading(false) }
    }
    void refresh()
    if (!direct) {
      chatApi<Poll[]>(`/channels/${encodeURIComponent(id)}/polls`).then((p) => { if (active) setPolls(p) }).catch(() => {})
      chatApi<ChatUser[]>('/members').then((m) => { if (active) setMembers(m) }).catch(() => {})
    }
    const events = new EventSource('/chat-api/events')
    events.addEventListener('ready', refresh)
    events.addEventListener('message', (e) => {
      if (!active) return
      const msg = JSON.parse(e.data) as Message
      if (msg.channelId === id) setMessages((old) => mergeMessages(old, [msg]))
    })
    events.addEventListener('message_edit', (e) => {
      if (!active) return
      const msg = JSON.parse(e.data) as Message
      if (msg.channelId === id) setMessages((old) => old.map((m) => (m.id === msg.id ? msg : m)))
    })
    events.addEventListener('message_delete', (e) => {
      if (!active) return
      const payload = JSON.parse(e.data) as { channelId: string; id: string }
      if (payload.channelId === id) setMessages((old) => old.filter((m) => m.id !== payload.id))
    })
    events.addEventListener('reaction', (e) => {
      if (!active) return
      const payload = JSON.parse(e.data) as { channelId: string; id: string; reactions: Message['reactions'] }
      if (payload.channelId === id) {
        setMessages((old) => old.map((m) => (m.id === payload.id ? {
          ...m,
          reactions: (payload.reactions ?? []).map((r) => {
            const mine = m.reactions?.find((x) => x.emoji === r.emoji)?.me ?? false
            return { ...r, me: mine }
          }),
        } : m)))
      }
    })
    events.addEventListener('pin', (e) => {
      if (!active) return
      const payload = JSON.parse(e.data) as { channelId: string; id: string; pinned: boolean }
      if (payload.channelId === id) setMessages((old) => old.map((m) => (m.id === payload.id ? { ...m, pinned: payload.pinned } : m)))
    })
    events.addEventListener('typing', (e) => {
      if (!active) return
      const payload = JSON.parse(e.data) as { channelId: string; userId: string; username: string }
      if (payload.channelId === id && payload.userId !== user.id) {
        setTypers((prev) => ({ ...prev, [payload.userId]: { name: payload.username, until: Date.now() + 3500 } }))
      }
    })
    events.addEventListener('poll_update', (e) => {
      if (!active || direct) return
      const poll = JSON.parse(e.data) as Poll
      if (poll.channelId === id) {
        setPolls((prev) => {
          const exists = prev.some((p) => p.id === poll.id)
          if (!exists) return [poll, ...prev]
          return prev.map((p) => (p.id === poll.id ? { ...poll, myVote: p.myVote } : p))
        })
      }
    })
    const timer = setInterval(refresh, direct ? 6000 : 20000)
    const prune = setInterval(() => {
      const now = Date.now()
      setTypers((prev) => {
        const next: typeof prev = {}
        let changed = false
        for (const [k, v] of Object.entries(prev)) {
          if (v.until > now) next[k] = v
          else changed = true
        }
        return changed ? next : prev
      })
    }, 1000)
    document.addEventListener('visibilitychange', refresh)
    return () => { active = false; events.close(); clearInterval(timer); clearInterval(prune); document.removeEventListener('visibilitychange', refresh) }
  }, [direct, endpoint, id, report, user])

  const last = messages.at(-1)?.id
  useEffect(() => { if (follow.current && log.current) log.current.scrollTop = log.current.scrollHeight }, [last])

  function notifyTyping() {
    if (!user || Date.now() - lastTypeSent.current < 2000) return
    lastTypeSent.current = Date.now()
    void chatApi(typingEndpoint, {}).catch(() => {})
  }

  async function loadOlder() {
    setLoading(true)
    try {
      const list = await chatApi<Message[]>(endpoint + '?before=' + messages[0].id)
      setMessages((old) => mergeMessages(old, list)); setOlder(list.length === 50)
    } catch (e) { report(e) }
    finally { setLoading(false) }
  }

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!user) { onAccount(); return }
    const expanded = expandSlashCommand(draft)
    if (!expanded || busy) return
    setBusy(true); setError('')
    try {
      const message = await chatApi<Message>(endpoint, { text: expanded, replyToId: replyTo?.id })
      follow.current = true
      setMessages((old) => mergeMessages(old, [message]))
      setDraft('')
      setReplyTo(null)
      setEmojiOpen(false)
      if (!direct) shopActions.awardCoins(5)
    } catch (e) { report(e) }
    finally { setBusy(false) }
  }

  async function saveEdit(msgId: string) {
    if (!editDraft.trim()) return
    try {
      const updated = await chatApi<Message>(`${endpoint}/${msgId}`, { text: editDraft.trim() }, 'PATCH')
      setMessages((old) => old.map((m) => (m.id === msgId ? updated : m)))
      setEditingId(null); setEditDraft('')
    } catch (e) { report(e) }
  }

  async function deleteMsg(msgId: string) {
    try {
      await chatApi(`${endpoint}/${msgId}`, undefined, 'DELETE')
      setMessages((old) => old.filter((m) => m.id !== msgId))
    } catch (e) { report(e) }
  }

  async function toggleReaction(msgId: string, emoji: string) {
    if (!user) return
    try {
      const res = await chatApi<{ id: string; reactions: Message['reactions'] }>(`${endpoint}/${msgId}/react`, { emoji })
      setMessages((old) => old.map((m) => (m.id === msgId ? { ...m, reactions: res.reactions } : m)))
    } catch (e) { report(e) }
  }

  async function togglePin(msgId: string) {
    if (!user) return
    try {
      const res = await chatApi<{ id: string; pinned: boolean }>(`${endpoint}/${msgId}/pin`, {})
      setMessages((old) => old.map((m) => (m.id === msgId ? { ...m, pinned: res.pinned } : m)))
    } catch (e) { report(e) }
  }

  function copyMessage(m: Message) {
    void navigator.clipboard?.writeText(m.text).then(() => {
      setCopiedId(m.id)
      window.setTimeout(() => setCopiedId((cur) => (cur === m.id ? null : cur)), 1200)
    }).catch(() => {})
  }

  const pinnedMessages = messages.filter((m) => m.pinned)
  const filteredMessages = searchQuery.trim()
    ? messages.filter((m) =>
        m.text.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
        m.user.username.toLowerCase().includes(searchQuery.trim().toLowerCase()),
      )
    : messages
  const activeTypers = Object.values(typers).map((t) => t.name)
  const Icon = direct ? MessageCircle : locked ? Lock : Hash

  return <div className="chat-convo-layout">
    <div className="chat-conversation">
      <header className="chat-heading">
        <div className="chat-heading-title">
          <h1><Icon size={18} />{title}</h1>
          {topic && <span className="chat-topic-inline">{topic}</span>}
        </div>
        <div className="chat-heading-actions">
          <button type="button" className="chat-tool" aria-label="Search messages" aria-pressed={searchOpen} title="Search messages" onClick={() => { setSearchOpen((v) => !v); setSearchQuery('') }}>
            <Search size={16} />
          </button>
          <button type="button" className="chat-tool" aria-label="Pinned messages" aria-pressed={pinsOpen} title={`Pinned (${pinnedMessages.length})`} onClick={() => setPinsOpen((v) => !v)}>
            <Pin size={16} />
          </button>
          {!direct && (
            <button type="button" className="chat-tool" aria-label="Polls" aria-pressed={pollsOpen} title={`Polls (${polls.length})`} onClick={() => setPollsOpen((v) => !v)}>
              <BarChart3 size={16} />
            </button>
          )}
          <button type="button" className="chat-tool chat-tool--members" aria-label="Toggle members" aria-pressed={people} title="Members" onClick={() => setPeople((v) => !v)}>
            <Users size={16} />
          </button>
        </div>
      </header>

      {searchOpen && (
        <div className="chat-search-bar">
          <Search size={14} />
          <input type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder={`Search in ${direct ? '@' : '#'}${title}...`} autoFocus />
          {searchQuery && <button type="button" className="chat-tool" aria-label="Clear search" onClick={() => setSearchQuery('')}><X size={14} /></button>}
        </div>
      )}

      {pinsOpen && (
        <div className="chat-pins-bar" role="region" aria-label="Pinned messages">
          <div className="chat-pins-head">
            <span><Pin size={13} /> Pinned ({pinnedMessages.length})</span>
            <button type="button" className="chat-tool" aria-label="Close pins" onClick={() => setPinsOpen(false)}><X size={14} /></button>
          </div>
          {pinnedMessages.length === 0 ? (
            <p className="chat-pins-empty">No pinned messages yet. Click the pin icon on any message.</p>
          ) : (
            pinnedMessages.map((pm) => (
              <div key={pm.id} className="chat-pin-item">
                <strong>{pm.user.username}</strong>
                <span>{pm.text.slice(0, 120)}</span>
                <button type="button" className="chat-tool" aria-label="Unpin" onClick={() => togglePin(pm.id)}><X size={12} /></button>
              </div>
            ))
          )}
        </div>
      )}

      {pollsOpen && !direct && (
        <PollsPanel channelId={id} user={user} polls={polls} onChange={setPolls} onClose={() => setPollsOpen(false)} />
      )}

      {error && <p className="chat-error" role="alert">{error}</p>}
      <div className="chat-log" ref={log} onScroll={(e) => {
        const el = e.currentTarget
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
      }}>
        {!user ? <div className="chat-welcome"><h2><Icon size={22} />{title}</h2><p>Sign in to your Abstract account to join this conversation.</p><button className="chat-action" onClick={onAccount}>Sign in</button></div> : <>
          {older && !searchQuery && <button className="chat-text-btn" disabled={loading} onClick={loadOlder}>Load older messages</button>}
          {!loading && !filteredMessages.length && (
            <div className="chat-welcome">
              <h2><Icon size={22} />{searchQuery ? 'No matches' : title}</h2>
              <p>{searchQuery ? `Nothing matched "${searchQuery}".` : 'Start the conversation. Try /shrug, /flip, /roll, /lenny, or markdown.'}</p>
            </div>
          )}
          {filteredMessages.map((m, i) => {
            const prev = filteredMessages[i - 1]
            const prevDay = prev ? dayLabel(prev.createdAt) : ''
            const curDay = dayLabel(m.createdAt)
            const newDay = curDay !== prevDay
            const sameAuthor = !newDay && !m.replyTo && prev && prev.user.id === m.user.id && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000
            const dec = findItem(m.user.equipped?.avatar_decoration)
            const tags = (m.user.equipped?.name_tag ?? []).map(findItem).filter(Boolean) as ShopItem[]
            const rxList = m.reactions ?? []
            const canEdit = user && m.user.id === user.id
            const canDelete = user && (m.user.id === user.id || isStaffRole(user.role))
            return <div key={m.id}>
              {newDay && <div className="chat-day-sep"><span>{curDay}</span></div>}
              <article className={`chat-message${sameAuthor ? ' chat-message--grouped' : ''}${m.pinned ? ' chat-message--pinned' : ''}`}>
                {sameAuthor ? (
                  <time className="chat-gutter-time" dateTime={m.createdAt}>{shortClock(m.createdAt)}</time>
                ) : (
                  <span className={`shop-avatar-wrap ${dec ? `shop-dec--${dec.value}` : ''}`}>
                    <span className="chat-avatar">{(m.user.displayName || m.user.username).slice(0, 1).toUpperCase()}</span>
                  </span>
                )}
                <div className="chat-message-body">
                  {m.replyTo && (
                    <div className="chat-reply-snippet">
                      <Reply size={11} /> <strong>@{m.replyTo.username}</strong> <span>{m.replyTo.text}</span>
                    </div>
                  )}
                  {!sameAuthor && (
                    <div className="chat-message-head">
                      <strong style={nameStyleFor(m.user)}>{m.user.displayName || m.user.username}</strong>
                      {m.user.role && m.user.role !== 'user' && <span className="shop-tag">{m.user.role.toUpperCase()}</span>}
                      {tags.map((t) => <span key={t.id} className="shop-tag">{t.value}</span>)}
                      <time dateTime={m.createdAt}>{friendlyTime(m.createdAt)}</time>
                      {m.editedAt && <small className="chat-edited">(edited)</small>}
                      {m.pinned && <Pin size={11} className="chat-pin-badge" aria-label="Pinned" />}
                    </div>
                  )}
                  {editingId === m.id ? (
                    <div className="chat-edit-row">
                      <input className="sm-field" value={editDraft} onChange={(e) => setEditDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void saveEdit(m.id); if (e.key === 'Escape') setEditingId(null) }} autoFocus />
                      <button type="button" className="chat-tool" aria-label="Save edit" onClick={() => saveEdit(m.id)}><Check size={14} /></button>
                      <button type="button" className="chat-tool" aria-label="Cancel edit" onClick={() => setEditingId(null)}><X size={14} /></button>
                    </div>
                  ) : (
                    <p>{formatChatText(m.text)}</p>
                  )}
                  {rxList.length > 0 && (
                    <div className="chat-reactions">
                      {rxList.map((r) => (
                        <button key={r.emoji} type="button" className={`chat-reaction-pill${r.me ? ' chat-reaction-pill--me' : ''}`} onClick={() => toggleReaction(m.id, r.emoji)}>
                          <span>{r.emoji}</span><small>{r.count}</small>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="chat-msg-actions" role="toolbar" aria-label="Message actions">
                  {QUICK_REACTIONS.slice(0, 3).map((em) => (
                    <button key={em} type="button" title={`React ${em}`} onClick={() => toggleReaction(m.id, em)}>{em}</button>
                  ))}
                  <button type="button" title="Reply" aria-label="Reply" onClick={() => setReplyTo(m)}><Reply size={13} /></button>
                  {canEdit && <button type="button" title="Edit" aria-label="Edit" onClick={() => { setEditingId(m.id); setEditDraft(m.text) }}><Pencil size={13} /></button>}
                  <button type="button" title={m.pinned ? 'Unpin' : 'Pin'} aria-label="Pin" onClick={() => togglePin(m.id)}><Pin size={13} /></button>
                  <button type="button" title="Copy text" aria-label="Copy text" onClick={() => copyMessage(m)}>
                    {copiedId === m.id ? '✓' : <Copy size={13} />}
                  </button>
                  {canDelete && <button type="button" title="Delete" aria-label="Delete" onClick={() => deleteMsg(m.id)}><Trash2 size={13} /></button>}
                </div>
              </article>
            </div>
          })}
        </>}
      </div>

      {activeTypers.length > 0 && (
        <div className="chat-typing" role="status">
          {activeTypers.join(', ')} {activeTypers.length === 1 ? 'is' : 'are'} typing…
        </div>
      )}

      {replyTo && (
        <div className="chat-reply-bar">
          <Reply size={13} />
          <span>Replying to <strong>@{replyTo.user.username}</strong>: {replyTo.text.slice(0, 70)}</span>
          <button type="button" className="chat-tool" aria-label="Cancel reply" onClick={() => setReplyTo(null)}><X size={13} /></button>
        </div>
      )}

      {emojiOpen && (
        <div className="chat-emoji-picker" role="dialog" aria-label="Emoji picker">
          {EMOJI_GROUPS.map((g) => (
            <div key={g.label} className="chat-emoji-group">
              <small>{g.label}</small>
              <div className="chat-emoji-grid">
                {g.emojis.map((em) => (
                  <button key={em} type="button" onClick={() => { setDraft((d) => d + em); setEmojiOpen(false) }}>{em}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <form className="chat-composer" onSubmit={send}>
        <button type="button" className="chat-tool chat-composer-emoji" aria-label="Emoji picker" onClick={() => setEmojiOpen((v) => !v)}><Smile size={18} /></button>
        <input aria-label="Message" value={draft} maxLength={4000} disabled={busy || Boolean(locked && !isStaffRole(user?.role))}
          onChange={(e) => { setDraft(e.target.value); notifyTyping() }}
          placeholder={locked && !isStaffRole(user?.role) ? 'This channel is locked' : user ? `Message ${direct ? '@' : '#'}${title} (/shrug, /flip, /roll)` : 'Sign in to chat'} />
        <button className="chat-send" disabled={busy || !draft.trim()} aria-label="Send"><ArrowUp size={18} /></button>
      </form>
    </div>

    {people && (
      <aside className="chat-members" aria-label="Members">
        <h3>{direct ? 'People' : `Active now ${members.filter((m) => m.online).length || members.length}`}</h3>
        {direct ? (
          (user ? [user, { id: 'peer', username: title }] : []).map((m) => (
            <div className="chat-member" key={m.id}>
              <span className="chat-avatar">{(m.displayName || m.username).slice(0, 1).toUpperCase()}</span>
              <span className="chat-member-meta">
                <strong style={nameStyleFor(m)}>{m.displayName || m.username}</strong>
                <small>@{m.username}</small>
              </span>
            </div>
          ))
        ) : (
          <>
            {members.some((m) => isStaffRole(m.role)) && (
              <>
                <span className="chat-member-group">Staff</span>
                {members.filter((m) => isStaffRole(m.role)).map((m) => (
                  <div className="chat-member" key={m.id}>
                    <span className="chat-avatar">{(m.displayName || m.username).slice(0, 1).toUpperCase()}</span>
                    <span className="chat-member-meta">
                      <strong style={nameStyleFor(m)}>{m.displayName || m.username}</strong>
                      <small>{m.customStatus || (m.role ? m.role[0].toUpperCase() + m.role.slice(1) : `@${m.username}`)}</small>
                    </span>
                    {m.online && <span className="chat-dot chat-dot--on" aria-label="Online" />}
                  </div>
                ))}
              </>
            )}
            <span className="chat-member-group">Members</span>
            {members.filter((m) => !isStaffRole(m.role)).map((m) => (
              <div className="chat-member" key={m.id}>
                <span className="chat-avatar">{(m.displayName || m.username).slice(0, 1).toUpperCase()}</span>
                <span className="chat-member-meta">
                  <strong style={nameStyleFor(m)}>{m.displayName || m.username}</strong>
                  <small>{m.customStatus || `@${m.username}`}</small>
                </span>
                {m.online && <span className="chat-dot chat-dot--on" aria-label="Online" />}
              </div>
            ))}
            {members.length === 0 && (
              <p className="chat-rail-empty">{user ? 'Just you for now.' : 'Sign in to see members.'}</p>
            )}
          </>
        )}
      </aside>
    )}
  </div>
}

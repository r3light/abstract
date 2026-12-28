import type { ServerResponse } from 'node:http'

interface SseClient {
  id: number
  userId: string
  username: string
  res: ServerResponse
}

let nextClientId = 1
const clients = new Map<number, SseClient>()
const lastTyping = new Map<string, number>()

export function isUserOnline(userId: string): boolean {
  for (const c of clients.values()) {
    if (c.userId === userId) return true
  }
  return false
}

export function getOnlineUserIds(): Set<string> {
  const out = new Set<string>()
  for (const c of clients.values()) out.add(c.userId)
  return out
}

function writeEvent(res: ServerResponse, event: string, data: unknown) {
  if (res.destroyed || res.writableEnded) return
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  } catch {
    // Drop broken socket on next cleanup
  }
}

export function attachSseClient(userId: string, username: string, res: ServerResponse): () => void {
  const id = nextClientId++
  const wasOnline = isUserOnline(userId)

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  })
  res.write(': connected\n\n')
  writeEvent(res, 'ready', { ok: true, userId })

  clients.set(id, { id, userId, username, res })

  if (!wasOnline) {
    broadcast('presence', { userId, username, online: true })
  }

  const keepalive = setInterval(() => {
    if (res.destroyed || res.writableEnded) {
      cleanup()
      return
    }
    try {
      res.write(': ping\n\n')
    } catch {
      cleanup()
    }
  }, 25_000)

  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    clearInterval(keepalive)
    clients.delete(id)
    if (!isUserOnline(userId)) {
      broadcast('presence', { userId, username, online: false })
    }
  }

  res.on('close', cleanup)
  res.on('error', cleanup)
  return cleanup
}

export function broadcast(event: string, data: unknown) {
  for (const [id, client] of clients) {
    if (client.res.destroyed || client.res.writableEnded) {
      clients.delete(id)
      continue
    }
    writeEvent(client.res, event, data)
  }
}

export function sendToUsers(userIds: readonly string[], event: string, data: unknown) {
  const targets = new Set(userIds)
  for (const [id, client] of clients) {
    if (client.res.destroyed || client.res.writableEnded) {
      clients.delete(id)
      continue
    }
    if (targets.has(client.userId)) {
      writeEvent(client.res, event, data)
    }
  }
}

export function shouldBroadcastTyping(key: string): boolean {
  const now = Date.now()
  const prev = lastTyping.get(key) ?? 0
  if (now - prev < 1800) return false
  lastTyping.set(key, now)
  if (lastTyping.size > 2000) {
    for (const [k, t] of lastTyping) {
      if (now - t > 10_000) lastTyping.delete(k)
    }
  }
  return true
}

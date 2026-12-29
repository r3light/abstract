import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { getSignedInAccount, handleAccounts } from './accounts.ts'
import { handleAdmin } from './admin.ts'
import { handleChat } from './chat.ts'
import { handleFilterTelemetry } from './filter-telemetry.ts'
import { handleMusic } from './music.ts'
import { receiveRobloxLog, sendRobloxCovers, sendRobloxGames, sendRobloxLauncher } from './roblox.ts'
import { createChat, type ChatHandler } from './v2chat/chat.ts'
import { handleVms } from './vms.ts'
import { handleVqd } from './vqd.ts'

let v2Chat: ChatHandler | null = null
function getV2Chat(): ChatHandler {
  if (!v2Chat) {
    v2Chat = createChat(resolve(process.cwd(), '.data/v2-chat.sqlite'), {
      owners: (process.env.CHAT_OWNERS ?? 'abstract').split(',').map((s) => s.trim()).filter(Boolean),
      siteName: 'abstract',
      externalAuth(req) {
        const account = getSignedInAccount(req)
        if (!account) return null
        return {
          username: account.username,
          displayName: account.displayName,
          role: account.role,
          banned: Boolean(account.banned),
        }
      },
    })
  }
  return v2Chat
}

export async function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const pathname = (req.url ?? '/').split('?')[0]

  if (pathname === '/api/health' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify({
      ok: true,
      engine: 'node',
      uptimeSec: Math.round(process.uptime()),
      apis: ['health', 'telemetry/filters', 'vqd', 'chat', 'music', 'roblox', 'dynamo'],
    }))
    return true
  }

  if (pathname === '/api/telemetry/filters' && req.method === 'POST') {
    await handleFilterTelemetry(req, res)
    return true
  }

  if (pathname === '/api/vqd' && req.method === 'GET') {
    await handleVqd(req, res)
    return true
  }

  if (pathname === '/api/chat' && req.method === 'POST') {
    await handleChat(req, res)
    return true
  }

  if (pathname.startsWith('/api/chat/')) {
    await getV2Chat()(req, res)
    return true
  }

  if (pathname.startsWith('/api/accounts/')) {
    await handleAccounts(req, res)
    return true
  }

  if (pathname.startsWith('/api/admin/')) {
    await handleAdmin(req, res)
    return true
  }

  if (pathname.startsWith('/api/music/')) {
    await handleMusic(req, res)
    return true
  }

  if (pathname.startsWith('/api/vms/')) {
    await handleVms(req, res)
    return true
  }

  if (req.method === 'GET' && pathname === '/api/roblox') {
    await sendRobloxLauncher(res, req)
    return true
  }

  if (req.method === 'GET' && pathname === '/api/roblox/covers') {
    await sendRobloxCovers(res)
    return true
  }

  if (req.method === 'GET' && pathname === '/api/roblox/games') {
    await sendRobloxGames(req, res)
    return true
  }

  if (req.method === 'POST' && pathname === '/api/roblox/log') {
    await receiveRobloxLog(req, res)
    return true
  }

  return false
}

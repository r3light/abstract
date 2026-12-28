import type { IncomingMessage, ServerResponse } from 'node:http'

const MAX_JSON_BYTES = 64 * 1024

export function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(data))
}

export function fail(res: ServerResponse, status: number, error: string) {
  json(res, status, { error })
}

export async function readJson<T = Record<string, unknown>>(req: IncomingMessage): Promise<T | null> {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > MAX_JSON_BYTES) {
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  if (!chunks.length) return {} as T
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return parsed && typeof parsed === 'object' ? (parsed as T) : null
  } catch {
    return null
  }
}

export function str(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : ''
}

export function safeUrl(value: unknown, maxLen = 400): string {
  const s = str(value, maxLen)
  if (!s) return ''
  try {
    const u = new URL(s)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : ''
  } catch {
    return ''
  }
}

export function slugifyChannel(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}

export function samePair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a]
}

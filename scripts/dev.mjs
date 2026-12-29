import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
// Skip PoW/rate-limit friction during local dev; production and tests keep WAF enabled.
process.env.WAF_DISABLE ??= '1'
const children = new Set()
let vite
let temp
let stopping = false

function launch(command, args, options = {}) {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit', ...options })
  children.add(child)
  child.once('exit', () => children.delete(child))
  return child
}
function run(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = launch(command, args, options)
    child.once('error', reject)
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`)))
  })
}
async function stop(code = 0) {
  if (stopping) return
  stopping = true
  await vite?.close()
  await Promise.all([...children].map(child => new Promise(resolve => {
    child.once('exit', resolve)
    child.kill('SIGTERM')
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
    timer.unref()
    child.once('exit', () => clearTimeout(timer))
  })))
  if (temp) await rm(temp, { recursive: true, force: true })
  process.exit(code)
}
process.on('SIGINT', () => void stop())
process.on('SIGTERM', () => void stop())

try {
  // Forward common Vite options while using its resolved port for Origin checks.
  const args = process.argv.slice(2)
  const server = {}
  for (let i = 0; i < args.length; i++) {
    const [flag, inline] = args[i].split('=')
    if (flag === '--port') server.port = Number(inline ?? args[++i])
    else if (flag === '--host') server.host = inline ?? (args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true)
    else if (flag === '--strictPort') server.strictPort = true
    else throw new Error(`Unsupported dev option: ${flag}. Supported: --host, --port, --strictPort`)
  }
  await run('docker', ['compose', '-f', 'services/chat/compose.yaml', 'up', '-d', '--wait'])
  temp = await mkdtemp(path.join(tmpdir(), 'abstract-chat-'))
  const binary = path.join(temp, 'chat')
  await run('go', ['build', '-o', binary, '.'], { cwd: path.join(root, 'services/chat') })
  vite = await createServer({ root, server })
  await vite.listen()
  const origin = process.env.CHAT_ORIGIN ?? vite.resolvedUrls?.local[0]?.replace(/\/$/, '')
  if (!origin) throw new Error('Set CHAT_ORIGIN to the browser origin for this dev server')
  const chat = launch(binary, [], {
    env: { ...process.env, CHAT_ORIGIN: origin, DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://abstract_chat:local-chat-only@127.0.0.1:55432/abstract_chat?sslmode=disable' },
  })
  let failure
  chat.once('error', error => { failure = error })
  chat.once('exit', () => {
    failure = new Error('Chat service exited')
    if (!stopping) void stop(1)
  })
  let ready = false
  for (let attempt = 0; attempt < 60; attempt++) {
    if (failure) throw failure
    try {
      const response = await fetch('http://127.0.0.1:8091/chat-api/health', { signal: AbortSignal.timeout(1000) })
      if (response.ok) { ready = true; break }
    } catch { /* Wait for the backend to bind its port. */ }
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  if (!ready) throw new Error('Chat did not become healthy within 15 seconds')
  console.log(`Chat ready for ${origin}. PostgreSQL data persists after Ctrl+C.`)

  // Auto-start Webblox when its engine has been fetched locally.
  const webbloxDir = path.join(root, 'services/webblox')
  const webbloxEngine = path.join(webbloxDir, 'vendor/webblox/engine')
  if (existsSync(path.join(webbloxDir, 'server.ts'))) {
    if (!existsSync(webbloxEngine)) {
      console.log('AbstractBlox engine not found yet. Run: cd services/webblox && bun install && bun run fetch:webblox')
    } else {
      const webbloxPort = process.env.WEBBLOX_PORT ?? '8080'
      const webbloxUrl = process.env.WEBBLOX_URL ?? `${origin}/abstractblox/`
      process.env.WEBBLOX_URL = webbloxUrl
      if (!existsSync(path.join(webbloxDir, 'node_modules'))) {
        await run('bun', ['install'], { cwd: webbloxDir })
      }
      const webblox = launch('bun', ['start'], {
        cwd: webbloxDir,
        env: { ...process.env, PORT: webbloxPort, HOST: process.env.WEBBLOX_HOST ?? '127.0.0.1' },
      })
      webblox.once('error', (err) => console.warn(`AbstractBlox failed to start: ${err.message}`))
      console.log(`AbstractBlox starting at ${webbloxUrl}`)
    }
  }

  // Auto-start Rubiks-Head/MusicAPI when built locally.
  const musicApiDir = path.join(root, 'services/musicapi')
  if (existsSync(path.join(musicApiDir, 'server.ts')) && existsSync(path.join(musicApiDir, '.Out'))) {
    const musicApiPort = process.env.MUSICAPI_PORT ?? '9981'
    process.env.MUSICAPI_URL ??= `http://127.0.0.1:${musicApiPort}`
    const musicApi = launch('node', ['server.ts'], {
      cwd: musicApiDir,
      env: { ...process.env },
    })
    musicApi.once('error', (err) => console.warn(`MusicAPI failed to start: ${err.message}`))
    console.log(`MusicAPI starting at ${process.env.MUSICAPI_URL}`)
  }

  vite.printUrls()
} catch (error) {
  console.error(`Development startup failed: ${error.message}`)
  console.error('Ensure Go 1.25+ and Docker Compose are installed and Docker is running.')
  await stop(1)
}

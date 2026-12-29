import {
  ChevronRight,
  ExternalLink,
  LogIn,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { robloxPlayUrl, validatedWebbloxUrl } from '../lib/roblox'
import { authActions, useAuthStore } from '../store/auth'
import { useV3Settings } from '../store/settings'
import './RobloxView.css'

interface RobloxCatalogGame {
  id: string
  universeId: string
  name: string
  description: string
  creatorName: string
  playerCount: number
  upVotes: number
  downVotes: number
  iconUrl: string
  bannerUrl: string
}

interface RobloxCatalogSort {
  id: string
  title: string
  games: RobloxCatalogGame[]
}

interface RobloxCatalogPayload {
  featured: RobloxCatalogGame | null
  sorts: RobloxCatalogSort[]
  query?: string
  error?: string
}

function fmtCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`
  return String(n)
}

function likeRatio(up: number, down: number): number | null {
  const total = up + down
  if (total <= 0) return null
  return Math.round((up / total) * 100)
}

function shortDesc(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return 'Jump in and play directly from Abstract.'
  return clean.length > 155 ? `${clean.slice(0, 152)}…` : clean
}

function readIdbCookie(dbName: string, storeName: string, mode: 'stomp' | 'scramjet'): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open(dbName)
      open.onupgradeneeded = () => open.transaction?.abort()
      open.onerror = () => resolve(false)
      open.onsuccess = () => {
        const db = open.result
        const finish = (ok: boolean) => {
          db.close()
          resolve(ok)
        }
        try {
          const store = db.transaction(storeName, 'readonly').objectStore(storeName)
          const req = mode === 'stomp' ? store.getAll() : store.get('cookies')
          req.onsuccess = () => {
            if (mode === 'stomp') {
              const rows = Array.isArray(req.result) ? req.result : []
              const found = rows.some((row: { name?: string; key?: string; value?: string; domain?: string }) =>
                (row?.name ?? row?.key) === '.ROBLOSECURITY' &&
                typeof row?.value === 'string' &&
                row.value.length > 0 &&
                /^\.?(?:[^.]+\.)*roblox\.com$/i.test(String(row?.domain ?? '')),
              )
              return finish(found)
            }
            const dump = (req.result as { cookies?: string } | undefined)?.cookies
            if (typeof dump !== 'string') return finish(false)
            const parsed = JSON.parse(dump) as Record<string, { name?: string; value?: string; domain?: string }>
            const found = Object.values(parsed ?? {}).some((c) =>
              c?.name === '.ROBLOSECURITY' &&
              typeof c?.value === 'string' &&
              c.value.length > 0 &&
              /^\.?(?:[^.]+\.)*roblox\.com$/i.test(String(c?.domain ?? '')),
            )
            finish(found)
          }
          req.onerror = () => finish(false)
        } catch {
          finish(false)
        }
      }
    } catch {
      resolve(false)
    }
  })
}

async function hasLocalRobloxSession(): Promise<boolean> {
  try {
    const jar = localStorage.getItem('blox.cookies')
    if (jar && jar.includes('.ROBLOSECURITY')) return true
  } catch {}
  return (await readIdbCookie('stompCookies', 'cookies', 'stomp')) || (await readIdbCookie('__scramjet_controller', 'state', 'scramjet'))
}

export function RobloxView({
  topBarHidden = false,
  onOpenBrowser,
}: {
  topBarHidden?: boolean
  onOpenBrowser?: (url: string) => void
}) {
  const settings = useV3Settings()
  const auth = useAuthStore()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [catalog, setCatalog] = useState<RobloxCatalogPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [launcher, setLauncher] = useState<URL | null>(null)
  const [playing, setPlaying] = useState<{ title: string; url: string } | null>(null)
  const [expandedSort, setExpandedSort] = useState<string | null>(null)
  const [selected, setSelected] = useState<RobloxCatalogGame | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(query.trim()), 260)
    return () => window.clearTimeout(id)
  }, [query])

  useEffect(() => {
    let alive = true
    void fetch('/api/roblox')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { launcherUrl?: string | null } | null) => {
        if (alive) setLauncher(validatedWebbloxUrl(d?.launcherUrl ?? undefined))
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    const qs = debounced ? `?q=${encodeURIComponent(debounced)}` : ''
    void fetch(`/api/roblox/games${qs}`)
      .then(async (r) => {
        const json = (await r.json()) as RobloxCatalogPayload
        if (!r.ok) throw new Error(json.error || `HTTP ${r.status}`)
        return json
      })
      .then((data) => {
        if (!alive) return
        setCatalog(data)
        setExpandedSort(null)
      })
      .catch((err: unknown) => {
        if (!alive) return
        setError(err instanceof Error ? err.message : 'Roblox could not be reached.')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => { alive = false }
  }, [debounced, reloadKey])

  async function launchGame(game: RobloxCatalogGame) {
    void authActions.recordRobloxGame({
      id: game.id,
      name: game.name,
      creatorName: game.creatorName,
      iconUrl: game.iconUrl,
    })
    if (launcher && settings.robloxLaunchMode !== 'roblox') {
      const signedIn = await hasLocalRobloxSession()
      if (!signedIn) {
        if (onOpenBrowser) onOpenBrowser('https://www.roblox.com/login')
        else window.location.assign('https://www.roblox.com/login')
        return
      }
      const target = new URL(robloxPlayUrl(game.id, launcher))
      if (settings.lowPowerMode) target.searchParams.set('low', '1')
      setPlaying({ title: game.name, url: target.href })
      return
    }
    const fallbackUrl = robloxPlayUrl(game.id, null)
    if (onOpenBrowser) onOpenBrowser(fallbackUrl)
    else window.open(fallbackUrl, '_blank', 'noopener,noreferrer')
  }

  function openRobloxLogin(inTab: boolean) {
    const url = 'https://www.roblox.com/login'
    if (inTab && onOpenBrowser) onOpenBrowser(url)
    else window.open(url, '_blank', 'noopener,noreferrer')
    setAuthOpen(false)
  }

  const hero = selected ?? catalog?.featured ?? null
  const heroRatio = hero ? likeRatio(hero.upVotes, hero.downVotes) : null

  useEffect(() => {
    if (!playing) return
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return
      if (ev.data?.type === 'abstractblox:leave') setPlaying(null)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [playing])

  if (playing) {
    return (
      <section className="rbx rbx--playing" aria-label={playing.title}>
        <iframe
          className="rbx__frame"
          src={playing.url}
          title={playing.title}
          allow="fullscreen; autoplay; clipboard-read; clipboard-write; gamepad; cross-origin-isolated"
          allowFullScreen
          onLoad={(ev) => {
            try {
              const loc = ev.currentTarget.contentWindow?.location
              if (!loc || loc.origin !== window.location.origin) return
              if (loc.pathname === '/' || (!new URLSearchParams(loc.search).get('placeId') && loc.pathname.startsWith('/abstractblox'))) {
                setPlaying(null)
              }
            } catch { /* ignore cross-origin check */ }
          }}
        />
      </section>
    )
  }

  return (
    <section className={`rbx${topBarHidden ? ' rbx--compact' : ''}`} aria-label="Roblox">
      <header className="rbx__head">
        <h1 className="rbx__brand">Roblox</h1>
        <div className="rbx__tools">
          <label className="rbx__search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search experiences"
              aria-label="Search Roblox experiences"
            />
            {query && (
              <button type="button" className="rbx__clear" onClick={() => setQuery('')} aria-label="Clear search">
                <X size={13} />
              </button>
            )}
          </label>
          <button
            type="button"
            className="rbx__icon-btn"
            onClick={() => setAuthOpen(true)}
            aria-label="Sign in & AbstractBlox options"
            title="Sign in & AbstractBlox"
          >
            <SlidersHorizontal size={16} />
          </button>
        </div>
      </header>

      <div className="rbx__scroll">
        {error && !loading ? (
          <div className="rbx__hero rbx__hero--error">
            <div className="rbx__hero-body">
              <span className="rbx__eyebrow">Connection issue</span>
              <h2 className="rbx__hero-title">Roblox can&apos;t be reached</h2>
              <p className="rbx__hero-desc">{error}</p>
              <button type="button" className="rbx__cta" onClick={() => setReloadKey((k) => k + 1)}>
                <RefreshCw size={15} />
                <span>Try again</span>
              </button>
            </div>
          </div>
        ) : hero ? (
          <div
            className="rbx__hero"
            style={hero.bannerUrl || hero.iconUrl ? { backgroundImage: `url("${hero.bannerUrl || hero.iconUrl}")` } : undefined}
          >
            <div className="rbx__hero-scrim" aria-hidden="true" />
            <div className="rbx__hero-body">
              <div className="rbx__eyebrow-row">
                {hero.creatorName && <span>By {hero.creatorName}</span>}
                {hero.playerCount > 0 && (
                  <span className="rbx__stat"><Users size={12} /> {fmtCount(hero.playerCount)} playing</span>
                )}
                {heroRatio !== null && (
                  <span className="rbx__stat"><ThumbsUp size={12} /> {heroRatio}%</span>
                )}
              </div>
              <h2 className="rbx__hero-title">{hero.name}</h2>
              <p className="rbx__hero-desc">{shortDesc(hero.description)}</p>
              <div className="rbx__hero-actions">
                <button type="button" className="rbx__cta" onClick={() => launchGame(hero)}>
                  <Play size={15} fill="currentColor" />
                  <span>{launcher ? 'Play in AbstractBlox' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  className="rbx__ghost"
                  onClick={() => {
                    const url = `https://www.roblox.com/games/${hero.id}`
                    if (onOpenBrowser) onOpenBrowser(url)
                    else window.open(url, '_blank', 'noopener,noreferrer')
                  }}
                >
                  <ExternalLink size={14} />
                  <span>Roblox page</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="rbx__hero rbx__hero--skeleton" aria-label="Loading featured game" />
        )}

        {!debounced && auth.robloxHistory.length > 0 && (
          <section className="rbx__section">
            <div className="rbx__section-head">
              <h2>Previously played</h2>
            </div>
            <div className="rbx__row">
              {auth.robloxHistory.slice(0, 6).map((g) => (
                <button
                  key={`hist-${g.id}`}
                  type="button"
                  className="rbx__card"
                  onClick={() => void launchGame({
                    id: g.id,
                    universeId: '',
                    name: g.name,
                    description: '',
                    creatorName: g.creatorName,
                    playerCount: 0,
                    upVotes: 0,
                    downVotes: 0,
                    iconUrl: g.iconUrl,
                    bannerUrl: '',
                  })}
                >
                  <div className="rbx__art">
                    {g.iconUrl && <img src={g.iconUrl} alt={g.name} loading="lazy" />}
                  </div>
                  <span className="rbx__name">{g.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {loading && !catalog ? (
          <div className="rbx__section">
            <div className="rbx__section-head">
              <h2>Top Trending</h2>
            </div>
            <div className="rbx__row">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="rbx__card rbx__card--skeleton">
                  <div className="rbx__art" />
                  <span className="rbx__skel-line" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          (catalog?.sorts ?? []).map((sort) => {
            const isExpanded = expandedSort === sort.id || Boolean(debounced)
            const list = isExpanded ? sort.games : sort.games.slice(0, 6)
            return (
              <section key={sort.id} className="rbx__section">
                <div className="rbx__section-head">
                  <h2>{sort.title}</h2>
                  {!debounced && sort.games.length > 6 && (
                    <button
                      type="button"
                      className="rbx__see-all"
                      onClick={() => setExpandedSort(isExpanded ? null : sort.id)}
                    >
                      <span>{isExpanded ? 'Show less' : 'See all'}</span>
                      <ChevronRight size={14} />
                    </button>
                  )}
                </div>
                <div className={`rbx__row${isExpanded ? ' rbx__row--grid' : ''}`}>
                  {list.map((g) => (
                    <button
                      key={`${sort.id}-${g.id}`}
                      type="button"
                      className={`rbx__card${hero?.id === g.id ? ' rbx__card--active' : ''}`}
                      onClick={() => {
                        setSelected(g)
                        launchGame(g)
                      }}
                    >
                      <div className="rbx__art">
                        {g.iconUrl && <img src={g.iconUrl} alt={g.name} loading="lazy" />}
                        {g.playerCount > 0 && (
                          <span className="rbx__badge">
                            <Users size={11} /> {fmtCount(g.playerCount)}
                          </span>
                        )}
                      </div>
                      <span className="rbx__name">{g.name}</span>
                    </button>
                  ))}
                </div>
              </section>
            )
          })
        )}

        {!loading && !error && catalog && catalog.sorts.length === 0 && (
          <p className="rbx__empty">No experiences matched &ldquo;{debounced}&rdquo;.</p>
        )}
      </div>

      {authOpen && (
        <div className="rbx__modal-backdrop" onClick={() => setAuthOpen(false)}>
          <div className="rbx__modal" role="dialog" aria-modal="true" aria-label="Roblox sign in" onClick={(e) => e.stopPropagation()}>
            <div className="rbx__modal-head">
              <h2>Roblox account &amp; AbstractBlox</h2>
              <button type="button" className="rbx__clear" onClick={() => setAuthOpen(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <p className="rbx__modal-copy">
              Sign in directly on Roblox to keep your password and 2FA off this server. Once signed in, launch games through AbstractBlox or directly on Roblox.
            </p>
            <div className="rbx__modal-actions">
              <button type="button" className="rbx__cta" onClick={() => openRobloxLogin(true)}>
                <LogIn size={15} />
                <span>Sign in in Browser tab</span>
              </button>
              <button type="button" className="rbx__ghost" onClick={() => openRobloxLogin(false)}>
                <ExternalLink size={14} />
                <span>Open roblox.com/login</span>
              </button>
              {launcher && (
                <button
                  type="button"
                  className="rbx__ghost"
                  onClick={() => {
                    window.open(launcher.href, '_blank', 'noopener,noreferrer')
                    setAuthOpen(false)
                  }}
                >
                  <Play size={14} />
                  <span>Open AbstractBlox launcher</span>
                </button>
              )}
            </div>
            <div className="rbx__modal-foot">
              {launcher
                ? `AbstractBlox configured: ${launcher.href}`
                : 'Tip: run services/webblox (bun run fetch:webblox && bun start) and set WEBBLOX_URL=http://127.0.0.1:8080/blox/ to launch in-browser.'}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

import { ExternalLink, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { validatedWebbloxUrl } from '../lib/roblox'
import { useAuthStore } from '../store/auth'
import { updateV3Settings, useV3Settings } from '../store/settings'

export function RobloxSettingsPanel() {
  const s = useV3Settings()
  const auth = useAuthStore()
  const [launcherUrl, setLauncherUrl] = useState<string | null>(null)
  const [checking, setChecking] = useState(true)

  async function checkLauncher() {
    setChecking(true)
    try {
      const res = await fetch('/api/roblox')
      const data = res.ok ? ((await res.json()) as { launcherUrl?: string | null }) : null
      const valid = validatedWebbloxUrl(data?.launcherUrl ?? undefined)
      setLauncherUrl(valid ? valid.href : null)
    } catch {
      setLauncherUrl(null)
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    void checkLauncher()
  }, [])

  const launchMode = s.robloxLaunchMode ?? 'abstractblox'

  return (
    <div className="sm-grid">
      <div className="sm-card sm-card--span2 sm-card--row">
        <div className="sm-card__text">
          <span className="sm-card__title">AbstractBlox Engine</span>
          <span className="sm-card__desc">
            {checking
              ? 'Checking launcher status...'
              : launcherUrl
                ? `Online · ${launcherUrl}`
                : 'Offline — start services/webblox (bun start) to play via WASM'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="sm-pill-btn"
            onClick={() => void checkLauncher()}
            disabled={checking}
          >
            <RefreshCw size={13} />
            <span>Recheck</span>
          </button>
          {launcherUrl && (
            <button
              type="button"
              className="sm-pill-btn sm-pill-btn--primary"
              onClick={() => window.location.assign(launcherUrl)}
            >
              <ExternalLink size={13} />
              <span>Open AbstractBlox</span>
            </button>
          )}
        </div>
      </div>

      <div className="sm-card sm-card--span2 sm-card--row">
        <div className="sm-card__text">
          <span className="sm-card__title">Launch Mode</span>
          <span className="sm-card__desc">
            {launchMode === 'abstractblox'
              ? 'Games open inside AbstractBlox using the WASM port'
              : 'Games open directly on roblox.com'}
          </span>
        </div>
        <div className="sm-seg">
          {([
            ['abstractblox', 'AbstractBlox'],
            ['roblox', 'Roblox.com'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={launchMode === id ? 'sm-seg--active' : ''}
              onClick={() => updateV3Settings({ robloxLaunchMode: id })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        className={`sm-card sm-card--toggle ${s.lowPowerMode ? 'sm-card--on' : ''}`}
        onClick={() => updateV3Settings({ lowPowerMode: !s.lowPowerMode })}
      >
        <div className="sm-card__text">
          <span className="sm-card__title">Chromebook Optimization</span>
          <span className="sm-card__desc">Passes ?low=1 to AbstractBlox and disables heavy blur</span>
        </div>
        <span className={`sm-switch ${s.lowPowerMode ? 'sm-switch--on' : ''}`} aria-hidden="true"><i /></span>
      </button>

      <button
        type="button"
        className={`sm-card sm-card--toggle ${s.statsForNerds ? 'sm-card--on' : ''}`}
        onClick={() => updateV3Settings({ statsForNerds: !s.statsForNerds })}
      >
        <div className="sm-card__text">
          <span className="sm-card__title">Stats for nerds</span>
          <span className="sm-card__desc">Show live FPS, frame time, memory &amp; network overlay</span>
        </div>
        <span className={`sm-switch ${s.statsForNerds ? 'sm-switch--on' : ''}`} aria-hidden="true"><i /></span>
      </button>

      <div className="sm-card sm-card--span2 sm-card--row">
        <div className="sm-card__text">
          <span className="sm-card__title">Account &amp; History</span>
          <span className="sm-card__desc">
            {auth.account
              ? `${auth.robloxLinks.length} hashed Roblox link${auth.robloxLinks.length === 1 ? '' : 's'} · ${auth.robloxHistory.length} recently played game${auth.robloxHistory.length === 1 ? '' : 's'}`
              : 'Sign in to Abstract to sync hashed Roblox links and play history'}
          </span>
        </div>
        <a
          className="sm-pill-btn"
          href="https://www.roblox.com/login"
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink size={13} />
          <span>Roblox Sign In</span>
        </a>
      </div>
    </div>
  )
}

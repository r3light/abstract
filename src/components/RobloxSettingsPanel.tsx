import { Check, ExternalLink, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { validatedWebbloxUrl } from '../lib/roblox'
import { useAuthStore } from '../store/auth'
import { updateV3Settings, useV3Settings } from '../store/settings'

function RobloxToggle({
  title,
  desc,
  on,
  onChange,
}: {
  title: string
  desc: string
  on: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={`sm-card sm-card--toggle ${on ? 'sm-card--on' : ''}`}
      onClick={() => onChange(!on)}
    >
      <div className="sm-card__text">
        <span className="sm-card__title">{title}</span>
        <span className="sm-card__desc">{desc}</span>
      </div>
      <span className={`sm-pill-switch ${on ? 'sm-pill-switch--on' : ''}`} aria-hidden="true">
        <span className="sm-pill-switch__knob">{on && <Check size={10} strokeWidth={3} />}</span>
      </span>
    </button>
  )
}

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
              <span>Open</span>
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
              className={`sm-seg__btn${launchMode === id ? ' sm-seg__btn--on' : ''}`}
              onClick={() => updateV3Settings({ robloxLaunchMode: id })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <RobloxToggle
        title="Chromebook Optimization"
        desc="Passes ?low=1 to AbstractBlox and disables heavy blur"
        on={s.lowPowerMode}
        onChange={(lowPowerMode) => updateV3Settings({ lowPowerMode })}
      />

      <RobloxToggle
        title="Stats for nerds"
        desc="Show live FPS, frame time, memory & network overlay"
        on={Boolean(s.statsForNerds)}
        onChange={(statsForNerds) => updateV3Settings({ statsForNerds })}
      />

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
          style={{ textDecoration: 'none' }}
        >
          <ExternalLink size={13} />
          <span>Roblox Sign In</span>
        </a>
      </div>
    </div>
  )
}

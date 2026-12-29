import {
  Cpu,
  ExternalLink,
  Globe,
  Monitor,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCw,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { activityActions, useActivityStore } from '../store/activity'
import './VmsView.css'

interface VmOsType {
  id: string
  name: string
  description?: string
  available: boolean
  default?: boolean
  locations?: string[]
  reason?: string | null
}

interface VmLocation {
  id: string
  region?: string
  gpu?: boolean
  available?: boolean
  running_vms?: number
  max_vms?: number
  premium_only?: boolean
}

interface VmItem {
  containerId: string
  name: string
  os: string
  location: string
  status: string
  url: string | null
  connectCode: string | null
  port: number | null
  gpuEnabled: boolean
}

interface StatusPayload {
  configured: boolean
  isAdmin?: boolean
  osTypes: VmOsType[]
  locations: VmLocation[]
  systemCpu: number | null
  vms: VmItem[]
  error?: string
}

const OWNED_KEY = 'abstract:xcloud:owned-vms'

function readOwnedIds(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(OWNED_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function saveOwnedIds(ids: string[]) {
  try {
    localStorage.setItem(OWNED_KEY, JSON.stringify([...new Set(ids)].slice(0, 24)))
  } catch {}
}

export function VmsView({ onOpenBrowser }: { onOpenBrowser?: (url: string) => void }) {
  const [status, setStatus] = useState<StatusPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [selectedOs, setSelectedOs] = useState<'linux' | 'android'>('linux')
  const [selectedLoc, setSelectedLoc] = useState<string>('auto')
  const [gpu, setGpu] = useState(true)
  const [queue, setQueue] = useState<{ token: string; position: number | null } | null>(null)
  const { activeVm, vmReloadKey } = useActivityStore()
  const wrapRef = useRef<HTMLDivElement>(null)

  const connectVm = useCallback((vm: VmItem) => {
    if (!vm.url) return
    activityActions.startVm({
      containerId: vm.containerId,
      name: vm.name,
      os: vm.os,
      url: vm.url,
    })
  }, [])

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const owned = readOwnedIds()
      const qs = owned.length ? `?owned=${encodeURIComponent(owned.join(','))}` : ''
      const res = await fetch(`/api/vms/status${qs}`)
      const data = (await res.json()) as StatusPayload
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      setStatus(data)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach Xcloud VM service')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Poll queue token when waiting for capacity
  useEffect(() => {
    if (!queue) return
    let alive = true
    const id = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/vms/queue?token=${encodeURIComponent(queue.token)}`)
        const data = (await res.json()) as {
          queued?: boolean
          position?: number | null
          vm?: VmItem | null
          error?: string
        }
        if (!alive) return
        if (!res.ok) {
          setError(data.error || 'Queue check failed')
          setQueue(null)
          return
        }
        if (!data.queued && data.vm) {
          const nextOwned = [...readOwnedIds(), data.vm.containerId]
          saveOwnedIds(nextOwned)
          setQueue(null)
          if (data.vm.url) connectVm(data.vm)
          void refresh(true)
        } else if (!data.queued) {
          setQueue(null)
          void refresh(true)
        } else {
          setQueue((prev) => (prev ? { ...prev, position: data.position ?? prev.position } : null))
        }
      } catch {}
    }, 3000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [queue, refresh])

  async function handleCreate() {
    setCreating(true)
    setError('')
    try {
      const res = await fetch('/api/vms/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          os: selectedOs,
          ...(selectedLoc !== 'auto' ? { location: selectedLoc } : {}),
          gpu: selectedOs === 'android' ? true : gpu,
        }),
      })
      const data = (await res.json()) as {
        queued?: boolean
        token?: string
        position?: number | null
        vm?: VmItem | null
        error?: string
      }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      if (data.queued && data.token) {
        setQueue({ token: data.token, position: data.position ?? null })
        return
      }
      if (data.vm) {
        saveOwnedIds([...readOwnedIds(), data.vm.containerId])
        if (data.vm.url) connectVm(data.vm)
      }
      await refresh(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create VM')
    } finally {
      setCreating(false)
    }
  }

  async function handleCancelQueue() {
    if (!queue) return
    const tok = queue.token
    setQueue(null)
    try {
      await fetch('/api/vms/queue/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tok }),
      })
    } catch {}
  }

  async function handleAction(containerId: string, action: 'start' | 'stop' | 'restart' | 'delete') {
    setBusyId(`${action}:${containerId}`)
    setError('')
    try {
      const res = await fetch(`/api/vms/${action}/${encodeURIComponent(containerId)}`, { method: 'POST' })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) throw new Error(data.error || `Failed to ${action} VM`)
      if (action === 'delete') {
        saveOwnedIds(readOwnedIds().filter((id) => id !== containerId))
        if (activeVm?.containerId === containerId) activityActions.stopVm()
      } else if (action === 'restart' && activeVm?.containerId === containerId) {
        activityActions.reloadVm()
      }
      await refresh(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${action} VM`)
    } finally {
      setBusyId(null)
    }
  }

  useEffect(() => {
    activityActions.setVmHandlers({
      fullscreen: () => {
        if (document.fullscreenElement) void document.exitFullscreen()
        else void wrapRef.current?.requestFullscreen()
      },
      terminate: (containerId) => {
        void handleAction(containerId, 'delete')
      },
    })
    return () => {
      activityActions.setVmHandlers({ fullscreen: null, terminate: null })
    }
  })

  if (activeVm?.url) {
    return (
      <section className="vms vms--session" ref={wrapRef} aria-label={activeVm.name}>
        <iframe
          key={`${activeVm.containerId}:${vmReloadKey}`}
          src={activeVm.url}
          title={activeVm.name}
          className="vms__frame"
          allow="fullscreen; autoplay; clipboard-read; clipboard-write; microphone; camera; gamepad"
          allowFullScreen
        />
      </section>
    )
  }

  const osTypes = status?.osTypes?.length
    ? status.osTypes
    : [
        { id: 'linux', name: 'Linux desktop', description: 'Debian XFCE desktop, browser & app store.', available: true },
        { id: 'android', name: 'Android 14', description: 'Android 14 AOSP under KVM with Aptoide & F-Droid.', available: true },
      ]
  const locations = status?.locations ?? []
  const vms = status?.vms ?? []

  return (
    <section className="vms" aria-label="Cloud VMs">
      <header className="vms__head">
        <div>
          <h1 className="vms__title">Cloud VMs</h1>
          <p className="vms__sub">Instant Linux desktops &amp; Android 14 devices powered by Xcloud</p>
        </div>
        <div className="vms__head-tools">
          {typeof status?.systemCpu === 'number' && (
            <span className="vms__stat" title="Xcloud host CPU usage">
              <Cpu size={13} />
              <span>Host CPU {status.systemCpu}%</span>
            </span>
          )}
          <button type="button" className="vms__pill-btn" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw size={13} className={loading ? 'vms__spin' : ''} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {error && (
        <div className="vms__alert" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss error">
            <X size={14} />
          </button>
        </div>
      )}

      {queue && (
        <div className="vms__queue" role="status">
          <div className="vms__queue-info">
            <RefreshCw size={15} className="vms__spin" />
            <div>
              <strong>Waiting for an available VM slot…</strong>
              <span>{queue.position ? `Queue position #${queue.position}` : 'Provisioning container'}</span>
            </div>
          </div>
          <button type="button" className="vms__pill-btn" onClick={() => void handleCancelQueue()}>
            Cancel
          </button>
        </div>
      )}

      <div className="vms__builder">
        <div className="vms__os-grid">
          {osTypes.map((os) => {
            const id = os.id === 'android' ? 'android' : 'linux'
            const active = selectedOs === id
            return (
              <button
                key={os.id}
                type="button"
                disabled={!os.available}
                className={`vms__os-card${active ? ' vms__os-card--active' : ''}`}
                onClick={() => {
                  setSelectedOs(id)
                  setSelectedLoc('auto')
                  if (id === 'android') {
                    setGpu(true)
                  }
                }}
              >
                <span className="vms__os-icon">
                  {id === 'android' ? <Smartphone size={19} /> : <Monitor size={19} />}
                </span>
                <div className="vms__os-meta">
                  <strong>{os.name}</strong>
                  <span>{os.description || (id === 'android' ? 'Android 14 under KVM' : 'Debian XFCE desktop')}</span>
                </div>
              </button>
            )
          })}
        </div>

        <div className="vms__launch-bar">
          <div className="vms__launch-opts">
            {locations.some((loc) => !loc.premium_only) && (
              <div className="vms__seg" role="group" aria-label="Compute location">
                <button
                  type="button"
                  className={`vms__seg-btn${selectedLoc === 'auto' ? ' vms__seg-btn--on' : ''}`}
                  onClick={() => setSelectedLoc('auto')}
                >
                  <span>Auto</span>
                </button>
                {locations
                  .filter((loc) => !loc.premium_only)
                  .map((loc) => {
                    const disabled = !loc.available || (selectedOs === 'android' && loc.id !== 'local')
                    const on = selectedLoc === loc.id
                    return (
                      <button
                        key={loc.id}
                        type="button"
                        disabled={disabled}
                        className={`vms__seg-btn${on ? ' vms__seg-btn--on' : ''}`}
                        onClick={() => setSelectedLoc(loc.id)}
                        title={
                          typeof loc.running_vms === 'number' && typeof loc.max_vms === 'number'
                            ? `${loc.running_vms}/${loc.max_vms} active VMs`
                            : undefined
                        }
                      >
                        <span>{loc.region || loc.id}</span>
                        {loc.gpu && <small>GPU</small>}
                      </button>
                    )
                  })}
              </div>
            )}

            <button
              type="button"
              className={`vms__pill-btn${gpu ? ' vms__pill-btn--on' : ''}`}
              disabled={selectedOs === 'android'}
              onClick={() => setGpu((v) => !v)}
            >
              <Sparkles size={13} />
              <span>GPU {gpu ? 'On' : 'Off'}</span>
            </button>
          </div>

          <button
            type="button"
            className="vms__cta"
            disabled={creating || Boolean(queue)}
            onClick={() => void handleCreate()}
          >
            {creating ? <RefreshCw size={15} className="vms__spin" /> : <Plus size={15} />}
            <span>{creating ? 'Provisioning…' : `Launch ${selectedOs === 'android' ? 'Android' : 'Linux'} VM`}</span>
          </button>
        </div>
      </div>

      <div className="vms__section">
        <h2 className="vms__section-title">Active instances ({vms.length})</h2>
        {vms.length === 0 ? (
          <div className="vms__empty">
            <Monitor size={22} />
            <p>{loading ? 'Loading instances…' : 'No running VMs yet. Pick Linux or Android above and click Launch.'}</p>
          </div>
        ) : (
          <div className="vms__grid">
            {vms.map((vm) => {
              const isAndroid = vm.os.toLowerCase().includes('android')
              const isStopped = vm.status.toLowerCase().includes('stop') || vm.status.toLowerCase().includes('exit')
              return (
                <article key={vm.containerId} className="vms__card">
                  <div className="vms__card-top">
                    <span className="vms__os-icon">
                      {isAndroid ? <Smartphone size={17} /> : <Monitor size={17} />}
                    </span>
                    <div className="vms__card-meta">
                      <strong>{vm.name}</strong>
                      <span>
                        {isAndroid ? 'Android 14' : 'Linux XFCE'} · {vm.location}
                        {vm.gpuEnabled ? ' · GPU' : ''}
                      </span>
                    </div>
                    <span className={`vms__badge${isStopped ? ' vms__badge--stopped' : ''}`}>{vm.status}</span>
                  </div>

                  {vm.connectCode && (
                    <div className="vms__code">
                      <span>Connect code</span>
                      <code>{vm.connectCode}</code>
                    </div>
                  )}

                  <div className="vms__card-actions">
                    {vm.url && !isStopped && (
                      <button type="button" className="vms__cta vms__cta--sm" onClick={() => connectVm(vm)}>
                        <Play size={13} />
                        <span>Connect</span>
                      </button>
                    )}
                    {vm.url && onOpenBrowser && (
                      <button
                        type="button"
                        className="vms__pill-btn"
                        onClick={() => onOpenBrowser(vm.url!)}
                        title="Open inside Abstract proxy browser"
                      >
                        <Globe size={13} />
                        <span>Proxy</span>
                      </button>
                    )}
                    {vm.url && (
                      <a
                        href={vm.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="vms__pill-btn"
                        title="Open in new browser tab"
                      >
                        <ExternalLink size={13} />
                      </a>
                    )}
                    <button
                      type="button"
                      className="vms__pill-btn"
                      disabled={busyId !== null}
                      onClick={() => void handleAction(vm.containerId, isStopped ? 'start' : 'stop')}
                      title={isStopped ? 'Start VM' : 'Stop VM'}
                    >
                      <Power size={13} />
                    </button>
                    <button
                      type="button"
                      className="vms__pill-btn"
                      disabled={busyId !== null}
                      onClick={() => void handleAction(vm.containerId, 'restart')}
                      title="Restart VM"
                    >
                      <RotateCw size={13} />
                    </button>
                    <button
                      type="button"
                      className="vms__pill-btn vms__pill-btn--danger"
                      disabled={busyId !== null}
                      onClick={() => void handleAction(vm.containerId, 'delete')}
                      title="Delete VM"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}

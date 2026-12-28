import { ExternalLink, Monitor, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuthStore } from '../store/auth'

interface OpenDeskMachine {
  id: string
  machineId: string
  hostKey: string
  name: string
  platform: string
  createdAt: string
}

interface OpenDeskCfg {
  configured: boolean
  serverUrl: string | null
  repo: string
}

export function OpenDeskPanel() {
  const { user } = useAuthStore()
  const [cfg, setCfg] = useState<OpenDeskCfg>({ configured: false, serverUrl: null, repo: 'https://github.com/lucideproxy/opendesk' })
  const [machines, setMachines] = useState<OpenDeskMachine[]>([])
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const c = await fetch('/api/desk/opendesk/config', { credentials: 'same-origin' }).then((r) => r.json()) as OpenDeskCfg
      setCfg(c)
      if (!user) { setMachines([]); return }
      const r = await fetch('/api/desk/opendesk/machines', { credentials: 'same-origin' })
      if (r.ok) setMachines(await r.json() as OpenDeskMachine[])
    } catch {}
  }, [user])

  useEffect(() => { void load() }, [load])

  async function pair(e: FormEvent) {
    e.preventDefault()
    if (!code.trim()) return
    setBusy(true); setErr(''); setMsg('')
    try {
      const r = await fetch('/api/desk/opendesk/pair', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: code.trim(), name: name.trim() || undefined }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(data.error || 'Pairing failed.')
      setMachines((prev) => [data as OpenDeskMachine, ...prev])
      setCode(''); setName('')
      setMsg(`Paired ${(data as OpenDeskMachine).name}.`)
    } catch (ex) {
      setErr((ex as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    try {
      await fetch(`/api/desk/opendesk/machines/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin' })
      setMachines((prev) => prev.filter((m) => m.id !== id))
    } catch {}
  }

  async function connectGrant(m: OpenDeskMachine) {
    setErr(''); setMsg('')
    try {
      const r = await fetch('/api/desk/opendesk/grant', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ machineId: m.machineId, viewerKey: 'browser-pending', access: 'control' }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(data.error || 'Could not request grant.')
      if (data.serverUrl) {
        window.open(`${data.serverUrl}/machines`, '_blank', 'noopener,noreferrer')
        setMsg(`Signed grant issued for ${m.name}.`)
      }
    } catch (ex) {
      setErr((ex as Error).message)
    }
  }

  return (
    <div className="desk-bento">
      <div className="desk-card">
        <div className="desk-card__icon"><Monitor size={20} /></div>
        <h2>OpenDesk Host Pairing</h2>
        <p>
          Powered by{' '}
          <a href={cfg.repo} target="_blank" rel="noopener noreferrer">
            lucideproxy/opendesk <ExternalLink size={12} style={{ verticalAlign: 'middle' }} />
          </a>
          . Enter the pairing code shown in the OpenDesk macOS/Windows host app to link a machine to your account.
        </p>
        {!cfg.configured && (
          <div className="desk-error" role="status">
            Server status: set <code>OPENDESK_URL</code> and <code>OPENDESK_PROJECT_KEY</code> in <code>.env</code> to enable live OpenDesk pairing & Ed25519 grants.
          </div>
        )}
        {!user ? (
          <p className="sm-card__desc">Sign in to your Abstract account in Settings → Account to pair and manage OpenDesk machines.</p>
        ) : (
          <form onSubmit={pair} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label className="desk-label">
              <span>Machine name (optional)</span>
              <input className="desk-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="My MacBook" maxLength={80} />
            </label>
            <label className="desk-label">
              <span>OpenDesk pairing code</span>
              <input className="desk-input desk-input--code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX" required />
            </label>
            <button type="submit" className="desk-btn desk-btn--accent" disabled={busy}>
              <Plus size={16} /> Pair Machine
            </button>
          </form>
        )}
        {err && <div className="desk-error" role="alert">{err}</div>}
        {msg && <div className="sm-note" role="status">{msg}</div>}
      </div>

      <div className="desk-card">
        <h2>Your Paired Machines ({machines.length})</h2>
        {machines.length === 0 ? (
          <p>No OpenDesk machines paired to this account yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {machines.map((m) => (
              <div key={m.id} className="sm-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <strong>{m.name}</strong>
                  <div className="sm-card__desc">{m.platform} · {m.machineId.slice(0, 12)}…</div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="desk-btn desk-btn--accent" onClick={() => connectGrant(m)}>
                    Connect
                  </button>
                  <button type="button" className="desk-icon-btn desk-icon-btn--danger" aria-label="Remove machine" onClick={() => remove(m.id)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

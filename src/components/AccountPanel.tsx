import { LogOut, Plus, ShieldCheck, Trash2, User } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { authActions, useAuthStore } from '../store/auth'

const inputStyle = {
  width: '100%',
  height: 38,
  padding: '0 12px',
  borderRadius: 10,
  border: '1px solid var(--outline-variant)',
  background: 'var(--input-bg)',
  color: 'var(--text)',
  font: 'inherit',
  fontSize: 13,
  outline: 'none',
} as const

export function AccountPanel() {
  const auth = useAuthStore()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [robloxId, setRobloxId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    const res =
      mode === 'login'
        ? await authActions.login(username, password)
        : await authActions.register(username, password, displayName || username)
    setBusy(false)
    if (!res.ok) setError(res.error || 'Could not authenticate.')
    else setPassword('')
  }

  async function onLinkRoblox(e: FormEvent) {
    e.preventDefault()
    if (!robloxId.trim()) return
    setError('')
    const res = await authActions.linkRobloxAccount(robloxId.trim())
    if (!res.ok) setError(res.error || 'Could not hash & link account.')
    else setRobloxId('')
  }

  if (!auth.account) {
    return (
      <section className="sm-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
          <div className="sm-card__text">
            <span className="sm-card__title">{mode === 'login' ? 'Sign in to Abstract' : 'Create an account'}</span>
            <span className="sm-card__desc">Save previously played Roblox games and hashed Roblox account links.</span>
          </div>
          <div style={{ display: 'inline-flex', gap: 6, flex: 'none' }}>
            <button type="button" className="sm-pill-btn" style={{ opacity: mode === 'login' ? 1 : 0.6 }} onClick={() => { setMode('login'); setError('') }}>
              Sign in
            </button>
            <button type="button" className="sm-pill-btn" style={{ opacity: mode === 'register' ? 1 : 0.6 }} onClick={() => { setMode('register'); setError('') }}>
              Sign up
            </button>
          </div>
        </div>
        <form onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input style={inputStyle} type="text" placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
          {mode === 'register' && (
            <input style={inputStyle} type="text" placeholder="Display name (optional)" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          )}
          <input style={inputStyle} type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
          {error && <span className="sm-card__desc" style={{ color: '#f87171' }}>{error}</span>}
          <button type="submit" className="sm-pill-btn" disabled={busy} style={{ alignSelf: 'flex-start' }}>
            {busy ? 'Working…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </section>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section className="sm-card sm-card--row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 38, height: 38, borderRadius: 999, display: 'grid', placeItems: 'center', background: 'var(--surface-hover)' }}>
            <User size={18} />
          </div>
          <div className="sm-card__text">
            <span className="sm-card__title">{auth.account.displayName}</span>
            <span className="sm-card__desc">@{auth.account.username}</span>
          </div>
        </div>
        <button type="button" className="sm-pill-btn" onClick={() => void authActions.logout()}>
          <LogOut size={14} /> Sign out
        </button>
      </section>

      <section className="sm-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <ShieldCheck size={16} />
          <span className="sm-card__title">Linked Roblox accounts (hashed)</span>
        </div>
        <span className="sm-card__desc" style={{ display: 'block', marginBottom: 12 }}>
          Stored as HMAC-SHA-256 hashes with a masked hint — plaintext usernames, passwords, and cookies are never saved.
        </span>
        <form onSubmit={onLinkRoblox} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input style={{ ...inputStyle, flex: 1 }} type="text" placeholder="Roblox username or user ID" value={robloxId} onChange={(e) => setRobloxId(e.target.value)} />
          <button type="submit" className="sm-pill-btn">
            <Plus size={14} /> Add
          </button>
        </form>
        {error && <span className="sm-card__desc" style={{ color: '#f87171', display: 'block', marginBottom: 8 }}>{error}</span>}
        {auth.robloxLinks.length === 0 ? (
          <span className="sm-card__desc">No Roblox accounts linked yet.</span>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {auth.robloxLinks.map((link) => (
              <div key={link.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderRadius: 10, background: 'var(--surface)' }}>
                <div className="sm-card__text">
                  <strong style={{ fontSize: 13 }}>{link.hint}</strong>
                  <span className="sm-card__desc" style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11 }}>
                    hmac-sha256: {link.hash.slice(0, 16)}…
                  </span>
                </div>
                <button type="button" className="sm-pill-btn" aria-label="Remove link" onClick={() => void authActions.unlinkRobloxAccount(link.id)}>
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="sm-card">
        <span className="sm-card__title" style={{ display: 'block', marginBottom: 10 }}>
          Previously played Roblox games ({auth.robloxHistory.length})
        </span>
        {auth.robloxHistory.length === 0 ? (
          <span className="sm-card__desc">Launch any game from the Roblox tab to save it to your account history.</span>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {auth.robloxHistory.slice(0, 12).map((g) => (
              <div key={g.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '6px 8px', borderRadius: 10, background: 'var(--surface)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  {g.iconUrl && <img src={g.iconUrl} alt="" style={{ width: 32, height: 32, borderRadius: 8, objectFit: 'cover', flex: 'none' }} />}
                  <div className="sm-card__text" style={{ minWidth: 0 }}>
                    <strong style={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</strong>
                    <span className="sm-card__desc">{g.creatorName || `Place ${g.id}`}</span>
                  </div>
                </div>
                <span className="sm-card__desc" style={{ flex: 'none' }}>{new Date(g.playedAt).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

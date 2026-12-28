import { useEffect, useState, type FormEvent } from 'react'
import { authActions, useAuthStore } from '../store/auth'
import { shopActions } from './chat/shopData'
import { ProfileCustomization } from './ProfileCustomization'
import { useV3Settings } from '../store/settings'

export function AccountPanel() {
  const { user, loading } = useAuthStore()
  const settings = useV3Settings()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const [pronouns, setPronouns] = useState('')
  const [location, setLocation] = useState('')
  const [website, setWebsite] = useState('')
  const [bio, setBio] = useState('')
  const [status, setStatus] = useState<'online' | 'idle' | 'dnd' | 'invisible'>('online')
  const [customStatus, setCustomStatus] = useState('')
  const [curPass, setCurPass] = useState('')
  const [newPass, setNewPass] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!user) return
    setDisplayName(user.displayName ?? user.username)
    setAvatarUrl(user.avatarUrl ?? '')
    setPronouns(user.pronouns ?? '')
    setLocation(user.location ?? '')
    setWebsite(user.website ?? '')
    setBio(user.bio ?? '')
    setStatus((user.status as 'online' | 'idle' | 'dnd' | 'invisible') || 'online')
    setCustomStatus(user.customStatus ?? '')
  }, [user])

  async function handleAuth(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(''); setMsg('')
    try {
      if (mode === 'register') {
        await authActions.register(username.trim(), password, displayName.trim() || undefined)
        setMsg('Account created and saved to database.')
      } else {
        await authActions.login(username.trim(), password)
        setMsg('Signed in.')
      }
      setPassword('')
      void shopActions.syncFromServer()
    } catch (ex) {
      setErr((ex as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(''); setMsg('')
    try {
      await authActions.updateProfile({ displayName, avatarUrl, pronouns, location, website, bio, status, customStatus })
      setMsg('Profile saved to database.')
    } catch (ex) {
      setErr((ex as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function handlePasswordChange(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(''); setMsg('')
    try {
      await authActions.changePassword(curPass, newPass)
      setCurPass(''); setNewPass('')
      setMsg('Password updated.')
    } catch (ex) {
      setErr((ex as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <div className="sm-card"><p className="sm-card__desc">Checking session…</p></div>
  }

  if (!user) {
    return (
      <form className="sm-auth" onSubmit={handleAuth}>
        <div className="sm-card sm-card--span2 sm-auth__card">
          <div className="chat-switches" aria-label="Account mode">
            <button type="button" aria-pressed={mode === 'login'} onClick={() => { setMode('login'); setErr('') }}>Sign in</button>
            <button type="button" aria-pressed={mode === 'register'} onClick={() => { setMode('register'); setErr('') }}>Create account</button>
          </div>
          <h3>{mode === 'register' ? 'Create an Abstract account' : 'Sign in to Abstract'}</h3>
          <p className="sm-card__desc">
            Accounts are stored in the real SQLite database on the server — your profile, messages, coins, cosmetics, and OpenDesk machines sync across sessions.
          </p>
          <div className="sm-auth__inputs">
            <input
              className="sm-field"
              placeholder="Username (3–32 chars)"
              aria-label="Username"
              minLength={3}
              maxLength={32}
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            {mode === 'register' && (
              <input
                className="sm-field"
                placeholder="Display name (optional)"
                aria-label="Display name"
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            )}
            <input
              className="sm-field"
              type="password"
              placeholder={mode === 'register' ? 'Password (8+ chars)' : 'Password'}
              aria-label="Password"
              minLength={mode === 'register' ? 8 : 1}
              maxLength={128}
              required
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {err && <span className="chat-error" role="alert">{err}</span>}
          {msg && <span className="sm-note">{msg}</span>}
          <div className="sm-auth__btns">
            <button type="submit" className="sm-pill-btn sm-pill-btn--accent" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'register' ? 'Create account' : 'Sign in'}
            </button>
          </div>
        </div>
      </form>
    )
  }

  return (
    <form className="sm-bento" onSubmit={saveProfile}>
      <div className="sm-card sm-card--span2 sm-hero">
        <div className="sm-hero__left">
          <div className="sm-avatar">
            {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : (user.displayName || user.username).slice(0, 1).toUpperCase()}
          </div>
          <div>
            <div className="sm-hero__name">{user.displayName || user.username}</div>
            <div className="sm-hero__handle">
              @{user.username}
              {user.role && user.role !== 'user' ? ` · ${user.role}` : ''}
              {typeof user.coins === 'number' ? ` · ${user.coins.toLocaleString()} coins` : ''}
            </div>
          </div>
        </div>
        <div className="sm-inline">
          <button type="submit" className="sm-pill-btn sm-pill-btn--accent" disabled={busy}>Save profile</button>
          <button
            type="button"
            className="sm-pill-btn"
            disabled={busy}
            onClick={async () => {
              await authActions.logout()
              shopActions.reset()
              setMsg(''); setErr('')
            }}
          >
            Sign out
          </button>
        </div>
      </div>

      {err && <div className="sm-card sm-card--span2"><span className="chat-error" role="alert">{err}</span></div>}
      {msg && <div className="sm-card sm-card--span2"><span className="sm-note">{msg}</span></div>}

      <label className="sm-card">
        <span className="sm-card__title">Display name</span>
        <input className="sm-field" value={displayName} maxLength={60} onChange={(e) => setDisplayName(e.target.value)} />
      </label>

      <label className="sm-card">
        <span className="sm-card__title">Avatar URL</span>
        <input className="sm-field" placeholder="https://..." value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} />
      </label>

      <label className="sm-card">
        <span className="sm-card__title">Presence status</span>
        <select className="sm-field" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="online">Online</option>
          <option value="idle">Idle</option>
          <option value="dnd">Do not disturb</option>
          <option value="invisible">Invisible</option>
        </select>
      </label>

      <label className="sm-card">
        <span className="sm-card__title">Custom status</span>
        <input className="sm-field" placeholder="What are you up to?" maxLength={100} value={customStatus} onChange={(e) => setCustomStatus(e.target.value)} />
      </label>

      <label className="sm-card">
        <span className="sm-card__title">Pronouns</span>
        <input className="sm-field" placeholder="e.g. they/them" maxLength={40} value={pronouns} onChange={(e) => setPronouns(e.target.value)} />
      </label>

      <label className="sm-card">
        <span className="sm-card__title">Location</span>
        <input className="sm-field" placeholder="City or region" maxLength={80} value={location} onChange={(e) => setLocation(e.target.value)} />
      </label>

      <label className="sm-card sm-card--span2">
        <span className="sm-card__title">Website</span>
        <input className="sm-field" placeholder="https://example.com" maxLength={250} value={website} onChange={(e) => setWebsite(e.target.value)} />
      </label>

      <label className="sm-card sm-card--span2">
        <span className="sm-card__title">Bio</span>
        <textarea className="sm-area" rows={3} maxLength={300} placeholder="A few words about you..." value={bio} onChange={(e) => setBio(e.target.value)} />
      </label>

      <div className="sm-card sm-card--span2">
        <span className="sm-card__title">Change password</span>
        <div className="sm-inline" style={{ marginTop: 8, flexWrap: 'wrap' }}>
          <input className="sm-field" type="password" placeholder="Current password" value={curPass} onChange={(e) => setCurPass(e.target.value)} />
          <input className="sm-field" type="password" placeholder="New password (8+ chars)" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
          <button type="button" className="sm-pill-btn" disabled={busy || !curPass || newPass.length < 8} onClick={handlePasswordChange}>
            Update password
          </button>
        </div>
      </div>

      {settings.account && <ProfileCustomization account={settings.account} />}
    </form>
  )
}

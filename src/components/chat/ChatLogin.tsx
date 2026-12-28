import { useState, type FormEvent } from 'react'
import { authActions, useAuthStore } from '../../store/auth'
import { shopActions } from './shopData'
import './chat.css'

export function ChatAccountForm() {
  const { user, loading } = useAuthStore()
  const [mode, setMode] = useState<'closed' | 'login' | 'register'>('closed')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const username = String(data.get('username') ?? '')
    const password = String(data.get('password') ?? '')
    setBusy(true); setError('')
    try {
      if (mode === 'register') await authActions.register(username, password)
      else await authActions.login(username, password)
      void shopActions.syncFromServer()
      setMode('closed')
    } catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  async function disconnect() {
    setBusy(true); setError('')
    try { await authActions.logout(); shopActions.reset() }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }

  return <section className="sm-card chat-identity">
    <div>
      <h2>Abstract account</h2>
      <p>{user ? `@${user.username}${user.role && user.role !== 'user' ? ` · ${user.role}` : ''}` : 'Real database-backed account for chat, shop, cosmetics, and OpenDesk.'}</p>
    </div>
    {mode === 'closed' ? <button type="button" className="sm-pill-btn" disabled={busy || loading}
      onClick={() => { if (user) void disconnect(); else { setError(''); setMode('login') } }}>
      {user ? 'Sign out' : 'Sign in / Register'}
    </button> : <form className="chat-account-form" onSubmit={submit}>
      <div className="chat-switches" aria-label="Abstract account">
        {(['login', 'register'] as const).map(m => <button key={m} type="button" aria-pressed={mode === m}
          disabled={busy} onClick={() => { setMode(m); setError('') }}>{m === 'login' ? 'Sign in' : 'Create account'}</button>)}
      </div>
      <label>Username<input className="sm-field" name="username" required minLength={3} maxLength={32} autoComplete="username" /></label>
      <label>Password<input className="sm-field" name="password" type="password" required minLength={mode === 'register' ? 8 : 1}
        maxLength={128} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} /></label>
      <div className="sm-inline"><button className="sm-pill-btn sm-pill-btn--accent" disabled={busy}>{busy ? 'Connecting…' : mode === 'register' ? 'Create account' : 'Sign in'}</button>
        <button type="button" className="sm-pill-btn" disabled={busy} onClick={() => { setMode('closed'); setError('') }}>Cancel</button></div>
    </form>}
    {error && <p role="alert" className="chat-error">{error}</p>}
  </section>
}

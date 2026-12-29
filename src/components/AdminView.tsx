import {
  Activity,
  Ban,
  Download,
  Globe,
  Megaphone,
  Search,
  Shield,
  Tag,
  Trash2,
  User,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { isAdminAccount, isStaffRole, useAuthStore, type AccountRole } from '../store/auth'
import './AdminView.css'

type AdminSection = 'profile' | 'members' | 'bans' | 'ipbans' | 'notices' | 'audit' | 'security' | 'roles'
type MemberFilter = 'all' | 'online' | 'banned' | 'staff'

interface AdminMember {
  id: string
  username: string
  displayName: string
  role: AccountRole
  banned: boolean
  banReason?: string
  banExpiresAt?: number | null
  createdAt: number
  online: boolean
  robloxGames: number
  robloxLinks: number
  warnings?: number
}

interface AuditEntry {
  id: string
  actor: string
  action: string
  target: string
  detail: string
  createdAt: number
}

interface IpBanEntry {
  ip: string
  reason: string
  actor: string
  createdAt: number
}

interface SiteNotice {
  id: string
  message: string
  actor: string
  createdAt: number
}

interface SecurityAlert {
  id?: string | number
  kind?: string
  reason?: string
  ip?: string
  area?: string
  count?: number
  at?: number
}

interface AdminOverview {
  stats: { members: number; online: number; banned: number; staff: number; ipBans?: number }
  members: AdminMember[]
  audit: AuditEntry[]
  ipBans?: IpBanEntry[]
  notices?: SiteNotice[]
  securityAlerts: SecurityAlert[]
}

const ROLE_LABEL: Record<AccountRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  mod: 'Mod',
  member: 'Members',
}

const AVATAR_COLORS = ['#ec4899', '#818cf8', '#34d399', '#60a5fa', '#a78bfa', '#f59e0b', '#94a3b8']

function avatarColor(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

export function AdminView({ topBarHidden = false }: { topBarHidden?: boolean }) {
  const auth = useAuthStore()
  const [section, setSection] = useState<AdminSection>('members')
  const [filter, setFilter] = useState<MemberFilter>('all')
  const [query, setQuery] = useState('')
  const [data, setData] = useState<AdminOverview | null>(null)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [banIp, setBanIp] = useState('')
  const [banIpReason, setBanIpReason] = useState('')
  const [noticeText, setNoticeText] = useState('')

  const allowed = isAdminAccount(auth.account)

  async function adminPost(url: string, body: Record<string, unknown>, idKey?: string) {
    if (idKey) setBusyId(idKey)
    setError('')
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      })
      const json = (await r.json()) as AdminOverview & { error?: string }
      if (!r.ok) throw new Error(json.error || `HTTP ${r.status}`)
      setData(json)
      return true
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Action failed.')
      return false
    } finally {
      if (idKey) setBusyId(null)
    }
  }

  useEffect(() => {
    if (!allowed) return
    let alive = true
    void fetch('/api/admin/overview', { credentials: 'same-origin' })
      .then(async (r) => {
        const json = (await r.json()) as AdminOverview & { error?: string }
        if (!r.ok) throw new Error(json.error || `HTTP ${r.status}`)
        return json
      })
      .then((d) => { if (alive) setData(d) })
      .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : 'Could not load admin data.') })
    return () => { alive = false }
  }, [allowed])

  function exportAudit() {
    const blob = new Blob([JSON.stringify(data?.audit ?? [], null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'abstract-audit-log.json'
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const filteredMembers = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = section === 'bans' ? (data?.members ?? []).filter((m) => m.banned) : (data?.members ?? [])
    return base.filter((m) => {
      if (section !== 'bans') {
        if (filter === 'online' && !m.online) return false
        if (filter === 'banned' && !m.banned) return false
        if (filter === 'staff' && !isStaffRole(m.role)) return false
      }
      if (!q) return true
      return (
        m.username.toLowerCase().includes(q) ||
        m.displayName.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
      )
    })
  }, [data?.members, section, filter, query])

  if (!allowed) {
    return (
      <section className={`adm${topBarHidden ? ' adm--compact' : ''}`}>
        <div className="adm__denied">
          <Shield size={26} />
          <h1>Admin access required</h1>
          <p>Sign in as @abstract or an admin account to access this panel.</p>
        </div>
      </section>
    )
  }

  const isOwner = auth.account?.role === 'owner' || auth.account?.username.toLowerCase() === 'abstract'
  const navGroups: Array<{ label: string; items: Array<{ id: AdminSection; label: string; icon: React.ReactNode }> }> = [
    { label: 'ACCOUNT', items: [{ id: 'profile', label: 'Profile', icon: <User size={15} /> }] },
    {
      label: 'MODERATION',
      items: [
        { id: 'members', label: 'Members', icon: <Users size={15} /> },
        { id: 'bans', label: 'Bans', icon: <Ban size={15} /> },
        { id: 'ipbans', label: 'IP Bans', icon: <Globe size={15} /> },
        { id: 'notices', label: 'Notices', icon: <Megaphone size={15} /> },
      ],
    },
    {
      label: 'LOGS',
      items: [
        { id: 'audit', label: 'Staff actions', icon: <Activity size={15} /> },
        { id: 'security', label: 'Security', icon: <Shield size={15} /> },
      ],
    },
    { label: 'SERVER', items: [{ id: 'roles', label: 'Roles', icon: <Tag size={15} /> }] },
  ]

  return (
    <section className={`adm${topBarHidden ? ' adm--compact' : ''}`} aria-label="Admin panel">
      <aside className="adm__rail">
        <h1 className="adm__title">Admin</h1>
        {navGroups.map((group) => (
          <div key={group.label} className="adm__group">
            <span className="adm__group-label">{group.label}</span>
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`adm__nav${section === item.id ? ' adm__nav--active' : ''}`}
                onClick={() => setSection(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        ))}
      </aside>

      <div className="adm__main">
        {error && <div className="adm__error">{error}</div>}

        {(section === 'members' || section === 'bans') && (
          <>
            <header className="adm__head">
              <span className="adm__eyebrow">{section === 'bans' ? 'BANS' : 'MEMBERS'}</span>
              <div className="adm__controls">
                {section === 'members' && (
                  <div className="adm__seg">
                    {(['all', 'online', 'banned', 'staff'] as MemberFilter[]).map((f) => (
                      <button key={f} type="button" className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
                        {f[0].toUpperCase() + f.slice(1)}
                      </button>
                    ))}
                  </div>
                )}
                <label className="adm__search">
                  <Search size={14} aria-hidden="true" />
                  <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, username or role" />
                </label>
              </div>
            </header>

            <div className="adm__stats">
              {data ? (
                <>
                  <span>{data.stats.members} members</span>
                  <span>·</span>
                  <span>{data.stats.online} online</span>
                  <span>·</span>
                  <span>{data.stats.staff} staff</span>
                  <span>·</span>
                  <span>{data.stats.banned} banned</span>
                  <span>·</span>
                  <span>{data.stats.ipBans ?? 0} IP bans</span>
                </>
              ) : (
                <span>Loading accounts…</span>
              )}
            </div>

            <div className="adm__list">
              {filteredMembers.map((m) => (
                <div key={m.id} className="adm__row">
                  <div className="adm__user">
                    <span className="adm__avatar" style={{ background: avatarColor(m.username) }}>
                      {m.displayName[0]?.toUpperCase() || 'U'}
                    </span>
                    <div className="adm__user-meta">
                      <div className="adm__user-line">
                        <strong>{m.displayName}</strong>
                        <span className={`adm__pill adm__pill--${m.role}`}>{ROLE_LABEL[m.role]}</span>
                        {m.banned && <span className="adm__pill adm__pill--banned">Banned</span>}
                        {(m.warnings ?? 0) > 0 && <span className="adm__pill">{m.warnings} warn</span>}
                      </div>
                      <span className="adm__sub">@{m.username} · {m.robloxGames} games · {m.robloxLinks} hashed links{m.banReason ? ` · ${m.banReason}` : ''}</span>
                    </div>
                  </div>

                  <div className="adm__col">
                    <span className="adm__sub">Joined {fmtDate(m.createdAt)}</span>
                    <strong className="adm__mono">{m.online ? 'Active session' : 'Offline'}</strong>
                  </div>

                  <select
                    className="adm__select"
                    value={m.role}
                    disabled={busyId === m.id || (m.role === 'owner' && !isOwner)}
                    onChange={(e) => void adminPost('/api/admin/role', { userId: m.id, role: e.target.value }, m.id)}
                    aria-label={`Role for ${m.username}`}
                  >
                    <option value="member">Members</option>
                    <option value="mod">Mod</option>
                    {isOwner && <option value="admin">Admin</option>}
                    {isOwner && <option value="owner">Owner</option>}
                  </select>

                  <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="adm__pill"
                      style={{ height: 32, cursor: 'pointer' }}
                      disabled={busyId === m.id}
                      title="Warn member"
                      onClick={() => {
                        const reason = window.prompt(`Warning reason for @${m.username}:`)
                        if (reason?.trim()) void adminPost('/api/admin/warn', { userId: m.id, reason: reason.trim() }, m.id)
                      }}
                    >
                      Warn
                    </button>
                    <button
                      type="button"
                      className="adm__pill"
                      style={{ height: 32, cursor: 'pointer' }}
                      disabled={busyId === m.id || m.id === auth.account?.id}
                      title="Revoke all sessions"
                      onClick={() => void adminPost('/api/admin/kick', { userId: m.id }, m.id)}
                    >
                      Kick
                    </button>
                    <button
                      type="button"
                      className={`adm__ban${m.banned ? ' adm__ban--unban' : ''}`}
                      disabled={busyId === m.id || m.id === auth.account?.id || m.role === 'owner' || m.username.toLowerCase() === 'abstract'}
                      onClick={() => {
                        if (m.banned) void adminPost('/api/admin/ban', { userId: m.id, banned: false }, m.id)
                        else {
                          const reason = window.prompt(`Ban reason for @${m.username} (optional):`) ?? ''
                          void adminPost('/api/admin/ban', { userId: m.id, banned: true, reason }, m.id)
                        }
                      }}
                    >
                      {m.banned ? 'Unban' : 'Ban'}
                    </button>
                  </div>
                </div>
              ))}
              {data && filteredMembers.length === 0 && <p className="adm__empty">No matching accounts found.</p>}
            </div>
          </>
        )}

        {section === 'ipbans' && (
          <>
            <header className="adm__head">
              <span className="adm__eyebrow">IP BANS</span>
            </header>
            <form
              style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}
              onSubmit={(e) => {
                e.preventDefault()
                if (!banIp.trim()) return
                void adminPost('/api/admin/ip-ban', { ip: banIp.trim(), reason: banIpReason.trim() }).then((ok) => {
                  if (ok) { setBanIp(''); setBanIpReason('') }
                })
              }}
            >
              <input className="adm__select" style={{ flex: '1 1 180px' }} placeholder="IP address" value={banIp} onChange={(e) => setBanIp(e.target.value)} />
              <input className="adm__select" style={{ flex: '2 1 220px' }} placeholder="Reason (optional)" value={banIpReason} onChange={(e) => setBanIpReason(e.target.value)} />
              <button type="submit" className="adm__ban">Ban IP</button>
            </form>
            <div className="adm__list">
              {(data?.ipBans ?? []).map((b) => (
                <div key={b.ip} className="adm__row adm__row--simple">
                  <div>
                    <strong className="adm__mono">{b.ip}</strong>
                    <div className="adm__sub">{b.reason || 'No reason'} · by @{b.actor} · {fmtDate(b.createdAt)}</div>
                  </div>
                  <button type="button" className="adm__ban adm__ban--unban" onClick={() => void adminPost('/api/admin/ip-ban/remove', { ip: b.ip })}>
                    Remove
                  </button>
                </div>
              ))}
              {data && (data.ipBans?.length ?? 0) === 0 && <p className="adm__empty">No IP bans active.</p>}
            </div>
          </>
        )}

        {section === 'notices' && (
          <>
            <header className="adm__head">
              <span className="adm__eyebrow">SITE NOTICES</span>
            </header>
            <form
              style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 18 }}
              onSubmit={(e) => {
                e.preventDefault()
                if (!noticeText.trim()) return
                void adminPost('/api/admin/notice', { message: noticeText.trim() }).then((ok) => {
                  if (ok) setNoticeText('')
                })
              }}
            >
              <input className="adm__select" style={{ flex: 1 }} placeholder="Broadcast announcement message…" value={noticeText} onChange={(e) => setNoticeText(e.target.value)} />
              <button type="submit" className="adm__ban adm__ban--unban">Post</button>
            </form>
            <div className="adm__list">
              {(data?.notices ?? []).map((n) => (
                <div key={n.id} className="adm__row adm__row--simple">
                  <div>
                    <strong>{n.message}</strong>
                    <div className="adm__sub">by @{n.actor} · {new Date(n.createdAt).toLocaleString()}</div>
                  </div>
                  <button type="button" className="adm__ban" onClick={() => void adminPost('/api/admin/notice/remove', { id: n.id })} aria-label="Delete notice">
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
              {data && (data.notices?.length ?? 0) === 0 && <p className="adm__empty">No site notices posted.</p>}
            </div>
          </>
        )}

        {section === 'audit' && (
          <>
            <header className="adm__head">
              <span className="adm__eyebrow">STAFF ACTIONS</span>
              <button type="button" className="adm__pill" style={{ height: 32, display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }} onClick={exportAudit}>
                <Download size={13} /> Export JSON
              </button>
            </header>
            <div className="adm__list">
              {(data?.audit ?? []).map((a) => (
                <div key={a.id} className="adm__row adm__row--simple">
                  <div>
                    <strong>@{a.actor}</strong> <span className="adm__sub">{a.action}</span> <strong>{a.target}</strong>
                    {a.detail && <div className="adm__sub">{a.detail}</div>}
                  </div>
                  <span className="adm__sub">{new Date(a.createdAt).toLocaleString()}</span>
                </div>
              ))}
              {data && data.audit.length === 0 && <p className="adm__empty">No staff actions logged yet.</p>}
            </div>
          </>
        )}

        {section === 'security' && (
          <>
            <header className="adm__head">
              <span className="adm__eyebrow">SECURITY ALERTS</span>
            </header>
            <div className="adm__list">
              {(data?.securityAlerts ?? []).map((s, i) => (
                <div key={String(s.id ?? i)} className="adm__row adm__row--simple">
                  <div>
                    <strong>{s.reason || s.kind || 'Security event'}</strong>
                    <div className="adm__sub">{s.area || 'WAF'} · {s.ip || 'unknown IP'}{s.count ? ` · ${s.count} hits` : ''}</div>
                  </div>
                  <span className="adm__sub">{s.at ? new Date(s.at).toLocaleString() : ''}</span>
                </div>
              ))}
              {data && data.securityAlerts.length === 0 && <p className="adm__empty">No recent firewall alerts.</p>}
            </div>
          </>
        )}

        {section === 'profile' && auth.account && (
          <>
            <header className="adm__head">
              <span className="adm__eyebrow">PROFILE</span>
            </header>
            <div className="adm__card">
              <strong>{auth.account.displayName}</strong>
              <span className="adm__sub">@{auth.account.username} · role: {ROLE_LABEL[auth.account.role]}</span>
              <span className="adm__sub">Joined {fmtDate(auth.account.createdAt)}</span>
            </div>
          </>
        )}

        {section === 'roles' && (
          <>
            <header className="adm__head">
              <span className="adm__eyebrow">ROLES</span>
            </header>
            <div className="adm__roles">
              {[
                { role: 'owner' as AccountRole, desc: 'Full control (@abstract / owner). Can assign Owner/Admin roles and moderate everyone.' },
                { role: 'admin' as AccountRole, desc: 'Full Admin panel access, IP bans, notices, warnings, kicks, bans, and logs.' },
                { role: 'mod' as AccountRole, desc: 'Standard moderator badge (does not grant Admin panel access).' },
                { role: 'member' as AccountRole, desc: 'Standard Abstract account with saved Roblox history and hashed links.' },
              ].map((r) => (
                <div key={r.role} className="adm__card">
                  <div className="adm__user-line">
                    <strong>{ROLE_LABEL[r.role]}</strong>
                    <span className={`adm__pill adm__pill--${r.role}`}>
                      {(data?.members ?? []).filter((m) => m.role === r.role).length}
                    </span>
                  </div>
                  <span className="adm__sub">{r.desc}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  )
}

import { Calendar, Edit3, ShoppingBag, Smile, X } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { authActions } from '../../store/auth'
import type { ChatUser } from './api'
import { findItem, type ShopItem } from './shopData'

export function ProfilePopover({
  user,
  coins,
  equipped,
  onClose,
  onEditProfile,
  onOpenShop,
}: {
  user: ChatUser | null
  coins: number
  equipped: {
    avatar_decoration: string | null
    profile_effect: string | null
    username_color: string | null
    name_tag: string[]
  }
  onClose: () => void
  onEditProfile: () => void
  onOpenShop: () => void
}) {
  const [editingStatus, setEditingStatus] = useState(false)
  const [statusDraft, setStatusDraft] = useState(user?.customStatus ?? '')
  const [saving, setSaving] = useState(false)

  const dec = findItem(equipped.avatar_decoration)
  const fx = findItem(equipped.profile_effect)
  const col = findItem(equipped.username_color)
  const tags = equipped.name_tag.map(findItem).filter(Boolean) as ShopItem[]
  const nameStyle: CSSProperties | undefined = col
    ? col.gradient
      ? { backgroundImage: col.gradient, WebkitBackgroundClip: 'text', color: 'transparent' }
      : { color: col.value }
    : undefined

  const memberSince = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })
    : null

  async function saveStatus() {
    if (!user || saving) return
    setSaving(true)
    try {
      await authActions.updateProfile({ customStatus: statusDraft.trim() })
      setEditingStatus(false)
    } catch {}
    finally { setSaving(false) }
  }

  return (
    <div className="cp-pop" role="dialog" aria-label="Profile card">
      <div className={`cp-banner ${fx ? `shop-fx--${fx.value}` : ''}`}>
        <button type="button" className="cp-close" aria-label="Close profile card" onClick={onClose}>
          <X size={14} />
        </button>
      </div>

      <div className="cp-avatar-row">
        <span className={`shop-avatar-wrap cp-avatar-wrap ${dec ? `shop-dec--${dec.value}` : ''}`}>
          <span className="chat-avatar cp-avatar">
            {user?.avatarUrl ? <img src={user.avatarUrl} alt="" /> : (user?.displayName || user?.username || 'G').slice(0, 1).toUpperCase()}
          </span>
        </span>
      </div>

      <div className="cp-body">
        <div className="cp-identity">
          <div className="cp-name-row">
            <strong style={nameStyle}>{user?.displayName || user?.username || 'Guest'}</strong>
            {user?.role && user.role !== 'user' && <span className="shop-tag">{user.role.toUpperCase()}</span>}
            {tags.map((t) => <span key={t.id} className="shop-tag">{t.value}</span>)}
          </div>
          <span className="cp-handle">{user ? `@${user.username}` : 'Not signed in'}</span>
        </div>

        {user?.customStatus && !editingStatus && (
          <p className="cp-custom-status">{user.customStatus}</p>
        )}

        <div className="cp-section">
          <span className="cp-label">About me</span>
          <p className="cp-about">{user?.bio || (user ? 'abstract member' : 'Sign in to sync your profile, coins, and cosmetics across devices.')}</p>
        </div>

        {memberSince && (
          <div className="cp-section">
            <span className="cp-label">Member since</span>
            <p className="cp-since"><Calendar size={13} /> {memberSince}</p>
          </div>
        )}

        {user && (
          <div className="cp-section cp-wallet">
            <span className="cp-label">Balance</span>
            <p className="cp-coins">{coins.toLocaleString()} coins</p>
          </div>
        )}

        {editingStatus && user && (
          <div className="cp-status-edit">
            <input
              className="sm-field"
              placeholder="Set a custom status..."
              value={statusDraft}
              maxLength={100}
              onChange={(e) => setStatusDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void saveStatus()
                if (e.key === 'Escape') setEditingStatus(false)
              }}
              autoFocus
            />
            <button type="button" className="cp-btn cp-btn--primary" disabled={saving} onClick={saveStatus}>
              Save
            </button>
          </div>
        )}

        <div className="cp-actions">
          <button type="button" className="cp-btn cp-btn--primary" onClick={() => { onClose(); onEditProfile() }}>
            <Edit3 size={14} /> {user ? 'Edit profile' : 'Sign in'}
          </button>
          {user && (
            <button type="button" className="cp-btn" onClick={() => { setStatusDraft(user.customStatus ?? ''); setEditingStatus((v) => !v) }}>
              <Smile size={14} /> Set status
            </button>
          )}
          <button type="button" className="cp-btn" onClick={() => { onClose(); onOpenShop() }}>
            <ShoppingBag size={14} /> Shop
          </button>
        </div>
      </div>
    </div>
  )
}

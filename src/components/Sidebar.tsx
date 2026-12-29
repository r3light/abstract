import { Gamepad2, Globe, Home, MessageCircle, Monitor, Music2, Shield, Sparkles } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { isAdminAccount, useAuthStore } from '../store/auth'
import './Sidebar.css'

export type NavId = 'home' | 'browser' | 'games' | 'vms' | 'music' | 'chat' | 'ai' | 'admin'

function RobloxIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5.79 3.63c-.44-.11-.88.16-.99.6L2.04 15.27c-.11.44.16.88.6.99l11.04 2.76c.44.11.88-.16.99-.6l2.76-11.04c.11-.44-.16-.88-.6-.99L5.79 3.63Z" transform="translate(2.5 1.2)" />
      <rect x="9.6" y="9.6" width="4.8" height="4.8" rx="0.8" transform="rotate(14 12 12)" />
    </svg>
  )
}

type NavItem = {
  id: NavId
  label: string
  icon: ReactNode
}

const ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', icon: <Home size={16} strokeWidth={1.9} /> },
  { id: 'browser', label: 'Browser', icon: <Globe size={16} strokeWidth={1.9} /> },
  { id: 'games', label: 'Games', icon: <Gamepad2 size={16} strokeWidth={1.9} /> },
  { id: 'vms', label: 'VMs', icon: <Monitor size={16} strokeWidth={1.9} /> },
  { id: 'music', label: 'Music', icon: <Music2 size={16} strokeWidth={1.9} /> },
  { id: 'chat', label: 'Chat', icon: <MessageCircle size={16} strokeWidth={1.9} /> },
  { id: 'ai', label: 'AI', icon: <Sparkles size={16} strokeWidth={1.9} /> },
]

export function Sidebar({ active, onSelect }: { active: NavId; onSelect: (id: NavId) => void }) {
  const [open, setOpen] = useState(false)
  const auth = useAuthStore()
  const items = isAdminAccount(auth.account)
    ? [...ITEMS, { id: 'admin' as const, label: 'Admin', icon: <Shield size={16} strokeWidth={1.9} /> }]
    : ITEMS

  return (
    <aside
      className={`sidebar ${open ? 'sidebar--open' : ''}`}
      aria-label="Primary navigation"
      onMouseLeave={() => setOpen(false)}
    >
      <div className="sidebar__scrim" aria-hidden="true" />
      <button
        type="button"
        className={`sidebar__orb ${active === 'home' ? 'sidebar__orb--active' : ''}`}
        onPointerEnter={(event) => { if (event.pointerType === 'mouse') setOpen(true) }}
        onFocus={() => setOpen(true)}
        onClick={() => {
          if (matchMedia('(hover: none)').matches) setOpen(true)
          else onSelect('home')
        }}
        aria-label="Home and navigation"
        aria-expanded={open}
        aria-current={active === 'home' ? 'page' : undefined}
      >
        <Home size={19} strokeWidth={1.9} />
      </button>

      <nav className="sidebar__nav" aria-hidden={!open}>
        {items.map((item, index) => {
          const isActive = active === item.id
          return (
            <button
              key={item.id}
              type="button"
              className={`sidebar__pill ${item.id === 'home' ? 'sidebar__pill--home' : ''} ${isActive ? 'sidebar__pill--active' : ''}`}
              style={{ transitionDelay: open ? `${index * 30}ms` : '0ms' }}
              aria-current={isActive ? 'page' : undefined}
              tabIndex={open ? 0 : -1}
              onClick={() => {
                onSelect(item.id)
                setOpen(false)
              }}
            >
              <span className="sidebar__icon" aria-hidden="true">
                {item.icon}
              </span>
              <span className="sidebar__label">{item.label}</span>
            </button>
          )
        })}
      </nav>
    </aside>
  )
}

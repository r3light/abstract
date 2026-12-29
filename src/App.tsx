import { lazy, Suspense, useEffect, useState } from 'react'
import { AppBackground, CursorSpotlight } from './components/Backgrounds'
import { HomePage } from './components/HomePage'
import { type SettingsTab } from './components/SettingsPage'
import { Sidebar, type NavId } from './components/Sidebar'
import { StatsOverlay } from './components/StatsOverlay'
import { TopBar } from './components/TopBar'
import { TosGate } from './components/TosGate'
import { getForcedRole, isTeacherRole, type RoleAssessment } from './lib/role-categorizer'
import { isAdminAccount, useAuthStore } from './store/auth'
import { browserActions } from './store/browser'
import { ACCENTS, useV3Settings } from './store/settings'

const LAST_PAGE_KEY = 'abstract:last-page'
const VALID_PAGES = new Set<NavId>(['home', 'browser', 'games', 'vms', 'music', 'chat', 'ai', 'admin'])

function loadLastPage(): NavId {
  try {
    const saved = localStorage.getItem(LAST_PAGE_KEY) as NavId | null
    if (saved && VALID_PAGES.has(saved)) return saved
  } catch { /* ignore storage errors */ }
  return 'home'
}

const BrowserView = lazy(() => import('./components/BrowserView').then((m) => ({ default: m.BrowserView })))
const GamesView = lazy(() => import('./components/GamesView').then((m) => ({ default: m.GamesView })))
const VmsView = lazy(() => import('./components/VmsView').then((m) => ({ default: m.VmsView })))
const MusicView = lazy(() => import('./components/MusicView').then((m) => ({ default: m.MusicView })))
const ChatView = lazy(() => import('./components/v2chat/ChatView').then((m) => ({ default: m.ChatView })))
const DuckAiView = lazy(() => import('./components/DuckAiView').then((m) => ({ default: m.DuckAiView })))
const AdminView = lazy(() => import('./components/AdminView').then((m) => ({ default: m.AdminView })))
const SettingsPage = lazy(() => import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const EduTutoringPage = lazy(() => import('./components/EduTutoringPage').then((m) => ({ default: m.EduTutoringPage })))

export default function App() {
  const settings = useV3Settings()
  const auth = useAuthStore()
  const [teacherMode, setTeacherMode] = useState(() => {
    const forced = getForcedRole()
    return forced ? isTeacherRole(forced) : false
  })
  const [active, setActive] = useState<NavId>(loadLastPage)
  const [modalTab, setModalTab] = useState<SettingsTab | null>(null)
  const [topBarHidden, setTopBarHidden] = useState(false)
  const [musicQuery, setMusicQuery] = useState('')

  useEffect(() => {
    try {
      localStorage.setItem(LAST_PAGE_KEY, active)
    } catch { /* ignore storage errors */ }
  }, [active])

  useEffect(() => {
    if (active === 'admin' && auth.loaded && !isAdminAccount(auth.account)) {
      setActive('home')
    }
  }, [active, auth.loaded, auth.account])

  useEffect(() => {
    const onRole = (ev: Event) => {
      const detail = (ev as CustomEvent<RoleAssessment>).detail
      if (detail && isTeacherRole(detail.role)) setTeacherMode(true)
    }
    window.addEventListener('abstract:role-detected', onRole)
    return () => window.removeEventListener('abstract:role-detected', onRole)
  }, [])

  if (teacherMode) {
    return (
      <Suspense fallback={null}>
        <EduTutoringPage />
      </Suspense>
    )
  }

  const browserVisible = active === 'browser' && !modalTab
  const musicVisible = active === 'music' && !modalTab
  const lightMode = document.documentElement.dataset.theme === 'light'
  const reduceMotion = settings.reduceMotion || !settings.animations || settings.lowPowerMode
  const auroraColors = ACCENTS[settings.accent]?.aurora ?? ACCENTS.default.aurora

  function selectPage(page: NavId) {
    setModalTab(null)
    setActive(page)
    if (page !== 'music') setMusicQuery('')
  }

  function openInBrowser(input: string) {
    if (!input.trim()) return
    browserActions.open(input, settings.searchEngine)
    selectPage('browser')
  }

  return (
    <div className="app">
      <AppBackground
        kind={settings.background ?? 'silk'}
        colors={auroraColors}
        lightMode={lightMode}
        paused={reduceMotion}
        blur={settings.bgBlur ?? 0}
        interactive={settings.bgInteractive ?? true}
      />
      <CursorSpotlight
        enabled={
          Boolean(settings.spotlight) &&
          (settings.bgInteractive ?? true) &&
          !settings.lowPowerMode &&
          (settings.background ?? 'silk') !== 'none'
        }
      />
      {!topBarHidden && (
        <Sidebar active={active} onSelect={selectPage} />
      )}
      <TopBar
        hidden={topBarHidden}
        onToggleHidden={() => setTopBarHidden((v) => !v)}
        onOpenModal={setModalTab}
        onNavigate={selectPage}
        onOpenBrowser={openInBrowser}
        browserMode={browserVisible}
        vmPage={active === 'vms'}
        musicSearch={musicVisible ? { value: musicQuery, onChange: setMusicQuery } : undefined}
      />
      <main className={`canvas canvas--nested${topBarHidden ? ' canvas--nested-full' : ''}`}>
        <Suspense fallback={null}>
          {(browserVisible || settings.holdTabs) && (
            <div hidden={!browserVisible} className="canvas__pane">
              <BrowserView topBarHidden={topBarHidden} visible={browserVisible} />
            </div>
          )}
          {active === 'home' && <HomePage onBrowse={openInBrowser} />}
          {active === 'games' && <GamesView topBarHidden={topBarHidden} />}
          {active === 'vms' && <VmsView onOpenBrowser={openInBrowser} />}
          {active === 'music' && <MusicView topBarHidden={topBarHidden} query={musicQuery} onSearch={setMusicQuery} />}
          {active === 'chat' && <ChatView onOpenProfile={() => setModalTab('account')} />}
          {active === 'ai' && <DuckAiView topBarHidden={topBarHidden} />}
          {active === 'admin' && isAdminAccount(auth.account) && <AdminView topBarHidden={topBarHidden} />}
        </Suspense>
      </main>
      <Suspense fallback={null}>
        {modalTab && <SettingsPage initialTab={modalTab} onClose={() => setModalTab(null)} />}
      </Suspense>
      <TosGate />
      {settings.statsForNerds && <StatsOverlay />}
    </div>
  )
}

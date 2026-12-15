import { Command } from 'cmdk'
import {
  Activity, ArrowDownUp, BookOpen, ChevronRight, ChevronsUpDown, CircleHelp, Database, ExternalLink,
  FlaskConical, FolderClosed, Github, LayoutGrid, LogOut, Menu, PanelLeftClose, PanelLeftOpen,
  Plug, Plus, Search, Settings2, Waypoints,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Brand } from './common'
import { Button } from './ui/button'
import { Modal } from './ui/dialog'
import { useHealth } from '@/lib/queries'
import { useSession } from '@/lib/session'
import { readPreference, writePreference } from '@/lib/utils'

const navigation = [
  { title: 'Workspace', items: [
    { path: '/', name: 'Overview', icon: LayoutGrid },
    { path: '/memories', name: 'Memories', icon: Database },
    { path: '/projects', name: 'Projects', icon: FolderClosed },
    { path: '/checkpoints', name: 'Checkpoints', icon: Waypoints },
  ] },
  { title: 'Tools', items: [
    { path: '/connections', name: 'AI Connections', icon: Plug },
    { path: '/playground', name: 'Retrieval Playground', icon: FlaskConical },
    { path: '/transfer', name: 'Import & Export', icon: ArrowDownUp },
  ] },
  { title: 'Instance', items: [
    { path: '/health-status', name: 'System Health', icon: Activity },
    { path: '/settings', name: 'Settings', icon: Settings2 },
  ] },
]
const destinations = navigation.flatMap((group) => group.items)
const github = 'https://github.com/Silvokyda/memvault'

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  return <nav className="navigation" aria-label="Main navigation">
    {navigation.map((group) => <div key={group.title} className="nav-group">
      <div className="nav-label">{group.title}</div>
      {group.items.map(({ path, name, icon: Icon }) => (
        <NavLink key={path} to={path} end={path === '/'} title={name} onClick={onNavigate} className="nav-link" aria-label={name}>
          <Icon aria-hidden="true" size={17} /><span>{name}</span>
        </NavLink>
      ))}
    </div>)}
  </nav>
}

export function Shell({ children }: { children: ReactNode }) {
  const { instance, logout } = useSession()
  const [collapsed, setCollapsed] = useState(() => readPreference('sidebar', ['open', 'collapsed'], 'open') === 'collapsed')
  const [mobile, setMobile] = useState(false)
  const [commands, setCommands] = useState(false)
  const health = useHealth()
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const mainRef = useRef<HTMLElement>(null)
  const route = destinations.find((item) => item.path === location.pathname)
  const detail = route?.path === '/projects' ? params.get('name') : null
  const label = health.isError ? 'Health unavailable' : !health.data ? 'Checking health' :
    health.data.status === 'ok' ? 'Operational' : 'Database unavailable'
  const healthTone = health.isError || health.data?.status === 'error' ? 'bad' : health.data ? 'good' : 'unknown'

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setCommands((open) => !open)
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [])

  useEffect(() => {
    document.title = route ? `${route.name} · MemVault` : 'MemVault'
    if (mainRef.current && mainRef.current.contains(document.activeElement)) {
      mainRef.current.focus({ preventScroll: true })
    }
    window.scrollTo(0, 0)
  }, [location.pathname, route])

  function go(path: string) {
    setCommands(false)
    navigate(path)
    window.setTimeout(() => mainRef.current?.focus({ preventScroll: true }), 0)
  }

  return <div className={`shell ${collapsed ? 'shell-collapsed' : ''}`}>
    <a className="skip-link" href="#main">Skip to content</a>
    <aside className="sidebar">
      <div className="sidebar-top">
        <Link to="/" className="brand-link" aria-label="MemVault overview"><Brand /></Link>
        <Button size="icon" variant="ghost" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => {
            setCollapsed(!collapsed)
            writePreference('sidebar', collapsed ? 'open' : 'collapsed')
          }}>{collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}</Button>
      </div>
      <div className={`instance-chip ${healthTone === 'bad' ? 'bad' : ''}`} title={`${window.location.host} · ${label}`}>
        <i aria-hidden="true" /><strong className="clamp-one">{window.location.host}</strong><span>v{instance.version}</span>
      </div>
      <Navigation />
      <div className="sidebar-bottom">
        <a className="nav-link" href="/docs" target="_blank" rel="noreferrer" aria-label="Documentation" title="Documentation">
          <BookOpen size={16} /><span>Documentation</span><ExternalLink className="external" size={12} />
        </a>
        <a className="nav-link" href={github} target="_blank" rel="noreferrer" aria-label="GitHub" title="GitHub">
          <Github size={16} /><span>GitHub</span><ExternalLink className="external" size={12} />
        </a>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="breadcrumbs">
          <Button className="mobile-menu" size="icon" variant="ghost" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu /></Button>
          <Link to="/" className="breadcrumb-root">Workspace</Link><ChevronRight className="breadcrumb-divider" size={13} />
          {detail ? <><Link to="/projects">Projects</Link><ChevronRight size={13} /><span className="crumb-detail">{detail}</span></> :
            <span>{route?.name ?? 'Page'}</span>}
        </div>
        <div className="top-actions">
          <Button className="command-trigger" onClick={() => setCommands(true)} aria-label="Go to… Ctrl K, open command palette" aria-keyshortcuts="Control+K Meta+K">
            <Search /><span>Go to…</span><kbd aria-hidden="true">Ctrl K</kbd>
          </Button>
          <Link to="/health-status" className={`instance-health ${healthTone}`} title={label} aria-label={label}>
            <i aria-hidden="true" /><span>{label}</span>
          </Link>
          <Button variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={() => logout()}><LogOut /></Button>
        </div>
      </header>
      <main id="main" ref={mainRef} tabIndex={-1} className="main-content">{children}</main>
    </div>
    <Modal open={mobile} onOpenChange={setMobile} title="Navigation" className="mobile-nav">
      <Navigation onNavigate={() => setMobile(false)} />
      <div className="mobile-nav-footer">
        <a href="/docs"><BookOpen size={16} /> Documentation</a>
        <a href={github}><Github size={16} /> GitHub</a>
        <span>v{instance.version}</span>
      </div>
    </Modal>
    <Modal open={commands} onOpenChange={setCommands} title="Command palette" className="command-modal">
      <Command label="Navigate or create">
        <div className="command-input"><Search size={18} /><Command.Input placeholder="Find a page or action…" /></div>
        <Command.List className="command-list">
          <Command.Empty>No matching commands</Command.Empty>
          <Command.Group heading="Actions">
            <Command.Item onSelect={() => go('/memories?new=1')}><Plus size={16} /> New memory</Command.Item>
            <Command.Item onSelect={() => go('/checkpoints?new=1')}><Plus size={16} /> New checkpoint</Command.Item>
            <Command.Item onSelect={() => go('/?setup=1')}><CircleHelp size={16} /> Setup guide</Command.Item>
          </Command.Group>
          <Command.Group heading="Navigation">
            {destinations.map(({ path, name, icon: Icon }) => <Command.Item key={path} onSelect={() => go(path)}><Icon size={16} />{name}</Command.Item>)}
          </Command.Group>
        </Command.List>
        <div className="command-footer"><ChevronsUpDown size={14} /> Navigate <kbd>Enter</kbd> Open <kbd>Esc</kbd> Close</div>
      </Command>
    </Modal>
  </div>
}

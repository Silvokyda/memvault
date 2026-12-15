import { Command } from 'cmdk'
import { ArrowLeft, ArrowRight, ExternalLink, FileText, Github, Menu, Moon, Search, Sun } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Brand } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import type { Theme } from '@/lib/appearance'
import ApiReference, { useApiGroups, type ApiGroup } from './api-reference'
import { Method } from './components'
import { docPages } from './pages'
import './docs.css'

type Entry = { path: string; title: string; group: string; description: string }

const entries: Entry[] = docPages.flatMap((page) => page.path === 'rest-api'
  ? [page, { path: 'api-reference', title: 'API reference', group: 'Reference', description: 'Every endpoint with parameters and examples.' }]
  : [page])
const groupNames = [...new Set(entries.map((entry) => entry.group))]
const github = 'https://github.com/Silvokyda/memvault'
const href = (path: string) => (path ? `/docs/${path}` : '/docs')

function Sidebar({ current, api, onNavigate }: { current: string; api: ApiGroup[]; onNavigate?: () => void }) {
  return <nav className="docs-nav" aria-label="Documentation">
    {groupNames.map((group) => <div key={group} className="docs-nav-group">
      <p>{group}</p>
      <ul>
        {entries.filter((entry) => entry.group === group).map((entry) => <li key={entry.path}>
          <Link to={href(entry.path)} onClick={onNavigate} aria-current={entry.path === current ? 'page' : undefined}>{entry.title}</Link>
          {entry.path === 'api-reference' && current === 'api-reference' && api.length > 0 && <ul className="docs-nav-api">
            {api.map((section) => <li key={section.anchor}>
              <a href={`#${section.anchor}`} onClick={onNavigate} className="docs-nav-api-group">{section.title}</a>
              <ul>{section.operations.map((op) => <li key={op.key}>
                <a href={`#${op.anchor}`} onClick={onNavigate}><Method method={op.method} /><span>{op.title}</span></a>
              </li>)}</ul>
            </li>)}
          </ul>}
        </li>)}
      </ul>
    </div>)}
  </nav>
}

function Outline({ path }: { path: string }) {
  const [items, setItems] = useState<{ id: string; text: string; level: number }[]>([])
  const [active, setActive] = useState('')
  useEffect(() => {
    const headings = [...document.querySelectorAll<HTMLElement>('.doc-article h2[id], .doc-article > h3[id], .doc-article .doc-body > h3[id]')]
    setItems(headings.map((heading) => ({ id: heading.id, text: heading.textContent ?? '', level: heading.tagName === 'H2' ? 2 : 3 })))
    setActive(headings[0]?.id ?? '')
    const observer = new IntersectionObserver((records) => {
      const visible = records.filter((record) => record.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      if (visible[0]) setActive(visible[0].target.id)
    }, { rootMargin: '-72px 0px -65% 0px' })
    headings.forEach((heading) => observer.observe(heading))
    return () => observer.disconnect()
  }, [path])
  if (items.length < 2) return null
  return <nav className="docs-toc" aria-label="On this page">
    <p>On this page</p>
    <ul>{items.map((item) => <li key={item.id} className={item.level === 3 ? 'nested' : undefined}>
      <a href={`#${item.id}`} aria-current={item.id === active ? 'location' : undefined}>{item.text}</a>
    </li>)}</ul>
  </nav>
}

function SearchDialog({ open, onOpenChange, api }: { open: boolean; onOpenChange: (open: boolean) => void; api: ApiGroup[] }) {
  const navigate = useNavigate()
  const go = (to: string) => { onOpenChange(false); navigate(to) }
  return <Modal open={open} onOpenChange={onOpenChange} title="Search documentation" className="command-modal">
    <Command label="Search documentation">
      <div className="command-input"><Search size={17} /><Command.Input placeholder="Search pages and endpoints…" autoFocus /></div>
      <Command.List className="command-list">
        <Command.Empty>No results.</Command.Empty>
        {groupNames.map((group) => <Command.Group key={group} heading={group}>
          {entries.filter((entry) => entry.group === group).map((entry) => <Command.Item key={entry.path}
            value={`${entry.title} ${entry.description}`} onSelect={() => go(href(entry.path))}>
            <FileText size={16} /><span>{entry.title}</span><span className="command-hint">{entry.description}</span>
          </Command.Item>)}
        </Command.Group>)}
        {api.length > 0 && <Command.Group heading="Endpoints">
          {api.flatMap((section) => section.operations).map((op) => <Command.Item key={op.key}
            value={`${op.title} ${op.method} ${op.path}`} onSelect={() => go(`/docs/api-reference#${op.anchor}`)}>
            <Method method={op.method} /><span>{op.title}</span><code className="command-hint">{op.path}</code>
          </Command.Item>)}
        </Command.Group>}
      </Command.List>
    </Command>
  </Modal>
}

function NotFound() {
  return <div className="doc-article">
    <h1>Page not found</h1>
    <p className="doc-lead">This documentation page does not exist. Start from the <Link to="/docs">introduction</Link>.</p>
  </div>
}

export default function Docs({ setTheme }: { theme: Theme; setTheme: (theme: Theme) => void }) {
  const location = useLocation()
  const current = location.pathname.replace(/^\/docs\/?/, '').replace(/\/$/, '')
  const index = entries.findIndex((entry) => entry.path === current)
  const entry = entries[index]
  const page = docPages.find((item) => item.path === current)
  const isApi = current === 'api-reference'
  const api = useApiGroups()
  const [search, setSearch] = useState(false)
  const [menu, setMenu] = useState(false)
  const main = useRef<HTMLElement>(null)
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark')

  useEffect(() => {
    document.title = entry ? `${entry.title} · MemVault Docs` : 'MemVault Docs'
  }, [entry])

  useEffect(() => {
    if (location.hash) {
      const target = document.getElementById(decodeURIComponent(location.hash.slice(1)))
      if (target) { target.scrollIntoView(); return }
    }
    window.scrollTo(0, 0)
  }, [location.pathname, location.hash, api.length])

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setSearch((open) => !open)
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [])

  const neighbours = useMemo(() => index < 0 ? [] : [entries[index - 1], entries[index + 1]], [index])

  return <div className={`docs ${isApi ? 'docs-wide' : ''}`}>
    <a className="skip-link" href="#docs-content">Skip to content</a>
    <header className="docs-top">
      <div className="docs-top-left">
        <Button className="docs-menu" variant="ghost" size="icon" aria-label="Open documentation menu" onClick={() => setMenu(true)}><Menu /></Button>
        <Link to="/docs" className="docs-brand" aria-label="MemVault documentation home"><Brand /><span className="docs-badge">Docs</span></Link>
      </div>
      <Button className="command-trigger docs-search" onClick={() => setSearch(true)} aria-label="Search documentation, Ctrl K" aria-keyshortcuts="Control+K Meta+K">
        <Search /><span>Search docs…</span><kbd aria-hidden="true">Ctrl K</kbd>
      </Button>
      <nav className="docs-top-links" aria-label="Site">
        <Link to="/docs/api-reference" className="docs-top-link">API</Link>
        <a href={github} className="docs-top-link" target="_blank" rel="noreferrer"><Github size={16} /><span>GitHub</span></a>
        <Button variant="ghost" size="icon" aria-label={dark ? 'Use light theme' : 'Use dark theme'} title={dark ? 'Light theme' : 'Dark theme'}
          onClick={() => { setTheme(dark ? 'light' : 'dark'); setDark(!dark) }}>{dark ? <Sun /> : <Moon />}</Button>
        <Button asChild variant="primary" size="small"><a href="/">Open dashboard</a></Button>
      </nav>
    </header>
    <div className="docs-frame">
      <aside className="docs-sidebar"><Sidebar current={current} api={api} /></aside>
      <main id="docs-content" ref={main} tabIndex={-1} className="docs-main">
        {isApi ? <article className="doc-article api-article"><ApiReference /></article>
          : page ? <article className="doc-article" key={page.path}>
            <header className="doc-header"><p className="doc-eyebrow">{page.group}</p><h1>{page.title}</h1></header>
            <div className="doc-body">{page.body()}</div>
          </article>
            : <NotFound />}
        {index >= 0 && <nav className="doc-pager" aria-label="Previous and next pages">
          {neighbours[0] ? <Link to={href(neighbours[0].path)} className="prev"><small><ArrowLeft size={13} /> Previous</small><span>{neighbours[0].title}</span></Link> : <span />}
          {neighbours[1] && <Link to={href(neighbours[1].path)} className="next"><small>Next <ArrowRight size={13} /></small><span>{neighbours[1].title}</span></Link>}
        </nav>}
        <footer className="docs-footer">
          <span>MemVault is open source under the Apache 2.0 licence.</span>
          <a href={`${github}/issues`} target="_blank" rel="noreferrer">Report an issue <ExternalLink size={12} /></a>
        </footer>
      </main>
      {!isApi && page && <aside className="docs-aside"><Outline path={current} /></aside>}
    </div>
    <SearchDialog open={search} onOpenChange={setSearch} api={api} />
    <Modal open={menu} onOpenChange={setMenu} title="Documentation" className="mobile-nav">
      <Sidebar current={current} api={api} onNavigate={() => setMenu(false)} />
    </Modal>
  </div>
}

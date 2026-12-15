import { useQuery } from '@tanstack/react-query'
import { ChevronRight, ListFilter, Plus, Search, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Empty, Failure, Field, Loading, memoryTitle, PageTitle, Pagination, StatusChip } from '@/components/common'
import { ConflictReview, MemoryCreateDialog } from '@/components/memory-create'
import { MemoryDetail } from '@/components/memory-detail'
import { ProjectPicker } from '@/components/project-picker'
import { Button } from '@/components/ui/button'
import { kinds, modes, statuses, type Memory, type Page, type SaveResult, withQuery } from '@/lib/api'
import { useRefreshData } from '@/lib/queries'
import { useSession } from '@/lib/session'
import { dateLabel, localDateBoundary } from '@/lib/utils'

const pageSize = 25
const searchLimit = 100
const sorts = [
  ['updated_desc', 'Recently updated'], ['updated_asc', 'Least recently updated'],
  ['created_desc', 'Newest created'], ['created_asc', 'Oldest created'],
] as const
const filterKeys = ['project', 'status', 'kind', 'tags', 'date', 'from', 'through', 'mode', 'sort', 'page']
const detailMedia = '(max-width: 1039px)'

export default function Memories() {
  const { api } = useSession()
  const refresh = useRefreshData()
  const [params, setParams] = useSearchParams()
  const [filterOpen, setFilterOpen] = useState(false)
  const [replacement, setReplacement] = useState<Memory | null>(null)
  const [conflicts, setConflicts] = useState<SaveResult | null>(null)
  const [detailWidth, setDetailWidth] = useState(410)
  const detailTrigger = useRef<HTMLElement | null>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [compact, setCompact] = useState(() => matchMedia(detailMedia).matches)
  const [rawSearch, setRawSearch] = useState('')
  const project = params.get('project') ?? ''
  const status = params.get('status') ?? ''
  const kind = params.get('kind') ?? ''
  const from = params.get('from') ?? ''
  const through = params.get('through') ?? ''
  const dateField = params.get('date') === 'created' ? 'created' : 'updated'
  const dateName = dateField === 'created' ? 'Created' : 'Updated'
  const tags = params.get('tags') ?? ''
  const [criteria, setCriteria] = useState({ project: project.trim(), tags, search: '' })
  const mode = modes.find((option) => option === params.get('mode')) ?? 'hybrid'
  const sort = sorts.find(([key]) => key === params.get('sort'))?.[0] ?? 'updated_desc'
  const selected = Number(params.get('id'))
  const id = Number.isSafeInteger(selected) && selected > 0 && selected <= 2_147_483_647 ? selected : null
  const page = Math.max(1, Math.min(1_000_000, Math.floor(Number(params.get('page')) || 1)))
  const isSearching = Boolean(criteria.search && criteria.project)
  const pendingSearch = rawSearch.trim() !== criteria.search || project.trim() !== criteria.project || tags !== criteria.tags
  const filters = {
    project: criteria.project, kind, status: status === 'all' ? '' : status,
    tag: criteria.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    [`${dateField}_from`]: localDateBoundary(from), [`${dateField}_before`]: localDateBoundary(through, true),
  }
  const listPath = withQuery('/api/memories', { ...filters, page, page_size: pageSize, sort })
  const searchPath = withQuery('/api/memories/search', {
    ...filters, q: criteria.search, mode, limit: searchLimit, include_superseded: status === 'superseded' || status === 'all',
  })
  const requestedPath = isSearching ? searchPath : listPath

  useEffect(() => {
    const timer = setTimeout(() => setCriteria({ project: project.trim(), tags, search: rawSearch.trim() }), 280)
    return () => clearTimeout(timer)
  }, [project, tags, rawSearch])
  useEffect(() => {
    const media = matchMedia(detailMedia)
    const change = () => setCompact(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  const listing = useQuery({
    queryKey: ['memory-list', requestedPath],
    queryFn: async ({ signal }) => {
      if (isSearching) {
        const items = await api<Memory[]>(requestedPath, { signal })
        return { items, total: items.length }
      }
      return api<Page<Memory>>(requestedPath, { signal })
    },
    enabled: !pendingSearch && (!rawSearch.trim() || Boolean(project.trim())),
  })

  function change(values: Record<string, string>, replace = false) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace })
  }
  const filter = (key: string, value: string) => change({ [key]: value, page: '' }, true)
  function open(id: number) {
    const active = document.activeElement
    if (active instanceof HTMLElement && !active.closest('.memory-detail, [role="dialog"]')) {
      detailTrigger.current = active
    }
    change({ id: String(id) })
  }
  function close() {
    change({ id: '' }, true)
    if (!compact) requestAnimationFrame(() => {
      const trigger = detailTrigger.current?.isConnected ? detailTrigger.current : searchInput.current
      trigger?.focus({ preventScroll: true })
    })
  }
  const items = listing.data?.items ?? []
  const currentItems = isSearching ? items.slice((page - 1) * pageSize, page * pageSize) : items
  const hasFilters = Boolean(rawSearch || project || status || kind || tags || from || through)
  const advanced = Boolean(tags || from || through)
  const detailShown = id && !(compact && replacement)

  function saved(result: SaveResult) {
    setReplacement(null)
    change({ new: '', id: String(result.memory.id) }, true)
    void refresh()
    if (result.possible_conflicts.length) setConflicts(result)
  }

  return <>
    <PageTitle title="Memories" actions={<Button variant="primary" onClick={() => change({ new: '1' })}><Plus /> New memory</Button>} />
    <div className="explorer-toolbar surface">
      <div className="search-bar">
        <div className="search-input"><Search size={17} aria-hidden="true" />
          <input ref={searchInput} type="search" aria-label="Search memories" placeholder="Search memories…" maxLength={2000}
            value={rawSearch} onChange={(event) => { setRawSearch(event.target.value); filter('page', '') }} />
        </div>
        <select aria-label="Search mode" value={mode} onChange={(event) => filter('mode', event.target.value)}>
          <option value="hybrid">Hybrid</option><option value="keyword">Full-text</option><option value="vector">Vector</option>
        </select>
      </div>
      <div className="filter-bar">
        <ProjectPicker aria-label="Filter by project" placeholder="All projects" value={project} onChange={(event) => filter('project', event.target.value)} />
        <select aria-label="Filter by status" value={status} onChange={(event) => filter('status', event.target.value)}>
          <option value="">{rawSearch.trim() ? 'Verified and proposed' : 'All statuses'}</option>
          {(rawSearch.trim() || status === 'all') && <option value="all">All including history</option>}
          {statuses.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <select aria-label="Filter by kind" value={kind} onChange={(event) => filter('kind', event.target.value)}>
          <option value="">All kinds</option>
          {kinds.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <Button aria-expanded={filterOpen} onClick={() => setFilterOpen(!filterOpen)}><ListFilter /> {advanced ? 'More filters · Active' : 'More filters'}</Button>
        {hasFilters && <Button size="small" variant="ghost" onClick={() => {
          setRawSearch('')
          change(Object.fromEntries(filterKeys.map((key) => [key, ''])), true)
        }}><X /> Clear</Button>}
      </div>
      {filterOpen && <div className="advanced-filters">
        <Field label="Tags" hint="Match all comma-separated tags">
          {(id, hint) => <input id={id} aria-describedby={hint} value={tags} maxLength={5050} onChange={(event) => filter('tags', event.target.value)} />}
        </Field>
        <Field label="Date field">{(id) => <select id={id} value={dateField} onChange={(event) => filter('date', event.target.value)}>
          <option value="updated">Updated</option><option value="created">Created</option>
        </select>}</Field>
        <Field label={`${dateName} from`}>{(id) => <input id={id} type="date" value={from} max={through || undefined} onChange={(event) => filter('from', event.target.value)} />}</Field>
        <Field label={`${dateName} through`}>{(id) => <input id={id} type="date" value={through} min={from || undefined} onChange={(event) => filter('through', event.target.value)} />}</Field>
      </div>}
    </div>
    <div className={`explorer ${detailShown && !compact ? 'with-detail' : ''}`}
      style={{ '--detail-width': `${detailWidth}px` } as CSSProperties}>
      <section className="surface explorer-list" aria-label="Memory results">
        <div className="list-toolbar">
          <span role="status">{pendingSearch || listing.isFetching ? 'Updating…' :
            listing.data && !(rawSearch && !project.trim())
              ? `${listing.data.total.toLocaleString()} ${isSearching ? listing.data.total === searchLimit ? 'ranked matches (limit reached)' : 'ranked matches' : listing.data.total === 1 ? 'memory' : 'memories'}`
              : 'Memory results'}</span>
          {isSearching ? <span className="muted">Sort · Relevance</span> : <select aria-label="Sort memories" value={sort} onChange={(event) => filter('sort', event.target.value)}>
            {sorts.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>}
        </div>
        {rawSearch.trim() && !project.trim() ? <Empty title="Choose a project to search">Full-text and vector retrieval run within a project.</Empty> :
          listing.isPending || pendingSearch ? <Loading label="Loading memories…" /> :
            listing.isError ? <Failure error={listing.error} retry={() => void listing.refetch()} /> :
              <>
                {currentItems.length ? <table className={`memory-table ${id && !compact ? 'table-split' : ''}`}>
                  <thead><tr><th scope="col">Memory</th><th scope="col">Project</th><th scope="col">Status</th><th scope="col">Updated</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
                  <tbody>{currentItems.map((memory) => <tr key={memory.id} data-selected={id === memory.id || undefined}>
                    <td><button className="memory-row-title" onClick={() => open(memory.id)} aria-current={id === memory.id || undefined}>
                      <strong className="clamp-one">{memoryTitle(memory)}</strong>
                      <small><span className="mono">#{memory.id}</span><span>{memory.kind}</span><span className="row-project">{memory.project}</span></small>
                    </button></td>
                    <td><span className="clamp-one">{memory.project}</span></td>
                    <td><StatusChip status={memory.status} /></td>
                    <td><time dateTime={memory.updated_at ?? undefined}>{dateLabel(memory.updated_at)}</time></td>
                    <td><Button variant="ghost" size="icon" aria-label={`Open memory #${memory.id}`} onClick={() => open(memory.id)}><ChevronRight /></Button></td>
                  </tr>)}</tbody>
                </table> : <Empty title="No memories found" action={hasFilters ? undefined :
                  <Button onClick={() => change({ new: '1' })}><Plus /> New memory</Button>}>
                  {hasFilters ? 'Try a different query or broaden your filters.' : 'Save a memory to start a project.'}
                </Empty>}
                <Pagination page={page} size={pageSize} total={listing.data.total} onPage={(value) => change({ page: String(value) })} />
              </>}
      </section>
      {detailShown && !compact && <div className="resize-handle" role="separator" aria-label="Resize memory detail"
        aria-valuemin={320} aria-valuemax={640} aria-valuenow={detailWidth} aria-orientation="vertical" tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault()
            setDetailWidth((width) => Math.min(640, Math.max(320, width + (event.key === 'ArrowLeft' ? 16 : -16))))
          }
        }}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId) && event.buttons === 1) {
            const right = event.currentTarget.parentElement?.getBoundingClientRect().right ?? innerWidth
            setDetailWidth(Math.min(640, Math.max(320, right - event.clientX)))
          }
        }} />}
      {detailShown && id && <MemoryDetail id={id} onClose={close} onSelect={open} onReplace={setReplacement} compact={compact} />}
    </div>
    {(params.has('new') || replacement) && <MemoryCreateDialog key={replacement?.id ?? project} project={project}
      replacement={replacement ?? undefined} onSaved={saved} onClose={() => {
        setReplacement(null)
        if (params.has('new')) change({ new: '' }, true)
      }} />}
    {conflicts && <ConflictReview result={conflicts} onClose={() => setConflicts(null)} />}
  </>
}

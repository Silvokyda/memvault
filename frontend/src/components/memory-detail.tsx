import { useQuery } from '@tanstack/react-query'
import { ArrowDownRight, Archive, Check, ChevronRight, History, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CopyButton, Empty, Failure, Field, Loading, Pagination, projectHref, StatusChip } from './common'
import { Button } from './ui/button'
import { Modal } from './ui/dialog'
import { json, type Memory, type Page, type Status, withQuery } from '@/lib/api'
import { useMemory, useRefreshData } from '@/lib/queries'
import { useSession } from '@/lib/session'
import { dateLabel, excerpt } from '@/lib/utils'

export function MemoryDetail({ id, onClose, onSelect, onReplace, compact }: {
  id: number
  onClose: () => void
  onSelect: (id: number) => void
  onReplace: (memory: Memory) => void
  compact: boolean
}) {
  const memory = useMemory(id)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!compact) panel.current?.focus({ preventScroll: true })
  }, [compact, id])
  const body = memory.isPending ? <Loading label="Loading memory…" /> :
    memory.isError ? <Failure error={memory.error} retry={() => void memory.refetch()} /> :
      <DetailBody key={id} memory={memory.data} onSelect={onSelect} onReplace={onReplace} onClose={onClose} />

  if (compact) return <Modal open onOpenChange={(open) => { if (!open) onClose() }} title={`Memory #${id}`} className="mobile-detail">{body}</Modal>
  return <aside ref={panel} tabIndex={-1} className="memory-detail" aria-label={`Memory #${id} detail`}
    onKeyDown={(event) => {
      if (event.key === 'Escape' && event.currentTarget.contains(event.target as Node)) onClose()
    }}>
    <header className="detail-header"><div><span className="detail-divider" aria-hidden="true" /> Memory <span className="mono">#{id}</span></div>
      <Button size="icon" variant="ghost" onClick={onClose} aria-label="Close memory detail"><X /></Button>
    </header>
    {body}
  </aside>
}

function DetailBody({ memory, onSelect, onReplace, onClose }: {
  memory: Memory; onSelect: (id: number) => void; onReplace: (memory: Memory) => void; onClose: () => void
}) {
  const { api } = useSession()
  const refresh = useRefreshData()
  const [action, setAction] = useState<'delete' | 'supersede' | 'restore' | null>(null)
  const [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [historyPage, setHistoryPage] = useState(1)
  const replacement = useMemory(memory.superseded_by_id)
  const history = useQuery({
    queryKey: ['memory-history', memory.id, historyPage],
    queryFn: ({ signal }) => api<Page<Memory>>(withQuery('/api/memories', {
      project: memory.project, superseded_by: memory.id, page: historyPage, page_size: 5,
    }), { signal }),
  })

  async function changeStatus(status: Status, supersededBy?: number) {
    setBusy(true)
    setError(null)
    try {
      await api(`/api/memories/${memory.id}/status`, json('PATCH', { status, superseded_by: supersededBy }))
      await refresh()
      setAction(null)
    } catch (cause) { setError(cause) }
    finally { setBusy(false) }
  }

  return <div className="detail-body">
    <div className="detail-context">
      <Link to={projectHref(memory.project)}>{memory.project}</Link><ChevronRight size={13} /><span className="capitalize">{memory.kind}</span>
      <StatusChip status={memory.status} />
    </div>
    <div className="plain-text memory-content">{memory.content}</div>
    <div className="actions detail-copy"><CopyButton value={memory.content} label="Copy content" /></div>
    <dl className="property-list">
      <div><dt>Source</dt><dd>{memory.source || '—'}</dd></div>
      <div><dt>Created</dt><dd>{dateLabel(memory.created_at, true)}</dd></div>
      <div><dt>Updated</dt><dd>{dateLabel(memory.updated_at, true)}</dd></div>
      <div><dt>Tags</dt><dd>{memory.tags.length ? <span className="tags">{memory.tags.map((tag) => <span key={tag}>{tag}</span>)}</span> : '—'}</dd></div>
    </dl>
    <details className="detail-disclosure"><summary>Metadata</summary><pre className="code-block">{JSON.stringify(memory.meta, null, 2)}</pre></details>
    {(memory.status === 'superseded' || history.isError || Boolean(history.data?.total)) && <section className="relationship">
      <h3><History size={16} /> Supersession history</h3>
      {memory.status === 'superseded' && (memory.superseded_by_id ? <>
        <button className="relationship-link" onClick={() => onSelect(memory.superseded_by_id!)}>
          <ArrowDownRight size={16} /> Replacement <strong>#{memory.superseded_by_id}</strong>
          {replacement.data && <StatusChip status={replacement.data.status} />}
        </button>
        {replacement.data && <p className="muted relationship-preview">{excerpt(replacement.data.content)}</p>}
        {replacement.data?.status === 'superseded' && <p className="muted relationship-preview">This replacement was also superseded. Open it to follow the history.</p>}
        {replacement.isError && <p className="muted relationship-preview">Could not load the replacement.</p>}
      </> : <p className="muted">The replacement is unavailable. This memory remains historical.</p>)}
      {history.isError && <Failure error={history.error} retry={() => void history.refetch()} />}
      {Boolean(history.data?.total) && <>
        <h4>Memories this replaced</h4>
        {history.data?.items.map((item) => <button key={item.id} className="relationship-link" onClick={() => onSelect(item.id)}>
          <span className="mono">#{item.id}</span><span className="clamp-one">{excerpt(item.content)}</span>
        </button>)}
        {history.data!.total > 5 && <Pagination page={historyPage} size={5} total={history.data!.total} onPage={setHistoryPage} />}
      </>}
    </section>}
    <div className="detail-operations">
      <h3>Actions</h3>
      <div className="actions">
        {memory.status === 'proposed' && <Button size="small" variant="primary" disabled={busy} onClick={() => void changeStatus('verified')}><Check /> Verify memory</Button>}
        {memory.status === 'verified' && <Button size="small" disabled={busy} onClick={() => void changeStatus('proposed')}>Mark proposed</Button>}
        {memory.status === 'superseded' ? <Button size="small" disabled={busy} onClick={() => { setError(null); setAction('restore') }}>Restore status</Button> : <>
          <Button size="small" disabled={busy} onClick={() => onReplace(memory)}><Archive /> Create replacement</Button>
          <Button size="small" disabled={busy} onClick={() => { setError(null); setTarget(''); setAction('supersede') }}>Use existing replacement</Button>
        </>}
        <Button size="small" variant="ghost" className="text-danger" disabled={busy} onClick={() => { setError(null); setAction('delete') }}><Trash2 /> Delete</Button>
      </div>
      {!action && error != null && <Failure error={error} />}
    </div>
    {action && <Modal open onOpenChange={(open) => { if (!open && !busy) setAction(null) }}
      title={action === 'delete' ? `Delete memory #${memory.id}?` : action === 'restore' ? 'Restore memory status' : 'Choose a replacement'}
      description={action === 'delete'
        ? 'This permanently removes the memory. Memories it replaced remain superseded.'
        : action === 'restore' ? 'Restoring clears the link to the replacement. Both memories can then be retrieved.'
          : 'Enter an active memory ID from this project. The selected memory will replace this one.'}>
      {action === 'supersede' && <ReplacementForm memory={memory} target={target} onTarget={setTarget} />}
      {error != null && <Failure error={error} />}
      <footer className="dialog-actions">
        <Button disabled={busy} onClick={() => setAction(null)}>Cancel</Button>
        {action === 'delete' ? <Button variant="danger" disabled={busy} onClick={async () => {
          setBusy(true)
          setError(null)
          try {
            await api(`/api/memories/${memory.id}`, { method: 'DELETE' })
            void refresh()
            onClose()
          } catch (cause) { setError(cause) }
          finally { setBusy(false) }
        }}>Permanently delete</Button> : action === 'restore' ? <>
          <Button disabled={busy} onClick={() => void changeStatus('proposed')}>Restore as proposed</Button>
          <Button variant="primary" disabled={busy} onClick={() => void changeStatus('verified')}>Restore as verified</Button>
        </> : <ConfirmReplacement memory={memory} target={target} busy={busy} onConfirm={(id) => void changeStatus('superseded', id)} />}
      </footer>
    </Modal>}
  </div>
}

function replacementId(value: string) {
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) <= 2_147_483_647 && Number(value) > 0 ? Number(value) : null
}

function ReplacementForm({ memory, target, onTarget }: { memory: Memory; target: string; onTarget: (value: string) => void }) {
  const row = useMemory(replacementId(target))
  const valid = row.data && row.data.id !== memory.id && row.data.project === memory.project && row.data.status !== 'superseded'
  return <div className="form-stack">
    <Field label="Replacement memory ID">{(id) => <input id={id} value={target} inputMode="numeric" onChange={(event) => onTarget(event.target.value)} />}</Field>
    {row.isFetching && <Loading />}
    {row.isError && <Failure error={row.error} />}
    {row.data && (valid ? <div className="notice plain-text">{excerpt(row.data.content)}</div> : <Empty title="Choose a different memory">Use an active memory from {memory.project}.</Empty>)}
  </div>
}

function ConfirmReplacement({ memory, target, busy, onConfirm }: { memory: Memory; target: string; busy: boolean; onConfirm: (id: number) => void }) {
  const row = useMemory(replacementId(target))
  const id = row.data?.id
  const allowed = id && id !== memory.id && row.data?.project === memory.project && row.data?.status !== 'superseded'
  return <Button variant="primary" disabled={!allowed || busy} onClick={() => { if (allowed) onConfirm(id) }}>Confirm supersession</Button>
}

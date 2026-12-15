import { Check, ChevronLeft, ChevronRight, Copy, Database, RefreshCw, TriangleAlert } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { friendlyError, type Memory, type Status, withQuery } from '@/lib/api'
import { dateLabel, excerpt } from '@/lib/utils'

export function Brand() {
  return <div className="brand"><img src="/memvault.svg" alt="" width="32" height="32" /><span>MemVault</span></div>
}

export function PageTitle({ title, actions, children }: { title: string; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-title">
      <div><h1>{title}</h1>{children && <div className="page-description">{children}</div>}</div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  )
}

export function Section({ title, action, children, className = '' }: {
  title: string; action?: ReactNode; children: ReactNode; className?: string
}) {
  return <section className={`section ${className}`}><header className="section-header"><h2>{title}</h2>{action}</header>{children}</section>
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="loading" role="status"><span className="spinner" />{label}</div>
}

export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div className="failure" role="alert">
    <TriangleAlert size={17} aria-hidden="true" />
    <span>{friendlyError(error)}</span>
    {retry && <Button onClick={retry} size="small"><RefreshCw /> Retry</Button>}
  </div>
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty">
    <span className="empty-icon"><Database size={19} aria-hidden="true" /></span>
    <strong>{title}</strong>
    {children && <div className="muted">{children}</div>}
    {action}
  </div>
}

export function StatusChip({ status }: { status: Status }) {
  return <span className={`status status-${status}`}><i aria-hidden="true" />{status}</span>
}

export function CopyButton({ value, label = 'Copy', disabled }: { value: string; label?: string; disabled?: boolean }) {
  const [feedback, setFeedback] = useState<{ value: string; success: boolean } | null>(null)
  const success = feedback?.value === value ? feedback.success : undefined
  return <span className="copy-control">
    <Button size="small" disabled={disabled || !value} onClick={async () => {
      try {
        await navigator.clipboard.writeText(value)
        setFeedback({ value, success: true })
      } catch {
        setFeedback({ value, success: false })
      }
    }}>{success ? <Check /> : <Copy />}{success ? 'Copied' : label}</Button>
    <span aria-live="polite" className={success === false ? 'text-danger' : 'sr-only'}>
      {success === false ? 'Clipboard unavailable. Select the text to copy it.' : success ? 'Copied to clipboard' : ''}
    </span>
  </span>
}

export function Field({ label, hint, error, children }: {
  label: string; hint?: string; error?: string; children: (id: string, describedBy?: string) => ReactNode
}) {
  const id = useId()
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    {children(id, error || hint ? `${id}-note` : undefined)}
    {error ? <span id={`${id}-note`} className="text-danger" role="alert">{error}</span> :
      hint && <span id={`${id}-note`} className="muted">{hint}</span>}
  </div>
}

export function Pagination({ page, size, total, onPage }: {
  page: number; size: number; total: number; onPage: (page: number) => void
}) {
  const start = (page - 1) * size + 1
  return <nav className="pagination" aria-label="Pagination">
    <span>{total && start <= total ? `${start}–${Math.min(page * size, total)} of ${total.toLocaleString()}` : `${total.toLocaleString()} results`}</span>
    <div className="actions">
      <Button size="icon" aria-label="Previous page" disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft /></Button>
      <Button size="icon" aria-label="Next page" disabled={page * size >= total} onClick={() => onPage(page + 1)}><ChevronRight /></Button>
    </div>
  </nav>
}

export const memoryHref = (id: number) => withQuery('/memories', { id })
export const projectHref = (project: string) => withQuery('/projects', { name: project })
export const memoryTitle = (memory: Memory) => excerpt(
  memory.kind === 'checkpoint' && typeof memory.meta.goal === 'string' ? memory.meta.goal : memory.content,
)

export function MemoryRows({ items, empty }: { items: Memory[]; empty: string }) {
  if (!items.length) return <p className="section-empty">{empty}</p>
  return <ul className="stripped-list">
    {items.map((item) => <li key={item.id}>
      <Link to={memoryHref(item.id)} className="linked-row">
        <div><strong className="clamp-one">{memoryTitle(item)}</strong><small>{item.project} · {item.kind}</small></div>
        <StatusChip status={item.status} />
        <time dateTime={item.updated_at ?? undefined}>{dateLabel(item.updated_at)}</time>
      </Link>
    </li>)}
  </ul>
}

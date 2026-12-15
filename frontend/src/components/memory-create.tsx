import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Failure, Field, Loading, StatusChip } from './common'
import { ProjectPicker } from './project-picker'
import { Button } from './ui/button'
import { Modal } from './ui/dialog'
import { json, kinds, type Memory, type SaveResult } from '@/lib/api'
import { useRefreshData } from '@/lib/queries'
import { useSession } from '@/lib/session'

const objectString = z.string().superRefine((value, context) => {
  if (!value.trim()) return
  try {
    const data: unknown = JSON.parse(value)
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error()
  } catch {
    context.addIssue({ code: 'custom', message: 'Enter a JSON object' })
  }
})

const memoryForm = z.object({
  project: z.string().trim().min(1, 'Enter a project').max(200),
  content: z.string().trim().min(1, 'Enter memory content').max(20_000),
  kind: z.enum(kinds),
  status: z.enum(['verified', 'proposed']),
  source: z.string().trim().max(200),
  tags: z.string().refine((value) => {
    const tags = value.split(',').map((tag) => tag.trim()).filter(Boolean)
    return tags.length <= 50 && tags.every((tag) => tag.length <= 100)
  }, 'Enter up to 50 tags of 100 characters each'),
  meta: objectString.max(20_000),
})

export function MemoryCreateDialog({ project, replacement, onClose, onSaved }: {
  project?: string
  replacement?: Memory
  onClose: () => void
  onSaved: (result: SaveResult) => void
}) {
  const { api } = useSession()
  const [error, setError] = useState<unknown>(null)
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.input<typeof memoryForm>>({
    resolver: zodResolver(memoryForm),
    defaultValues: {
      project: replacement?.project ?? project ?? '', content: '', kind: replacement?.kind ?? 'fact', status: 'verified',
      source: '', tags: replacement?.tags.join(', ') ?? '', meta: '',
    },
  })

  return <Modal open onOpenChange={(open) => { if (!open && !isSubmitting) onClose() }}
    title={replacement ? `Replace memory #${replacement.id}` : 'New memory'}
    description={replacement ? 'Saving creates a new memory and keeps the original as superseded history.' : undefined}>
    <form className="form-stack" onSubmit={handleSubmit(async (values) => {
      setError(null)
      try {
        onSaved(await api<SaveResult>('/api/memories', json('POST', {
          ...values, source: values.source || null, tags: values.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
          meta: values.meta.trim() ? JSON.parse(values.meta) : {}, supersedes: replacement ? [replacement.id] : [],
        })))
      } catch (cause) { setError(cause) }
    })}>
      <Field label="Project" error={errors.project?.message}>
        {(id, hint) => <ProjectPicker {...register('project')} id={id} aria-describedby={hint} readOnly={Boolean(replacement)} placeholder="Choose or enter a project" />}
      </Field>
      <Field label="Content" error={errors.content?.message}>
        {(id, hint) => <textarea {...register('content')} id={id} aria-describedby={hint} rows={5} maxLength={20_000} />}
      </Field>
      <div className="form-columns">
        <Field label="Kind">{(id) => <select {...register('kind')} id={id}>
          {kinds.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
        </select>}</Field>
        <Field label="Status">{(id) => <select {...register('status')} id={id}>
          <option value="verified">Verified</option><option value="proposed">Proposed</option>
        </select>}</Field>
      </div>
      <div className="form-columns">
        <Field label="Source" error={errors.source?.message}>
          {(id, hint) => <input {...register('source')} id={id} aria-describedby={hint} maxLength={200} placeholder="Optional" />}
        </Field>
        <Field label="Tags" error={errors.tags?.message}>
          {(id, hint) => <input {...register('tags')} id={id} aria-describedby={hint} placeholder="Separate with commas" />}
        </Field>
      </div>
      <details className="form-details"><summary>Metadata</summary>
        <Field label="Metadata JSON" error={errors.meta?.message}>
          {(id, hint) => <textarea {...register('meta')} id={id} aria-describedby={hint} className="mono" rows={3} placeholder="{}" maxLength={20_000} />}
        </Field>
      </details>
      {error != null && <Failure error={error} />}
      <footer className="dialog-actions">
        <Button onClick={onClose} disabled={isSubmitting}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : replacement ? 'Save replacement' : 'Save memory'}</Button>
      </footer>
    </form>
  </Modal>
}

export function ConflictReview({ result, onClose }: { result: SaveResult; onClose: () => void }) {
  const { api } = useSession()
  const refresh = useRefreshData()
  const [resolved, setResolved] = useState<number[]>([])
  const [candidate, setCandidate] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  return <Modal open onOpenChange={(open) => { if (!open && !busy) onClose() }} title="Review possible conflicts"
    description={`Memory #${result.memory.id} was saved. Similar memories stay current unless you choose to supersede them.`}>
    <div className="conflicts">
      <div className="conflict-new"><small>New memory #{result.memory.id}</small><div className="plain-text">{result.memory.content}</div></div>
      {result.possible_conflicts.map((item) => <article key={item.id} className="conflict">
        <div className="spread"><strong>Memory #{item.id}</strong><StatusChip status={resolved.includes(item.id) ? 'superseded' : item.status} /></div>
        <p className="plain-text">{item.content}</p>
        {item.source && <p className="muted conflict-source">Source · {item.source}</p>}
        {!resolved.includes(item.id) && <div className="actions">
          {candidate === item.id ? <>
            <Button size="small" disabled={busy} onClick={() => setCandidate(null)}>Cancel</Button>
            <Button size="small" variant="primary" disabled={busy} onClick={async () => {
              setBusy(true)
              setError(null)
              try {
                await api(`/api/memories/${item.id}/status`, json('PATCH', { status: 'superseded', superseded_by: result.memory.id }))
                setResolved((ids) => [...ids, item.id])
                setCandidate(null)
                void refresh()
              } catch (cause) { setError(cause) }
              finally { setBusy(false) }
            }}>Confirm supersession</Button>
          </> : <Button size="small" disabled={busy} onClick={() => { setError(null); setCandidate(item.id) }}>Use new memory as replacement</Button>}
        </div>}
      </article>)}
    </div>
    {busy && <Loading label="Updating memory…" />}
    {error != null && <Failure error={error} />}
    <footer className="dialog-actions"><Button onClick={onClose} disabled={busy}>Done</Button></footer>
  </Modal>
}

import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { CopyButton, Empty, Failure, Field, Loading, memoryHref, memoryTitle, PageTitle, Pagination, projectHref, Section, StatusChip } from '@/components/common'
import { ProjectPicker } from '@/components/project-picker'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { json, type Memory, type Page, withQuery } from '@/lib/api'
import { useMemory, useProjects, useRefreshData } from '@/lib/queries'
import { useSession } from '@/lib/session'
import { dateLabel, lineItems } from '@/lib/utils'

const checkpointSections = [
  ['done', 'Completed work'], ['next_steps', 'Next steps'], ['decisions', 'Decisions'],
  ['open_questions', 'Open questions'], ['files', 'Relevant files'],
] as const

export default function Checkpoints() {
  const { api } = useSession()
  const refresh = useRefreshData()
  const [params, setParams] = useSearchParams()
  const project = params.get('project') ?? ''
  const rawId = Number(params.get('id'))
  const id = Number.isSafeInteger(rawId) && rawId > 0 && rawId <= 2_147_483_647 ? rawId : null
  const [page, setPage] = useState(1)
  const [mobile, setMobile] = useState(() => matchMedia('(max-width: 760px)').matches)
  const [openMobileDetail, setOpenMobileDetail] = useState(Boolean(id))
  const listPath = withQuery('/api/memories', { project, kind: 'checkpoint', sort: 'created_desc', page, page_size: 15 })
  const list = useQuery({
    queryKey: ['checkpoint-list', listPath], queryFn: ({ signal }) => api<Page<Memory>>(listPath, { signal }),
  })
  const summary = useProjects({ project }, Boolean(project))
  const latest = summary.data?.items[0]?.latest_checkpoint
  const selected = id ?? list.data?.items[0]?.id ?? null
  const detail = useMemory(selected)

  useEffect(() => {
    const media = matchMedia('(max-width: 760px)')
    const change = () => setMobile(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  function navigate(values: Record<string, string>, replace = false) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace })
  }
  function select(id: number) {
    setOpenMobileDetail(true)
    navigate({ id: String(id) })
  }

  const detailBody = selected ? detail.isPending ? <Loading /> :
    detail.isError ? <Failure error={detail.error} retry={() => void detail.refetch()} /> :
      detail.data.kind !== 'checkpoint' ? <Empty title="Checkpoint not found" /> : <CheckpointDetail memory={detail.data} /> :
    <Empty title="Select a checkpoint">Saved handoffs appear here.</Empty>

  return <>
    <PageTitle title="Checkpoints" actions={<Button variant="primary" onClick={() => navigate({ new: '1' })}><Plus /> New checkpoint</Button>} />
    <div className="surface checkpoint-toolbar">
      <ProjectPicker aria-label="Filter by project" placeholder="All projects" value={project} onChange={(event) => {
        setPage(1)
        setOpenMobileDetail(false)
        navigate({ project: event.target.value, id: '' }, true)
      }} />
      {project && <Button disabled={!latest || summary.isFetching} onClick={() => { if (latest) select(latest.id) }}>Open latest checkpoint <ArrowRight /></Button>}
      {project && summary.isSuccess && !latest && <span className="muted">No verified checkpoint</span>}
      {project && summary.isError && <Failure error={summary.error} retry={() => void summary.refetch()} />}
    </div>
    <div className="checkpoint-layout">
      <Section title="Saved handoffs">
        {list.isPending ? <Loading /> : list.isError ? <Failure error={list.error} retry={() => void list.refetch()} /> :
          <>
            {list.data.items.length ? <ul className="stripped-list checkpoint-list">
              {list.data.items.map((item) => <li key={item.id}>
                <button aria-current={selected === item.id || undefined} className="linked-row" onClick={() => select(item.id)}>
                  <div><strong className="clamp-one">{memoryTitle(item)}</strong><small>{item.project} · {dateLabel(item.created_at)}</small></div>
                  <StatusChip status={item.status} />
                </button>
              </li>)}
            </ul> : <Empty title="No checkpoints found" />}
            <Pagination page={page} size={list.data.page_size} total={list.data.total} onPage={setPage} />
          </>}
      </Section>
      {!mobile && <Section title={selected ? `Checkpoint #${selected}` : 'Checkpoint'}>{detailBody}</Section>}
    </div>
    {mobile && openMobileDetail && selected && <Modal open onOpenChange={setOpenMobileDetail} className="mobile-detail" title={`Checkpoint #${selected}`}>{detailBody}</Modal>}
    {params.has('new') && <CheckpointForm project={project} onClose={() => navigate({ new: '' }, true)} onSave={(item) => {
      void refresh()
      setOpenMobileDetail(true)
      navigate({ new: '', id: String(item.id), project: item.project }, true)
    }} />}
  </>
}

function CheckpointDetail({ memory }: { memory: Memory }) {
  const goal = typeof memory.meta.goal === 'string' ? memory.meta.goal : null
  return <article className="checkpoint-detail">
    <div className="spread">
      <Link to={projectHref(memory.project)}>{memory.project}</Link>
      <div className="actions"><StatusChip status={memory.status} /><CopyButton value={memory.content} label="Copy checkpoint" /></div>
    </div>
    <dl className="property-list">
      <div><dt>Created</dt><dd>{dateLabel(memory.created_at, true)}</dd></div>
      <div><dt>Source</dt><dd>{memory.source || '—'}</dd></div>
      {memory.superseded_by_id && <div><dt>Replacement</dt><dd><Link to={withQuery('/checkpoints', { id: memory.superseded_by_id, project: memory.project })}>#{memory.superseded_by_id}</Link></dd></div>}
    </dl>
    {goal ? <><div className="handoff-part"><h3>Goal</h3><div className="plain-text">{goal}</div></div>
      {checkpointSections.map(([key, title]) => {
        const values = memory.meta[key]
        const items = Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : []
        return items.length > 0 && <div key={key} className="handoff-part"><h3>{title}</h3>
          <ul>{items.map((value, index) => <li key={index} className={key === 'files' ? 'mono' : undefined}>{value}</li>)}</ul>
        </div>
      })}
    </> : <pre className="plain-text">{memory.content}</pre>}
    <div className="actions">
      <Button asChild size="small"><Link to={memoryHref(memory.id)}>Open in Memories <ArrowRight /></Link></Button>
    </div>
  </article>
}

const formSchema = z.object({
  project: z.string().trim().min(1, 'Enter a project').max(200),
  goal: z.string().trim().min(1, 'Enter the goal').max(19_900),
  source: z.string().trim().max(200),
  done: z.string().max(19_900), next_steps: z.string().max(19_900), decisions: z.string().max(19_900),
  open_questions: z.string().max(19_900), files: z.string().max(19_900),
})

function CheckpointForm({ project, onSave, onClose }: { project: string; onSave: (memory: Memory) => void; onClose: () => void }) {
  const { api } = useSession()
  const [error, setError] = useState<unknown>(null)
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.input<typeof formSchema>>({
    resolver: zodResolver(formSchema), defaultValues: { project, goal: '', source: '', done: '', next_steps: '', decisions: '', open_questions: '', files: '' },
  })
  return <Modal open onOpenChange={(open) => { if (!open && !isSubmitting) onClose() }} title="New checkpoint"
    description="Saving supersedes the project’s previous active checkpoint and keeps it in history. Enter one item per line in each section.">
    <form className="form-stack" onSubmit={handleSubmit(async ({ project, goal, source, ...sections }) => {
      setError(null)
      try {
        const items = Object.fromEntries(Object.entries(sections).map(([key, value]) => [key, lineItems(value)]))
        onSave(await api<Memory>(withQuery('/api/project-checkpoints', { project }), json('POST', { goal, source: source || null, ...items })))
      } catch (cause) { setError(cause) }
    })}>
      <Field label="Project" error={errors.project?.message}>{(id, hint) => <ProjectPicker id={id} aria-describedby={hint} {...register('project')} placeholder="Choose or enter a project" />}</Field>
      <Field label="Goal" error={errors.goal?.message}>{(id, hint) => <textarea id={id} aria-describedby={hint} rows={2} {...register('goal')} />}</Field>
      {checkpointSections.map(([key, title]) => <Field key={key} label={title} error={errors[key]?.message}>
        {(id, hint) => <textarea id={id} aria-describedby={hint} rows={2} {...register(key)} />}
      </Field>)}
      <Field label="Source" error={errors.source?.message}>{(id, hint) => <input id={id} aria-describedby={hint} {...register('source')} placeholder="Optional" />}</Field>
      {error != null && <Failure error={error} />}
      <footer className="dialog-actions"><Button onClick={onClose} disabled={isSubmitting}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Save checkpoint'}</Button>
      </footer>
    </form>
  </Modal>
}

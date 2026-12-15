import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowDownToLine, ArrowRight, FolderClosed, Plus, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CopyButton, Empty, Failure, Field, Loading, MemoryRows, PageTitle, Pagination, projectHref, Section } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { downloadBackup, type Memory, type Page, type Project, withQuery } from '@/lib/api'
import { useProjects, useRefreshData } from '@/lib/queries'
import { useSession } from '@/lib/session'
import { dateLabel } from '@/lib/utils'

export default function Projects() {
  const [params, setParams] = useSearchParams()
  const project = params.get('name')
  const [page, setPage] = useState(1)
  const list = useProjects({ page }, !project)

  if (project) return <ProjectDetail key={project} name={project} onDelete={() => setParams({})} />
  return <>
    <PageTitle title="Projects" actions={<Button asChild variant="primary"><Link to="/memories?new=1"><Plus /> New project memory</Link></Button>} />
    <section className="surface" aria-label="Projects list">
      {list.isPending ? <Loading label="Loading projects…" /> : list.isError ? <Failure error={list.error} retry={() => void list.refetch()} /> :
        <>
          {list.data.items.length ? <table className="project-table">
            <thead><tr><th scope="col">Project</th><th scope="col">Memories</th><th scope="col">Status breakdown</th><th scope="col">Latest checkpoint</th><th scope="col">Last activity</th></tr></thead>
            <tbody>{list.data.items.map((row) => <tr key={row.project}>
              <td><Link to={projectHref(row.project)} className="project-link"><FolderClosed size={17} /> <strong>{row.project}</strong></Link></td>
              <td>{row.memories}</td>
              <td><div className="project-counts"><span className="text-good">{row.verified} verified</span><span className="text-warn">{row.proposed} proposed</span><span>{row.superseded} superseded</span></div></td>
              <td>{row.latest_checkpoint ? <Link to={withQuery('/checkpoints', { project: row.project, id: row.latest_checkpoint.id })}>{dateLabel(row.latest_checkpoint.created_at)}</Link> : '—'}</td>
              <td>{dateLabel(row.last_activity)}</td>
            </tr>)}</tbody>
          </table> : <Empty title="No projects yet">Projects appear when you save a memory or checkpoint.</Empty>}
          <Pagination page={page} size={list.data.page_size} total={list.data.total} onPage={setPage} />
        </>}
    </section>
  </>
}

function ProjectDetail({ name, onDelete }: { name: string; onDelete: () => void }) {
  const { api } = useSession()
  const summary = useProjects({ project: name })
  const project = summary.data?.items[0]
  const recent = useQuery({
    queryKey: ['project-memories', name],
    queryFn: ({ signal }) => api<Page<Memory>>(withQuery('/api/memories', { project: name, page_size: 8 }), { signal }),
    enabled: Boolean(project),
  })
  const context = useQuery({
    queryKey: ['project-context', name],
    queryFn: ({ signal }) => api<{ context: string }>(withQuery('/api/project-context', { project: name }), { signal }),
    enabled: Boolean(project),
  })
  const [deleting, setDeleting] = useState(false)
  if (summary.isPending) return <><PageTitle title={name} /><Loading label="Loading project…" /></>
  if (summary.isError) return <><PageTitle title={name} /><Failure error={summary.error} retry={() => void summary.refetch()} /></>
  if (!project) return <><PageTitle title={name} /><Empty title="Project has no memories"
    action={<Button asChild><Link to={withQuery('/memories', { project: name, new: 1 })}>New memory</Link></Button>} /></>

  return <>
    <PageTitle title={project.project} actions={<>
      <Button asChild><Link to={withQuery('/transfer', { project: project.project })}><Upload /> Import & export</Link></Button>
      <Button asChild variant="primary"><Link to={withQuery('/memories', { project: project.project, new: 1 })}><Plus /> New memory</Link></Button>
    </>} />
    <dl className="stats-strip project-stats">
      <div><dt>Memories</dt><dd>{project.memories}</dd></div>
      <div><dt>Verified</dt><dd className="text-good">{project.verified}</dd></div>
      <div><dt>Proposed</dt><dd className="text-warn">{project.proposed}</dd></div>
      <div><dt>Superseded</dt><dd>{project.superseded}</dd></div>
    </dl>
    <div className="project-summary">
      <div><span className="muted">Last activity</span><strong>{dateLabel(project.last_activity, true)}</strong></div>
      <div><span className="muted">Latest checkpoint</span>{project.latest_checkpoint ? <Link to={withQuery('/checkpoints', {
        project: project.project, id: project.latest_checkpoint.id,
      })}>#{project.latest_checkpoint.id} · {dateLabel(project.latest_checkpoint.created_at)}</Link> : <span>—</span>}</div>
      <Button asChild size="small"><Link to={withQuery('/checkpoints', { project: project.project, new: 1 })}><Plus /> New checkpoint</Link></Button>
    </div>
    <div className="project-detail-grid">
      <Section title="Project memories" action={<Link className="section-link" to={withQuery('/memories', { project: project.project })}>Open explorer <ArrowRight size={14} /></Link>}>
        {recent.isPending ? <Loading /> : recent.isError ? <Failure error={recent.error} retry={() => void recent.refetch()} /> :
          <MemoryRows items={recent.data.items} empty="No memories in this project." />}
      </Section>
      <Section title="Compiled context" action={context.data && <CopyButton value={context.data.context} />}>
        {context.isPending ? <Loading /> : context.isError ? <Failure error={context.error} retry={() => void context.refetch()} /> :
          <pre className="context-preview">{context.data.context}</pre>}
      </Section>
    </div>
    <section className="danger-row">
      <div><h2>Delete project</h2><p>Remove all memories and checkpoints in this project.</p></div>
      <Button className="text-danger" onClick={() => setDeleting(true)}><Trash2 /> Delete project</Button>
    </section>
    {deleting && <DeleteProject project={project} onClose={() => setDeleting(false)} onDelete={onDelete} />}
  </>
}

function DeleteProject({ project, onClose, onDelete }: { project: Project; onClose: () => void; onDelete: () => void }) {
  const { api } = useSession()
  const refresh = useRefreshData()
  const [name, setName] = useState('')
  const backup = useMutation({ mutationFn: () => downloadBackup(api, project.project) })
  const deleted = useMutation({
    mutationFn: () => api(withQuery('/api/project', { project: project.project, confirm: name }), { method: 'DELETE' }),
    onSuccess: () => { void refresh(); onDelete() },
  })
  return <Modal open onOpenChange={(open) => { if (!open && !deleted.isPending) onClose() }} title="Permanently delete project?"
    description={`This removes all ${project.memories} records in “${project.project}”. Export the project first if you need a backup.`}>
    <div className="form-stack">
      <div><Button onClick={() => backup.mutate()} disabled={backup.isPending || deleted.isPending}><ArrowDownToLine /> {backup.isPending ? 'Exporting…' : 'Export project JSON'}</Button></div>
      {backup.isError && <Failure error={backup.error} />}
      <Field label="Type the project name to confirm">
        {(id) => <input id={id} value={name} autoComplete="off" onChange={(event) => setName(event.target.value)} />}
      </Field>
      {deleted.isError && <Failure error={deleted.error} />}
    </div>
    <footer className="dialog-actions">
      <Button disabled={deleted.isPending} onClick={onClose}>Cancel</Button>
      <Button variant="danger" disabled={name !== project.project || deleted.isPending || backup.isPending} onClick={() => deleted.mutate()}>Permanently delete project</Button>
    </footer>
  </Modal>
}

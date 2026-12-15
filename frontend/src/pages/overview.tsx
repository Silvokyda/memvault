import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, FolderClosed, Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Empty, Failure, Loading, MemoryRows, memoryTitle, PageTitle, projectHref, Section } from '@/components/common'
import { SetupGuide } from '@/components/setup-guide'
import { Button } from '@/components/ui/button'
import { type Counts, type Memory, type Overview as OverviewData, withQuery } from '@/lib/api'
import { useSession } from '@/lib/session'
import { dateLabel } from '@/lib/utils'

const parts = ['verified', 'proposed', 'superseded'] as const

function Composition({ counts, label }: { counts: Counts; label: string }) {
  const total = Math.max(counts.memories, 1)
  return <div className="composition-bar" role="img" aria-label={label}>
    {parts.map((part) => counts[part] > 0 && <span key={part} className={`bar-${part}`} style={{ width: `${(counts[part] / total) * 100}%` }} />)}
  </div>
}

function LatestCheckpoint({ memory }: { memory: Memory | undefined }) {
  if (!memory) return <p className="section-empty">No verified checkpoints yet. AI clients save one with the checkpoint tool.</p>
  const next = Array.isArray(memory.meta.next_steps) ? memory.meta.next_steps.filter((item): item is string => typeof item === 'string') : []
  return <Link className="checkpoint-card" to={withQuery('/checkpoints', { project: memory.project, id: memory.id })}>
    <small>{memory.project} · {dateLabel(memory.created_at)}</small>
    <strong>{memoryTitle(memory)}</strong>
    {next.length > 0 && <div>
      <h3>Next steps</h3>
      <ul>{next.slice(0, 3).map((item) => <li key={item}>{item}</li>)}</ul>
    </div>}
  </Link>
}

export default function Overview() {
  const { api } = useSession()
  const [params, setParams] = useSearchParams()
  const query = useQuery({
    queryKey: ['overview'], queryFn: ({ signal }) => api<OverviewData>('/api/overview', { signal }),
  })
  const data = query.data
  const metrics = data && [
    { name: 'Memories', value: data.memories, link: '/memories' },
    { name: 'Needs review', value: data.proposed, link: '/memories?status=proposed', tone: data.proposed ? 'text-warn' : undefined },
    { name: 'Projects', value: data.projects, link: '/projects' },
  ]
  return <>
    <PageTitle title="Overview" actions={<>
      <Button onClick={() => setParams({ setup: '1' })}>Setup guide</Button>
      <Button asChild variant="primary"><Link to="/memories?new=1"><Plus /> New memory</Link></Button>
    </>} />
    {params.has('setup') && <SetupGuide onClose={() => setParams({})} />}
    {query.isPending && <Loading label="Loading overview…" />}
    {query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {data && metrics && <>
      <section className="surface overview-metrics" aria-label="Memory totals">
        <dl className="metrics">
          {metrics.map((metric) => <div key={metric.name}>
            <dt><Link to={metric.link}>{metric.name} <ArrowUpRight size={13} /></Link></dt>
            <dd className={metric.tone}>{metric.value.toLocaleString()}</dd>
          </div>)}
        </dl>
        {data.memories > 0 && <div className="composition">
          <Composition counts={data} label={`${data.verified} verified, ${data.proposed} proposed, ${data.superseded} superseded`} />
          <div className="composition-legend">
            {parts.map((part) => <span key={part}><i className={`bar-${part}`} aria-hidden="true" />
              <Link to={`/memories?status=${part}`} className="muted">{part[0].toUpperCase() + part.slice(1)}</Link>
              <strong>{data[part].toLocaleString()}</strong></span>)}
          </div>
        </div>}
      </section>
      {data.memories === 0 && !params.has('setup') && <div className="surface overview-empty">
        <Empty title="No memories yet" action={<Button asChild variant="primary"><Link to="/memories?new=1"><Plus /> Save a memory</Link></Button>}>
          Your first memory creates a project. Connected AI clients save memories as they work.
        </Empty>
      </div>}
      {data.memories > 0 && <div className="overview-grid">
        <Section className="span-8" title="Recently updated" action={<Link className="section-link" to="/memories">All memories <ArrowRight size={14} /></Link>}>
          <MemoryRows items={data.recent} empty="No memories have been saved." />
        </Section>
        <div className="span-4 overview-side">
          <Section title="Review queue" action={<Link className="section-link" to="/memories?status=proposed">Review <ArrowRight size={14} /></Link>}>
            {data.proposed_recent.length ? <ul className="stripped-list overview-checkpoints">
              {data.proposed_recent.map((memory) => <li key={memory.id}>
                <Link className="linked-row" to={withQuery('/memories', { id: memory.id })}>
                  <div><strong className="clamp-one">{memoryTitle(memory)}</strong><small>{memory.project} · {memory.kind}</small></div>
                  <time dateTime={memory.updated_at ?? undefined}>{dateLabel(memory.updated_at)}</time>
                </Link>
              </li>)}
            </ul> : <p className="section-empty">Nothing waiting for review. Proposed memories appear here.</p>}
          </Section>
          <Section title="Latest checkpoint" action={<Link className="section-link" to="/checkpoints">All <ArrowRight size={14} /></Link>}>
            <LatestCheckpoint memory={data.checkpoints[0]} />
          </Section>
        </div>
        <Section className="span-12" title="Projects" action={<Link className="section-link" to="/projects">All projects <ArrowRight size={14} /></Link>}>
          <table className="project-overview-table">
            <thead><tr><th>Project</th><th>Memories</th><th>Status</th><th>Latest checkpoint</th><th>Last activity</th></tr></thead>
            <tbody>
              {data.project_activity.map((project) => <tr key={project.project}>
                <td><Link to={projectHref(project.project)}><FolderClosed size={16} aria-hidden="true" /><span className="clamp-one">{project.project}</span></Link></td>
                <td>{project.memories.toLocaleString()}</td>
                <td><Composition counts={project} label={`${project.verified} verified, ${project.proposed} proposed, ${project.superseded} superseded`} /></td>
                <td>{project.latest_checkpoint ? dateLabel(project.latest_checkpoint.created_at) : '—'}</td>
                <td>{dateLabel(project.last_activity)}</td>
              </tr>)}
            </tbody>
          </table>
        </Section>
      </div>}
    </>}
  </>
}

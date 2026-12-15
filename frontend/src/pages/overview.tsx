import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Database, FolderClosed, Plus, Server } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { Empty, Failure, Loading, MemoryRows, memoryTitle, PageTitle, projectHref, Section } from '@/components/common'
import { SetupGuide } from '@/components/setup-guide'
import { Button } from '@/components/ui/button'
import { type Overview as OverviewData, withQuery } from '@/lib/api'
import { useHealth } from '@/lib/queries'
import { useSession } from '@/lib/session'
import { dateLabel } from '@/lib/utils'

export default function Overview() {
  const { api } = useSession()
  const health = useHealth()
  const [params, setParams] = useSearchParams()
  const query = useQuery({
    queryKey: ['overview'], queryFn: ({ signal }) => api<OverviewData>('/api/overview', { signal }),
  })
  const data = query.data
  const stats = [
    { name: 'Memories', value: data?.memories, link: '/memories' },
    { name: 'Verified', value: data?.verified, link: '/memories?status=verified', tone: 'text-good' },
    { name: 'Proposed', value: data?.proposed, link: '/memories?status=proposed', tone: 'text-warn' },
    { name: 'Superseded', value: data?.superseded, link: '/memories?status=superseded' },
    { name: 'Projects', value: data?.projects, link: '/projects' },
  ]
  const instanceHealth = <Section title="Instance health" action={<Link className="section-link" to="/health-status">System health <ArrowRight size={14} /></Link>}>
    <div className="overview-health-items">
      <div><Server size={17} /><strong>Server</strong><span className={health.isError ? 'text-danger' : health.data ? 'text-good' : 'muted'}>{health.isError ? 'Unavailable' : health.data ? 'Reachable' : 'Checking…'}</span></div>
      <div><Database size={17} /><strong>Database</strong><span className={health.isError ? 'muted' : health.data?.status === 'ok' ? 'text-good' : health.data ? 'text-danger' : 'muted'}>
        {health.isError ? 'Unknown' : health.data?.status === 'ok' ? 'Available' : health.data ? 'Unreachable' : 'Checking…'}
      </span></div>
    </div>
  </Section>
  return <>
    <PageTitle title="Overview" actions={<>
      <Button onClick={() => setParams({ setup: '1' })}>Setup guide</Button>
      <Button asChild variant="primary"><Link to="/memories?new=1"><Plus /> New memory</Link></Button>
    </>} />
    {params.has('setup') && <SetupGuide onClose={() => setParams({})} />}
    {query.isPending && <Loading label="Loading overview…" />}
    {query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
    {data && <>
      <dl className="stats-strip">
        {stats.map((stat) => <div key={stat.name}>
          <dt><Link to={stat.link}>{stat.name} <ArrowRight size={13} /></Link></dt>
          <dd className={stat.tone}>{stat.value?.toLocaleString()}</dd>
        </div>)}
      </dl>
      {data.memories === 0 && !params.has('setup') && <div className="surface overview-empty">
        <Empty title="No memories yet" action={<Button asChild variant="primary"><Link to="/memories?new=1"><Plus /> Save a memory</Link></Button>}>
          Your first memory creates a project.
        </Empty>
      </div>}
      <div className="overview-grid">
        <div className="stack">
          <Section title="Recently updated" action={<Link className="section-link" to="/memories">All memories <ArrowRight size={14} /></Link>}>
            <MemoryRows items={data.recent} empty="No memories have been saved." />
          </Section>
          <Section title="Project activity" action={<Link className="section-link" to="/projects">All projects <ArrowRight size={14} /></Link>}>
            {data.project_activity.length ? <ul className="stripped-list activity-list">
              {data.project_activity.map((project) => <li key={project.project}>
                <Link to={projectHref(project.project)} className="linked-row">
                  <FolderClosed size={16} /><strong className="clamp-one">{project.project}</strong>
                  <small>{project.memories} {project.memories === 1 ? 'memory' : 'memories'}</small>
                  <time>{dateLabel(project.last_activity)}</time>
                </Link>
              </li>)}
            </ul> : <p className="section-empty">No project activity.</p>}
          </Section>
        </div>
        <div className="stack">
          <Section title="Review queue" action={<Link className="section-link" to="/memories?status=proposed">Review proposed <ArrowRight size={14} /></Link>}>
            <MemoryRows items={data.proposed_recent} empty="No proposed memories to review." />
          </Section>
          <Section title="Latest checkpoints" action={<Link className="section-link" to="/checkpoints">View all <ArrowRight size={14} /></Link>}>
            {data.checkpoints.length ? <ul className="stripped-list overview-checkpoints">
              {data.checkpoints.map((memory) => <li key={memory.id}>
                <Link className="linked-row" to={withQuery('/checkpoints', { project: memory.project, id: memory.id })}>
                  <div><strong className="clamp-one">{memoryTitle(memory)}</strong>
                    <small>{memory.project}</small></div>
                  <time>{dateLabel(memory.created_at)}</time>
                </Link>
              </li>)}
            </ul> : <p className="section-empty">No verified checkpoints.</p>}
          </Section>
          {instanceHealth}
        </div>
      </div>
    </>}
    {!data && <div className="overview-health">{instanceHealth}</div>}
  </>
}

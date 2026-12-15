import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { Failure, PageTitle, Section } from '@/components/common'
import { Button } from '@/components/ui/button'
import { checkMcp } from '@/lib/mcp'
import { useHealth } from '@/lib/queries'
import { useSession } from '@/lib/session'

export default function Health() {
  const { api, instance, token } = useSession()
  const health = useHealth()
  const rest = useQuery({ queryKey: ['instance-info'], queryFn: ({ signal }) => api('/api/system', { signal }) })
  const mcp = useQuery({ queryKey: ['mcp'], queryFn: ({ signal }) => checkMcp(token, signal), staleTime: 30_000, retry: false })
  const checkedAt = Math.max(health.dataUpdatedAt, rest.dataUpdatedAt, mcp.dataUpdatedAt)
  return <>
    <PageTitle title="System Health" actions={<Button disabled={health.isFetching || rest.isFetching || mcp.isFetching}
      onClick={() => { void health.refetch(); void rest.refetch(); void mcp.refetch() }}><RefreshCw /> Check again</Button>} />
    <div className="health-layout">
      <Section title="Dependency checks" action={checkedAt > 0 && <span className="muted">Checked {new Date(checkedAt).toLocaleTimeString()}</span>}>
        <dl className="health-list">
          <CheckRow name="REST API" detail="Authenticated request to /api/system"
            tone={rest.isError ? 'bad' : rest.data ? 'good' : 'unknown'} state={rest.isError ? 'Unavailable' : rest.data ? 'Available' : 'Checking…'} />
          <CheckRow name="PostgreSQL" detail="Database connection checked by /health"
            tone={health.data?.status === 'error' || health.isError ? 'bad' : health.data ? 'good' : 'unknown'}
            state={health.isError ? 'Unknown' : health.data?.status === 'error' ? 'Unreachable' : health.data ? 'Available' : 'Checking…'} />
          <CheckRow name="MCP endpoint" detail="Streamable HTTP handshake and tool listing"
            tone={mcp.data?.state === 'ready' ? 'good' : mcp.data ? 'bad' : 'unknown'}
            state={mcp.data?.state === 'ready' ? 'Available' : mcp.data?.state === 'rejected' ? 'Rejected' : mcp.data ? 'Unavailable' : 'Checking…'} />
        </dl>
        {(health.isError || rest.isError || mcp.isError || health.data?.status === 'error' || (mcp.data && mcp.data.state !== 'ready')) &&
          <div className="section-body form-stack">
            {rest.isError && <Failure error={rest.error} />}
            {health.isError && <Failure error={health.error} />}
            {mcp.isError && <Failure error={mcp.error} />}
            {health.data?.status === 'error' && <p className="notice text-danger" role="alert">Database unavailable. Check that PostgreSQL is running, that MemVault can reach it, and that migrations completed.</p>}
            {mcp.data && mcp.data.state !== 'ready' && <p className="notice text-danger" role="alert">{mcp.data.detail}</p>}
          </div>}
      </Section>
      <Section title="Instance configuration">
        <dl className="property-list section-body">
          <div><dt>Installed version</dt><dd className="mono">v{instance.version}</dd></div>
          <div><dt>Embedding provider</dt><dd>{instance.embedding_provider}</dd></div>
          <div><dt>Embedding dimensions</dt><dd>{instance.embedding_dimensions}</dd></div>
          <div><dt>Authentication</dt><dd>{instance.authentication_required ? 'Instance API token' : 'Disabled'}</dd></div>
          <div><dt>MCP protocol</dt><dd className="mono">{mcp.data?.state === 'ready' ? mcp.data.protocol : '—'}</dd></div>
        </dl>
        <p className="section-footnote">The embedding values describe the configured provider and vector size.</p>
      </Section>
    </div>
  </>
}

function CheckRow({ name, detail, state, tone }: { name: string; detail: string; state: string; tone: string }) {
  return <div><dt><strong>{name}</strong><small>{detail}</small></dt><dd className={`instance-health ${tone}`}><i aria-hidden="true" />{state}</dd></div>
}

import { useMutation } from '@tanstack/react-query'
import { CheckCircle2, Eye, EyeOff, Terminal } from 'lucide-react'
import { useState } from 'react'
import { CopyButton, Field, Loading, PageTitle, Section } from '@/components/common'
import { Button } from '@/components/ui/button'
import { checkMcp, shellQuote, validMcpUrl } from '@/lib/mcp'
import { useSession } from '@/lib/session'

const clients = [
  ['claude', 'Claude Code'], ['cursor', 'Cursor'], ['chatgpt', 'ChatGPT'], ['generic', 'Generic MCP client'], ['stdio', 'Local stdio'],
] as const

const projectInstructions = (project: string) => [
  `Use the MemVault connector as long-term memory for the project "${project}".`,
  `At the start of each chat, call get_context with project "${project}" and read it before answering.`,
  'Save durable facts, decisions (with the reason), preferences and tasks with save_memory. Use status "proposed" for plans that have not happened yet.',
  'When something changes, save the new memory and pass the ids it replaces in supersedes.',
  'Before a long chat ends, call checkpoint with the goal, what was done, next steps, decisions and open questions.',
  'Never save secrets or passwords.',
].join('\n')
type Client = typeof clients[number][0]

export default function Connections() {
  const { instance, token } = useSession()
  const [client, setClient] = useState<Client>('claude')
  const localEndpoint = `${window.location.origin}/mcp`
  const [endpoint, setEndpoint] = useState(localEndpoint)
  const [command, setCommand] = useState('memvault-mcp')
  const [reveal, setReveal] = useState(false)
  const [verified, setVerified] = useState(false)
  const test = useMutation({ mutationFn: () => checkMcp(token) })
  const [project, setProject] = useState('my-project')
  const auth = instance.authentication_required
  const url = validMcpUrl(endpoint.trim())
  const headers = auth ? { Authorization: 'Bearer YOUR_INSTANCE_TOKEN' } : undefined
  const snippet = client === 'claude' ? url && (
    `claude mcp add --transport http memvault ${shellQuote(url)}` +
    (auth ? ' --header "Authorization: Bearer $MEMVAULT_API_TOKEN"' : '')
  ) : client === 'chatgpt' ? url && ['Name: MemVault', `MCP server URL: ${url}`, 'Authentication: OAuth'].join('\n')
    : client === 'cursor' ? url && JSON.stringify({ mcpServers: { memvault: { url, headers } } }, null, 2) :
    client === 'generic' ? url && [
      'Transport: Streamable HTTP', `Endpoint: ${url}`,
      ...(auth ? ['Authorization: Bearer YOUR_INSTANCE_TOKEN'] : []),
    ].join('\n') : JSON.stringify({ mcpServers: { memvault: {
      command: command.trim() || 'memvault-mcp', env: {
        MEMVAULT_DATABASE_URL: 'postgresql+psycopg://USER:PASSWORD@HOST:5432/DATABASE',
        MEMVAULT_EMBEDDING_PROVIDER: instance.embedding_provider,
        MEMVAULT_EMBEDDING_DIM: String(instance.embedding_dimensions),
      },
    } } }, null, 2)

  return <>
    <PageTitle title="AI Connections" />
    <div className="connection-layout">
      <nav className="client-list surface" aria-label="MCP client">
        <h2>Client</h2>
        {clients.map(([key, title]) => <button key={key} aria-pressed={key === client} onClick={() => {
          setClient(key); setReveal(false); setVerified(false)
        }}>{title}</button>)}
      </nav>
      <div className="stack">
        <Section title={clients.find(([key]) => client === key)![1]}>
          <div className="section-body form-stack">
            {client !== 'stdio' ? <>
              <Field label="MCP endpoint" error={url ? undefined : 'Enter an HTTP or HTTPS URL without credentials, query, or fragment'}
                hint="Use the address the client can reach, including /mcp.">
                {(id, hint) => <div className="input-action endpoint-input">
                  <input id={id} type="url" aria-describedby={hint} value={endpoint} onChange={(event) => {
                    setEndpoint(event.target.value); setVerified(false)
                  }} spellCheck={false} />
                  <Button size="small" variant="ghost" onClick={() => { setEndpoint(localEndpoint); setVerified(false) }}>Use this instance</Button>
                </div>}
              </Field>
              {client === 'chatgpt' && !instance.oauth_enabled && <p className="notice text-danger" role="alert">
                OAuth is turned off on this instance{auth ? '' : ' because authentication is disabled'}. ChatGPT can only connect with OAuth. Set <code>MEMVAULT_OAUTH_ENABLED=true</code> and restart MemVault.</p>}
              {auth && <div className="secret-row">
                <Field label="Instance API token">{(id) => <input id={id} readOnly type={reveal ? 'text' : 'password'}
                  autoComplete="off" value={reveal ? token : '••••••••••••••••'} />}</Field>
                <Button size="small" onClick={() => setReveal(!reveal)}>{reveal ? <EyeOff /> : <Eye />}{reveal ? 'Hide token' : 'Reveal token'}</Button>
                <CopyButton value={token} label="Copy token" />
              </div>}
            </> : <Field label="Local executable" hint="Use memvault-mcp on PATH or the absolute path to the executable.">
              {(id, hint) => <input id={id} value={command} onChange={(event) => { setCommand(event.target.value); setVerified(false) }} aria-describedby={hint} spellCheck={false} />}
            </Field>}
            <ol className="instructions">
              {client === 'claude' && <>
                <li>Install <a href="https://code.claude.com/docs/en/setup" target="_blank" rel="noreferrer">Claude Code</a>. {auth && <>Load the instance token into <code>MEMVAULT_API_TOKEN</code> in your shell.</>}</li>
                <li>Run the command below in a POSIX-compatible shell, such as Bash or Zsh.</li>
                <li>In Claude Code, open <code>/mcp</code>, then ask Claude to call <code>get_context</code> for a known project.</li>
              </>}
              {client === 'cursor' && <>
                <li>Open <code>~/.cursor/mcp.json</code> for all projects or <code>.cursor/mcp.json</code> for this workspace.</li>
                <li>Merge the <code>memvault</code> entry into <code>mcpServers</code>{auth ? ' and replace YOUR_INSTANCE_TOKEN with the instance token' : ''}. Keep token-bearing files out of version control.</li>
                <li>Reload MCP in Cursor settings and call <code>get_context</code> in Agent chat.</li>
              </>}
              {client === 'chatgpt' && <>
                <li>In ChatGPT, open <strong>Settings</strong> and turn on <strong>Developer mode</strong>. It sits under Apps (or Connectors) in the advanced settings; your plan must include it.</li>
                <li>Create a connector with the values below. Choose <strong>OAuth</strong> as the authentication.</li>
                <li>ChatGPT opens a MemVault sign-in page{auth ? '. Paste the instance API token there and choose Connect. The token stays on this instance; ChatGPT only receives a short-lived access token' : ''}.</li>
                <li>In a chat, turn on MemVault from the tools menu, then ask ChatGPT to list your MemVault projects.</li>
                <li>For each ChatGPT Project, paste the project instructions below into its instructions, so ChatGPT loads and saves memory without being asked.</li>
              </>}
              {client === 'generic' && <>
                <li>Choose <strong>Streamable HTTP</strong> in your client and enter the endpoint.</li>
                <li>{auth ? <>Send the <code>Authorization</code> header on every request, including initialization and tool calls.</> : 'This instance has authentication disabled.'}</li>
                <li>List tools and call <code>get_context</code> for a known project.</li>
              </>}
              {client === 'stdio' && <>
                <li>On the client machine, install MemVault from its repository with <code>pip install .</code> in a Python environment.</li>
                <li>Configure your client to run <code>memvault-mcp</code> with direct access to an already migrated PostgreSQL database.</li>
                <li>Replace the database URL locally. Match the database’s embedding provider, dimensions, and model, and supply provider settings on that machine. The stdio process uses database credentials.</li>
              </>}
            </ol>
            <div className="snippet">
              <div className="spread"><span><Terminal size={15} /> {client === 'claude' ? 'Shell command' : client === 'chatgpt' ? 'Connector settings' : 'Configuration'}</span><CopyButton value={snippet ?? ''} label="Copy configuration" /></div>
              <pre className="code-block">{snippet ?? 'Enter a valid endpoint to generate the configuration.'}</pre>
            </div>
            {client === 'chatgpt' && <>
              <Field label="MemVault project for a ChatGPT Project" hint="Use an existing project name so ChatGPT and your other tools share the same memory.">
                {(id, hint) => <input id={id} value={project} aria-describedby={hint} spellCheck={false} onChange={(event) => setProject(event.target.value)} />}
              </Field>
              <div className="snippet">
                <div className="spread"><span><Terminal size={15} /> Project instructions</span><CopyButton value={projectInstructions(project.trim() || 'my-project')} label="Copy instructions" /></div>
                <pre className="code-block">{projectInstructions(project.trim() || 'my-project')}</pre>
              </div>
            </>}
          </div>
        </Section>
        {client !== 'stdio' && <Section title="Test this instance">
          <div className="section-body form-stack">
            <p>The browser checks the MCP endpoint on this instance and lists its tools. For a custom URL, verify it in the external client.</p>
            <div><Button onClick={() => test.mutate()} disabled={test.isPending}>Test MCP endpoint</Button></div>
            {test.isPending && <Loading label="Checking MCP handshake…" />}
            {test.data?.state === 'ready' && <div className="notice text-good" role="status"><CheckCircle2 size={16} /> Endpoint reachable · {auth ? 'Bearer accepted' : 'Authentication disabled'} · {test.data.tools.length} tools listed</div>}
            {test.data && test.data.state !== 'ready' && <p className="notice text-danger" role="alert">{test.data.detail}</p>}
          </div>
        </Section>}
        <Section title="Verify in your client">
          <div className="section-body form-stack">
            <label className="checkbox"><input type="checkbox" checked={verified} onChange={(event) => setVerified(event.target.checked)} />
              I ran a MemVault tool successfully in this client.</label>
            <p className="muted">{verified ? 'Client verification reported by you for this configuration.' : 'External client verification pending.'}</p>
            <details className="form-details"><summary>Troubleshooting</summary>
              <ul className="instructions">
                <li>For HTTP 401, confirm the Bearer header and the instance token.</li>
                <li>For host rejection, set <code>MEMVAULT_ALLOWED_HOSTS</code> to include the client-facing hostname and preserve the Host header at your reverse proxy.</li>
                <li>Hosted clients such as ChatGPT sign in with OAuth. If ChatGPT reports that the redirect is not allowed, add its host to <code>MEMVAULT_OAUTH_REDIRECT_HOSTS</code>. If the sign-in page shows the wrong address, set <code>MEMVAULT_PUBLIC_URL</code>.</li>
                <li>For stdio startup errors, check the executable path, database access and matching embedding configuration on the client machine.</li>
              </ul>
            </details>
          </div>
        </Section>
      </div>
    </div>
  </>
}

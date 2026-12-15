import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Callout, Code, CodeTabs, H2, H3, Step, Steps, Table } from './components'

/* Example host for code samples: this instance, so copied commands work as-is. */
const origin = typeof window === 'undefined' ? 'https://memory.example.com' : window.location.origin
const c = (text: string) => <code>{text}</code>

export type DocPage = { path: string; title: string; description: string; group: string; body: () => ReactNode }

function Introduction() {
  return <>
    <p className="doc-lead">MemVault is a self-hosted memory server for AI tools. Claude Code, Cursor and any MCP or HTTP client
      share one long-term memory that you run yourself, and that knows which facts are still current.</p>
    <H2>Why status matters</H2>
    <p>Most memory layers keep everything they are told and retrieve whatever looks similar. That fails quietly when a fact
      changes: the model finds the old fact and repeats it with confidence. MemVault is built on a stricter rule:
      remembering something wrong is worse than forgetting it.</p>
    <p>Every memory therefore has a status, {c('proposed')}, {c('verified')} or {c('superseded')}. When a fact changes, the
      new memory supersedes the old one. The old memory stays in the history but is never served as current.</p>
    <Code lang="text" title="Compiled context for a project">{`
# Memory context for project 'lms'

## Latest checkpoint (where work stands)
Goal: Ship v2
Done:
- DB migrated
Next steps:
- Deploy

## Current (verified)
- [#3 fact, 2026-12-09] The backend database is PostgreSQL 16; migration completed

## History (superseded - do NOT treat as current)
- [#1 fact, 2026-12-09] The backend database is MySQL 8 -> replaced by #3`}</Code>
    <H2>One server, three interfaces</H2>
    <Table head={['Interface', 'Path', 'Used by']} rows={[
      ['MCP (Streamable HTTP)', c('/mcp'), 'AI clients such as Claude Code and Cursor'],
      ['REST API', c('/api'), 'Scripts, integrations and the web app'],
      ['Web app', c('/'), 'People: browse, review, test retrieval, back up'],
    ]} />
    <p>All three are served by one FastAPI process from one Docker image, backed by PostgreSQL with pgvector. Every
      request except {c('/health')} and this documentation needs the instance bearer token.</p>
    <H2>Next steps</H2>
    <ul className="doc-links">
      <li><Link to="/docs/quickstart">Quickstart</Link><span>Run MemVault and save your first memory in five minutes.</span></li>
      <li><Link to="/docs/clients">Connect AI clients</Link><span>Add MemVault to Claude Code, Cursor or a local stdio client.</span></li>
      <li><Link to="/docs/concepts/statuses">Statuses and supersession</Link><span>How MemVault keeps stale facts out of answers.</span></li>
      <li><Link to="/docs/api-reference">API reference</Link><span>Every REST endpoint, generated from the running server.</span></li>
    </ul>
  </>
}

function Quickstart() {
  return <>
    <p className="doc-lead">Start a local instance with Docker, connect Claude Code and save a memory. You need Docker with Compose 2.20 or newer.</p>
    <Steps>
      <Step title="Start the server">
        <p>Clone the repository and create {c('.env')}. Set {c('MEMVAULT_API_TOKEN')} and {c('POSTGRES_PASSWORD')} to long random values.</p>
        <Code>{`
git clone https://github.com/Silvokyda/memvault.git
cd memvault
cp .env.example .env
openssl rand -hex 32   # use for MEMVAULT_API_TOKEN
openssl rand -hex 32   # use for POSTGRES_PASSWORD
docker compose up -d
curl localhost:8000/health`}</Code>
        <Callout tone="warning" title="Choose embeddings first">
          The vector dimension is fixed when the database is created. Set {c('MEMVAULT_EMBEDDING_PROVIDER')} and{' '}
          {c('MEMVAULT_EMBEDDING_DIM')} before you store anything. See <Link to="/docs/configuration#embeddings">embeddings</Link>.
        </Callout>
      </Step>
      <Step title="Sign in to the web app">
        <p>Open <a href="http://localhost:8000/">localhost:8000</a> and sign in with the API token. The token stays in the
          page's memory and is never written to browser storage.</p>
      </Step>
      <Step title="Connect Claude Code">
        <Code>{`
export MEMVAULT_API_TOKEN=...
claude mcp add --transport http memvault http://localhost:8000/mcp \\
  --header "Authorization: Bearer $MEMVAULT_API_TOKEN"`}</Code>
        <p>Run {c('/mcp')} in Claude Code to confirm that {c('memvault')} is connected. The server sends the model
          instructions on when to read context, save decisions and checkpoint.</p>
      </Step>
      <Step title="Save and recall a memory">
        <p>Your AI client normally does this through MCP. You can do the same over REST:</p>
        <CodeTabs title="Save a memory" samples={{
          curl: `
curl -X POST ${origin}/api/memories \\
  -H "Authorization: Bearer $MEMVAULT_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"project": "my-app", "content": "The API uses PostgreSQL 16.", "kind": "fact"}'`,
          python: `
import os, httpx

headers = {"Authorization": f"Bearer {os.environ['MEMVAULT_API_TOKEN']}"}
response = httpx.post("${origin}/api/memories", headers=headers, json={
    "project": "my-app",
    "content": "The API uses PostgreSQL 16.",
    "kind": "fact",
})
print(response.json()["memory"]["id"])`,
          javascript: `
const response = await fetch("${origin}/api/memories", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.MEMVAULT_API_TOKEN}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ project: "my-app", content: "The API uses PostgreSQL 16.", kind: "fact" }),
})
const { memory, possible_conflicts } = await response.json()`,
        }} />
        <p>Then read the compiled context, which is what a model sees at the start of a session:</p>
        <Code>{`curl "${origin}/api/project-context?project=my-app" -H "Authorization: Bearer $MEMVAULT_API_TOKEN"`}</Code>
      </Step>
    </Steps>
    <p>Next, <Link to="/docs/deploy">deploy to a server with HTTPS</Link> so every machine you work on shares the same memory.</p>
  </>
}

function Memories() {
  return <>
    <p className="doc-lead">A memory is one durable piece of knowledge about a project: a fact, a decision, a preference, a task or a note.</p>
    <H2>The memory object</H2>
    <Table head={['Field', 'Type', 'Description']} rows={[
      [c('id'), 'integer', 'Assigned by the server.'],
      [c('project'), 'string', 'Namespace. Lowercased and trimmed, up to 200 characters. Slashes are allowed.'],
      [c('kind'), 'enum', <>One of {c('fact')}, {c('decision')}, {c('preference')}, {c('task')}, {c('note')}, {c('checkpoint')}.</>],
      [c('status'), 'enum', <>{c('proposed')}, {c('verified')} or {c('superseded')}. See <Link to="/docs/concepts/statuses">statuses</Link>.</>],
      [c('content'), 'string', 'The memory itself, up to 20,000 characters. Write one self-contained statement.'],
      [c('source'), 'string | null', <>Where it came from, such as {c('claude-code')} or a document name.</>],
      [c('tags'), 'string[]', 'Up to 50 tags of up to 100 characters each.'],
      [c('meta'), 'object', 'Free-form JSON. Checkpoints store their structured fields here.'],
      [c('superseded_by_id'), 'integer | null', 'The memory that replaced this one.'],
      [c('created_at'), 'datetime', 'ISO 8601, UTC.'],
      [c('updated_at'), 'datetime', 'Changes whenever the memory changes, for example its status.'],
    ]} />
    <H2>Kinds</H2>
    <Table head={['Kind', 'Use it for']} rows={[
      [c('fact'), 'Something true about the project: "The backend runs on PostgreSQL 16."'],
      [c('decision'), 'A choice and its reason: "We use JWT in cookies because the app is same-origin."'],
      [c('preference'), 'How someone wants work done: "Use British English in user-facing text."'],
      [c('task'), 'Work that still needs doing.'],
      [c('note'), 'Anything useful that is not one of the above.'],
      [c('checkpoint'), <>A structured handoff. Created with the checkpoint tool, not directly. See <Link to="/docs/concepts/projects">checkpoints</Link>.</>],
    ]} />
    <H2>Conflict hints</H2>
    <p>Saving a memory returns {c('possible_conflicts')}: still-current memories of the same kind in the same project
      whose embedding is close to the new one. MemVault never resolves these on its own. The client, or you, decides
      whether the new memory replaces an old one.</p>
    <Code lang="json" title="Response from POST /api/memories">{`
{
  "memory": { "id": 42, "project": "my-app", "kind": "fact", "status": "verified", "content": "The API uses PostgreSQL 16.", ... },
  "possible_conflicts": [
    { "id": 7, "kind": "fact", "status": "verified", "content": "The API uses MySQL 8.", ... }
  ]
}`}</Code>
    <p>The similarity threshold is {c('MEMVAULT_CONFLICT_THRESHOLD')}: 0.45 by default with the hash embedder and 0.75 with real embedding models.</p>
    <H2>Limits</H2>
    <Table head={['Value', 'Limit']} rows={[
      ['Content', '20,000 characters'], ['Project name', '200 characters'], ['Source', '200 characters'],
      ['Tags', '50 per memory, 100 characters each'], ['Search query', '2,000 characters'],
      ['Memories superseded by one save', '100'], ['Memories per import request', '5,000'],
    ]} />
  </>
}

function Statuses() {
  return <>
    <p className="doc-lead">Status is what separates MemVault from a plain vector store. It decides what is served as current, what is shown as tentative and what is history.</p>
    <H2>The three statuses</H2>
    <Table head={['Status', 'Meaning', 'In search', 'In context']} rows={[
      [c('verified'), 'Confirmed and current. The default for new memories.', 'Full weight', 'Current (verified)'],
      [c('proposed'), 'Plausible but unconfirmed, for example inferred by a model.', <>Weighted by {c('MEMVAULT_PROPOSED_WEIGHT')} (0.85)</>, 'Proposed / not yet confirmed'],
      [c('superseded'), 'Replaced by a newer memory. Kept as history.', <>Excluded unless {c('include_superseded=true')}</>, 'History, marked "do NOT treat as current"'],
    ]} />
    <H2>Superseding a memory</H2>
    <p>When something changes, save the new memory and list the ids it replaces in {c('supersedes')}. The old memories become
      {' '}{c('superseded')} and point at the new one through {c('superseded_by_id')}.</p>
    <CodeTabs samples={{
      curl: `
curl -X POST ${origin}/api/memories \\
  -H "Authorization: Bearer $MEMVAULT_API_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"project": "my-app", "content": "The API uses PostgreSQL 16.", "supersedes": [7]}'`,
      python: `
httpx.post("${origin}/api/memories", headers=headers, json={
    "project": "my-app",
    "content": "The API uses PostgreSQL 16.",
    "supersedes": [7],
})`,
      javascript: `
await fetch("${origin}/api/memories", {
  method: "POST",
  headers,
  body: JSON.stringify({ project: "my-app", content: "The API uses PostgreSQL 16.", supersedes: [7] }),
})`,
    }} />
    <p>You can also link two existing memories by setting the old one's status:</p>
    <Code>{`
curl -X PATCH ${origin}/api/memories/7/status \\
  -H "Authorization: Bearer $MEMVAULT_API_TOKEN" -H "Content-Type: application/json" \\
  -d '{"status": "superseded", "superseded_by": 42}'`}</Code>
    <H2>Verifying and restoring</H2>
    <p>Set {c('status')} to {c('verified')} to confirm a proposed memory. Setting {c('verified')} or {c('proposed')} on a
      superseded memory restores it and clears its {c('superseded_by_id')}.</p>
    <H2>Supersede, don't delete</H2>
    <p>Deleting removes a memory permanently. Prefer superseding: the history tells the next model that something changed,
      which stops it from re-learning the old fact from stale files or chat logs. Delete only what should never have been
      stored, such as a secret pasted by mistake.</p>
    <Callout title="What happens to replaced memories on delete">
      Deleting a memory that had superseded others leaves those others superseded, without a link. The response lists
      their ids in {c('previously_superseded')} so you can restore one deliberately.
    </Callout>
  </>
}

function Projects() {
  return <>
    <p className="doc-lead">Projects keep memories apart. Checkpoints record where work stands inside a project so another model, or you tomorrow, can continue it.</p>
    <H2>Projects</H2>
    <p>A project is created by the first memory saved to it. Names are case-insensitive: {c('My-App')} and {c('my-app')} are
      the same project. Searches and context never cross projects, so one instance can hold unrelated work safely.</p>
    <p>Names may contain slashes, for example {c('client/website')}. For those, use the query-string endpoints such as{' '}
      {c('/api/project-context?project=client/website')} rather than the path form.</p>
    <H2>Checkpoints</H2>
    <p>A checkpoint is a structured handoff. Models create one before a session ends; the next session reads it first.</p>
    <Table head={['Field', 'Description']} rows={[
      [c('goal'), 'What the work is trying to achieve. Required.'],
      [c('done'), 'What has been completed.'],
      [c('next_steps'), 'What to do next, in order.'],
      [c('decisions'), 'Choices made along the way.'],
      [c('open_questions'), 'What is still unresolved.'],
      [c('files'), 'Files that matter for picking up the work.'],
    ]} />
    <p>Each new checkpoint supersedes the project's previous one, so there is always exactly one current checkpoint and a
      history of earlier ones.</p>
    <CodeTabs title="Create a checkpoint" samples={{
      curl: `
curl -X POST "${origin}/api/project-checkpoints?project=my-app" \\
  -H "Authorization: Bearer $MEMVAULT_API_TOKEN" -H "Content-Type: application/json" \\
  -d '{
    "goal": "Migrate the API to PostgreSQL 16",
    "done": ["Schema migrated", "Read path switched"],
    "next_steps": ["Switch the write path", "Remove MySQL"],
    "open_questions": ["Keep the read replica?"]
  }'`,
      python: `
httpx.post("${origin}/api/project-checkpoints", params={"project": "my-app"}, headers=headers, json={
    "goal": "Migrate the API to PostgreSQL 16",
    "done": ["Schema migrated", "Read path switched"],
    "next_steps": ["Switch the write path", "Remove MySQL"],
    "open_questions": ["Keep the read replica?"],
})`,
      javascript: `
await fetch("${origin}/api/project-checkpoints?project=my-app", {
  method: "POST",
  headers,
  body: JSON.stringify({
    goal: "Migrate the API to PostgreSQL 16",
    done: ["Schema migrated", "Read path switched"],
    next_steps: ["Switch the write path", "Remove MySQL"],
    open_questions: ["Keep the read replica?"],
  }),
})`,
    }} />
    <H2>Deleting a project</H2>
    <p>Deleting a project removes every memory in it and cannot be undone. The request must repeat the project name in{' '}
      {c('confirm')}. Export the project first if you might need it.</p>
  </>
}

function Retrieval() {
  return <>
    <p className="doc-lead">MemVault offers two ways to read memory: ranked search, and a compiled context block written for a model to read.</p>
    <H2>Search</H2>
    <p>Search combines PostgreSQL full-text search with pgvector similarity and merges the two rankings with reciprocal rank
      fusion. Choose the {c('mode')}:</p>
    <Table head={['Mode', 'Ranks by', 'Good for']} rows={[
      [c('hybrid'), 'Keyword and vector rankings, fused', 'Almost everything. The default.'],
      [c('vector'), 'Embedding similarity', 'Paraphrased questions, with a real embedding model.'],
      [c('keyword'), 'PostgreSQL full-text rank', 'Exact names, identifiers and error messages.'],
    ]} />
    <p>Results are status-aware: proposed memories are down-weighted and superseded memories are excluded unless you pass{' '}
      {c('include_superseded=true')}.</p>
    <H2>Compiled context</H2>
    <p>Context is a token-bounded text block in a fixed order of priority:</p>
    <Steps>
      <Step title="Latest checkpoint">Where work stands.</Step>
      <Step title="Current (verified)">Up to 30 verified memories, or the best matches for {c('q')} when given.</Step>
      <Step title="Proposed / not yet confirmed">Up to 10 proposed memories.</Step>
      <Step title="History">Up to 5 recently superseded memories, each marked with what replaced it.</Step>
    </Steps>
    <p>Sections are filled in that order until {c('token_budget')} is reached (default 2,000, from 100 to 32,000), so the
      most important information always fits. Pass {c('include_history=false')} to leave history out.</p>
    <H2>Embedding providers</H2>
    <p>The hash provider needs no setup but only matches words and character fragments. For real semantic search, use an
      OpenAI-compatible API or a local Ollama model. See <Link to="/docs/configuration#embeddings">configuration</Link>.</p>
    <Callout>Use the <strong>Retrieval Playground</strong> in the web app to compare modes and preview the exact context a model will receive.</Callout>
  </>
}

function Clients() {
  const token = 'Authorization: Bearer $MEMVAULT_API_TOKEN'
  return <>
    <p className="doc-lead">MemVault speaks the Model Context Protocol over Streamable HTTP at {c('/mcp')}. Clients connect with the bearer token, or, like ChatGPT, through OAuth.</p>
    <Callout>The web app's <strong>AI Connections</strong> page generates these snippets with this instance's address filled in.</Callout>
    <H2>Claude Code</H2>
    <Code>{`
claude mcp add --transport http memvault ${origin}/mcp \\
  --header "${token}"`}</Code>
    <p>Add {c('--scope user')} to make MemVault available in every project. Two prompts become slash commands:</p>
    <Table head={['Command', 'What it does']} rows={[
      [c('/mcp__memvault__recall my-app'), 'Loads the project\'s memory and summarises where work stands.'],
      [c('/mcp__memvault__checkpoint my-app'), 'Saves a checkpoint and any new durable memories before you stop.'],
    ]} />
    <H2>Cursor</H2>
    <p>Add MemVault to {c('~/.cursor/mcp.json')}, or to {c('.cursor/mcp.json')} in a single repository:</p>
    <Code lang="json">{`
{
  "mcpServers": {
    "memvault": {
      "url": "${origin}/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}`}</Code>
    <H2>ChatGPT</H2>
    <p>ChatGPT connects to remote MCP servers only through OAuth, so it never holds your API token. You approve it once on a MemVault sign-in page, and ChatGPT receives a one-hour access token that it refreshes on its own.</p>
    <Steps>
      <Step title="Turn on Developer mode">In ChatGPT, open Settings and turn on Developer mode. It sits under Apps (or Connectors) in the advanced settings. Your ChatGPT plan must include it.</Step>
      <Step title="Create the connector">Name it MemVault, set the MCP server URL to {c(`${origin}/mcp`)} and choose OAuth as the authentication.</Step>
      <Step title="Approve it on MemVault">ChatGPT opens this instance's sign-in page. Paste the API token and choose Connect. The token is checked by MemVault and never reaches ChatGPT.</Step>
      <Step title="Use it in a chat">Turn on MemVault from the tools menu and ask ChatGPT to list your MemVault projects.</Step>
    </Steps>
    <H3>Keep ChatGPT Projects in sync</H3>
    <p>ChatGPT only calls MemVault when it decides to. To make it load and save memory on its own, paste instructions like these into a ChatGPT Project, naming the MemVault project it belongs to. The AI Connections page in the web app fills them in for you.</p>
    <Code lang="text">{`
Use the MemVault connector as long-term memory for the project "my-app".
At the start of each chat, call get_context with project "my-app" and read it before answering.
Save durable facts, decisions (with the reason), preferences and tasks with save_memory.
When something changes, save the new memory and pass the ids it replaces in supersedes.
Before a long chat ends, call checkpoint with the goal, done, next steps and open questions.`}</Code>
    <p>Without a project named, ChatGPT can call {c('list_projects')} and pick the one that matches the conversation. Connected apps are listed in the web app under <strong>Settings</strong>, where you can disconnect them.</p>
    <H2>Other MCP clients</H2>
    <p>Use the Streamable HTTP transport, the URL {c(`${origin}/mcp`)} and the header {c('Authorization: Bearer YOUR_TOKEN')}.
      {' '}{c('/mcp')} and {c('/mcp/')} behave the same.</p>
    <p>Clients that only support OAuth, such as claude.ai connectors, follow the same flow as ChatGPT: they discover the authorization server from {c('/mcp')}'s 401 response, register themselves and send you to the sign-in page. Their redirect host must be listed in {c('MEMVAULT_OAUTH_REDIRECT_HOSTS')}.</p>
    <H2>Local stdio</H2>
    <p>For clients that launch MCP servers as a command, install the package and run {c('memvault-mcp')}. It talks to the
      database directly, so it needs a database URL rather than the API token.</p>
    <Code lang="json">{`
{
  "mcpServers": {
    "memvault": {
      "command": "memvault-mcp",
      "env": { "MEMVAULT_DATABASE_URL": "postgresql+psycopg://memvault:PASSWORD@localhost:5432/memvault" }
    }
  }
}`}</Code>
  </>
}

function Mcp() {
  return <>
    <p className="doc-lead">The MCP server exposes six tools and two prompts. It also sends instructions telling the model to read context first, save decisions, supersede what changed and checkpoint before ending.</p>
    <H2>Tools</H2>
    <H3>list_projects</H3>
    <p>Lists every project with its memory count and last update, most recently active first. Models use it to find the right project name when the user has not given one.</p>
    <H3>get_context</H3>
    <p>Returns the compiled context for a project. Models should call it before starting work.</p>
    <Table head={['Argument', 'Type', 'Description']} rows={[
      [c('project'), 'string', 'Required.'], [c('query'), 'string', 'Optional topic to focus on.'],
      [c('token_budget'), 'integer', 'Default 2,000.'],
    ]} />
    <H3>save_memory</H3>
    <p>Stores a memory and returns it with possible conflicts.</p>
    <Table head={['Argument', 'Type', 'Description']} rows={[
      [c('project'), 'string', 'Required.'], [c('content'), 'string', 'Required. One self-contained statement.'],
      [c('kind'), 'string', <>Default {c('fact')}.</>], [c('status'), 'string', <>Default {c('verified')}.</>],
      [c('tags'), 'string[]', 'Optional.'], [c('supersedes'), 'integer[]', 'Ids this memory replaces.'],
      [c('source'), 'string', 'Optional.'],
    ]} />
    <H3>search_memory</H3>
    <Table head={['Argument', 'Type', 'Description']} rows={[
      [c('project'), 'string', 'Required.'], [c('query'), 'string', 'Required.'],
      [c('limit'), 'integer', 'Default 10.'], [c('include_superseded'), 'boolean', 'Default false.'],
    ]} />
    <H3>checkpoint</H3>
    <p>Records where work stands. Replaces the project's previous checkpoint.</p>
    <Table head={['Argument', 'Type', 'Description']} rows={[
      [c('project'), 'string', 'Required.'], [c('goal'), 'string', 'Required.'],
      [<>{c('done')}, {c('next_steps')}, {c('decisions')}, {c('open_questions')}, {c('files')}</>, 'string[]', 'Optional.'],
      [c('source'), 'string', 'Optional.'],
    ]} />
    <H3>set_memory_status</H3>
    <p>Verifies, demotes or supersedes a memory.</p>
    <Table head={['Argument', 'Type', 'Description']} rows={[
      [c('memory_id'), 'integer', 'Required.'], [c('status'), 'string', <>{c('proposed')}, {c('verified')} or {c('superseded')}.</>],
      [c('superseded_by'), 'integer', <>Required when {c('status')} is {c('superseded')}.</>],
    ]} />
    <H2>Prompts</H2>
    <Table head={['Prompt', 'Arguments', 'What it does']} rows={[
      [c('recall'), <>{c('project')}, {c('topic')} (optional)</>, 'Loads the project\'s memory into the conversation and summarises where work stands.'],
      [c('checkpoint'), c('project'), 'Asks the model to save a checkpoint and any new durable memories.'],
    ]} />
  </>
}

function RestApi() {
  return <>
    <p className="doc-lead">The REST API exposes everything the web app and MCP server can do. It accepts and returns JSON.</p>
    <H2>Base URL</H2>
    <Code lang="text">{`${origin}/api`}</Code>
    <H2>Authentication</H2>
    <p>Send the instance token as a bearer token on every request. Tokens are compared in constant time; cookies and query
      parameters are never accepted.</p>
    <Code>{`curl ${origin}/api/system -H "Authorization: Bearer $MEMVAULT_API_TOKEN"`}</Code>
    <H2>Errors</H2>
    <p>Errors return a JSON body with a {c('detail')} field.</p>
    <Table head={['Status', 'Meaning']} rows={[
      [c('401'), 'Missing or invalid bearer token.'],
      [c('404'), 'The memory or project does not exist.'],
      [c('413'), 'The request body is larger than 8 MiB (256 MiB for import).'],
      [c('421'), <>The {c('Host')} header is not in {c('MEMVAULT_ALLOWED_HOSTS')} (MCP only).</>],
      [c('422'), 'The request is invalid. The detail explains why.'],
      [c('502'), 'The embedding provider could not be reached.'],
      [c('503'), 'The database is unavailable.'],
    ]} />
    <H2>Pagination</H2>
    <p>List endpoints take {c('page')} (from 1) and {c('page_size')} (1 to 100, default 25), and return{' '}
      {c('items')}, {c('total')}, {c('page')} and {c('page_size')}.</p>
    <H2>Health</H2>
    <p>{c('GET /health')} needs no token. It returns {c('{"status": "ok", "version": "…"}')}, or 503 when the database is unreachable.</p>
    <H2>Reference</H2>
    <p>The <Link to="/docs/api-reference">API reference</Link> lists every endpoint with parameters, schemas and examples.
      It is generated from this server's OpenAPI document, also available as <a href="/openapi.json">/openapi.json</a>{' '}
      and in <a href="/docs/swagger">Swagger UI</a>.</p>
  </>
}

function Transfer() {
  return <>
    <p className="doc-lead">Export and import move memories between instances, back up a single project, or bring in memory from other tools.</p>
    <H2>Export</H2>
    <Code>{`curl -H "Authorization: Bearer $MEMVAULT_API_TOKEN" "${origin}/api/export?project=my-app" > my-app.json`}</Code>
    <p>Leave out {c('project')} to export every project. The file contains memories with their status, tags, metadata and supersession links.</p>
    <H2>Import</H2>
    <Code>{`
curl -X POST "${origin}/api/import" \\
  -H "Authorization: Bearer $MEMVAULT_API_TOKEN" -H "Content-Type: application/json" \\
  --data @my-app.json`}</Code>
    <ul>
      <li>Ids are reassigned and supersession links are kept. The response maps old ids to new ones.</li>
      <li>Embeddings are recomputed with the receiving instance's provider.</li>
      <li>Memories that already exist (same project, kind and content) are skipped, so importing twice is safe.</li>
      <li>Pass {c('?project=name')} to import everything into one project.</li>
      <li>One request takes up to 5,000 memories.</li>
    </ul>
    <H2>Import from Claude Code</H2>
    <p>If you have used Claude Code's built-in memory files, import them with the bundled command:</p>
    <Code>{`
memvault-import-claude-code            # dry run: lists what would be imported
memvault-import-claude-code --apply    # imports into http://localhost:8000`}</Code>
    <p>Options: {c('--url')}, {c('--token')}, {c('--project')} and {c('--source')}.</p>
  </>
}

function Configuration() {
  const row = (name: string, fallback: string, description: ReactNode) => [c(name), fallback ? c(fallback) : '', description]
  return <>
    <p className="doc-lead">MemVault reads its settings from environment variables, or from {c('.env')} in the working directory.</p>
    <H2>Core</H2>
    <Table head={['Variable', 'Default', 'Description']} rows={[
      row('MEMVAULT_API_TOKEN', '', 'Required. The bearer token for REST, MCP and the web app. Generate with openssl rand -hex 32.'),
      row('MEMVAULT_DATABASE_URL', 'postgresql+psycopg://memvault:…@localhost:5432/memvault', 'PostgreSQL with pgvector. Use the postgresql+psycopg:// prefix.'),
      row('MEMVAULT_ALLOWED_HOSTS', 'localhost,localhost:*,127.0.0.1,127.0.0.1:*', 'Host headers accepted by /mcp. Add your public domain.'),
      row('MEMVAULT_ALLOW_NO_AUTH', 'false', 'Disables authentication. Local development only.'),
    ]} />
    <H2 id="oauth">OAuth for hosted clients</H2>
    <Table head={['Variable', 'Default', 'Description']} rows={[
      row('MEMVAULT_OAUTH_ENABLED', 'true', 'Lets OAuth-only clients such as ChatGPT connect. Approving one still requires the API token.'),
      row('MEMVAULT_PUBLIC_URL', '', <>The public base URL, for example {c('https://memvault.example.com')}. Unset, it is taken from each request. Set it if the sign-in page or metadata show the wrong address.</>),
      row('MEMVAULT_OAUTH_REDIRECT_HOSTS', 'chatgpt.com,chat.openai.com,claude.ai,claude.com', 'Hosts that OAuth clients may redirect back to. Loopback addresses are always allowed.'),
    ]} />
    <H2 id="embeddings">Embeddings</H2>
    <Callout tone="warning">Choose before the first start. Changing provider or dimension later means exporting, recreating the database and importing again.</Callout>
    <Table head={['Variable', 'Default', 'Description']} rows={[
      row('MEMVAULT_EMBEDDING_PROVIDER', 'hash', <>{c('hash')} (offline, keyword-like), {c('openai')} (any OpenAI-compatible API) or {c('ollama')}.</>),
      row('MEMVAULT_EMBEDDING_DIM', '384', 'Vector size. Must match the model, for example 768 for nomic-embed-text.'),
      row('MEMVAULT_OPENAI_API_KEY', '', 'API key for the OpenAI-compatible endpoint.'),
      row('MEMVAULT_OPENAI_BASE_URL', 'https://api.openai.com/v1', 'Any compatible endpoint, such as Together, LiteLLM or vLLM.'),
      row('MEMVAULT_OPENAI_EMBEDDING_MODEL', 'text-embedding-3-small', 'Embedding model name.'),
      row('MEMVAULT_OLLAMA_URL', 'http://localhost:11434', <>From Docker, use {c('http://host.docker.internal:11434')}.</>),
      row('MEMVAULT_OLLAMA_MODEL', 'nomic-embed-text', 'Ollama embedding model.'),
    ]} />
    <H2>Retrieval tuning</H2>
    <Table head={['Variable', 'Default', 'Description']} rows={[
      row('MEMVAULT_CONFLICT_THRESHOLD', '', 'Similarity above which a save reports a possible conflict. 0.45 for hash, 0.75 otherwise.'),
      row('MEMVAULT_CONTEXT_TOKEN_BUDGET', '2000', 'Default size of compiled context.'),
      row('MEMVAULT_PROPOSED_WEIGHT', '0.85', 'Score multiplier for proposed memories in search.'),
    ]} />
    <H2>Docker Compose</H2>
    <Table head={['Variable', 'Default', 'Description']} rows={[
      row('POSTGRES_PASSWORD', '', 'Password for the bundled database.'),
      row('COMPOSE_PROFILES', 'db', <>{c('db')} starts bundled PostgreSQL; {c('tls')} starts Caddy with automatic HTTPS.</>),
      row('MEMVAULT_DOMAIN', '', <>Public hostname for the {c('tls')} profile.</>),
      row('MEMVAULT_VERSION', 'latest', 'Image tag. Pin it, for example 0.5.0, to upgrade deliberately.'),
    ]} />
  </>
}

function Deploy() {
  return <>
    <p className="doc-lead">A small VPS with 1 to 2 GB of memory is enough when embeddings come from an API or the hash provider. Images are published for amd64 and arm64.</p>
    <H2>Docker with automatic HTTPS</H2>
    <Steps>
      <Step title="Point DNS at the server">Create an A record such as {c('memory.example.com')}.</Step>
      <Step title="Configure .env">
        <Code>{`
MEMVAULT_API_TOKEN=...            # openssl rand -hex 32
POSTGRES_PASSWORD=...
COMPOSE_PROFILES=db,tls
MEMVAULT_DOMAIN=memory.example.com
MEMVAULT_ALLOWED_HOSTS=localhost,localhost:*,memory.example.com
MEMVAULT_VERSION=0.5.0`}</Code>
      </Step>
      <Step title="Start">
        <Code>{'docker compose up -d'}</Code>
        <p>Caddy obtains a Let's Encrypt certificate. The app port is bound to {c('127.0.0.1')}; only Caddy is public.
          Migrations run automatically on start.</p>
      </Step>
    </Steps>
    <H2>External database</H2>
    <p>Any PostgreSQL with the pgvector extension works, including Neon and Supabase. Remove {c('db')} from{' '}
      {c('COMPOSE_PROFILES')} and set the direct, non-pooled connection string:</p>
    <Code>{`MEMVAULT_DATABASE_URL=postgresql+psycopg://user:password@host/dbname?sslmode=require`}</Code>
    <H2>Nginx</H2>
    <p>Serve the whole instance at the root of one HTTPS origin. Keep the {c('Host')} and {c('Authorization')} headers and
      turn off buffering so MCP responses stream.</p>
    <Code lang="nginx">{`
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Connection "";
    proxy_buffering off;
    client_max_body_size 64m;
}`}</Code>
    <H2>Upgrades</H2>
    <p>Read the changelog, set {c('MEMVAULT_VERSION')} to the new release, then:</p>
    <Code>{'docker compose pull && docker compose up -d'}</Code>
    <p>Keep the same Compose project name, database volume, API token and embedding settings.</p>
    <H2>Backups</H2>
    <p>With the bundled database, take a nightly dump and copy it off the server:</p>
    <Code>{`docker compose exec -T db pg_dump -U memvault -Fc memvault > memvault-$(date +%F).dump`}</Code>
    <p>Restore into a fresh stack:</p>
    <Code>{`docker compose exec -T db pg_restore -U memvault -d memvault --clean --if-exists < memvault-YYYY-MM-DD.dump`}</Code>
    <p>{c('/health')} returns 503 when the database is unreachable, so Docker's health check and uptime monitors notice outages.</p>
  </>
}

function Security() {
  return <>
    <p className="doc-lead">MemVault is single-tenant: one instance, one token, one owner. Treat the token like a database password.</p>
    <H2>Authentication</H2>
    <ul>
      <li>Every REST and MCP request needs the bearer token. The server refuses to start without one unless {c('MEMVAULT_ALLOW_NO_AUTH')} is set.</li>
      <li>Tokens are compared in constant time. Cookies and query-string tokens are never accepted, which rules out cross-site request forgery.</li>
      <li>The web app keeps the token in page memory only. Closing the tab signs you out.</li>
    </ul>
    <H3>OAuth</H3>
    <ul>
      <li>OAuth is an extra way to hold access, never a way in without the API token: approving an app on the sign-in page requires it.</li>
      <li>Authorization codes last 10 minutes and work once, and PKCE with S256 is required. Access tokens last one hour; refresh tokens last 30 days and are replaced on every use.</li>
      <li>Only SHA-256 hashes of codes and tokens are stored. OAuth tokens work on {c('/mcp')} only, not on the REST API.</li>
      <li>Clients may only redirect to hosts in {c('MEMVAULT_OAUTH_REDIRECT_HOSTS')}, so a registration cannot send codes to an arbitrary site.</li>
      <li>Disconnect an app in Settings to revoke it at once. Rotating {c('MEMVAULT_API_TOKEN')} signs out every app.</li>
    </ul>
    <H2>Network</H2>
    <ul>
      <li>MCP rejects requests whose {c('Host')} header is not in {c('MEMVAULT_ALLOWED_HOSTS')}, which blocks DNS-rebinding attacks.</li>
      <li>The Compose file binds the app to {c('127.0.0.1')}. Expose it only through a TLS proxy.</li>
      <li>The web app is served with a strict Content Security Policy and refuses to be framed.</li>
      <li>API responses are marked {c('no-store')} so proxies and browsers do not cache memory.</li>
    </ul>
    <H2>Data</H2>
    <ul>
      <li>Request access logs are off, so search queries and tokens do not reach logs.</li>
      <li>JSON writes are capped at 8 MiB, and imports at 256 MiB.</li>
      <li>With the {c('openai')} provider, memory content is sent to the embedding endpoint. Use {c('ollama')} or {c('hash')} to keep everything on your server.</li>
      <li>Do not store secrets as memories. If one slips in, delete that memory rather than superseding it.</li>
    </ul>
    <H2>Reporting a vulnerability</H2>
    <p>Report vulnerabilities privately through GitHub security advisories on the{' '}
      <a href="https://github.com/Silvokyda/memvault/security">repository</a>, not in public issues.</p>
  </>
}

export const docPages: DocPage[] = [
  { path: '', title: 'Introduction', description: 'Self-hosted memory for AI tools that knows what is current.', group: 'Get started', body: Introduction },
  { path: 'quickstart', title: 'Quickstart', description: 'Run MemVault, connect Claude Code and save a memory.', group: 'Get started', body: Quickstart },
  { path: 'concepts/memories', title: 'Memories', description: 'Fields, kinds, conflict hints and limits.', group: 'Concepts', body: Memories },
  { path: 'concepts/statuses', title: 'Statuses and supersession', description: 'How MemVault keeps stale facts out of answers.', group: 'Concepts', body: Statuses },
  { path: 'concepts/projects', title: 'Projects and checkpoints', description: 'Isolation between projects, and handoffs within them.', group: 'Concepts', body: Projects },
  { path: 'concepts/retrieval', title: 'Search and context', description: 'Hybrid search and the compiled context block.', group: 'Concepts', body: Retrieval },
  { path: 'clients', title: 'Connect AI clients', description: 'Claude Code, Cursor, other MCP clients and stdio.', group: 'Guides', body: Clients },
  { path: 'import-export', title: 'Import and export', description: 'Move and back up memories as JSON.', group: 'Guides', body: Transfer },
  { path: 'mcp', title: 'MCP tools and prompts', description: 'The tools and prompts MemVault exposes to models.', group: 'Reference', body: Mcp },
  { path: 'rest-api', title: 'REST API', description: 'Authentication, errors and pagination.', group: 'Reference', body: RestApi },
  { path: 'configuration', title: 'Configuration', description: 'Every environment variable.', group: 'Reference', body: Configuration },
  { path: 'deploy', title: 'Deploy and operate', description: 'HTTPS, reverse proxies, upgrades and backups.', group: 'Operate', body: Deploy },
  { path: 'security', title: 'Security', description: 'Authentication, network protections and data handling.', group: 'Operate', body: Security },
]

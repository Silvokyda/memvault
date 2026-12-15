import { useQuery } from '@tanstack/react-query'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Callout, Code, CodeTabs, Method, slug } from './components'

/* The reference is generated from this server's OpenAPI document, so it always matches the
   running version. Wording, grouping and examples are curated here. */

type Schema = {
  $ref?: string; type?: string; format?: string; enum?: unknown[]; const?: unknown; default?: unknown
  anyOf?: Schema[]; items?: Schema; properties?: Record<string, Schema>; required?: string[]
  additionalProperties?: boolean | Schema; minimum?: number; maximum?: number; minLength?: number; maxLength?: number
  description?: string; title?: string
}
type Parameter = { name: string; in: 'query' | 'path' | 'header'; required?: boolean; schema: Schema; description?: string }
type Operation = {
  summary?: string; description?: string; parameters?: Parameter[]
  requestBody?: { content: Record<string, { schema: Schema }>; required?: boolean }
  responses: Record<string, { description: string; content?: Record<string, { schema: Schema }> }>
}
type OpenApi = { info: { version: string }; paths: Record<string, Record<string, Operation>>; components: { schemas: Record<string, Schema> } }

export type ApiOperation = { key: string; method: string; path: string; title: string; anchor: string; alias?: string; operation: Operation }
export type ApiGroup = { title: string; anchor: string; description: string; operations: ApiOperation[] }

const origin = typeof window === 'undefined' ? 'https://memory.example.com' : window.location.origin

const groups: { title: string; description: string; keys: string[] }[] = [
  { title: 'Memories', description: 'Create, read, search and change the status of individual memories.', keys: [
    'get /api/memories', 'post /api/memories', 'get /api/memories/search', 'get /api/memories/{memory_id}',
    'patch /api/memories/{memory_id}/status', 'delete /api/memories/{memory_id}'] },
  { title: 'Projects', description: 'Project listings, compiled context, checkpoints and project deletion.', keys: [
    'get /api/projects', 'get /api/project-summaries', 'get /api/projects/{project}/context',
    'post /api/projects/{project}/checkpoint', 'delete /api/projects/{project}'] },
  { title: 'Import and export', description: 'Move memories between instances as JSON.', keys: ['get /api/export', 'post /api/import'] },
  { title: 'Instance', description: 'Instance configuration and dashboard data.', keys: ['get /api/system', 'get /api/overview'] },
  { title: 'Connected apps', description: 'Apps that connected through OAuth, such as ChatGPT. Sign-in itself happens on /oauth/authorize, outside the REST API.', keys: [
    'get /api/oauth/clients', 'delete /api/oauth/clients/{client_id}'] },
]

const aliases: Record<string, string> = {
  'get /api/projects/{project}/context': 'get /api/project-context',
  'post /api/projects/{project}/checkpoint': 'post /api/project-checkpoints',
  'delete /api/projects/{project}': 'delete /api/project',
}

const copy: Record<string, [string, string?]> = {
  'get /api/memories': ['List memories', 'Returns a page of memories. Filter by project, status, kind, tags and creation or update dates.'],
  'post /api/memories': ['Create a memory', 'Saves a memory and returns it with `possible_conflicts`: similar, still-current memories of the same kind. Pass `supersedes` to replace older memories.'],
  'get /api/memories/search': ['Search memories', 'Ranked, status-aware search within one project. Proposed memories are down-weighted and superseded memories are excluded unless `include_superseded` is true.'],
  'get /api/memories/{memory_id}': ['Retrieve a memory', 'Returns one memory by id.'],
  'patch /api/memories/{memory_id}/status': ['Update a memory status', 'Verifies, demotes, supersedes or restores a memory. `superseded_by` is required when `status` is `superseded`.'],
  'delete /api/memories/{memory_id}': ['Delete a memory'],
  'get /api/projects': ['List projects', 'Every project with its memory count and the time of its latest memory.'],
  'get /api/project-summaries': ['List project summaries', 'Per-project counts by status, last activity and latest checkpoint, paginated.'],
  'get /api/projects/{project}/context': ['Get project context', 'Returns the compiled, token-bounded context block a model reads at the start of a session. Pass `q` to focus it on a topic.'],
  'post /api/projects/{project}/checkpoint': ['Create a checkpoint', 'Records where work stands. The new checkpoint supersedes the project\'s previous one.'],
  'delete /api/projects/{project}': ['Delete a project'],
  'get /api/export': ['Export memories', 'Returns every memory, or one project\'s memories, in the format `POST /api/import` accepts.'],
  'post /api/import': ['Import memories'],
  'get /api/system': ['Get instance information', 'Version, authentication mode and retrieval settings. Never includes secrets.'],
  'get /api/oauth/clients': ['List connected apps', 'Apps that have completed OAuth sign-in, with the hosts they return to, when they were last used and whether they still hold a valid refresh token.'],
  'delete /api/oauth/clients/{client_id}': ['Disconnect an app', 'Deletes the app and every token it holds. Its access stops immediately.'],
  'get /api/overview': ['Get overview', 'Instance-wide counts, recent memories, the review queue, recent checkpoints and project activity.'],
}

const fieldText: Record<string, string> = {
  project: 'Project name. Case-insensitive.',
  content: 'The memory itself, up to 20,000 characters.',
  kind: 'What sort of memory this is.',
  status: 'Whether the memory is current, tentative or replaced.',
  source: 'Where the memory came from, up to 200 characters.',
  tags: 'Up to 50 tags.', tag: 'Only memories with this tag. Repeat to require several.',
  meta: 'Free-form JSON metadata.', supersedes: 'Ids of memories this one replaces.',
  superseded_by: 'The memory that replaces this one.', superseded_by_id: 'The memory that replaced this one.',
  q: 'Search text.', mode: 'Ranking method.', limit: 'Maximum results.',
  include_superseded: 'Include replaced memories in results.', include_history: 'Include the superseded history section.',
  token_budget: 'Approximate size of the context. Defaults to the instance setting.',
  page: 'Page number.', page_size: 'Items per page.', sort: 'Sort order.',
  updated_from: 'Updated at or after this time.', updated_before: 'Updated before this time.',
  created_from: 'Created at or after this time.', created_before: 'Created before this time.',
  confirm: 'Repeat the project name to confirm deletion.', goal: 'What the work is trying to achieve.',
  done: 'Completed work.', next_steps: 'What to do next.', decisions: 'Choices made.', open_questions: 'Unresolved questions.',
  files: 'Files that matter for continuing.', memory_id: 'The memory id.', memories: 'The memories to import.',
  version: 'Export format version.', score: 'Relevance score. Only present in search results.',
  possible_conflicts: 'Similar current memories this one may contradict.', memory: 'The saved memory.',
  context: 'The compiled context text.', id: 'Unique id.', created_at: 'Creation time.', updated_at: 'Last change.',
}

const samples: Record<string, unknown> = {
  project: 'my-app', content: 'The API uses PostgreSQL 16.', q: 'database', kind: 'fact', status: 'verified', goal: 'Migrate the API to PostgreSQL 16',
  source: 'claude-code', confirm: 'my-app', memory_id: 42, id: 42, superseded_by_id: null, superseded_by: 42,
  tags: ['database'], tag: 'database', created_at: '2026-12-15T09:30:00+00:00', updated_at: '2026-12-15T09:30:00+00:00',
  last_activity: '2026-12-15T09:30:00+00:00', last_updated: '2026-12-15T09:30:00+00:00', score: null,
  context: "# Memory context for project 'my-app'\n\n## Current (verified)\n- [#42 fact, 2026-12-15] The API uses PostgreSQL 16.",
  version: '0.4.0', embedding_provider: 'openai', embedding_dimensions: 1536, context_token_budget: 2000,
  proposed_weight: 0.85, conflict_threshold: 0.75, authentication_required: true,
  done: ['Schema migrated'], next_steps: ['Switch the write path'], decisions: ['Keep the read replica'], open_questions: [], files: [],
  imported: 14, skipped_duplicates: 0, id_map: { '1': 42 }, deleted: 1, previously_superseded: [7],
  total: 1, page: 1, page_size: 25, memories: 14, verified: 10, proposed: 3, superseded: 1, projects: 4,
}

const requestBodies: Record<string, unknown> = {
  'post /api/memories': { project: 'my-app', content: 'The API uses PostgreSQL 16.', kind: 'fact', tags: ['database'], supersedes: [7] },
  'patch /api/memories/{memory_id}/status': { status: 'superseded', superseded_by: 43 },
  'post /api/projects/{project}/checkpoint': { goal: 'Migrate the API to PostgreSQL 16', done: ['Schema migrated'], next_steps: ['Switch the write path'] },
  'post /api/import': { version: 1, memories: [{ project: 'my-app', content: 'The API uses PostgreSQL 16.', kind: 'fact', status: 'verified' }] },
}

const extraQuery: Record<string, Record<string, string>> = {
  'get /api/memories': { project: 'my-app', status: 'verified' },
  'get /api/projects/{project}/context': { q: 'database' },
}

const refName = (ref: string) => ref.split('/').pop() ?? ref

function useOpenApi() {
  return useQuery({
    queryKey: ['openapi'], staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const response = await fetch('/openapi.json', { signal })
      if (!response.ok) throw new Error(`The OpenAPI document returned ${response.status}.`)
      return response.json() as Promise<OpenApi>
    },
  })
}

function operationsFrom(spec: OpenApi): ApiGroup[] {
  const all = new Map<string, Operation>()
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(methods)) all.set(`${method} ${path}`, operation)
  }
  const make = (key: string): ApiOperation | null => {
    const operation = all.get(key)
    if (!operation) return null
    const [method, path] = key.split(' ')
    const title = copy[key]?.[0] ?? operation.summary ?? path
    return { key, method, path, title, anchor: slug(title), alias: aliases[key]?.split(' ')[1], operation }
  }
  const used = new Set([...groups.flatMap((group) => group.keys), ...Object.values(aliases)])
  const result = groups.map((group) => ({
    title: group.title, anchor: slug(group.title), description: group.description,
    operations: group.keys.map(make).filter((item): item is ApiOperation => item !== null),
  }))
  const rest = [...all.keys()].filter((key) => !used.has(key)).map(make).filter((item): item is ApiOperation => item !== null)
  if (rest.length) result.push({ title: 'Other', anchor: 'other', description: 'Endpoints added since this page was written.', operations: rest })
  return result.filter((group) => group.operations.length)
}

export function useApiGroups() {
  const query = useOpenApi()
  return query.data ? operationsFrom(query.data) : []
}

/* ------------------------------------------------------------------ schema helpers */

function resolver(spec: OpenApi) {
  const resolve = (schema: Schema | undefined): Schema => {
    if (!schema) return {}
    if (schema.$ref) return { ...spec.components.schemas[refName(schema.$ref)], ...schema, $ref: undefined, title: refName(schema.$ref) }
    return schema
  }
  const nonNull = (schema: Schema) => schema.anyOf?.filter((item) => item.type !== 'null') ?? [schema]
  const typeLabel = (input: Schema | undefined): string => {
    if (!input) return 'any'
    if (input.anyOf) {
      const parts = input.anyOf.map(typeLabel)
      return parts.join(' | ')
    }
    const schema = resolve(input)
    if (schema.enum) return 'enum'
    if (schema.const !== undefined) return JSON.stringify(schema.const)
    if (schema.type === 'array') return `${typeLabel(schema.items)}[]`
    if (schema.format === 'date-time') return 'datetime'
    if (schema.type === 'object' && schema.properties && input.$ref) return refName(input.$ref)
    if (schema.type === 'object') return 'object'
    return schema.type ?? 'any'
  }
  const example = (input: Schema | undefined, name?: string, depth = 0): unknown => {
    const schema = resolve(input)
    const options = nonNull(schema)
    const kind = resolve(options[0]).type ?? schema.type
    if (name && name in samples) {
      const value = samples[name]
      const fits = value === null || (Array.isArray(value) ? kind === 'array' : kind === undefined || typeof value === (kind === 'integer' ? 'number' : kind))
      if (fits) return value
    }
    if (schema.anyOf) return example(options[0], name, depth)
    if (schema.enum) return schema.enum[0]
    if (schema.const !== undefined) return schema.const
    if (depth > 4) return null
    switch (schema.type) {
      case 'string': return schema.format === 'date-time' ? '2026-12-15T09:30:00+00:00' : 'string'
      case 'integer': return 1
      case 'number': return 0.5
      case 'boolean': return false
      case 'array': return [example(schema.items, name?.replace(/s$/, ''), depth + 1)]
      case 'object': {
        if (!schema.properties) return {}
        return Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, example(value, key, depth + 1)]))
      }
      default: return null
    }
  }
  const constraints = (input: Schema): string[] => {
    const schema = resolve(nonNull(input)[0])
    const out: string[] = []
    const enumValues = schema.enum ?? resolve(input).enum
    if (enumValues) out.push(`One of ${enumValues.map((value) => String(value)).join(', ')}.`)
    if (schema.minimum !== undefined && schema.maximum !== undefined) out.push(`From ${schema.minimum.toLocaleString()} to ${schema.maximum.toLocaleString()}.`)
    else if (schema.minimum !== undefined) out.push(`At least ${schema.minimum}.`)
    if (schema.maxLength !== undefined) out.push(`Up to ${schema.maxLength.toLocaleString()} characters.`)
    return out
  }
  return { resolve, typeLabel, example, constraints }
}

/* Renders `code` spans in curated or docstring text. */
function inline(text: string): ReactNode {
  return text.split(/(`[^`]+`)/).map((part, index) => part.startsWith('`') ? <code key={index}>{part.slice(1, -1)}</code> : <Fragment key={index}>{part}</Fragment>)
}

function display(value: unknown) {
  if (value === undefined || value === null) return null
  if (Array.isArray(value) && value.length === 0) return null
  if (typeof value === 'object' && Object.keys(value as object).length === 0) return null
  return <code>{JSON.stringify(value)}</code>
}

/* ------------------------------------------------------------------ code samples */

function samplesFor(op: ApiOperation, body: unknown, query: Record<string, string>) {
  const path = op.path.replace('{memory_id}', '42').replace('{project}', 'my-app')
  const search = new URLSearchParams(query).toString()
  const url = `${origin}${path}${search ? `?${search}` : ''}`
  const method = op.method.toUpperCase()
  const json = body === undefined ? '' : JSON.stringify(body, null, 2)
  const pyJson = json.replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None')
  // Without a body, curl -G keeps each query parameter on its own readable line.
  const split = Boolean(search) && !json
  const curl = [`curl${split ? ' -G' : ''}${method === 'GET' ? '' : ` -X ${method}`} "${split ? `${origin}${path}` : url}"`,
    '  -H "Authorization: Bearer $MEMVAULT_API_TOKEN"']
  if (split) curl.push(...Object.entries(query).map(([key, value]) => `  --data-urlencode "${key}=${value}"`))
  if (json) curl.push('  -H "Content-Type: application/json"', `  -d '${JSON.stringify(body)}'`)
  const python = [
    'import os, httpx', '',
    'headers = {"Authorization": f"Bearer {os.environ[\'MEMVAULT_API_TOKEN\']}"}',
    `response = httpx.${op.method}(`, `    "${origin}${path}",`,
    ...(search ? [`    params=${JSON.stringify(query).replace(/":/g, '": ')},`] : []),
    '    headers=headers,', ...(json ? [`    json=${pyJson.replace(/\n/g, '\n    ')},`] : []), ')',
    'response.raise_for_status()', 'print(response.json())',
  ]
  const javascript = [
    `const response = await fetch("${url}", {`,
    ...(method === 'GET' ? [] : [`  method: "${method}",`]),
    '  headers: {', '    Authorization: `Bearer ${process.env.MEMVAULT_API_TOKEN}`,',
    ...(json ? ['    "Content-Type": "application/json",'] : []), '  },',
    ...(json ? [`  body: JSON.stringify(${json.replace(/\n/g, '\n  ')}),`] : []), '})',
    'const data = await response.json()',
  ]
  return { curl: curl.join(' \\\n'), python: python.join('\n'), javascript: javascript.join('\n') }
}

const responseOverrides: Record<string, unknown> = {
  'get /api/projects': [{ project: 'my-app', memories: 14, last_updated: '2026-12-15T09:30:00+00:00' }],
}

/* ------------------------------------------------------------------ rendering */

function FieldRows({ rows }: { rows: { name: string; type: string; required?: boolean; text: ReactNode }[] }) {
  return <dl className="api-fields">
    {rows.map((row) => <div key={row.name}>
      <dt><code>{row.name}</code><span className="api-type">{row.type}</span>{row.required && <span className="api-required">required</span>}</dt>
      <dd>{row.text}</dd>
    </div>)}
  </dl>
}

function OperationSection({ op, spec }: { op: ApiOperation; spec: OpenApi }) {
  const schema = resolver(spec)
  const { operation } = op
  const description = copy[op.key]?.[1] ?? operation.description ?? ''
  const extra = copy[op.key]?.[1] && operation.description ? operation.description : ''
  const params = (operation.parameters ?? []).filter((param) => param.in !== 'header')
  const bodySchema = operation.requestBody?.content['application/json']?.schema
  const body = bodySchema ? schema.resolve(bodySchema) : undefined
  const [status, response] = Object.entries(operation.responses).find(([code]) => code.startsWith('2')) ?? []
  const responseSchema = response?.content?.['application/json']?.schema
  const generated = responseOverrides[op.key] ?? (responseSchema && Object.keys(responseSchema).length ? schema.example(responseSchema) : undefined)
  // Only search results carry a relevance score.
  const responseExample = op.key === 'get /api/memories/search' && Array.isArray(generated)
    ? generated.map((item) => ({ ...item, score: 0.0328 })) : generated
  const requiredQuery = Object.fromEntries(params.filter((param) => param.in === 'query' && param.required)
    .map((param) => [param.name, String(samples[param.name] ?? 'value')]))
  const query = { ...requiredQuery, ...extraQuery[op.key] }
  const requestBody = bodySchema ? requestBodies[op.key] ?? schema.example(bodySchema) : undefined
  const describe = (name: string, input: Schema, given?: string) => <>
    {given ?? fieldText[name] ?? ''} {schema.constraints(input).join(' ')}
    {display(schema.resolve(input).default) && <> Default {display(schema.resolve(input).default)}.</>}
  </>

  return <section className="api-op" id={op.anchor} aria-labelledby={`${op.anchor}-title`}>
    <div className="api-op-text">
      <h3 id={`${op.anchor}-title`}><a href={`#${op.anchor}`} className="doc-anchor">{op.title}</a></h3>
      <p className="api-endpoint"><Method method={op.method} /><code>{op.path}</code></p>
      {description && <p>{inline(description)}</p>}
      {extra && extra.split(/\n\s*\n/).map((paragraph) => <p key={paragraph}>{inline(paragraph.replace(/\s*\n\s*/g, ' '))}</p>)}
      {op.alias && <p className="api-alias">Also available as <Method method={op.method} /><code>{op.alias}</code> with <code>?project=</code>, for project names that contain slashes.</p>}
      {params.length > 0 && <>
        <h4>{params.some((param) => param.in === 'path') ? 'Parameters' : 'Query parameters'}</h4>
        <FieldRows rows={params.map((param) => ({
          name: param.name, type: `${param.in === 'path' ? 'path · ' : ''}${schema.typeLabel(param.schema)}`, required: param.required,
          text: describe(param.name, param.schema, param.description && !fieldText[param.name] ? param.description : undefined),
        }))} />
      </>}
      {body?.properties && <>
        <h4>Request body</h4>
        <FieldRows rows={Object.entries(body.properties).map(([name, field]) => ({
          name, type: schema.typeLabel(field), required: body.required?.includes(name), text: describe(name, field),
        }))} />
      </>}
      {status && <>
        <h4>Response</h4>
        <p className="api-response"><span className="api-status">{status}</span>
          {responseSchema?.$ref ? <>Returns <code>{refName(responseSchema.$ref)}</code>.</>
            : responseSchema?.type === 'array' && responseSchema.items?.$ref ? <>Returns a list of <code>{refName(responseSchema.items.$ref)}</code>.</>
              : <>JSON.</>}
        </p>
      </>}
    </div>
    <div className="api-op-code">
      <CodeTabs title="Request" samples={samplesFor(op, requestBody, query)} />
      {responseExample !== undefined && <Code lang="json" title={`Response ${status}`}>{JSON.stringify(responseExample, null, 2)}</Code>}
    </div>
  </section>
}

export default function ApiReference() {
  const query = useOpenApi()
  const spec = query.data
  return <>
    <header className="doc-header">
      <p className="doc-eyebrow">Reference</p>
      <h1>API reference</h1>
      <p className="doc-lead">Every REST endpoint on this instance{spec && <>, version {spec.info.version}</>}. Generated from{' '}
        <a href="/openapi.json">/openapi.json</a>. Read <Link to="/docs/rest-api">REST API</Link> first for authentication and errors,
        or try requests in <a href="/docs/swagger">Swagger UI</a>.</p>
    </header>
    {query.isPending && <p className="muted">Loading the API description…</p>}
    {query.isError && <Callout tone="warning" title="The API description could not be loaded">{query.error.message} Open <a href="/openapi.json">/openapi.json</a> directly.</Callout>}
    {spec && operationsFrom(spec).map((group) => <section key={group.anchor} className="api-group" aria-labelledby={group.anchor}>
      <h2 id={group.anchor}><a href={`#${group.anchor}`} className="doc-anchor">{group.title}</a></h2>
      <p className="muted">{group.description}</p>
      {group.operations.map((op) => <OperationSection key={op.key} op={op} spec={spec} />)}
    </section>)}
  </>
}

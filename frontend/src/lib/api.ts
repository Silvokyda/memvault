export const kinds = ['fact', 'decision', 'preference', 'task', 'checkpoint', 'note'] as const
export const statuses = ['verified', 'proposed', 'superseded'] as const
export const modes = ['hybrid', 'vector', 'keyword'] as const
export type Kind = typeof kinds[number]
export type Status = typeof statuses[number]
export type Mode = typeof modes[number]

export interface Memory {
  id: number
  project: string
  kind: Kind
  status: Status
  content: string
  source: string | null
  tags: string[]
  meta: Record<string, unknown>
  superseded_by_id: number | null
  created_at: string | null
  updated_at: string | null
  score: number | null
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

export type Counts = Record<Status | 'memories', number>
export interface Project extends Counts {
  project: string
  last_activity: string
  latest_checkpoint: { id: number; created_at: string } | null
}

export interface Overview extends Counts {
  projects: number
  recent: Memory[]
  proposed_recent: Memory[]
  checkpoints: Memory[]
  project_activity: Project[]
}

export interface Instance {
  version: string
  authentication_required: boolean
  embedding_provider: 'hash' | 'openai' | 'ollama'
  embedding_dimensions: number
  context_token_budget: number
  proposed_weight: number
  conflict_threshold: number
  oauth_enabled?: boolean
}

export interface ConnectedApp {
  id: string
  name: string
  redirect_hosts: string[]
  created_at: string
  last_used_at: string | null
  connected: boolean
}

export interface Health {
  status: 'ok' | 'error'
  database?: 'unreachable'
  version: string
}

export interface SaveResult {
  memory: Memory
  possible_conflicts: Memory[]
}

export interface ImportResult {
  imported: number
  skipped_duplicates: number
  superseded?: number
  id_map: Record<string, number>
}

export type Params = Record<string, string | number | boolean | string[] | null | undefined>

export function withQuery(path: string, params: Params) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value)) value.forEach((item) => query.append(key, item))
    else query.set(key, String(value))
  }
  const search = query.toString()
  return search ? `${path}?${search}` : path
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message)
    this.name = 'ApiError'
  }
}

export type RequestOptions = RequestInit & { responseType?: 'blob' }

export async function request<T>(path: string, token: string, init?: RequestOptions): Promise<T> {
  const { responseType, ...options } = init ?? {}
  const headers = new Headers(options.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (options.body) headers.set('Content-Type', 'application/json')
  const response = await fetch(path, {
    ...options, headers, credentials: 'omit', cache: 'no-store', redirect: 'error',
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    let message = `Request failed (HTTP ${response.status})`
    if (typeof body?.detail === 'string') message = body.detail
    if (Array.isArray(body?.detail)) {
      message = body.detail.slice(0, 5).map((field: { loc?: string[]; msg?: string }) =>
        `${field.loc?.slice(1).join('.') || 'Request'}: ${field.msg || 'Invalid value'}`).join('\n')
    }
    throw new ApiError(response.status, message)
  }
  if (response.status === 204) return undefined as T
  return responseType === 'blob' ? await response.blob() as T : response.json()
}

export async function getHealth(signal?: AbortSignal): Promise<Health> {
  const response = await fetch('/health', { signal, cache: 'no-store', credentials: 'omit' })
  if (!response.ok && response.status !== 503) throw new ApiError(response.status, 'Health endpoint unavailable')
  const health: Health = await response.json()
  if (health.status !== 'ok' && health.status !== 'error') throw new Error('Invalid health response')
  return health
}

export type Api = <T>(path: string, init?: RequestOptions) => Promise<T>

export function json(method: string, value: unknown): RequestInit {
  return { method, body: JSON.stringify(value) }
}

export function friendlyError(error: unknown) {
  if (error instanceof TypeError) return 'Could not reach this instance. Check the server and your connection.'
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

export async function downloadBackup(api: Api, project?: string, signal?: AbortSignal) {
  const data = await api<Blob>(withQuery('/api/export', { project }), { signal, responseType: 'blob' })
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  const filename = project?.replace(/[^a-z0-9._-]+/gi, '-').slice(0, 80) || 'instance'
  link.href = url
  link.download = `memvault-${filename}-${new Date().toISOString().slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

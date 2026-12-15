const protocol = '2025-11-25'

type RpcResponse = {
  jsonrpc?: '2.0'
  id?: number
  result?: { protocolVersion?: string; serverInfo?: { name?: string; version?: string }; tools?: { name: string }[] }
  error?: { message?: string }
}

export type McpCheck =
  | { state: 'ready'; protocol: string; tools: string[] }
  | { state: 'rejected' | 'unavailable' | 'invalid'; detail: string }

async function rpcBody(response: Response, id: number): Promise<RpcResponse> {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) return response.json()
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Empty MCP response')
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (buffer.length < 65_536) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const events = buffer.split(/\r?\n\r?\n/)
      buffer = events.pop() ?? ''
      for (const event of events) {
        const data = event.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n')
        if (!data) continue
        const message: RpcResponse = JSON.parse(data)
        if (message.id === id) return message
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  throw new Error('No matching MCP response')
}

export async function checkMcp(token: string, signal?: AbortSignal): Promise<McpCheck> {
  const timeout = AbortSignal.timeout(8000)
  const headers = new Headers({ Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' })
  if (token) headers.set('Authorization', `Bearer ${token}`)
  let reached = false
  let session = ''

  const post = (body: object) => fetch('/mcp/', {
    method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', ...body }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    credentials: 'omit', cache: 'no-store', redirect: 'error',
  })

  try {
    const initialized = await post({
      id: 1, method: 'initialize',
      params: { protocolVersion: protocol, capabilities: {}, clientInfo: { name: 'MemVault web check', version: '1' } },
    })
    reached = true
    if (initialized.status === 401 || initialized.status === 403) {
      return { state: 'rejected', detail: `Endpoint reachable, request rejected (HTTP ${initialized.status}). Check the token and host allowlist.` }
    }
    if (!initialized.ok) return { state: 'invalid', detail: `Endpoint answered HTTP ${initialized.status}. Check proxy routing and MEMVAULT_ALLOWED_HOSTS.` }
    const reply = await rpcBody(initialized, 1)
    const negotiated = reply.result?.protocolVersion
    session = initialized.headers.get('mcp-session-id') ?? ''
    if (!negotiated || reply.result?.serverInfo?.name?.toLowerCase() !== 'memvault') {
      return { state: 'invalid', detail: 'The endpoint did not return a MemVault MCP handshake.' }
    }
    headers.set('MCP-Protocol-Version', negotiated)
    if (session) headers.set('Mcp-Session-Id', session)
    const notification = await post({ method: 'notifications/initialized' })
    if (!notification.ok) return { state: 'invalid', detail: `MCP initialization was rejected (HTTP ${notification.status}).` }
    const listed = await post({ id: 2, method: 'tools/list', params: {} })
    if (!listed.ok) return { state: 'invalid', detail: `The MCP tool list failed (HTTP ${listed.status}).` }
    const tools = (await rpcBody(listed, 2)).result?.tools?.map((tool) => tool.name)
    if (!tools?.includes('get_context')) return { state: 'invalid', detail: 'MCP responded, but the MemVault tool list was incomplete.' }
    return { state: 'ready', protocol: negotiated, tools }
  } catch (error) {
    if (signal?.aborted) throw error
    return reached ? { state: 'invalid', detail: 'The MCP endpoint answered, but the protocol check did not complete.' } :
      { state: 'unavailable', detail: 'Unable to reach the MCP endpoint. Check the proxy and server.' }
  } finally {
    if (session) void fetch('/mcp/', {
      method: 'DELETE', headers, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(2500),
    }).catch(() => undefined)
  }
}

export function validMcpUrl(value: string) {
  try {
    const url = new URL(value)
    return /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash ? url.href : null
  } catch { return null }
}

export function shellQuote(value: string) {
  return `'${value.replaceAll("'", "'\"'\"'")}'`
}

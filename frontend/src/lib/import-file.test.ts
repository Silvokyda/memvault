import { describe, expect, it } from 'vitest'
import { parseBackup } from './import-file'
import { withQuery } from './api'
import { shellQuote, validMcpUrl } from './mcp'

describe('backup validation', () => {
  it('accepts version 1 records and preserves supersession references', () => {
    const value = parseBackup('\uFEFF' + JSON.stringify({
      version: 1, memories: [
        { id: 1, project: 'demo', content: 'Old', status: 'superseded', superseded_by_id: 2 },
        { id: 2, project: 'Demo', content: 'New', kind: 'note', meta: { checked: true } },
      ],
    }))
    expect(value.projectCount).toBe(1)
    expect(value.data.memories[0].superseded_by_id).toBe(2)
    expect(value.data.memories[1].meta).toEqual({ checked: true })
  })

  it('rejects unsupported, malformed and ambiguous files', () => {
    expect(() => parseBackup('<html/>')).toThrow('not valid JSON')
    expect(() => parseBackup('{"version":2,"memories":[]}')).toThrow('version')
    expect(() => parseBackup('{"memories":[{"project":"demo","content":{}}]}')).toThrow('Memory 1, content')
    expect(() => parseBackup(JSON.stringify({ memories: Array(2).fill({ id: 1, project: 'demo', content: 'Copy' }) }))).toThrow('repeats ID')
  })

  it('accepts backend exports with astral Unicode characters at the supported limit', () => {
    const content = '𐐷'.repeat(20_000)
    const backup = parseBackup(JSON.stringify({ memories: [{ project: 'demo', content }] }))
    expect(backup.data.memories[0].content).toBe(content)
  })
})

describe('URL and client configuration', () => {
  it('encodes namespaces and repeated filters without changing false values', () => {
    const query = withQuery('/api/memories', { project: 'infra/core & qa', tag: ['one', 'two'], include_superseded: false })
    const url = new URL(query, 'http://localhost')
    expect(url.searchParams.get('project')).toBe('infra/core & qa')
    expect(url.searchParams.getAll('tag')).toEqual(['one', 'two'])
    expect(url.searchParams.get('include_superseded')).toBe('false')
  })

  it('rejects credentials and active protocols and quotes shell arguments', () => {
    expect(validMcpUrl('javascript:alert(1)')).toBeNull()
    expect(validMcpUrl('https://user:token@host/mcp')).toBeNull()
    expect(validMcpUrl('https://host/mcp?token=secret')).toBeNull()
    expect(validMcpUrl('https://host/mcp')).toBe('https://host/mcp')
    expect(shellQuote("a'b")).toBe("'a'\"'\"'b'")
  })
})

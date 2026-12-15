import { z } from 'zod'
import { kinds, statuses } from './api'

export const MAX_IMPORT_BYTES = 64 * 1024 * 1024
const codePoints = (value: string) => Array.from(value).length
const memorySchema = z.object({
  id: z.number().int().nullable().optional(),
  project: z.string().refine((value) => value.trim() && codePoints(value) <= 200, 'Enter a project of up to 200 characters'),
  content: z.string().refine((value) => value.trim() && codePoints(value.trim()) <= 20_000, 'Enter content of up to 20,000 characters'),
  kind: z.enum(kinds).optional(),
  status: z.enum(statuses).optional(),
  source: z.string().refine((value) => codePoints(value) <= 200, 'Source may contain up to 200 characters').nullable().optional(),
  tags: z.array(z.string()).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
  superseded_by_id: z.number().int().nullable().optional(),
  created_at: z.string().nullable().optional(),
})

const envelope = z.object({
  version: z.literal(1).optional(),
  memories: z.array(memorySchema).max(5000, 'Import at most 5,000 memories in one file'),
})

export function parseBackup(text: string) {
  let value: unknown
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw new Error('The selected file is not valid JSON.') }
  const result = envelope.safeParse(value)
  if (!result.success) {
    const first = result.error.issues[0]
    const [root, row, field] = first.path
    throw new Error(typeof row === 'number' ? `Memory ${row + 1}, ${String(field ?? 'record')}: ${first.message}` :
      `${String(root ?? 'File')}: ${first.message}`)
  }
  const ids = new Set<number>()
  for (const [index, memory] of result.data.memories.entries()) {
    if (memory.id != null) {
      if (ids.has(memory.id)) throw new Error(`Memory ${index + 1} repeats ID ${memory.id}.`)
      ids.add(memory.id)
    }
    const tags = new Set(memory.tags?.map((tag) => tag.trim().toLowerCase()).filter(Boolean))
    if (tags.size > 50 || [...tags].some((tag) => codePoints(tag) > 100)) throw new Error(`Memory ${index + 1} exceeds the tag limits.`)
  }
  return { data: result.data, projectCount: new Set(result.data.memories.map((item) => item.project.trim().toLowerCase())).size }
}

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getHealth, type Memory, type Page, type Params, type Project, withQuery } from './api'
import { useSession } from './session'

export function useHealth() {
  return useQuery({
    queryKey: ['health'], queryFn: ({ signal }) => getHealth(signal),
    refetchInterval: 30_000, staleTime: 15_000,
  })
}

export function useProjects(params: Params = {}, enabled = true) {
  const { api } = useSession()
  return useQuery({
    queryKey: ['projects', params],
    queryFn: ({ signal }) => api<Page<Project>>(withQuery('/api/project-summaries', params), { signal }),
    enabled,
  })
}

export function useMemory(id: number | null) {
  const { api } = useSession()
  return useQuery({
    queryKey: ['memory', id],
    queryFn: ({ signal }) => api<Memory>(`/api/memories/${id}`, { signal }),
    enabled: id !== null,
  })
}

export function useRefreshData() {
  const client = useQueryClient()
  return () => client.invalidateQueries({
    predicate: (query) => query.queryKey[0] !== 'health' && query.queryKey[0] !== 'mcp',
  })
}

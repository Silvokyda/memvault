import { modes } from './api'
import { readPreference, writePreference } from './utils'

export function getRetrievalPreferences() {
  const limits = ['5', '10', '20', '50', '100'] as const
  return {
    mode: readPreference('retrieval-mode', modes, 'hybrid'),
    limit: Number(readPreference('retrieval-limit', limits, '10')),
    include: readPreference('retrieval-history', ['yes', 'no'], 'no') === 'yes',
  }
}

export function saveRetrievalPreferences(values: ReturnType<typeof getRetrievalPreferences>) {
  writePreference('retrieval-mode', values.mode)
  writePreference('retrieval-limit', String(values.limit))
  writePreference('retrieval-history', values.include ? 'yes' : 'no')
}

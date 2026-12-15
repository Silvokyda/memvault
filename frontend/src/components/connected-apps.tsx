import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Empty, Failure, Loading, Section } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import type { ConnectedApp } from '@/lib/api'
import { useSession } from '@/lib/session'
import { dateLabel } from '@/lib/utils'

export function ConnectedApps() {
  const { api, instance } = useSession()
  const client = useQueryClient()
  const [target, setTarget] = useState<ConnectedApp | null>(null)
  const apps = useQuery({
    queryKey: ['oauth-clients'],
    queryFn: ({ signal }) => api<ConnectedApp[]>('/api/oauth/clients', { signal }),
    enabled: instance.oauth_enabled === true,
  })
  const disconnect = useMutation({
    mutationFn: (id: string) => api<void>(`/api/oauth/clients/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => { setTarget(null); void client.invalidateQueries({ queryKey: ['oauth-clients'] }) },
  })

  if (!instance.oauth_enabled) return null
  return <Section title="Connected apps" action={<span className="muted">OAuth</span>}>
    {apps.isPending ? <div className="section-body"><Loading /></div> :
      apps.isError ? <div className="section-body"><Failure error={apps.error} retry={() => void apps.refetch()} /></div> :
      apps.data.length === 0 ? <Empty title="No apps connected">Apps such as ChatGPT appear here after you approve them on the MemVault sign-in page.</Empty> :
      <ul className="connected-apps">{apps.data.map((app) => <li key={app.id}>
        <div className="connected-app-text">
          <strong>{app.name}</strong>
          <span className="muted">{app.redirect_hosts.join(', ')} · {app.connected ? `last used ${app.last_used_at ? dateLabel(app.last_used_at) : 'never'}` : 'signed out'}</span>
        </div>
        <Button size="small" variant="ghost" onClick={() => { disconnect.reset(); setTarget(app) }}>Disconnect</Button>
      </li>)}</ul>}
    <p className="section-footnote">Disconnecting stops an app's access immediately. Rotating the instance token disconnects every app.</p>
    {target && <Modal open onOpenChange={(open) => { if (!open && !disconnect.isPending) setTarget(null) }}
      title={`Disconnect ${target.name}?`} description="Its access tokens stop working now. To use it again, connect it again from the app.">
      {disconnect.isError && <Failure error={disconnect.error} />}
      <footer className="dialog-actions">
        <Button disabled={disconnect.isPending} onClick={() => setTarget(null)}>Cancel</Button>
        <Button variant="danger" disabled={disconnect.isPending} onClick={() => disconnect.mutate(target.id)}>
          {disconnect.isPending ? 'Disconnecting…' : 'Disconnect'}
        </Button>
      </footer>
    </Modal>}
  </Section>
}

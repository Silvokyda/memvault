import { ArrowRight, ExternalLink, Monitor, Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Field, PageTitle, Section } from '@/components/common'
import { ConnectedApps } from '@/components/connected-apps'
import { Button } from '@/components/ui/button'
import { modes, type Mode } from '@/lib/api'
import { themes, type Theme } from '@/lib/appearance'
import { getRetrievalPreferences, saveRetrievalPreferences } from '@/lib/retrieval-preferences'
import { useSession } from '@/lib/session'

const themeIcons = { system: Monitor, light: Sun, dark: Moon }
const repo = 'https://github.com/Silvokyda/memvault'

export default function Settings({ theme, setTheme }: { theme: Theme; setTheme: (value: Theme) => void }) {
  const { instance } = useSession()
  const [preferences, setPreferences] = useState(getRetrievalPreferences)
  const [saved, setSaved] = useState(false)
  return <>
    <PageTitle title="Settings" />
    <div className="settings-layout">
      <Section title="Appearance">
        <div className="section-body form-stack">
          <span className="field-label">Theme</span>
          <div className="theme-buttons" role="group" aria-label="Theme">
            {themes.map((value) => {
              const Icon = themeIcons[value]
              return <Button key={value} aria-pressed={theme === value} onClick={() => setTheme(value)}><Icon />{value}</Button>
            })}
          </div>
          <p className="muted">Saved in this browser.</p>
        </div>
      </Section>
      <Section title="Playground defaults">
        <form className="section-body form-stack" onSubmit={(event) => {
          event.preventDefault()
          saveRetrievalPreferences(preferences)
          setSaved(true)
        }}>
          <div className="form-columns">
            <Field label="Retrieval mode">{(id) => <select id={id} value={preferences.mode} onChange={(event) => {
              setSaved(false); setPreferences({ ...preferences, mode: event.target.value as Mode })
            }}>
              {modes.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>}</Field>
            <Field label="Result limit">{(id) => <select id={id} value={preferences.limit} onChange={(event) => {
              setSaved(false); setPreferences({ ...preferences, limit: Number(event.target.value) })
            }}>
              {[5, 10, 20, 50, 100].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>}</Field>
          </div>
          <label className="checkbox"><input type="checkbox" checked={preferences.include} onChange={(event) => {
            setSaved(false); setPreferences({ ...preferences, include: event.target.checked })
          }} /> Include superseded memories by default</label>
          <div className="actions"><Button size="small" type="submit">Save defaults</Button>{saved && <span className="text-good" role="status">Saved in this browser</span>}</div>
        </form>
      </Section>
      <Section title="Instance settings" action={<span className="muted">Environment-controlled</span>}>
        <dl className="property-list section-body">
          <div><dt>Installed version</dt><dd className="mono">v{instance.version}</dd></div>
          <div><dt>Instance URL</dt><dd className="mono">{window.location.origin}</dd></div>
          <div><dt>Embedding provider</dt><dd>{instance.embedding_provider}</dd></div>
          <div><dt>Vector dimensions</dt><dd>{instance.embedding_dimensions}</dd></div>
          <div><dt>Context token budget</dt><dd>{instance.context_token_budget.toLocaleString()}</dd></div>
          <div><dt>Proposed weight</dt><dd>{instance.proposed_weight}</dd></div>
          <div><dt>Conflict threshold</dt><dd>{instance.conflict_threshold}</dd></div>
        </dl>
        <p className="section-footnote">Changing the embedding provider or dimensions requires exporting, creating a database with the new configuration, and re-importing the memories.</p>
      </Section>
      <ConnectedApps />
      <Section title="Access and backups">
        <div className="section-body form-stack">
          <p>{instance.authentication_required ? 'The instance token grants full access. The browser keeps it in memory for the current tab session.' :
            'Authentication is disabled by environment configuration. Restrict this instance to local development.'}</p>
          <p className="muted">Use HTTPS for remote access. Rotate the token in the instance environment and restart MemVault when access changes.</p>
          <div className="settings-links">
            <Link to="/connections">Connection configuration <ArrowRight size={14} /></Link>
            <Link to="/transfer">Import & export <ArrowRight size={14} /></Link>
            <a href={`${repo}#backups`} target="_blank" rel="noreferrer">Backup and restore instructions <ExternalLink size={14} /></a>
            <a href="/docs" target="_blank" rel="noreferrer">Documentation <ExternalLink size={14} /></a>
            <a href={`${repo}/blob/main/SECURITY.md`} target="_blank" rel="noreferrer">Security policy <ExternalLink size={14} /></a>
          </div>
        </div>
      </Section>
    </div>
  </>
}

import { useMutation } from '@tanstack/react-query'
import { ArrowRight, Check, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Failure, memoryHref, projectHref, Section } from './common'
import { Button } from './ui/button'
import { json, type Memory, type SaveResult, withQuery } from '@/lib/api'
import { useRefreshData } from '@/lib/queries'
import { useSession } from '@/lib/session'

interface Progress { step: number; project?: string; memory?: number }
const key = 'memvault.sample-setup'
const original = 'Sample memory: the example service deploys on Tuesdays.'
const revised = 'Sample memory: the example service deploys on Thursdays.'
const source = 'memvault-sample-setup'

function savedProgress(): Progress {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Progress>
    if (Number.isInteger(stored.step) && stored.step! >= 0 && stored.step! <= 6 &&
      (stored.step === 0 || (typeof stored.project === 'string' && /^sample-setup-[a-f0-9]+$/.test(stored.project) && Number.isInteger(stored.memory)))) {
      return stored as Progress
    }
  } catch { /* Start again when storage is disabled or invalid. */ }
  return { step: 0 }
}

const steps = [
  'Authenticate', 'Create a sample project', 'Save a second sample memory', 'Retrieve the sample',
  'Connect an AI client', 'Supersede the sample memory', 'Save a checkpoint',
]
const actions = ['Create sample project', 'Save sample note', 'Retrieve sample', 'Continue', 'Save replacement', 'Save sample checkpoint']

export function SetupGuide({ onClose }: { onClose: () => void }) {
  const { api } = useSession()
  const refresh = useRefreshData()
  const [progress, setProgress] = useState(savedProgress)
  const [retrieved, setRetrieved] = useState<Memory | null>(null)
  const [verified, setVerified] = useState(false)
  function advance(next: Progress) {
    setProgress(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* The guide still works in this tab. */ }
  }
  const next = useMutation({
    mutationFn: async () => {
      const { step, project, memory } = progress
      if (step === 0) {
        const name = `sample-setup-${crypto.getRandomValues(new Uint32Array(2)).join('').slice(0, 12)}`
        const result = await api<SaveResult>('/api/memories', json('POST', { project: name, content: original, source, tags: ['sample'] }))
        return { step: 1, project: name, memory: result.memory.id }
      }
      if (step === 1) {
        await api('/api/memories', json('POST', { project, content: 'Sample note: verify the staging release before deployment.', kind: 'note', source, tags: ['sample'] }))
      }
      if (step === 2) {
        const results = await api<Memory[]>(withQuery('/api/memories/search', { project, q: 'deploys Tuesdays', mode: 'keyword' }))
        const sample = results.find((item) => item.id === memory && item.source === source)
        if (!sample) throw new Error('The saved sample memory could not be retrieved.')
        setRetrieved(sample)
      }
      if (step === 4) {
        const previous = await api<Memory>(`/api/memories/${memory}`)
        if (previous.source !== source || previous.content !== original || previous.project !== project || previous.status !== 'verified') {
          throw new Error('The original sample memory changed. Use the memory explorer to review it.')
        }
        await api('/api/memories', json('POST', { project, content: revised, source, tags: ['sample'], supersedes: [memory] }))
      }
      if (step === 5) await api(withQuery('/api/project-checkpoints', { project }), json('POST', {
        goal: 'Sample checkpoint: hand off the example deployment schedule',
        done: ['Recorded the Thursday deployment schedule'],
        next_steps: ['Verify the next staging deployment'], source,
      }))
      return { ...progress, step: step + 1 }
    },
    onSuccess: (value) => { advance(value); void refresh() },
  })

  return <Section title="Setup guide" className="setup-guide"
    action={<Button size="small" variant="ghost" onClick={onClose}><X /> {progress.step >= 6 ? 'Close' : 'Hide guide'}</Button>}>
    <div className="section-body">
      <ol className="setup-steps">{steps.map((step, index) => <li key={step} aria-current={index === progress.step + 1 ? 'step' : undefined}>
        <span className="step-number">{index <= progress.step ? <Check size={14} /> : index + 1}</span> {step}
      </li>)}</ol>
      <div className="setup-controls form-stack">
        {progress.step === 0 && <p>The guide creates an isolated sample project. You can hide the guide and resume from Overview.</p>}
        {retrieved && <p className="notice"><Link to={memoryHref(retrieved.id)}>Retrieved #{retrieved.id}</Link> · {retrieved.content}</p>}
        {progress.step === 3 && <>
          <div><Button asChild size="small"><Link to="/connections">Open AI Connections <ArrowRight /></Link></Button></div>
          <label className="checkbox"><input type="checkbox" checked={verified} onChange={(event) => setVerified(event.target.checked)} /> I called a MemVault tool from my client.</label>
          <div><Button size="small" variant="ghost" onClick={() => advance({ ...progress, step: 4 })}>Skip client setup</Button></div>
        </>}
        {progress.step === 4 && <p>Save the Thursday schedule and keep the original Tuesday schedule as history.</p>}
        {next.isError && <Failure error={next.error} />}
        {progress.step < 6 ? <div><Button variant="primary" size="small" disabled={next.isPending || (progress.step === 3 && !verified)} onClick={() => next.mutate()}>
          {next.isPending ? 'Working…' : actions[progress.step]}
        </Button></div> : <p className="text-good" role="status">Sample workflow complete.</p>}
        {progress.project && <Link to={projectHref(progress.project)}>Open sample project</Link>}
      </div>
    </div>
  </Section>
}

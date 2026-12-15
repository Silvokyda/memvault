import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Play } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { CopyButton, Empty, Failure, Field, Loading, memoryHref, memoryTitle, PageTitle, Section, StatusChip } from '@/components/common'
import { ProjectPicker } from '@/components/project-picker'
import { Button } from '@/components/ui/button'
import { modes, type Memory, type Mode, withQuery } from '@/lib/api'
import { getRetrievalPreferences } from '@/lib/retrieval-preferences'
import { useSession } from '@/lib/session'

const playgroundSchema = z.object({
  project: z.string().trim().min(1, 'Choose a project').max(200),
  query: z.string().trim().min(1, 'Enter a search query').max(2000),
  mode: z.enum(modes),
  secondary: z.enum(['off', ...modes]),
  limit: z.number().int().min(1).max(100),
  budget: z.number().int().min(100).max(32_000),
  include: z.boolean(),
}).refine((value) => value.mode !== value.secondary, { path: ['secondary'], error: 'Choose a different mode to compare' })

type Settings = z.infer<typeof playgroundSchema>
const labelMode = { hybrid: 'Hybrid', keyword: 'Keyword', vector: 'Vector' }

export default function Playground() {
  const { instance } = useSession()
  const [params] = useSearchParams()
  const [preferences] = useState(getRetrievalPreferences)
  const [run, setRun] = useState<{ options: Settings; id: number } | null>(null)
  const { register, handleSubmit, formState: { errors } } = useForm<Settings>({
    resolver: zodResolver(playgroundSchema),
    defaultValues: {
      ...preferences, project: params.get('project') ?? '', query: '', secondary: 'off',
      budget: Math.max(100, Math.min(32_000, instance.context_token_budget)),
    },
  })
  return <>
    <PageTitle title="Retrieval Playground" />
    <div className="playground-layout">
      <Section title="Retrieval settings" className="playground-settings">
        <form className="section-body form-stack" onSubmit={handleSubmit((options) => setRun({ options, id: (run?.id ?? 0) + 1 }))}>
          <Field label="Project" error={errors.project?.message}>{(id, hint) => <ProjectPicker id={id} aria-describedby={hint} {...register('project')} placeholder="Choose a project" />}</Field>
          <Field label="Search query" error={errors.query?.message}>{(id, hint) => <textarea id={id} aria-describedby={hint} rows={4} maxLength={2000}
            {...register('query')} placeholder="What should retrieval find?" />}</Field>
          <div className="form-columns">
            <Field label="Mode">{(id) => <select id={id} {...register('mode')}>
              {modes.map((mode) => <option key={mode} value={mode}>{labelMode[mode]}</option>)}
            </select>}</Field>
            <Field label="Compare with" error={errors.secondary?.message}>{(id, hint) => <select id={id} aria-describedby={hint} {...register('secondary')}>
              <option value="off">Off</option>
              {modes.map((mode) => <option key={mode} value={mode}>{labelMode[mode]}</option>)}
            </select>}</Field>
          </div>
          <div className="form-columns">
            <Field label="Result limit" error={errors.limit?.message}>{(id, hint) => <input id={id} aria-describedby={hint} type="number" min={1} max={100} {...register('limit', { valueAsNumber: true })} />}</Field>
            <Field label="Context token budget" error={errors.budget?.message}>{(id, hint) => <input id={id} aria-describedby={hint} type="number" min={100} max={32000} {...register('budget', { valueAsNumber: true })} />}</Field>
          </div>
          <label className="checkbox"><input type="checkbox" {...register('include')} /> Include superseded memories</label>
          <Button type="submit" variant="primary"><Play /> Run retrieval</Button>
          {instance.embedding_provider === 'hash' && <p className="muted">This instance uses hash embeddings. Vector results reflect lexical overlap.</p>}
        </form>
      </Section>
      {run ? <Results key={run.id} {...run} /> : <Section title="Results"><Empty title="Run a retrieval query">Results and compiled context will appear here.</Empty></Section>}
    </div>
  </>
}

function Results({ options, id }: { options: Settings; id: number }) {
  const { api } = useSession()
  const path = withQuery('/api/project-context', {
    project: options.project, q: options.query, token_budget: options.budget,
    mode: options.mode, include_history: options.include,
  })
  const context = useQuery({
    queryKey: ['compiled-context', path, id], queryFn: ({ signal }) => api<{ context: string }>(path, { signal }), gcTime: 30_000,
  })
  return <div className="stack">
    <div className={`retrieval-results ${options.secondary !== 'off' ? 'retrieval-compare' : ''}`}>
      <RankedResults options={options} mode={options.mode} run={id} />
      {options.secondary !== 'off' && <RankedResults options={options} mode={options.secondary} run={id} />}
    </div>
    <Section title="Compiled context" action={context.data && <CopyButton value={context.data.context} label="Copy context" />}>
      <div className="context-caption">{labelMode[options.mode]} · {options.budget.toLocaleString()} token budget · {options.include ? 'History included' : 'History excluded'}</div>
      {context.isPending ? <Loading /> : context.isError ? <Failure error={context.error} retry={() => void context.refetch()} /> :
        <pre className="context-preview">{context.data.context}</pre>}
    </Section>
  </div>
}

function RankedResults({ options, mode, run }: { options: Settings; mode: Mode; run: number }) {
  const { api } = useSession()
  const path = withQuery('/api/memories/search', {
    project: options.project, q: options.query, mode, limit: options.limit, include_superseded: options.include,
  })
  const results = useQuery({
    queryKey: ['retrieval', path, run], queryFn: ({ signal }) => api<Memory[]>(path, { signal }), gcTime: 30_000,
  })
  return <Section title={`${labelMode[mode]} results`} action={results.data && <span className="muted">{results.data.length} returned</span>}>
    {results.isPending ? <Loading /> : results.isError ? <Failure error={results.error} retry={() => void results.refetch()} /> :
      results.data.length ? <ol className="ranked-list">
        {results.data.map((memory, index) => <li key={memory.id}>
          <Link to={memoryHref(memory.id)}>
            <div className="spread"><span className="muted mono">{index + 1} · #{memory.id}</span><StatusChip status={memory.status} /></div>
            <strong>{memoryTitle(memory)}</strong>
            <small>{memory.kind}{memory.score != null && <> · Score <code>{memory.score.toFixed(6)}</code></>}<ArrowRight size={13} /></small>
          </Link>
        </li>)}
      </ol> : <Empty title="No matches" />}
  </Section>
}

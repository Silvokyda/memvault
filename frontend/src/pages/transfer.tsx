import { useMutation } from '@tanstack/react-query'
import { ArrowDownToLine, FileJson, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CopyButton, Failure, Field, Loading, PageTitle, Section } from '@/components/common'
import { ProjectPicker } from '@/components/project-picker'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/dialog'
import { downloadBackup, json, type ImportResult, withQuery } from '@/lib/api'
import { MAX_IMPORT_BYTES, parseBackup } from '@/lib/import-file'
import { useRefreshData } from '@/lib/queries'
import { useSession } from '@/lib/session'

export default function Transfer() {
  const [params] = useSearchParams()
  const { api } = useSession()
  const refresh = useRefreshData()
  const [exportProject, setExportProject] = useState(params.get('project') ?? '')
  const [destination, setDestination] = useState(params.get('project') ?? '')
  const [file, setFile] = useState<(ReturnType<typeof parseBackup> & { name: string }) | null>(null)
  const [fileError, setFileError] = useState<unknown>(null)
  const [reading, setReading] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const selection = useRef(0)
  const exported = useMutation({ mutationFn: (project?: string) => downloadBackup(api, project) })
  const imported = useMutation({
    mutationFn: (data: ReturnType<typeof parseBackup>['data']) => api<ImportResult>(
      withQuery('/api/import', { project: destination.trim() }), json('POST', data),
    ),
    onSuccess: () => { setConfirm(false); void refresh() },
  })

  async function pick(value?: File) {
    const current = ++selection.current
    setFile(null)
    setFileError(null)
    setReading(Boolean(value))
    imported.reset()
    if (!value) return
    try {
      if (value.size > MAX_IMPORT_BYTES) throw new Error('Choose a JSON file smaller than 64 MiB.')
      const backup = parseBackup(await value.text())
      if (!backup.data.memories.length) throw new Error('This file contains no memories.')
      if (selection.current === current) setFile({ ...backup, name: value.name })
    } catch (error) {
      if (selection.current === current) setFileError(error)
    } finally {
      if (selection.current === current) setReading(false)
    }
  }

  return <>
    <PageTitle title="Import & Export" />
    <div className="transfer-layout">
      <Section title="Export memories">
        <div className="section-body form-stack">
          <p>Download a version 1 JSON backup of your memories, checkpoints, and supersession links.</p>
          <Field label="Project" hint="Leave blank to export the full instance.">
            {(id, hint) => <ProjectPicker id={id} aria-describedby={hint} value={exportProject} onChange={(event) => setExportProject(event.target.value)} placeholder="All projects" />}
          </Field>
          <div><Button variant="primary" disabled={exported.isPending} onClick={() => exported.mutate(exportProject.trim() || undefined)}>
            <ArrowDownToLine /> {exported.isPending ? 'Preparing export…' : exportProject.trim() ? 'Export project JSON' : 'Export all memories'}
          </Button></div>
          {exported.isError && <Failure error={exported.error} />}
          {exported.isSuccess && <p role="status" className="text-good">Export downloaded.</p>}
        </div>
      </Section>
      <Section title="Import JSON">
        <div className="section-body form-stack">
          <Field label="MemVault backup" hint="Select a JSON file up to 64 MiB and 5,000 memories.">
            {(id, hint) => <input id={id} ref={input} type="file" accept=".json,application/json" aria-describedby={hint}
              disabled={imported.isPending} onChange={(event) => void pick(event.target.files?.[0])} />}
          </Field>
          {reading && <Loading label="Validating file…" />}
          {fileError != null && <Failure error={fileError} />}
          {file && <div className="file-summary"><FileJson size={19} /><div>
            <strong>{file.name}</strong><p>{file.data.memories.length.toLocaleString()} memories · {file.projectCount} source projects</p>
          </div></div>}
          <Field label="Destination project" hint="Leave blank to retain the project names from the file.">
            {(id, hint) => <ProjectPicker id={id} aria-describedby={hint} value={destination} onChange={(event) => setDestination(event.target.value)} placeholder="Keep original projects" />}
          </Field>
          <div className="actions">
            <Button variant="primary" disabled={!file || imported.isPending} onClick={() => { imported.reset(); setConfirm(true) }}><Upload /> Review import</Button>
            {file && <Button variant="ghost" onClick={() => { if (input.current) input.current.value = ''; void pick() }}>Clear file</Button>}
          </div>
          {imported.data && <div className="notice" role="status">
            <strong>{imported.data.imported.toLocaleString()} imported</strong>
            <span> · {imported.data.skipped_duplicates.toLocaleString()} {imported.data.skipped_duplicates === 1 ? 'duplicate' : 'duplicates'} skipped</span>
          </div>}
        </div>
      </Section>
      <Section title="Claude Code memory importer" className="transfer-cli">
        <div className="section-body form-stack">
          <p>Run the importer on the machine that holds <code>~/.claude/projects</code>. Install MemVault from this repository first with <code>pip install .</code>.</p>
          <div className="snippet">
            <div className="spread"><span>Dry run and import</span><CopyButton value={'memvault-import-claude-code\nmemvault-import-claude-code --apply'} /></div>
            <pre className="code-block">memvault-import-claude-code{'\n'}memvault-import-claude-code --apply</pre>
          </div>
          <p className="muted">Set <code>MEMVAULT_API_TOKEN</code> in your shell. Use <code>--url</code> for a remote instance and <code>--project</code> to choose the destination.</p>
        </div>
      </Section>
    </div>
    {confirm && file && <Modal open onOpenChange={(open) => { if (!open && !imported.isPending) setConfirm(false) }}
      title="Confirm import" description={destination.trim()
        ? `Import ${file.data.memories.length} memories into “${destination.trim()}”.`
        : `Import ${file.data.memories.length} memories into their original projects.`}>
      <p>Existing duplicates are skipped. Embeddings are recomputed using this instance’s provider. Supersession links within the file are remapped.</p>
      {imported.isError && <Failure error={imported.error} />}
      <footer className="dialog-actions">
        <Button disabled={imported.isPending} onClick={() => setConfirm(false)}>Cancel</Button>
        <Button variant="primary" disabled={imported.isPending} onClick={() => imported.mutate(file.data)}>
          {imported.isPending ? 'Importing…' : 'Import memories'}
        </Button>
      </footer>
    </Modal>}
  </>
}

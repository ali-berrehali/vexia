import { useState } from 'react'
import type { Playbook } from '../agent/types'
import { DRY_RUN_SAMPLES, simulateDryRun } from '../agent/dryrun'
import type { DryRunResult } from '../agent/dryrun'
import { savePlaybook } from '../data/playbooks'
import { demoStore } from '../data/store'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Input from '../components/ui/Input'
import Modal from '../components/ui/Modal'
import Select from '../components/ui/Select'
import Table from '../components/ui/Table'
import Tabs from '../components/ui/Tabs'
import { useToast } from '../components/ui/useToast'

interface PlaybookForm {
  title: string
  stepsText: string
  status: 'draft' | 'live'
}

const EMPTY_FORM: PlaybookForm = { title: '', stepsText: '', status: 'draft' }

function stepsToText(steps: string[]): string {
  return steps.join('\n')
}

function textToSteps(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

/**
 * Playbooks — the plain-language operating procedures the agent runs.
 * (Decagon calls these Agent Operating Procedures; ours are written
 * from scratch for this demo workspace.) Create and edit playbooks,
 * every save creates a new version, and a dry-run simulator shows the
 * trace a playbook would produce — labelled honestly as a simulation,
 * never a live run.
 */
export default function PlaybooksPage() {
  const { pushToast } = useToast()
  const [playbooks, setPlaybooks] = useState<Playbook[]>(() => demoStore.playbooks.list())
  const [editingId, setEditingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<PlaybookForm>(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [historyId, setHistoryId] = useState<string | null>(null)
  const [dryRunPlaybookId, setDryRunPlaybookId] = useState('PB-1')
  const [dryRunVersion, setDryRunVersion] = useState('1')
  const [dryRunMessage, setDryRunMessage] = useState<string>(DRY_RUN_SAMPLES[0])
  const [dryRunResult, setDryRunResult] = useState<DryRunResult | null>(null)

  function refresh() {
    setPlaybooks(demoStore.playbooks.list())
  }

  function openCreate() {
    setForm(EMPTY_FORM)
    setFormError('')
    setCreating(true)
  }

  function openEdit(playbook: Playbook) {
    setForm({ title: playbook.title, stepsText: stepsToText(playbook.steps), status: playbook.status })
    setFormError('')
    setEditingId(playbook.id)
  }

  function closeForm() {
    setCreating(false)
    setEditingId(null)
  }

  function submitForm(event: React.FormEvent) {
    event.preventDefault()
    const title = form.title.trim()
    const steps = textToSteps(form.stepsText)
    if (!title) {
      setFormError('A title is required.')
      return
    }
    if (steps.length === 0) {
      setFormError('Add at least one step, one per line.')
      return
    }
    const saved = savePlaybook(
      demoStore.playbooks,
      { title, steps, status: form.status },
      editingId ?? undefined,
    )
    refresh()
    closeForm()
    pushToast(`Playbook saved as version ${saved.version}.`, 'success')
  }

  function runDryRun() {
    const playbook = demoStore.playbooks.getOne(dryRunPlaybookId)
    if (!playbook) return
    const version = playbook.versions.find((v) => v.version === Number(dryRunVersion)) ?? playbook.versions[playbook.versions.length - 1]
    const result = simulateDryRun(playbook, version, dryRunMessage)
    setDryRunResult(result)
    pushToast('Dry-run simulation finished.', 'success')
  }

  const historyPlaybook = historyId ? demoStore.playbooks.getOne(historyId) : undefined
  const dryRunPlaybook = demoStore.playbooks.getOne(dryRunPlaybookId)

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Playbooks</h1>
          <p className="text-sm text-text-soft">
            Plain-language procedures, versioned, with a dry-run
            simulator. Note that in this demo the playbooks are only a
            documentation and simulation surface: they never change what
            the agent answers (the scripted engine does not read them),
            and edits survive only until the page reloads.
          </p>
        </div>
        <Button onClick={openCreate}>New playbook</Button>
      </header>

      <Tabs
        label="Playbook views"
        tabs={[
          {
            id: 'list',
            label: 'Playbooks',
            panel: (
              <div className="space-y-4">
                <Table
                  caption="Playbooks"
                  rows={playbooks}
                  columns={[
                    { key: 'id', header: 'ID', render: (row) => <span className="font-mono text-[13px] text-violet-700">{row.id}</span> },
                    { key: 'title', header: 'Title', render: (row) => <span className="font-semibold">{row.title}</span> },
                    {
                      key: 'status',
                      header: 'Status',
                      render: (row) => (row.status === 'live' ? <Badge tone="success">Live</Badge> : <Badge tone="warning">Draft</Badge>),
                    },
                    { key: 'version', header: 'Version', render: (row) => `v${row.version}` },
                    {
                      key: 'updated',
                      header: 'Updated',
                      render: (row) => new Date(row.updatedAt).toLocaleString(),
                    },
                    {
                      key: 'actions',
                      header: 'Actions',
                      render: (row) => (
                        <span className="flex gap-2">
                          <Button variant="secondary" size="sm" onClick={() => openEdit(row)}>
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setHistoryId(historyId === row.id ? null : row.id)}
                            aria-expanded={historyId === row.id}
                          >
                            {historyId === row.id ? 'Hide history' : 'History'}
                          </Button>
                        </span>
                      ),
                    },
                  ]}
                />

                {historyPlaybook && (
                  <Card title={`Version history — ${historyPlaybook.title}`}>
                    <ol className="space-y-3">
                      {[...historyPlaybook.versions].reverse().map((version) => (
                        <li key={version.version} className="rounded-md border border-line bg-muted/60 p-3">
                          <p className="text-sm">
                            <span className="font-semibold">Version {version.version}</span>
                            <span className="text-text-soft"> — {new Date(version.updatedAt).toLocaleString()}</span>
                          </p>
                          <p className="mt-1 text-sm text-text-soft">{version.changeSummary}</p>
                          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
                            {version.steps.map((step, index) => (
                              <li key={index}>{step}</li>
                            ))}
                          </ol>
                        </li>
                      ))}
                    </ol>
                  </Card>
                )}
              </div>
            ),
          },
          {
            id: 'dryrun',
            label: 'Dry-run simulator',
            panel: (
              <div className="space-y-4">
                <Card
                  title="Dry-run simulator"
                  description="Pick a playbook version and a sample message. The simulator shows the steps the playbook would trigger, the tools, the guardrail checks, and the expected answer. This is a simulation, not a live run — no record changes and no action is issued."
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Select
                      label="Playbook"
                      value={dryRunPlaybookId}
                      onChange={(event) => {
                        const next = event.target.value
                        setDryRunPlaybookId(next)
                        const pb = demoStore.playbooks.getOne(next)
                        setDryRunVersion(String(pb?.version ?? 1))
                        setDryRunResult(null)
                      }}
                      options={playbooks.map((pb) => ({ value: pb.id, label: `${pb.id} — ${pb.title}` }))}
                    />
                    <Select
                      label="Version"
                      value={dryRunVersion}
                      onChange={(event) => {
                        setDryRunVersion(event.target.value)
                        setDryRunResult(null)
                      }}
                      options={(dryRunPlaybook?.versions ?? []).map((v) => ({ value: String(v.version), label: `Version ${v.version}` }))}
                    />
                    <Select
                      label="Sample message"
                      value={dryRunMessage}
                      onChange={(event) => {
                        setDryRunMessage(event.target.value)
                        setDryRunResult(null)
                      }}
                      options={DRY_RUN_SAMPLES.map((sample) => ({ value: sample, label: sample }))}
                    />
                  </div>
                  <div className="mt-3">
                    <Button onClick={runDryRun}>Run simulation</Button>
                  </div>
                </Card>

                {dryRunResult && (
                  <Card title="Simulation result">
                    <p className="mb-3">
                      <Badge tone="warning">SIMULATION — not a live run</Badge>
                    </p>
                    <p className="text-sm">
                      <span className="font-semibold">Playbook: </span>
                      {dryRunResult.playbookTitle} (version {dryRunResult.version})
                    </p>
                    <p className="mt-1 text-sm">
                      <span className="font-semibold">Sample message: </span>
                      {dryRunResult.message}
                    </p>
                    <ol className="mt-3 space-y-2">
                      {dryRunResult.steps.map((step, index) => (
                        <li key={index} className="flex gap-2 text-sm">
                          <span aria-hidden="true" className="font-semibold text-violet-700">
                            {step.kind === 'guardrail' ? 'Guardrail' : step.kind === 'tool' ? 'Tool' : 'Step'}
                          </span>
                          <span>
                            <span className="font-semibold">{step.label}. </span>
                            <span className="text-text-soft">{step.detail}</span>
                          </span>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-3 text-sm">
                      <span className="font-semibold">Tools that would be called: </span>
                      {dryRunResult.tools.length > 0 ? dryRunResult.tools.join(', ') : 'None'}
                    </p>
                    <p className="mt-1 text-sm">
                      <span className="font-semibold">Guardrail checks: </span>
                      {dryRunResult.guardrails.length > 0 ? dryRunResult.guardrails.join(' ') : 'None'}
                    </p>
                    <p className="mt-3 rounded-md border border-line bg-muted/60 p-3 text-sm">
                      <span className="font-semibold">Expected answer: </span>
                      {dryRunResult.expectedAnswer}
                    </p>
                    {!dryRunResult.grounded && (
                      <p className="mt-2 text-sm font-semibold text-amber-700">
                        Not grounded — the demo engine would refuse rather than guess.
                      </p>
                    )}
                  </Card>
                )}
              </div>
            ),
          },
        ]}
      />

      <Modal open={creating || editingId !== null} title={editingId ? `Edit playbook ${editingId}` : 'New playbook'} onClose={closeForm}>
        <form
          onSubmit={submitForm}
          className="space-y-3"
        >
          <Input
            label="Title"
            value={form.title}
            onChange={(event) => setForm({ ...form, title: event.target.value })}
            placeholder="Refund within 30 days"
            error={formError && !form.title.trim() ? formError : undefined}
          />
          <Input
            label="Steps (one per line)"
            multiline
            value={form.stepsText}
            onChange={(event) => setForm({ ...form, stepsText: event.target.value })}
            placeholder={'Look up the order by its order number.\nIf the order is already refunded, refuse and offer a handoff.'}
            hint="Each line becomes one numbered step in the playbook."
            error={formError && form.title.trim() && textToSteps(form.stepsText).length === 0 ? formError : undefined}
          />
          <Select
            label="Status"
            value={form.status}
            onChange={(event) => setForm({ ...form, status: event.target.value as 'draft' | 'live' })}
            options={[
              { value: 'draft', label: 'Draft' },
              { value: 'live', label: 'Live' },
            ]}
          />
          <div className="flex gap-2 pt-1">
            <Button type="submit">{editingId ? 'Save new version' : 'Create playbook'}</Button>
            <Button variant="secondary" onClick={closeForm}>
              Cancel
            </Button>
          </div>
          <p className="text-xs text-text-faint">Saving creates a new version — previous versions stay in the history.</p>
        </form>
      </Modal>
    </div>
  )
}

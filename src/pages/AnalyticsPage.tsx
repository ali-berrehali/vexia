import { useState } from 'react'
import {
  SAMPLE_END,
  SAMPLE_START,
  SEED_TURN_RECORDS,
  computeAnalytics,
  formatRate,
  formatReplyTime,
  toCsv,
} from '../agent/analytics'
import { EXPERIMENT_SAMPLES, runExperiment, type ExperimentResult } from '../agent/experiments'
import { WORKER_LABELS } from '../agent/types'
import { demoStore } from '../data/store'
import { savePlaybook } from '../data/playbooks'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Input from '../components/ui/Input'
import Select from '../components/ui/Select'
import Table from '../components/ui/Table'
import { useToast } from '../components/ui/useToast'

/**
 * Analytics — Phase 4. Every number is computed from the demo sample
 * (30 turns, 27 Nov – 3 Dec 2026) in src/agent/analytics.ts, and the
 * CSV export contains exactly the rows the page summarises. The A/B
 * experiment section compares two versions of one playbook on a fixed
 * sample of 20 customer messages; it is a simulation, labelled as
 * one, and a winner needs a 10-point gap on 20+ samples.
 */
export default function AnalyticsPage() {
  const summary = computeAnalytics(SEED_TURN_RECORDS)
  const { pushToast } = useToast()

  function downloadCsv() {
    const blob = new Blob([toCsv(SEED_TURN_RECORDS)], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'vexia-analytics.csv'
    link.click()
    URL.revokeObjectURL(url)
    pushToast('Analytics CSV downloaded.', 'success')
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold">Analytics</h1>
        <p className="text-sm text-text-soft">
          How the agent performs, measured from the demo workspace. Demo sample: {summary.total} turns,{' '}
          {SAMPLE_START} – {SAMPLE_END}. Every number below is computed from the rows in the CSV export.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: 'Containment rate', value: formatRate(summary.containmentRate), hint: 'Resolved by the agent, no human needed' },
          { label: 'Resolution rate', value: formatRate(summary.resolutionRate), hint: 'Ended resolved, by the agent or after a handoff' },
          { label: 'Median first reply', value: formatReplyTime(summary.medianFirstReplyMs), hint: 'Median time to the first reply' },
          { label: 'Handoff rate', value: formatRate(summary.handoffRate), hint: 'Turns handed to a human' },
          { label: 'Grounded answers', value: formatRate(summary.groundedRate), hint: 'Answers backed by a workspace record' },
        ].map((stat) => (
          <Card key={stat.label} title={stat.label} description={stat.hint}>
            <p className="text-2xl font-bold">{stat.value}</p>
          </Card>
        ))}
      </div>

      <Card title="By worker" description="Which worker handled the turn, and how each one performed.">
        <Table
          caption="Performance by worker"
          rows={summary.perWorker.map((row) => ({ ...row, id: row.worker }))}
          columns={[
            { key: 'worker', header: 'Worker', render: (row) => WORKER_LABELS[row.worker] },
            { key: 'turns', header: 'Turns', render: (row) => String(row.turns) },
            { key: 'containment', header: 'Containment', render: (row) => formatRate(row.containmentRate) },
            { key: 'resolution', header: 'Resolution', render: (row) => formatRate(row.resolutionRate) },
            { key: 'grounded', header: 'Grounded', render: (row) => formatRate(row.groundedRate) },
          ]}
        />
      </Card>

      <Card title="Containment by day" description="Share of turns the agent resolved without a human, per day.">
        <ul className="space-y-2">
          {summary.perDay.map((day) => (
            <li key={day.date} className="flex items-center gap-3 text-sm">
              <span className="w-24 shrink-0 font-mono text-[13px]">{day.date}</span>
              <span
                role="img"
                aria-label={`${day.date}: ${day.turns} turns, containment ${formatRate(day.containmentRate)}`}
                className="h-4 rounded-sm bg-violet"
                style={{ width: `${Math.max(day.containmentRate * 100, 2)}%` }}
              />
              <span className="text-text-soft">
                {formatRate(day.containmentRate)} · {day.turns} turns
              </span>
            </li>
          ))}
        </ul>
        <Table
          caption="Containment by day, as data"
          rows={summary.perDay.map((row) => ({ ...row, id: row.date }))}
          columns={[
            { key: 'date', header: 'Day', render: (row) => <span className="font-mono text-[13px]">{row.date}</span> },
            { key: 'turns', header: 'Turns', render: (row) => String(row.turns) },
            { key: 'containment', header: 'Containment', render: (row) => formatRate(row.containmentRate) },
          ]}
        />
      </Card>

      <div>
        <Button variant="secondary" onClick={downloadCsv}>
          Download the underlying rows (CSV)
        </Button>
      </div>

      <ExperimentSection />
    </div>
  )
}

function ExperimentSection() {
  const { pushToast } = useToast()
  const [playbookId, setPlaybookId] = useState(demoStore.playbooks.list()[0]?.id ?? '')
  const [versionA, setVersionA] = useState(1)
  const [versionB, setVersionB] = useState(1)
  const [result, setResult] = useState<ExperimentResult | null>(null)
  const [candidateTitle, setCandidateTitle] = useState('')
  const [candidateSteps, setCandidateSteps] = useState('')

  const playbooks = demoStore.playbooks.list()
  const playbook = playbooks.find((item) => item.id === playbookId) ?? playbooks[0]
  const versions = playbook?.versions ?? []
  const canRun = versions.length >= 2 && versionA !== versionB

  function selectPlaybook(id: string) {
    setPlaybookId(id)
    setResult(null)
    const next = demoStore.playbooks.getOne(id)
    setVersionA(next?.versions[0]?.version ?? 1)
    setVersionB(next?.versions[0]?.version ?? 1)
    setCandidateTitle('')
    setCandidateSteps('')
  }

  function startCandidate() {
    if (!playbook) return
    const current = playbook.versions[playbook.versions.length - 1]
    setCandidateTitle(current.title)
    setCandidateSteps(current.steps.join('\n'))
  }

  function saveCandidate() {
    if (!playbook) return
    const steps = candidateSteps
      .split('\n')
      .map((step) => step.trim())
      .filter((step) => step !== '')
    if (candidateTitle.trim() === '' || steps.length === 0) {
      pushToast('A candidate version needs a title and at least one step.', 'error')
      return
    }
    const saved = savePlaybook(
      demoStore.playbooks,
      { title: candidateTitle.trim(), steps, status: playbook.status },
      playbook.id,
    )
    setVersionB(saved.version)
    pushToast(`Candidate version ${saved.version} saved.`, 'success')
  }

  function run() {
    if (!playbook || !canRun) return
    setResult(runExperiment(`${playbook.id}:v${versionA}`, `${playbook.id}:v${versionB}`, EXPERIMENT_SAMPLES))
  }

  return (
    <Card
      title="A/B experiments"
      description="Compare two versions of one playbook on the same 20 customer messages. SIMULATION — the outcomes are decided by a deterministic model, not live traffic; a winner needs a 10-point containment gap."
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Select
            label="Playbook"
            value={playbook?.id ?? ''}
            options={playbooks.map((item) => ({ value: item.id, label: item.title }))}
            onChange={(event) => selectPlaybook(event.target.value)}
          />
          <Select
            label="Version A"
            value={String(versionA)}
            options={versions.map((version) => ({ value: String(version.version), label: `Version ${version.version}` }))}
            onChange={(event) => setVersionA(Number(event.target.value))}
          />
          <Select
            label="Version B"
            value={String(versionB)}
            options={versions.map((version) => ({ value: String(version.version), label: `Version ${version.version}` }))}
            onChange={(event) => setVersionB(Number(event.target.value))}
          />
        </div>

        {versions.length < 2 && (
          <div className="space-y-3 rounded-md border border-line bg-muted/60 p-3">
            <p className="text-sm text-text-soft">
              This playbook has only one version, so there is nothing to compare yet. Add a candidate version to run
              the experiment.
            </p>
            {candidateTitle === '' ? (
              <Button variant="secondary" size="sm" onClick={startCandidate}>
                Add a candidate version
              </Button>
            ) : (
              <div className="space-y-3">
                <Input label="Candidate title" value={candidateTitle} onChange={(event) => setCandidateTitle(event.target.value)} />
                <Input
                  label="Candidate steps (one per line)"
                  multiline
                  value={candidateSteps}
                  onChange={(event) => setCandidateSteps(event.target.value)}
                />
                <Button size="sm" onClick={saveCandidate}>
                  Save candidate version
                </Button>
              </div>
            )}
          </div>
        )}

        <Button onClick={run} disabled={!canRun}>
          Run experiment
        </Button>
        {!canRun && versions.length >= 2 && (
          <p className="text-sm text-text-faint">Pick two different versions to compare.</p>
        )}

        {result && (
          <div className="space-y-3">
            <Table
              caption="Experiment results by version"
              rows={[
                { id: 'a', label: `Version ${versionA}`, ...result.a },
                { id: 'b', label: `Version ${versionB}`, ...result.b },
              ]}
              columns={[
                { key: 'label', header: 'Version', render: (row) => row.label },
                { key: 'samples', header: 'Samples', render: (row) => String(row.samples) },
                { key: 'contained', header: 'Contained', render: (row) => `${row.contained} (${formatRate(row.containmentRate)})` },
                { key: 'resolved', header: 'Resolved', render: (row) => `${row.resolved} (${formatRate(row.resolutionRate)})` },
              ]}
            />
            <p role="status" className="text-sm font-semibold">
              {result.verdictText}
            </p>
          </div>
        )}
      </div>
    </Card>
  )
}

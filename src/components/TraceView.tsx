import { useState } from 'react'
import type { AgentTurn } from '../agent/types'
import { WORKER_LABELS } from '../agent/types'

const STEP_ICONS: Record<string, string> = {
  intent: '◉',
  supervisor: '⎇',
  retrieve: '⌕',
  tool: '⚙',
  guardrail: '⛨',
  answer: '✎',
  handoff: '⇪',
}

/**
 * Trace view — the agent's reasoning, step by step, with citations and
 * the "Why this answer" explanation. This is the explainability surface:
 * every answer can be audited back to the records that produced it.
 */
export default function TraceView({ turn }: { turn: AgentTurn }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="mt-3 rounded-md border border-line bg-muted/60 p-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="text-sm font-semibold text-ink hover:text-violet"
      >
        {open ? 'Hide reasoning trace' : `Show reasoning trace (${turn.trace.length} steps)`}
      </button>

      <p className="mt-1 text-xs text-text-faint">
        Handled by the <span className="font-semibold text-text-soft">{WORKER_LABELS[turn.worker]} worker</span> — the
        supervisor routed this turn and restricted its tools.
      </p>

      {open && (
        <ol className="mt-3 space-y-2">
          {turn.trace.map((step, index) => (
            <li key={`${step.kind}-${index}`} className="flex gap-2 text-sm">
              <span aria-hidden="true" className="text-violet">
                {STEP_ICONS[step.kind] ?? '•'}
              </span>
              <span>
                <span className="font-semibold">{step.label}. </span>
                <span className="text-text-soft">{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>
      )}

      {turn.tools.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold tracking-wide text-text-faint uppercase">Tools used</p>
          <ul className="mt-1 space-y-1 text-sm">
            {turn.tools.map((tool, index) => (
              <li key={`${tool.tool}-${index}`} className="font-mono text-[13px]">
                <span className="font-semibold">{tool.tool}</span>
                <span className="text-text-soft">({Object.entries(tool.args).map(([k, v]) => `${k}=${v}`).join(', ')})</span>
                <span className="block text-text-soft">{tool.result}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {turn.citations.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold tracking-wide text-text-faint uppercase">Sources</p>
          <ul className="mt-1 space-y-1 text-sm">
            {turn.citations.map((citation) => (
              <li key={citation.id}>
                <span className="font-semibold">{citation.id}</span>
                <span className="text-text-soft"> — {citation.title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-sm">
        <span className="font-semibold">Why this answer: </span>
        <span className="text-text-soft">{turn.explanation}</span>
      </p>

      {!turn.grounded && (
        <p className="mt-2 rounded-md bg-amber/15 px-2 py-1 text-sm font-semibold text-amber-800">
          Not grounded — the agent refused rather than guessing.
        </p>
      )}
      {turn.escalated && (
        <p className="mt-2 rounded-md bg-violet/15 px-2 py-1 text-sm font-semibold text-violet-700">
          Handed off to a human agent.
        </p>
      )}
    </div>
  )
}
